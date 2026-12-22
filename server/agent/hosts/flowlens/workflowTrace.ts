/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentTraceRecorder } from './observability/traceStore.ts';
import type {
  WorkflowTraceHooks,
  WorkflowStageTraceFinish,
  WorkflowStageTraceInput
} from '../../packs/flowlens/workflowTrace.ts';

/**
 * Host adapter from neutral workflow stage hooks to FlowLens Trace spans.
 */
export function createWorkflowTraceHooks(
  trace: AgentTraceRecorder | undefined,
  parentSpanId?: string
): WorkflowTraceHooks {
  return {
    startStage(input: WorkflowStageTraceInput): string | undefined {
      if (!trace) return undefined;
      return trace.startSpan({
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
    },
    finishStage(spanId: string | undefined, input: WorkflowStageTraceFinish): void {
      if (!trace || !spanId) return;
      trace.finishSpan(spanId, {
        status: input.status,
        ...(input.summary ? { summary: input.summary } : {}),
        ...(input.output !== undefined ? { output: input.output } : {}),
        ...(input.error ? { error: input.error } : {})
      });
    }
  };
}
