/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host instrumentation for the LLM-backed semantic grouping endpoint
 * (`semantic_group_llm`): one durable AgentTask + Trace run with stage hooks.
 */

import { LlmApiError } from '../../../../llm/types.ts';
import {
  FLOWLENS_AGENT_PRODUCT,
  getWorkflowCatalogEntry
} from '../../../packs/flowlens/registry/workflowRegistry.ts';
import type { WorkflowTraceHooks } from '../../../packs/flowlens/workflowTrace.ts';
import { createFlowLensTaskStageTracker, flowLensTaskStore } from './taskStore.ts';
import type { FlowLensTaskStore } from './taskStore.ts';
import { TRACE_SPANS } from './traceNames.ts';
import { AgentTraceRecorder } from './traceStore.ts';
import type { IAgentTraceSink } from './traceStore.ts';
import { createWorkflowTraceHooks } from '../workflowTrace.ts';

export interface SemanticGroupLlmRunOptions {
  userWorkflowId?: string;
  workflowName?: string;
  modelInfo?: string;
  nodeCount: number;
  linkCount: number;
  providerId?: string;
  model?: string;
  taskStore?: FlowLensTaskStore;
  traceSink?: IAgentTraceSink;
  traceId?: string;
}

export interface SemanticGroupLlmRunResult {
  groupCount: number;
  providerId: string;
  model: string;
  durationMs: number;
  workflowSummary: string;
}

export interface SemanticGroupLlmRunHandle {
  traceId: string;
  hooks: WorkflowTraceHooks;
  completeSuccess(result: SemanticGroupLlmRunResult): void;
  completeError(error: unknown, aborted?: boolean): void;
}

const DEFAULT_STAGES = [
  { id: 'compact', title: '压缩节点上下文' },
  { id: 'organize', title: 'LLM 语义分组' },
  { id: 'repair', title: '确定性修复与排他校验' },
  { id: 'proposal', title: '生成分组提案' }
];

export function startSemanticGroupLlmRun(
  options: SemanticGroupLlmRunOptions
): SemanticGroupLlmRunHandle {
  const catalog = getWorkflowCatalogEntry('semantic_group_llm');
  const workflowName = catalog?.title ?? 'AI 语义功能分组';
  const workflowVersion = catalog?.version ?? '1.0.0';
  const stages = catalog?.stages.length ? catalog.stages : DEFAULT_STAGES;
  const skillIds = catalog?.skills ?? [];
  const promptIds = catalog?.prompts ?? [];
  const traceId =
    options.traceId ??
    `sem_req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const taskStore = options.taskStore ?? flowLensTaskStore;
  const intentLabel = options.workflowName || options.userWorkflowId || '当前工作流';
  const userIntent = `AI 语义功能分组：${intentLabel}`;

  const trace = new AgentTraceRecorder({
    traceId,
    runtimeId: 'server-llm',
    profileId: 'workflow-semantic-organizer',
    taskType: 'semantic_group_llm',
    workflowId: options.userWorkflowId,
    workflowName: options.workflowName,
    agentWorkflowId: 'semantic_group_llm',
    agentWorkflowName: workflowName,
    agentWorkflowVersion: workflowVersion,
    skillIds,
    promptIds,
    userIntent,
    providerId: options.providerId,
    model: options.model,
    ...(options.traceSink ? { sink: options.traceSink } : {})
  });

  taskStore.createTask({
    id: traceId,
    productId: FLOWLENS_AGENT_PRODUCT.id,
    workflowId: 'semantic_group_llm',
    workflowName,
    workflowVersion,
    taskType: 'semantic_group_llm',
    profileId: 'workflow-semantic-organizer',
    runtimeId: 'server-llm',
    traceId,
    skillIds,
    promptIds,
    stages: stages.map(stage => ({ id: stage.id, title: stage.title })),
    inputSummary: {
      ...(options.userWorkflowId ? { workflowId: options.userWorkflowId } : {}),
      userIntent: userIntent.slice(0, 300)
    },
    versions: {
      product: FLOWLENS_AGENT_PRODUCT.version,
      workflow: workflowVersion
    }
  });

  const workflowSpanId = trace.startSpan({
    name: TRACE_SPANS.semanticGroupLlm,
    label: `Agent 工作流：${workflowName}`,
    kind: 'workflow',
    summary: `压缩 ${options.nodeCount} 节点 / ${options.linkCount} 连线并调用 LLM 语义分组`,
    input: {
      agentWorkflowId: 'semantic_group_llm',
      workflowId: options.userWorkflowId ?? null,
      workflowName: options.workflowName ?? null,
      modelInfo: options.modelInfo ?? null,
      nodeCount: options.nodeCount,
      linkCount: options.linkCount,
      providerId: options.providerId ?? null,
      model: options.model ?? null
    },
    attributes: {
      agentWorkflowId: 'semantic_group_llm',
      agentWorkflowVersion: workflowVersion,
      promptId: promptIds[0] ?? ''
    }
  });

  const tracker = createFlowLensTaskStageTracker(taskStore, traceId);
  const hooks = createWorkflowTraceHooks(trace, workflowSpanId, tracker);
  let finished = false;

  const completeSuccess = (result: SemanticGroupLlmRunResult): void => {
    if (finished) return;
    finished = true;
    trace.setModelInfo(result.providerId, result.model);
    trace.finishSpan(workflowSpanId, {
      status: 'completed',
      summary: `生成 ${result.groupCount} 个语义功能分组（${result.providerId}/${result.model}）`,
      output: {
        groupCount: result.groupCount,
        providerId: result.providerId,
        model: result.model,
        durationMs: result.durationMs,
        workflowSummary: result.workflowSummary
      }
    });
    trace.completeTrace('completed');
    taskStore.updateTask(traceId, task => {
      if (result.groupCount > 0 && !task.proposals.some(item => item.type === 'ASSIGN_GROUPS')) {
        task.proposals.push({ type: 'ASSIGN_GROUPS', count: 1 });
      }
      task.status = 'completed';
    });
  };

  const completeError = (error: unknown, aborted = false): void => {
    if (finished) return;
    finished = true;
    const rawMessage = error instanceof Error ? error.message : String(error);
    const message = aborted ? '客户端已取消 AI 语义分组请求' : rawMessage;
    trace.finishSpan(workflowSpanId, {
      status: 'error',
      error: message
    });
    trace.completeTrace('error', message);
    const code = aborted
      ? 'ABORTED'
      : error instanceof LlmApiError
        ? error.code
        : 'LLM_ORGANIZE_FAILED';
    taskStore.updateTask(traceId, task => {
      task.status = aborted ? 'cancelled' : 'failed';
      task.error = { code, message: message.slice(0, 500) };
    });
  };

  return { traceId, hooks, completeSuccess, completeError };
}
