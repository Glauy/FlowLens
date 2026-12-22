/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentTraceRecorder } from './observability/traceStore.ts';
import type { FlowLensTaskStageTracker } from './observability/taskStore.ts';
import type {
  WorkflowEngineRunSummary,
  WorkflowTraceHooks,
  WorkflowStageTraceFinish,
  WorkflowStageTraceInput
} from '../../packs/flowlens/workflowTrace.ts';

/**
 * Host adapter from neutral workflow stage hooks to FlowLens Trace spans and
 * Agent task stage state.
 */
export function createWorkflowTraceHooks(
  trace: AgentTraceRecorder | undefined,
  parentSpanId?: string,
  taskTracker?: FlowLensTaskStageTracker
): WorkflowTraceHooks {
  const stageBySpanId = new Map<string, string>();

  return {
    startStage(input: WorkflowStageTraceInput): string | undefined {
      let spanId: string | undefined;
      if (trace) {
        spanId = trace.startSpan({
          name: `workflow.stage.${input.stageId}`,
          label: input.title,
          kind: 'stage',
          parentSpanId,
          dependsOnSpanIds: parentSpanId ? [parentSpanId] : undefined,
          summary: `阶段 ${input.stageId}`,
          input: {
            stageId: input.stageId,
            ...(input.input !== undefined ? { input: input.input } : {})
          },
          attributes: {
            stageId: input.stageId,
            workflowStage: input.stageId
          }
        });
      } else if (taskTracker) {
        spanId = `task_stage_${input.stageId}_${Date.now().toString(36)}`;
      }
      if (spanId) stageBySpanId.set(spanId, input.stageId);
      taskTracker?.onStageStart(input.stageId, input.title);
      return spanId;
    },
    finishStage(spanId: string | undefined, input: WorkflowStageTraceFinish): void {
      const stageId = spanId ? stageBySpanId.get(spanId) : undefined;
      if (stageId) {
        taskTracker?.onStageFinish(stageId, {
          status: input.status,
          ...(input.error ? { error: input.error } : {})
        });
      }
      if (!trace || !spanId) return;
      trace.finishSpan(spanId, {
        status: input.status,
        ...(input.summary ? { summary: input.summary } : {}),
        ...(input.output !== undefined ? { output: input.output } : {}),
        ...(input.error ? { error: input.error } : {})
      });
    },
    ...(taskTracker
      ? {
          reportEngineRun(summary: WorkflowEngineRunSummary): void {
            taskTracker.onEngineRun(summary);
          }
        }
      : {})
  };
}
