/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Runs declarative FlowLens workflow definitions on the generic Governance
 * Workflow Engine and maps stage boundaries to product trace hooks.
 */

import {
  InMemoryStageHandlerRegistry,
  WorkflowEngine,
  type AgentTask,
  type AgentWorkflowDefinition,
  type WorkflowRunResult,
  type WorkflowStageContext,
  type WorkflowStageHandler,
  type WorkflowStageResult
} from '../../../../../packages/agent-governance/src/index.ts';
import type {
  WorkflowEngineRunSummary,
  WorkflowTraceHooks
} from '../workflowTrace.ts';

export interface FlowLensStageTraceAdapter {
  input?: (context: WorkflowStageContext) => unknown;
  finish?: (
    context: WorkflowStageContext,
    result: WorkflowStageResult
  ) => {
    summary?: string;
    output?: unknown;
  };
}

export interface RunFlowLensWorkflowOptions {
  workflow: AgentWorkflowDefinition;
  handlers: Record<string, WorkflowStageHandler>;
  trace?: WorkflowTraceHooks;
  stageTrace?: Record<string, FlowLensStageTraceAdapter>;
  taskId?: string;
  productId?: string;
  input?: Record<string, unknown>;
  versions?: Record<string, string>;
}

function handlerKeyForStage(
  stage: AgentWorkflowDefinition['stages'][number]
): string {
  return stage.kind === 'tool' ? stage.tool ?? stage.id : stage.handler ?? stage.id;
}

function toEngineRunSummary(task: AgentTask): WorkflowEngineRunSummary {
  return {
    taskId: task.id,
    workflowId: task.workflowId,
    workflowVersion: task.workflowVersion ?? '',
    status: task.status,
    stages: (task.stages ?? []).map(stage => ({
      stageId: stage.stageId,
      status: stage.status,
      ...(stage.attempts !== undefined ? { attempts: stage.attempts } : {})
    })),
    checks: (task.checks ?? []).map(check => ({
      id: check.id,
      status: check.status,
      ...(check.detail !== undefined ? { detail: check.detail } : {})
    })),
    versions: { ...(task.versions ?? {}) }
  };
}

export async function runFlowLensWorkflow(
  options: RunFlowLensWorkflowOptions
): Promise<WorkflowRunResult> {
  const registry = new InMemoryStageHandlerRegistry();

  for (const stage of options.workflow.stages) {
    const key = handlerKeyForStage(stage);
    if (registry.has(key)) continue;
    const handler = options.handlers[key];
    if (!handler) continue;

    registry.register(key, async context => {
      const traceConfig = options.stageTrace?.[context.stage.id];
      const spanId = options.trace?.startStage({
        stageId: context.stage.id,
        title: context.stage.title ?? context.stage.id,
        ...(traceConfig?.input ? { input: traceConfig.input(context) } : {})
      });

      try {
        const result = await handler(context);
        const finish = traceConfig?.finish?.(context, result);
        options.trace?.finishStage(spanId, {
          status: 'completed',
          ...(finish?.summary ? { summary: finish.summary } : {}),
          ...(finish?.output !== undefined ? { output: finish.output } : {})
        });
        return result;
      } catch (error) {
        options.trace?.finishStage(spanId, {
          status: 'error',
          error: error instanceof Error ? error.message : String(error)
        });
        throw error;
      }
    });
  }

  const engine = new WorkflowEngine({ handlers: registry });
  const result = await engine.run(options.workflow, {
    ...(options.taskId ? { taskId: options.taskId } : {}),
    productId: options.productId ?? 'flowlens',
    ...(options.input ? { input: options.input } : {}),
    ...(options.versions ? { versions: options.versions } : {})
  });
  options.trace?.reportEngineRun?.(toEngineRunSummary(result.task));
  return result;
}
