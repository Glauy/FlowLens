/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BackendAgentProfile,
  BackendStreamEvent,
  WorkflowProposalAction
} from '../../../src/lib/backend/protocol.ts';
import { renderRegisteredPrompt } from '../registry/promptRegistry.ts';
import { selectRelevantSkills } from '../registry/skillRegistry.ts';
import { formatToolsPromptCatalog } from '../tools/domainTools.ts';
import type { AgentExecutionContext, IAgentRuntimeAdapter } from '../types.ts';
import { sanitizeImageAttachments } from './piEmbeddedAdapter.ts';

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHED_SESSIONS = 30;

interface CachedOpenCodeSession {
  sessionId: string;
  lastUsedAt: number;
}

function getOpenCodeBaseUrl(): string {
  const raw = (process.env.OPENCODE_SERVER_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? raw : '';
  } catch {
    return '';
  }
}

interface OpenCodeStructuredReply {
  answer?: string;
  draftNoteMarkdown?: string;
  suggestedTags?: { category: string; name: string }[];
  focusNodeIds?: string[];
  focusReason?: string;
  openWorkflowId?: string;
}

function tryParseStructuredReply(rawText: string): OpenCodeStructuredReply | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(cleaned) as OpenCodeStructuredReply;
    if (parsed && typeof parsed === 'object' && typeof parsed.answer === 'string') {
      return parsed;
    }
  } catch {
    // Plain-text Markdown reply is completely valid for OpenCode Serve
  }
  return null;
}

/**
 * OpenCode Server Runtime Adapter.
 * Bridges FlowLens assistant tasks to an isolated `opencode serve` instance
 * while sharing the unified PromptRegistry, SkillRegistry, multimodal image validation,
 * and per-scope session reuse.
 */
export class OpenCodeAgentAdapter implements IAgentRuntimeAdapter {
  readonly runtimeId = 'opencode' as const;
  readonly displayName = 'OpenCode 沙盒引擎 (OPENCODE_SERVER_URL)';

  private readonly sessionCache = new Map<string, CachedOpenCodeSession>();

  async isAvailable(): Promise<boolean> {
    const baseUrl = getOpenCodeBaseUrl();
    if (!baseUrl) return false;
    try {
      const res = await fetch(`${baseUrl}/session`, { method: 'GET' });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listProfiles(): Promise<BackendAgentProfile[]> {
    return [
      {
        id: 'opencode-product-copilot',
        displayName: 'OpenCode 工作区工程引擎',
        description: '连接 opencode serve，共享 FlowLens 提示词/Skill 治理体系与多轮会话复用',
        capabilities: {
          supportsStreaming: true,
          supportedTasks: [
            'product_command',
            'guided_tour',
            'extract_controls',
            'preflight_audit',
            'compare_workflows',
            'modify_workflow',
            'match_workflow',
            'explain_workflow',
            'diagnose_graph',
            'create_workflow',
            'suggest_metadata',
            'inspect_selection',
            'audit_library'
          ]
        },
        isDefault: true
      }
    ];
  }

  private resolveScopeKey(ctx: AgentExecutionContext): string {
    return ctx.request.workflowId ? `workflow:${ctx.request.workflowId}` : 'library';
  }

  private getCachedSessionId(scopeKey: string): string | null {
    const entry = this.sessionCache.get(scopeKey);
    if (!entry) return null;
    if (Date.now() - entry.lastUsedAt > SESSION_TTL_MS) {
      this.sessionCache.delete(scopeKey);
      return null;
    }
    return entry.sessionId;
  }

  private rememberSessionId(scopeKey: string, sessionId: string): void {
    this.sessionCache.set(scopeKey, { sessionId, lastUsedAt: Date.now() });
    if (this.sessionCache.size > MAX_CACHED_SESSIONS) {
      const oldest = Array.from(this.sessionCache.entries()).sort(
        (a, b) => a[1].lastUsedAt - b[1].lastUsedAt
      )[0];
      if (oldest) this.sessionCache.delete(oldest[0]);
    }
  }

  private async createFreshSession(
    baseUrl: string,
    scopeKey: string,
    requestId: string,
    signal?: AbortSignal
  ): Promise<string> {
    const sessionRes = await fetch(`${baseUrl}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `flowlens_${scopeKey}_${requestId}`
      }),
      signal
    });
    if (!sessionRes.ok) {
      throw new Error(`OpenCode 创建会话失败 (${sessionRes.status})`);
    }
    const sessionData = (await sessionRes.json()) as { id?: string };
    if (!sessionData.id) {
      throw new Error('OpenCode 未返回有效 session.id');
    }
    this.rememberSessionId(scopeKey, sessionData.id);
    return sessionData.id;
  }

  async *executeTask(ctx: AgentExecutionContext): AsyncIterable<BackendStreamEvent> {
    const { request, trace, signal } = ctx;
    const baseUrl = getOpenCodeBaseUrl();
    if (!baseUrl) {
      trace?.recordInstantSpan({
        name: 'opencode.config_check',
        label: 'OpenCode 环境检查',
        kind: 'router',
        status: 'error',
        summary: 'OPENCODE_SERVER_URL 未配置',
        error: 'OPENCODE_NOT_CONFIGURED'
      });
      yield {
        event: 'error',
        code: 'OPENCODE_NOT_CONFIGURED',
        message: '尚未配置 OPENCODE_SERVER_URL。请启动 `opencode serve` 并配置该环境变量，或切换回 Pi 嵌入式模式。'
      };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    yield {
      event: 'stage',
      stage: 'analyzing_graph',
      message: '正在加载 Prompt/Skill 策略并复用 OpenCode 会话...'
    };

    try {
      const rootSpanId = trace?.getRootSpanId();
      const imagePayload = sanitizeImageAttachments(request.imageAttachments);
      const hasAttachedImages = imagePayload.images.length > 0;

      // 1. Unified Skill & Prompt Governance (shared with PiEmbeddedAgentAdapter)
      const skillSelection = selectRelevantSkills({
        userIntent: request.userIntent || '',
        taskType: request.taskType,
        hasSnapshot: Boolean(request.snapshot),
        hasImages: hasAttachedImages
      });

      const skillSpanId = trace?.recordInstantSpan({
        name: 'skill.select',
        label:
          skillSelection.matched.length > 0
            ? `加载 Skill (${skillSelection.matched.map(s => s.name).join(' / ')})`
            : 'Skill 索引披露',
        kind: 'skill',
        dependsOnSpanIds: rootSpanId ? [rootSpanId] : undefined,
        summary:
          skillSelection.matched.length > 0
            ? `为 OpenCode 预加载 ${skillSelection.matched.length} 个领域 Skill`
            : '暴露轻量 Skill 索引给 OpenCode 会话',
        output: {
          matchedSkills: skillSelection.matched.map(s => ({ id: s.id, name: s.name }))
        }
      });

      const promptBundle = renderRegisteredPrompt('pi_copilot_core', {
        availableTools: formatToolsPromptCatalog(),
        loadedSkills: skillSelection.renderedSkillsBlock
      });

      const promptSpanId = trace?.recordInstantSpan({
        name: 'prompt.assemble',
        label: 'Prompt Registry 装配',
        kind: 'prompt',
        dependsOnSpanIds: skillSpanId ? [skillSpanId] : undefined,
        summary: `为 OpenCode 装配 pi_copilot_core（${promptBundle.isCustomized ? '已自定义策略' : '出厂默认策略'} · ${promptBundle.systemInstruction.length} 字）`,
        attributes: {
          promptId: 'pi_copilot_core',
          isCustomized: promptBundle.isCustomized,
          attachedImages: imagePayload.images.length
        },
        input: {
          systemInstruction: promptBundle.systemInstruction
        }
      });

      // 2. Per-Scope Session Reuse (create fresh session only when needed)
      const scopeKey = this.resolveScopeKey(ctx);
      let sessionId = this.getCachedSessionId(scopeKey);
      let reusedSession = Boolean(sessionId);

      const sessionSpanId = trace?.startSpan({
        name: 'opencode.session',
        label: reusedSession ? '复用 OpenCode 会话' : '创建 OpenCode 会话',
        kind: 'tool',
        dependsOnSpanIds: promptSpanId ? [promptSpanId] : undefined,
        summary: reusedSession
          ? `复用作用域 ${scopeKey} 会话 ${sessionId!.slice(0, 8)}`
          : `为作用域 ${scopeKey} 创建新会话`,
        input: { baseUrl, scopeKey, reusedSession }
      });

      if (!sessionId) {
        sessionId = await this.createFreshSession(baseUrl, scopeKey, request.requestId, signal);
      }

      if (sessionSpanId) {
        trace?.finishSpan(sessionSpanId, {
          status: 'completed',
          summary: `${reusedSession ? '复用' : '新建'}会话: ${sessionId.slice(0, 8)}`,
          output: { sessionId, reusedSession }
        });
      }

      yield {
        event: 'stage',
        stage: 'planning',
        message: `OpenCode 会话 #${sessionId.slice(0, 8)} 正在结合领域策略分析...`
      };

      const selectedModel = (request.llmPreference?.model || '').trim();
      const modelSpec = selectedModel
        ? {
            providerID: selectedModel.toLowerCase().startsWith('glm')
              ? 'zhipuai'
              : selectedModel.toLowerCase().startsWith('gemini')
              ? 'google'
              : 'deepseek',
            modelID: selectedModel
          }
        : undefined;

      const contextObject = {
        taskType: request.taskType,
        userIntent: request.userIntent || '',
        selectedNodeIds: request.selectedNodeIds || [],
        ...(hasAttachedImages ? { attachedImages: imagePayload.metadataSummary } : {}),
        ...(request.workflowNote && request.workflowNote.trim()
          ? { workflowNote: request.workflowNote.slice(0, 3000) }
          : {}),
        ...(request.conversationHistory && request.conversationHistory.length > 0
          ? { conversationHistory: request.conversationHistory.slice(-6) }
          : {}),
        ...(request.snapshot ? { snapshot: request.snapshot } : {})
      };

      const promptBody = {
        ...(modelSpec ? { model: modelSpec } : {}),
        system: promptBundle.systemInstruction,
        parts: [
          ...imagePayload.images.map(img => ({
            type: 'file',
            mime: img.mimeType,
            url: `data:${img.mimeType};base64,${img.base64Data}`
          })),
          {
            type: 'text',
            text: JSON.stringify(contextObject, null, 2)
          }
        ]
      };

      const msgSpanId = trace?.startSpan({
        name: 'opencode.session_message',
        label: `OpenCode 推理 (${selectedModel || '默认模型'})`,
        kind: 'llm',
        dependsOnSpanIds: sessionSpanId ? [sessionSpanId] : undefined,
        summary: `发送上下文至 OpenCode 会话 ${sessionId.slice(0, 8)}`,
        input: {
          sessionId,
          reusedSession,
          modelSpec,
          attachedImageCount: imagePayload.images.length,
          contextChars: JSON.stringify(contextObject).length
        }
      });

      const sendToSession = async (sid: string) =>
        fetch(`${baseUrl}/session/${encodeURIComponent(sid)}/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(promptBody),
          signal
        });

      let msgRes = await sendToSession(sessionId);

      // Transparent recovery if cached OpenCode session expired on remote server
      if (reusedSession && (msgRes.status === 404 || msgRes.status === 410)) {
        this.sessionCache.delete(scopeKey);
        sessionId = await this.createFreshSession(baseUrl, scopeKey, request.requestId, signal);
        reusedSession = false;
        msgRes = await sendToSession(sessionId);
      }

      if (!msgRes.ok) {
        if (msgSpanId) {
          trace?.finishSpan(msgSpanId, {
            status: 'error',
            error: `HTTP ${msgRes.status}`
          });
        }
        throw new Error(`OpenCode 执行失败 (${msgRes.status})`);
      }

      this.rememberSessionId(scopeKey, sessionId);

      const payload = (await msgRes.json()) as {
        parts?: { type?: string; text?: string }[];
      };
      const rawTextOut = (payload.parts || [])
        .filter(p => p.type === 'text' && p.text)
        .map(p => p.text)
        .join('\n\n')
        .trim();

      if (msgSpanId) {
        trace?.finishSpan(msgSpanId, {
          status: 'completed',
          summary: `OpenCode 返回 ${rawTextOut.length} 字`,
          output: { rawText: rawTextOut }
        });
      }

      // 3. Emit structured proposal if OpenCode returned Pi-compatible JSON, else plain text
      const structured = tryParseStructuredReply(rawTextOut);
      if (structured) {
        if (structured.answer) {
          yield { event: 'delta_text', text: structured.answer };
        }
        const actions: WorkflowProposalAction[] = [];
        const validNodeSet = new Set((request.snapshot?.nodes || []).map(n => String(n.id)));

        if (request.workflowId && Array.isArray(structured.focusNodeIds) && structured.focusNodeIds.length > 0) {
          const cleanIds = structured.focusNodeIds.map(String).filter(id => validNodeSet.has(id));
          if (cleanIds.length > 0) {
            actions.push({
              type: 'FOCUS_NODES',
              workflowId: request.workflowId,
              nodeIds: cleanIds,
              reason: structured.focusReason || '定位关键节点',
              spotlight: true
            });
          }
        }
        if (request.workflowId && structured.draftNoteMarkdown?.trim()) {
          actions.push({
            type: 'DRAFT_NOTE',
            workflowId: request.workflowId,
            workflowName: request.snapshot?.workflowName,
            mode: 'append',
            markdown: structured.draftNoteMarkdown.trim()
          });
        }
        if (request.workflowId && Array.isArray(structured.suggestedTags) && structured.suggestedTags.length > 0) {
          actions.push({
            type: 'SUGGEST_TAGS',
            workflowId: request.workflowId,
            workflowName: request.snapshot?.workflowName,
            tags: structured.suggestedTags.slice(0, 8)
          });
        }
        if (structured.openWorkflowId) {
          const targetWf = request.workspaceCatalog?.workflows.find(
            w => w.id === structured.openWorkflowId!.trim()
          );
          if (targetWf && targetWf.id !== request.workflowId) {
            actions.push({
              type: 'OPEN_WORKFLOW',
              workflowId: targetWf.id,
              workflowName: targetWf.name,
              reason: '打开推荐的目标工作流画布'
            });
          }
        }
        if (actions.length > 0) {
          yield {
            event: 'proposal',
            summary: 'OpenCode 已生成可预览、支持撤回的工程提案',
            actions
          };
        }
      } else if (rawTextOut) {
        yield { event: 'delta_text', text: rawTextOut };
      }

      yield { event: 'stage', stage: 'completed' };
      yield { event: 'done', requestId: request.requestId };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'OpenCode 调用异常';
      trace?.recordInstantSpan({
        name: 'opencode.error',
        label: 'OpenCode 执行异常',
        kind: 'llm',
        status: 'error',
        summary: msg,
        error: msg
      });
      yield {
        event: 'error',
        code: 'OPENCODE_ERROR',
        message: msg
      };
      yield { event: 'done', requestId: request.requestId };
    }
  }
}
