/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BackendAgentProfile,
  BackendStreamEvent
} from '../../../src/lib/backend/protocol.ts';
import {
  listLlmProvidersPublicInfo,
  resolveLlmAdapter
} from '../../llm/providerRegistry.ts';
import { LlmApiError } from '../../llm/types.ts';
import { renderRegisteredPrompt } from '../registry/promptRegistry.ts';
import { selectRelevantSkills } from '../registry/skillRegistry.ts';
import { executeServerComfyDomainTask } from '../tools/comfyDomainExecutor.ts';
import { formatToolsPromptCatalog } from '../tools/domainTools.ts';
import type { AgentExecutionContext, IAgentRuntimeAdapter } from '../types.ts';
import {
  sanitizeImageAttachments,
  type SanitizedImageAttachmentsResult
} from './pi/attachmentSanitizer.ts';
import {
  applyValidatedParamPatches,
  type ReActParamPatch
} from './pi/paramPatchApplier.ts';
import { compactObservationForPrompt } from './pi/promptBudgeting.ts';
import { MAX_REACT_STEPS, runPiReActLoop } from './pi/reactLoop.ts';
import {
  buildPiBaseContextPayload,
  buildPiProposalActions,
  PI_AGENT_PROFILES,
  PI_REACT_RESPONSE_SCHEMA,
  shouldSkipRuleFastPath
} from './pi/reactSchemaAndContext.ts';

export {
  applyValidatedParamPatches,
  compactObservationForPrompt,
  sanitizeImageAttachments,
  type ReActParamPatch,
  type SanitizedImageAttachmentsResult
};

/**
 * Pi-Style Embedded TypeScript Agent Adapter.
 * Orchestrates:
 *  1) Deterministic hybrid workflow fast-path for high-frequency structured ComfyUI cards.
 *  2) Layered PromptRegistry + Progressive Skill Disclosure + Bounded Multi-Step ReAct loop.
 */
export class PiEmbeddedAgentAdapter implements IAgentRuntimeAdapter {
  readonly runtimeId = 'pi-embedded' as const;
  readonly displayName = 'Pi 嵌入式 TS Agent（默认）';

  async isAvailable(): Promise<boolean> {
    const { providers } = listLlmProvidersPublicInfo();
    return providers.some(p => p.configured);
  }

  async listProfiles(): Promise<BackendAgentProfile[]> {
    return PI_AGENT_PROFILES;
  }

  async *executeTask(ctx: AgentExecutionContext): AsyncIterable<BackendStreamEvent> {
    const { request, signal, trace } = ctx;

    yield {
      event: 'stage',
      stage: 'analyzing_graph',
      message: '服务端 Agent 正在解析意图与工作区上下文...'
    };

    const imagePayload = sanitizeImageAttachments(request.imageAttachments);
    const hasAttachedImages = imagePayload.images.length > 0;

    const rootSpanId = trace?.getRootSpanId();
    const routerSpanId = trace?.startSpan({
      name: 'agent.router',
      label: '意图与任务路由',
      kind: 'router',
      dependsOnSpanIds: rootSpanId ? [rootSpanId] : undefined,
      summary: `意图与任务路由：taskType=${request.taskType}${hasAttachedImages ? ` · 附带 ${imagePayload.images.length} 张视觉排障图` : ''}`,
      input: {
        taskType: request.taskType,
        userIntent: request.userIntent || '',
        hasSnapshot: Boolean(request.snapshot),
        selectedNodeCount: request.selectedNodeIds?.length || 0,
        attachedImageCount: imagePayload.images.length,
        catalogWorkflows: request.workspaceCatalog?.workflows.length || 0
      }
    });

    const preferReActReasoning = shouldSkipRuleFastPath(request, hasAttachedImages);
    const domainSpanId = trace?.startSpan({
      name: 'workflow.comfy_fast_path',
      label: '固定工作流匹配检查',
      kind: 'tool',
      parentSpanId: routerSpanId,
      dependsOnSpanIds: routerSpanId ? [routerSpanId] : undefined,
      summary: hasAttachedImages
        ? `检测到 ${imagePayload.images.length} 张附带图片，直达多模态视觉排障 + ReAct 闭环`
        : preferReActReasoning
        ? '检测到深度推理/跨流分析/精准改参意图，直接转入 Skill + ReAct 闭环'
        : '检查是否命中高频确定性 ComfyUI 固定工作流（导览/控制面/体检/对比/局改）',
      input: {
        taskType: request.taskType,
        workflowId: request.workflowId || null,
        preferReActReasoning,
        attachedImageCount: imagePayload.images.length
      }
    });

    const domainEvents = preferReActReasoning
      ? null
      : await executeServerComfyDomainTask(request);

    if (domainEvents && domainEvents.length > 0) {
      const artifactKinds = domainEvents
        .filter((e): e is Extract<BackendStreamEvent, { event: 'artifact' }> => e.event === 'artifact')
        .map(e => e.artifact.kind);
      const proposalActions = domainEvents
        .filter((e): e is Extract<BackendStreamEvent, { event: 'proposal' }> => e.event === 'proposal')
        .flatMap(e => e.actions.map(a => a.type));

      if (domainSpanId) {
        trace?.finishSpan(domainSpanId, {
          status: 'completed',
          summary: `命中固定工作流：输出 ${domainEvents.length} 个产品事件`,
          output: { matched: true, eventCount: domainEvents.length, artifactKinds, proposalActions }
        });
      }
      if (routerSpanId) {
        trace?.finishSpan(routerSpanId, {
          status: 'completed',
          summary: '路由结论：固定工作流（Workflow Fast-Path）',
          output: { route: 'deterministic_workflow', artifactKinds, proposalActions }
        });
      }

      for (const ev of domainEvents) {
        if (signal?.aborted) return;
        yield ev;
      }
      return;
    }

    if (domainSpanId) {
      trace?.finishSpan(domainSpanId, {
        status: 'skipped',
        summary: preferReActReasoning
          ? '按路由策略跳过规则快路径，直达 Skill + ReAct 深度推理'
          : '未命中固定工作流，进入「Skill 按需披露 + ReAct 多步循环」',
        output: { matched: false, preferReActReasoning }
      });
    }
    if (routerSpanId) {
      trace?.finishSpan(routerSpanId, {
        status: 'completed',
        summary: '路由结论：Skill + 有界 ReAct 工具循环',
        output: { route: 'react_agent_loop' }
      });
    }

    yield {
      event: 'plan',
      steps: [
        { id: 'step_skill', title: '按需匹配领域 Skill 与提示词模板', status: 'running' },
        { id: 'step_react', title: '执行多步推理与动态工具调用', status: 'pending' },
        { id: 'step_proposal', title: '校验并封装结构化提案', status: 'pending' }
      ]
    };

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
          : 'Skill 索引披露（按需调用）',
      kind: 'skill',
      dependsOnSpanIds: routerSpanId ? [routerSpanId] : undefined,
      summary:
        skillSelection.matched.length > 0
          ? `自动预加载 ${skillSelection.matched.length} 个领域 Skill：${skillSelection.matched.map(s => s.id).join(', ')}`
          : '本次未命中强相关关键词，仅暴露轻量 Skill 索引，模型可按需调用 load_skill',
      attributes: {
        preloadedCount: skillSelection.matched.length,
        preloadedIds: skillSelection.matched.map(s => s.id).join(', ') || 'none'
      },
      input: {
        userIntent: request.userIntent || '',
        taskType: request.taskType
      },
      output: {
        matchedSkills: skillSelection.matched.map(s => ({
          id: s.id,
          name: s.name,
          toolNames: s.toolNames
        })),
        catalogIndex: skillSelection.catalogIndexText
      }
    });

    const promptBundle = renderRegisteredPrompt('pi_copilot_core', {
      availableTools: formatToolsPromptCatalog(),
      loadedSkills: skillSelection.renderedSkillsBlock
    });
    const baseContextPayload = buildPiBaseContextPayload(request, imagePayload);
    const adapter = resolveLlmAdapter(request.llmPreference?.providerId);
    const targetModel = request.llmPreference?.model || adapter.defaultModel;
    const sessionId = request.workflowId ? `flowlens_wf_${request.workflowId}` : request.requestId;

    const promptSpanId = trace?.recordInstantSpan({
      name: 'prompt.assemble',
      label: 'Prompt Registry 装配',
      kind: 'prompt',
      dependsOnSpanIds: skillSpanId ? [skillSpanId] : routerSpanId ? [routerSpanId] : undefined,
      summary: `拼装 pi_copilot_core（${promptBundle.isCustomized ? '已自定义策略' : '出厂默认策略'} · ${promptBundle.systemInstruction.length} 字）`,
      attributes: {
        promptId: 'pi_copilot_core',
        isCustomized: promptBundle.isCustomized,
        systemPromptChars: promptBundle.systemInstruction.length,
        maxReactSteps: MAX_REACT_STEPS
      },
      input: {
        systemInstruction: promptBundle.systemInstruction,
        userContext: baseContextPayload,
        responseSchema: PI_REACT_RESPONSE_SCHEMA
      },
      output: {
        targetProvider: adapter.providerId,
        targetModel
      }
    });

    yield {
      event: 'plan_step_update',
      stepId: 'step_skill',
      status: 'completed',
      detail:
        skillSelection.matched.length > 0
          ? skillSelection.matched.map(s => s.name).join(' · ')
          : '轻量索引就绪'
    };
    yield { event: 'plan_step_update', stepId: 'step_react', status: 'running' };
    yield {
      event: 'stage',
      stage: 'planning',
      message: '正在结合 Skill 与原子工具进行自主推理...'
    };

    try {
      const loopResult = yield* runPiReActLoop({
        request,
        adapter,
        targetModel,
        sessionId,
        systemInstruction: promptBundle.systemInstruction,
        baseContextPayload,
        images: imagePayload.images,
        initialCausalSpanId: promptSpanId,
        signal,
        trace
      });

      if (signal?.aborted) return;

      yield {
        event: 'plan_step_update',
        stepId: 'step_react',
        status: 'completed',
        detail: `${loopResult.lastResolvedProvider} / ${loopResult.lastResolvedModel}${
          loopResult.observations.length > 0
            ? ` · ${loopResult.observations.length} 次工具调用`
            : ''
        }`
      };
      yield { event: 'plan_step_update', stepId: 'step_proposal', status: 'running' };
      yield {
        event: 'stage',
        stage: 'validating',
        message: '正在校验输出并构造可撤销提案...'
      };

      const proposalSpanId = trace?.startSpan({
        name: 'proposal.validate',
        label: '校验与封装提案',
        kind: 'proposal',
        dependsOnSpanIds: loopResult.prevCausalSpanId ? [loopResult.prevCausalSpanId] : undefined,
        summary: '校验模型输出并封装结构化可撤销操作提案'
      });

      const parsed = loopResult.finalReply || {
        answer: '已完成分析，但模型未返回有效文本内容，请重试或补充问题细节。'
      };
      const answerText = (parsed.answer || '').trim();
      if (answerText) {
        if (answerText.length <= 180) {
          yield { event: 'delta_text', text: answerText };
        } else {
          const chunks = answerText.match(/[^\n]+\n*|\n+/g) || [answerText];
          let buffer = '';
          for (const piece of chunks) {
            buffer += piece;
            if (buffer.length >= 96) {
              if (signal?.aborted) return;
              yield { event: 'delta_text', text: buffer };
              buffer = '';
            }
          }
          if (buffer) {
            yield { event: 'delta_text', text: buffer };
          }
        }
      }

      for (const artifact of loopResult.collectedArtifacts) {
        yield { event: 'artifact', artifact };
      }

      const actions = buildPiProposalActions(request, parsed);
      if (actions.length > 0) {
        yield {
          event: 'proposal',
          summary: '已生成可预览、支持一键撤回的工程提案',
          actions
        };
      }

      if (proposalSpanId) {
        trace?.finishSpan(proposalSpanId, {
          status: 'completed',
          summary: `产出 ${actions.length} 项提案${
            loopResult.collectedArtifacts.length > 0
              ? ` · ${loopResult.collectedArtifacts.length} 张结构卡片`
              : ''
          }，正文 ${answerText.length} 字`,
          output: {
            answerLength: answerText.length,
            artifactCount: loopResult.collectedArtifacts.length,
            proposalCount: actions.length,
            proposalTypes: actions.map(a => a.type)
          }
        });
      }

      yield { event: 'plan_step_update', stepId: 'step_proposal', status: 'completed' };
      yield { event: 'stage', stage: 'completed' };
      yield { event: 'done', requestId: request.requestId };
    } catch (err: unknown) {
      const code = err instanceof LlmApiError ? err.code : 'AGENT_ERROR';
      const message = err instanceof Error ? err.message : '服务端 Agent 推理执行失败';
      trace?.recordInstantSpan({
        name: 'agent.error',
        label: '推理执行异常',
        kind: 'llm',
        status: 'error',
        summary: `${code}: ${message}`,
        error: message
      });
      yield { event: 'error', code, message };
      yield { event: 'done', requestId: request.requestId };
    }
  }
}
