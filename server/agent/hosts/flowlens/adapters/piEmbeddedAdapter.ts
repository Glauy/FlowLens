/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentRichArtifact,
  BackendAgentProfile,
  BackendStreamEvent
} from '../../../../../src/lib/backend/protocol.ts';
import {
  listLlmProvidersPublicInfo,
  resolveLlmAdapter
} from '../../../../llm/providerRegistry.ts';
import { LlmApiError, type LlmClientAdapter, type LlmImageInput } from '../../../../llm/types.ts';
import { formatToolsPromptCatalog } from '../../../packs/flowlens/tools/domainTools.ts';
import {
  buildFlowLensPiContext,
  createFlowLensToolExecution,
  extractFlowLensToolArtifact,
  renderFlowLensPrompt,
  runFlowLensFastPath
} from '../../../packs/flowlens/flowLensPack.ts';
import {
  createFlowLensPiEventProjector,
  toBackendStreamEvent
} from '../../../packs/flowlens/events/eventProjection.ts';
import { projectFlowLensPiResult } from '../../../packs/flowlens/events/replyProjection.ts';
import { TRACE_SPANS, llmSpanName, toolSpanName } from '../observability/traceNames.ts';
import { toTraceTokenUsage } from '../observability/traceUsage.ts';
import { createWorkflowTraceHooks } from '../workflowTrace.ts';
import { resolveWorkflowCatalogEntry } from '../../../packs/flowlens/registry/workflowRegistry.ts';
import type { FlowLensAgentExecutionContext, FlowLensRuntimeAdapter } from '../types.ts';
import { createFlowLensPackServices } from '../flowLensServices.ts';
import {
  PI_DEFAULT_MAX_STEPS,
  PiRuntime,
  buildBudgetedObservations,
  compactObservationForPrompt,
  type ModelJsonClient,
  type ModelJsonRequest,
  type PiRunResult,
  type PiRuntimeObserver,
  type PiRuntimeProfile,
  type PiStep,
  type PiToolObservation
} from '@agent-core/core';
import {
  sanitizeImageAttachments,
  type SanitizedImageAttachmentsResult
} from '../../../packs/flowlens/attachmentSanitizer.ts';
import {
  applyValidatedParamPatches,
  type ReActParamPatch
} from '../../../packs/flowlens/paramPatchApplier.ts';
const MAX_REACT_STEPS = PI_DEFAULT_MAX_STEPS;
import {
  PI_AGENT_PROFILES,
  PI_REACT_RESPONSE_SCHEMA,
  shouldSkipRuleFastPath
} from '../../../packs/flowlens/reactSchemaAndContext.ts';

/**
 * Pi-Style Embedded TypeScript Agent Adapter.
 * Orchestrates:
 *  1) Deterministic hybrid workflow fast-path for high-frequency structured ComfyUI cards.
 *  2) Layered PromptRegistry + Progressive Skill Disclosure + Bounded Multi-Step ReAct loop.
 */
export class PiEmbeddedAgentAdapter implements FlowLensRuntimeAdapter {
  readonly runtimeId = 'pi-embedded' as const;
  readonly displayName = 'Pi 嵌入式 TS Agent（默认）';

  constructor(
    private readonly resolveLlm: (providerId?: string) => LlmClientAdapter = resolveLlmAdapter
  ) {}

  async isAvailable(): Promise<boolean> {
    const { providers } = listLlmProvidersPublicInfo();
    return providers.some(p => p.configured);
  }

  async listProfiles(): Promise<BackendAgentProfile[]> {
    return PI_AGENT_PROFILES;
  }

  async *executeTask(ctx: FlowLensAgentExecutionContext): AsyncIterable<BackendStreamEvent> {
    const { request, signal, trace } = ctx;
    const services = createFlowLensPackServices();
    const eventProjector = createFlowLensPiEventProjector();
    const toolExecution = createFlowLensToolExecution();

    yield {
      event: 'stage',
      stage: 'analyzing_graph',
      message: '服务端 Agent 正在解析意图与工作区上下文...'
    };

    const imagePayload = sanitizeImageAttachments(request.imageAttachments);
    const hasAttachedImages = imagePayload.images.length > 0;

    const rootSpanId = trace?.getRootSpanId();
    const routerSpanId = trace?.startSpan({
      name: TRACE_SPANS.agentRouter,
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
    const agentWorkflow = resolveWorkflowCatalogEntry(request);
    const domainSpanId = trace?.startSpan({
      name: TRACE_SPANS.workflowFastPath,
      label: `Agent 工作流：${agentWorkflow?.title ?? request.taskType}`,
      kind: 'workflow',
      parentSpanId: routerSpanId,
      dependsOnSpanIds: routerSpanId ? [routerSpanId] : undefined,
      summary: hasAttachedImages
        ? `检测到 ${imagePayload.images.length} 张附带图片，直达多模态视觉排障 + ReAct 闭环`
        : preferReActReasoning
        ? '检测到深度推理/跨流分析/精准改参意图，直接转入 Skill + ReAct 闭环'
        : '检查是否命中高频确定性 ComfyUI 固定工作流（导览/控制面/体检/对比/局改）',
      input: {
        taskType: request.taskType,
        agentWorkflowId: agentWorkflow?.id ?? null,
        agentWorkflowVersion: agentWorkflow?.version ?? null,
        workflowId: request.workflowId || null,
        preferReActReasoning,
        attachedImageCount: imagePayload.images.length
      }
    });

    const domainEvents = preferReActReasoning
      ? null
      : await runFlowLensFastPath(
          request,
          services,
          createWorkflowTraceHooks(trace, domainSpanId, ctx.taskTracker)
        );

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

    const { skillSelection, promptBundle } = renderFlowLensPrompt(
      request,
      hasAttachedImages,
      formatToolsPromptCatalog()
    );

    const skillSpanId = trace?.recordInstantSpan({
      name: TRACE_SPANS.skillSelect,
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

    const baseContextPayload = buildFlowLensPiContext(request, imagePayload);
    const adapter = this.resolveLlm(request.llmPreference?.providerId);
    const targetModel = request.llmPreference?.model || adapter.defaultModel;
    const sessionId = request.workflowId ? `flowlens_wf_${request.workflowId}` : request.requestId;

    const promptSpanId = trace?.recordInstantSpan({
      name: TRACE_SPANS.promptAssemble,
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
      // `fast-structured-agent` is a real profile: one model call, no tool loop.
      // The generic PiRuntime owns the ReAct loop; this adapter only supplies
      // FlowLens context, tools, artifacts and proposal mapping.
      const isFastProfile = request.profileId === 'fast-structured-agent';
      const maxSteps = isFastProfile ? 1 : MAX_REACT_STEPS;
      const allowToolCalls = !isFastProfile;
      const collectedArtifacts: AgentRichArtifact[] = [];
      const toolSpanIds = new Map<string, string>();
      let lastCausalSpanId: string | undefined = promptSpanId;
      let resolvedProvider: string = adapter.providerId;
      let resolvedModel: string = targetModel;

      const modelClient: ModelJsonClient = {
        async generateJson<T>(request: ModelJsonRequest) {
          const result = await adapter.generateJson<T>({
            systemInstruction: request.systemInstruction,
            userPrompt: request.userPrompt,
            ...(request.images
              ? {
                  images: request.images.map(image => ({
                    mimeType: image.mimeType as LlmImageInput['mimeType'],
                    base64Data: image.dataBase64,
                    name: image.name
                  }))
                }
              : {}),
            ...(request.model ? { model: request.model } : {}),
            ...(request.sessionId ? { sessionId: request.sessionId } : {}),
            ...(request.responseSchema ? { responseSchema: request.responseSchema } : {}),
            ...(request.signal ? { signal: request.signal } : {})
          });
          return {
            data: result.data,
            providerId: result.providerId,
            model: result.model,
            rawText: result.rawText,
            ...(result.usage
              ? {
                  usage: {
                    promptTokens: result.usage.promptTokens,
                    completionTokens: result.usage.completionTokens,
                    totalTokens: result.usage.totalTokens
                  }
                }
              : {})
          };
        }
      };

      const profile: PiRuntimeProfile = {
        responseSchema: PI_REACT_RESPONSE_SCHEMA,
        maxSteps,
        allowToolCalls,
        buildStepContext: ({
          step,
          maxSteps: stepMax,
          baseContext,
          observations: stepObservations,
          hasImages,
          allowToolCalls: stepAllowTools,
          isLastStep
        }) => ({
          ...baseContext,
          reactStep: step,
          maxSteps: stepMax,
          ...(hasImages && step > 1
            ? {
                visionContextNote:
                  '附带图片已在第 1 步视觉感知完成，本步不再重复上传原图；请结合前序视觉观察与工具结果继续推理。'
              }
            : {}),
          ...(!stepAllowTools
            ? {
                toolPolicyNote:
                  '本档位已禁用工具调用，必须直接输出 action="final_answer" 及完整 answer，不得输出 call_tool。'
              }
            : {}),
          ...(isLastStep
            ? {
                instructionNote:
                  '这是最后一步，请勿再调用工具，务必基于已有 observations 直接输出 action="final_answer" 及完整 answer。'
              }
            : {}),
          observations: buildBudgetedObservations(stepObservations)
        }),
        executeTool: async ({ toolName, toolInput }) => {
          if (!toolExecution.registry.has(toolName)) {
            return {
              ok: false,
              result: {
                error: `未找到名为 "${toolName}" 的工具，请仅从已注册工具目录中选择或直接回答。`
              }
            };
          }

          const execution = await toolExecution.executor.execute(toolName, toolInput, {
            metadata: { request, services }
          });
          if (!execution.ok) {
            return {
              ok: false,
              result: {
                error: execution.error || `工具 "${toolName}" 执行失败。`
              }
            };
          }

          const diff = extractFlowLensToolArtifact(toolName, execution.result);
          if (diff) collectedArtifacts.push(diff);

          return {
            ok: true,
            result: compactObservationForPrompt(execution.result)
          };
        }
      };

      const observer: PiRuntimeObserver = {
        onModelStep: info => {
          trace?.setModelInfo(info.providerId, info.model);
          const spanId = trace?.recordInstantSpan({
            name: llmSpanName(info.providerId),
            label:
              info.step === 1
                ? `大模型决策 (${info.model})`
                : `Step ${info.step} 综合推理 (${info.model})`,
            kind: 'llm',
            dependsOnSpanIds: lastCausalSpanId ? [lastCausalSpanId] : undefined,
            summary:
              info.wantsToolCall
                ? `决策调用工具 ${info.data.toolName || 'unknown'} · ${info.durationMs}ms`
                : `生成最终答复（${(info.data.answer || '').length} 字）· ${info.durationMs}ms`,
            usage: toTraceTokenUsage(info.usage),
            attributes: {
              step: info.step,
              providerId: info.providerId,
              model: info.model
            },
            output: {
              rawText: info.rawText,
              parsedJson: info.data
            }
          });
          if (spanId) lastCausalSpanId = spanId;
        },
        onToolCall: info => {
          const key = `${info.step}:${info.toolName}`;
          const spanId = trace?.startSpan({
            name: toolSpanName(info.toolName),
            label: info.toolName,
            kind: 'tool',
            dependsOnSpanIds: lastCausalSpanId ? [lastCausalSpanId] : undefined,
            summary: `执行原子工具 ${info.toolName}`,
            input: info.toolInput
          });
          if (spanId) {
            toolSpanIds.set(key, spanId);
            lastCausalSpanId = spanId;
          }
        },
        onToolResult: info => {
          const key = `${info.step}:${info.toolName}`;
          const spanId = toolSpanIds.get(key);
          if (!spanId) return;
          trace?.finishSpan(spanId, {
            status: info.ok ? 'completed' : 'error',
            summary: `${info.toolName} ${info.ok ? '执行完成' : '执行失败'}`,
            output: info.result,
            ...(info.ok ? {} : { error: info.toolName })
          });
          lastCausalSpanId = spanId;
        }
      };

      const piRuntime = new PiRuntime({
        model: modelClient,
        profile,
        observer,
        defaultModel: targetModel,
        maxSteps,
        allowToolCalls
      });
      const piSession = await piRuntime.createSession({
        key: sessionId,
        model: { providerId: adapter.providerId, modelId: targetModel }
      });

      let finalStep: PiStep | null = null;
      let observations: PiToolObservation[] = [];

      for await (const event of piSession.run(
        {
          text: JSON.stringify(baseContextPayload),
          systemInstruction: promptBundle.systemInstruction,
          ...(imagePayload.images.length > 0
            ? {
                images: imagePayload.images.map(image => ({
                  mimeType: image.mimeType,
                  dataBase64: image.base64Data,
                  name: image.name
                }))
              }
            : {}),
          metadata: {
            context: baseContextPayload,
            model: targetModel,
            sessionId,
            maxSteps,
            allowToolCalls
          }
        },
        signal
      )) {
        if (signal?.aborted) return;
        for (const projected of eventProjector.project(event)) {
          yield toBackendStreamEvent(projected);
        }
        switch (event.type) {
          case 'completed': {
            const result = event.output as PiRunResult;
            finalStep = result.finalStep;
            observations = result.observations;
            resolvedProvider = result.providerId || resolvedProvider;
            resolvedModel = result.model || resolvedModel;
            break;
          }
          case 'failed':
            throw new Error('Pi 运行时执行失败');
          default:
            break;
        }
      }

      if (signal?.aborted) return;

      const projection = projectFlowLensPiResult({
        request,
        finalStep,
        artifacts: collectedArtifacts,
        observationCount: observations.length,
        providerId: resolvedProvider,
        model: resolvedModel
      });

      const proposalSpanId = trace?.startSpan({
        name: TRACE_SPANS.proposalValidate,
        label: '校验与封装提案',
        kind: 'proposal',
        dependsOnSpanIds: lastCausalSpanId ? [lastCausalSpanId] : undefined,
        summary: '校验模型输出并封装结构化可撤销操作提案'
      });

      for (const event of projection.head) {
        if (signal?.aborted) return;
        yield event;
      }

      if (projection.proposal) {
        yield projection.proposal;
      }

      if (proposalSpanId) {
        trace?.finishSpan(proposalSpanId, {
          status: 'completed',
          summary: `产出 ${projection.proposalCount} 项提案${
            collectedArtifacts.length > 0
              ? ` · ${collectedArtifacts.length} 张结构卡片`
              : ''
          }，正文 ${projection.answerText.length} 字`,
          output: {
            answerLength: projection.answerText.length,
            artifactCount: collectedArtifacts.length,
            proposalCount: projection.proposalCount,
            proposalTypes: projection.proposalTypes
          }
        });
      }

      for (const event of projection.tail) {
        if (signal?.aborted) return;
        yield event;
      }
    } catch (err: unknown) {
      const code = err instanceof LlmApiError ? err.code : 'AGENT_ERROR';
      const message = err instanceof Error ? err.message : '服务端 Agent 推理执行失败';
      trace?.recordInstantSpan({
        name: TRACE_SPANS.agentError,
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
