/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens projection of a runtime's final reply into product stream events.
 *
 * Runtime adapters should not parse Pi-compatible JSON or decide product
 * fallback copy; they only forward the projected events.
 */

import type {
  AgentRichArtifact,
  BackendStreamEvent,
  WorkflowAssistRequest
} from '../../../../../src/lib/backend/protocol.ts';
import type { PiStep } from '@agent-core/core';
import { buildPiProposalActions, type PiReActStepReply } from '../reactSchemaAndContext.ts';

export function parseFlowLensStructuredReply(rawText: string): PiReActStepReply | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(cleaned) as PiReActStepReply;
    if (parsed && typeof parsed === 'object' && typeof parsed.answer === 'string') {
      return parsed.action === 'call_tool' ? null : parsed;
    }
  } catch {
    // Plain-text Markdown reply is completely valid for OpenCode Serve.
  }
  return null;
}

export interface FlowLensPiResultInput {
  request: WorkflowAssistRequest;
  finalStep: PiStep | null;
  artifacts: AgentRichArtifact[];
  observationCount: number;
  providerId: string;
  model: string;
}

export interface FlowLensPiResultProjection {
  /** Events emitted before the proposal trace span closes. */
  head: BackendStreamEvent[];
  proposal?: BackendStreamEvent;
  /** Plan/proposal completion, stage completion and terminal done. */
  tail: BackendStreamEvent[];
  answerText: string;
  proposalCount: number;
  proposalTypes: string[];
}

export function projectFlowLensPiResult(
  input: FlowLensPiResultInput
): FlowLensPiResultProjection {
  const { request, finalStep, artifacts, observationCount, providerId, model } = input;
  const head: BackendStreamEvent[] = [
    {
      event: 'plan_step_update',
      stepId: 'step_react',
      status: 'completed',
      detail: `${providerId} / ${model}${
        observationCount > 0 ? ` · ${observationCount} 次工具调用` : ''
      }`
    },
    { event: 'plan_step_update', stepId: 'step_proposal', status: 'running' },
    {
      event: 'stage',
      stage: 'validating',
      message: '正在校验输出并构造可撤销提案...'
    }
  ];

  const parsed = finalStep || {
    answer: '已完成分析，但模型未返回有效文本内容，请重试或补充问题细节。'
  };
  const answerText = (
    parsed.answer ||
    (parsed.action === 'call_tool'
      ? '当前助手档位已禁用工具调用，请切换到默认“Pi 工作流工程副驾”档位后重试该任务。'
      : '')
  ).trim();

  if (answerText) {
    if (answerText.length <= 180) {
      head.push({ event: 'delta_text', text: answerText });
    } else {
      const chunks = answerText.match(/[^\n]+\n*|\n+/g) || [answerText];
      let buffer = '';
      for (const piece of chunks) {
        buffer += piece;
        if (buffer.length >= 96) {
          head.push({ event: 'delta_text', text: buffer });
          buffer = '';
        }
      }
      if (buffer) head.push({ event: 'delta_text', text: buffer });
    }
  }

  for (const artifact of artifacts) {
    head.push({ event: 'artifact', artifact });
  }

  const actions = buildPiProposalActions(request, parsed as PiReActStepReply);
  const proposal: BackendStreamEvent | undefined =
    actions.length > 0
      ? {
          event: 'proposal',
          summary: '已生成可预览、支持一键撤回的工程提案',
          actions
        }
      : undefined;

  const tail: BackendStreamEvent[] = [
    { event: 'plan_step_update', stepId: 'step_proposal', status: 'completed' },
    { event: 'stage', stage: 'completed' },
    { event: 'done', requestId: request.requestId }
  ];

  return {
    head,
    ...(proposal ? { proposal } : {}),
    tail,
    answerText,
    proposalCount: actions.length,
    proposalTypes: actions.map(action => action.type)
  };
}

export interface FlowLensOpenCodeReplyInput {
  request: WorkflowAssistRequest;
  text: string;
  streamed: boolean;
}

/**
 * Emit the product events for an OpenCode reply.
 *
 * - Structured Pi-compatible JSON: emit the answer once and build proposals.
 * - `call_tool` JSON: explain that OpenCode has no write loop yet.
 * - Plain Markdown: stream it only when it was not already streamed.
 */
export function projectFlowLensOpenCodeReply(
  input: FlowLensOpenCodeReplyInput
): BackendStreamEvent[] {
  const { request, text, streamed } = input;
  const events: BackendStreamEvent[] = [];
  const structured = parseFlowLensStructuredReply(text);

  if (structured) {
    if (structured.answer && !streamed) {
      events.push({ event: 'delta_text', text: structured.answer });
    }
    const actions = buildPiProposalActions(request, {
      ...structured,
      paramPatches: undefined
    });
    if (actions.length > 0) {
      events.push({
        event: 'proposal',
        summary: 'OpenCode 已生成可预览、支持撤回的工程提案',
        actions
      });
    }
  } else if (/"action"\s*:\s*"call_tool"/i.test(text)) {
    if (!streamed) {
      events.push({
        event: 'delta_text',
        text:
          '当前 OpenCode 运行时尚未接入 FlowLens 写入循环。该请求需要写操作时，请切换到 Pi 嵌入式运行时，或改用“体检/对比/导览/装机清单”等内置指令。'
      });
    }
  } else if (text && !streamed) {
    events.push({ event: 'delta_text', text });
  }

  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
