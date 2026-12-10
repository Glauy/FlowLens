/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentRichArtifact,
  BackendStreamEvent,
  WorkflowAssistRequest
} from '../../../../src/lib/backend/protocol.ts';
import type { LlmClientAdapter, LlmImageInput } from '../../../llm/types.ts';
import type { AgentTraceRecorder } from '../../observability/traceStore.ts';
import { findRegisteredTool } from '../../tools/domainTools.ts';
import {
  buildBudgetedObservations,
  compactObservationForPrompt,
  type ToolObservation
} from './promptBudgeting.ts';
import {
  PI_REACT_RESPONSE_SCHEMA,
  type PiReActStepReply
} from './reactSchemaAndContext.ts';

export const MAX_REACT_STEPS = 4;

export interface ReActLoopResult {
  finalReply: PiReActStepReply | null;
  observations: ToolObservation[];
  collectedArtifacts: AgentRichArtifact[];
  lastResolvedProvider: string;
  lastResolvedModel: string;
  prevCausalSpanId?: string;
}

export async function* runPiReActLoop(params: {
  request: WorkflowAssistRequest;
  adapter: LlmClientAdapter;
  targetModel: string;
  sessionId: string;
  systemInstruction: string;
  baseContextPayload: Record<string, unknown>;
  images: LlmImageInput[];
  initialCausalSpanId?: string;
  signal?: AbortSignal;
  trace?: AgentTraceRecorder;
}): AsyncGenerator<BackendStreamEvent, ReActLoopResult, void> {
  const {
    request,
    adapter,
    targetModel,
    sessionId,
    systemInstruction,
    baseContextPayload,
    images,
    signal,
    trace
  } = params;

  const hasAttachedImages = images.length > 0;
  const observations: ToolObservation[] = [];
  const collectedArtifacts: AgentRichArtifact[] = [];
  const calledSignatures = new Set<string>();
  let prevCausalSpanId = params.initialCausalSpanId;
  let finalReply: PiReActStepReply | null = null;
  let lastResolvedProvider: string = adapter.providerId;
  let lastResolvedModel = targetModel;

  for (let step = 1; step <= MAX_REACT_STEPS; step++) {
    if (signal?.aborted) {
      return {
        finalReply,
        observations,
        collectedArtifacts,
        lastResolvedProvider,
        lastResolvedModel,
        prevCausalSpanId
      };
    }

    const isLastStep = step === MAX_REACT_STEPS;
    const sendImagesThisStep = hasAttachedImages && step === 1;
    const stepUserPayload = {
      ...baseContextPayload,
      reactStep: step,
      maxSteps: MAX_REACT_STEPS,
      ...(hasAttachedImages && step > 1
        ? {
            visionContextNote:
              '附带图片已在第 1 步视觉感知完成，本步不再重复上传原图；请结合前序视觉观察与工具结果继续推理。'
          }
        : {}),
      ...(isLastStep
        ? {
            instructionNote:
              '这是最后一步，请勿再调用工具，务必基于已有 observations 直接输出 action="final_answer" 及完整 answer。'
          }
        : {}),
      observations: buildBudgetedObservations(observations)
    };
    const stepPromptText = JSON.stringify(stepUserPayload, null, 2);

    const llmSpanId = trace?.startSpan({
      name: `llm.${adapter.providerId}`,
      label:
        step === 1 ? `大模型决策 (${targetModel})` : `Step ${step} 综合推理 (${targetModel})`,
      kind: 'llm',
      dependsOnSpanIds: prevCausalSpanId ? [prevCausalSpanId] : undefined,
      summary: `第 ${step}/${MAX_REACT_STEPS} 步推理 · 已收集 ${observations.length} 项工具观察${
        sendImagesThisStep ? ` · 附带 ${images.length} 张视觉图像` : ''
      }`,
      attributes: {
        step,
        providerId: adapter.providerId,
        model: targetModel,
        observationsCount: observations.length,
        imagesSent: sendImagesThisStep ? images.length : 0
      },
      input: {
        step,
        providerId: adapter.providerId,
        model: targetModel,
        sessionId,
        observationsCount: observations.length,
        imagesSent: sendImagesThisStep ? images.length : 0,
        userPromptChars: stepPromptText.length
      }
    });

    let llmRes;
    try {
      llmRes = await adapter.generateJson<PiReActStepReply>({
        systemInstruction,
        userPrompt: stepPromptText,
        ...(sendImagesThisStep ? { images } : {}),
        model: request.llmPreference?.model,
        sessionId,
        responseSchema: PI_REACT_RESPONSE_SCHEMA,
        signal
      });
    } catch (llmErr: unknown) {
      if (llmSpanId) {
        const msg = llmErr instanceof Error ? llmErr.message : '模型调用异常';
        trace?.finishSpan(llmSpanId, {
          status: 'error',
          summary: signal?.aborted ? '客户端中止推理' : msg.slice(0, 120),
          error: msg
        });
      }
      throw llmErr;
    }

    lastResolvedProvider = llmRes.providerId;
    lastResolvedModel = llmRes.model;
    trace?.setModelInfo(llmRes.providerId, llmRes.model);

    const data = llmRes.data || {};
    const wantsToolCall =
      !isLastStep &&
      data.action === 'call_tool' &&
      typeof data.toolName === 'string' &&
      data.toolName.trim().length > 0;

    if (llmSpanId) {
      const tokenBadge =
        llmRes.usage?.totalTokens && llmRes.usage.totalTokens > 0
          ? ` · ${llmRes.usage.totalTokens} tokens`
          : '';
      trace?.finishSpan(llmSpanId, {
        status: 'completed',
        summary: `${
          wantsToolCall
            ? `决策调用工具 ${data.toolName}（${(data.thought || '补充精确上下文').slice(0, 48)}）`
            : `生成最终答复（${(data.answer || '').length} 字）`
        }${tokenBadge}`,
        usage: llmRes.usage,
        attributes: {
          resolvedProvider: llmRes.providerId,
          resolvedModel: llmRes.model,
          action: wantsToolCall ? 'call_tool' : 'final_answer',
          requestedTool: wantsToolCall ? data.toolName || null : null,
          ...(llmRes.usage?.promptTokens !== undefined
            ? { promptTokens: llmRes.usage.promptTokens }
            : {}),
          ...(llmRes.usage?.completionTokens !== undefined
            ? { completionTokens: llmRes.usage.completionTokens }
            : {}),
          ...(llmRes.usage?.totalTokens !== undefined
            ? { totalTokens: llmRes.usage.totalTokens }
            : {})
        },
        output: {
          rawText: llmRes.rawText,
          parsedJson: data
        }
      });
      prevCausalSpanId = llmSpanId;
    }

    if (!wantsToolCall) {
      finalReply = data;
      break;
    }

    const toolName = data.toolName!.trim();
    const toolInput =
      data.toolInput && typeof data.toolInput === 'object' ? data.toolInput : {};
    const signature = `${toolName}:${JSON.stringify(toolInput)}`;

    if (calledSignatures.has(signature)) {
      observations.push({
        step,
        toolName,
        toolInput,
        result: {
          note: '该工具及相同参数已调用过，请勿重复调用，直接根据前序结果输出 final_answer。'
        }
      });
      continue;
    }
    calledSignatures.add(signature);

    const toolDef = findRegisteredTool(toolName);
    const isDynamicSkillLoad = toolName === 'load_skill';
    const toolSpanId = trace?.startSpan({
      name: isDynamicSkillLoad ? 'skill.load_dynamic' : `tool.${toolName}`,
      label: toolDef ? toolDef.label : `未知工具 (${toolName})`,
      kind: isDynamicSkillLoad ? 'skill' : 'tool',
      dependsOnSpanIds: prevCausalSpanId ? [prevCausalSpanId] : undefined,
      summary: data.thought || `执行原子工具 ${toolName}`,
      input: toolInput
    });

    let toolResult: unknown;
    if (!toolDef) {
      toolResult = {
        error: `未找到名为 "${toolName}" 的工具，请仅从已注册工具目录中选择或直接回答。`
      };
      if (toolSpanId) {
        trace?.finishSpan(toolSpanId, {
          status: 'error',
          summary: `工具不存在: ${toolName}`,
          output: toolResult,
          error: `UNKNOWN_TOOL: ${toolName}`
        });
        prevCausalSpanId = toolSpanId;
      }
    } else {
      toolResult = await toolDef.execute(toolInput, { request });
      if (
        toolDef.name === 'compare_workflows' &&
        toolResult &&
        typeof toolResult === 'object' &&
        (toolResult as { mode?: string; diff?: AgentRichArtifact }).mode === 'deep_graph_diff' &&
        (toolResult as { diff?: AgentRichArtifact }).diff
      ) {
        collectedArtifacts.push((toolResult as { diff: AgentRichArtifact }).diff);
      }
      if (toolSpanId) {
        trace?.finishSpan(toolSpanId, {
          status: 'completed',
          summary: `${toolDef.label} 执行完成`,
          output: toolResult
        });
        prevCausalSpanId = toolSpanId;
      }

      yield {
        event: 'tool_call',
        toolName: toolDef.name,
        detail: data.thought
          ? `${toolDef.label} · ${data.thought}`
          : `${toolDef.label} 执行完成`
      };
    }

    observations.push({
      step,
      toolName,
      toolInput,
      result: compactObservationForPrompt(toolResult)
    });
  }

  return {
    finalReply,
    observations,
    collectedArtifacts,
    lastResolvedProvider,
    lastResolvedModel,
    prevCausalSpanId
  };
}
