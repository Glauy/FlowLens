/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type WorkflowStageTraceStatus = 'completed' | 'error' | 'skipped';

export interface WorkflowStageTraceInput {
  stageId: string;
  title: string;
  input?: unknown;
}

export interface WorkflowStageTraceFinish {
  status: WorkflowStageTraceStatus;
  summary?: string;
  output?: unknown;
  error?: string;
}

/**
 * Host-neutral workflow stage trace port.
 *
 * Product pack code emits stage boundaries through this interface; the host
 * adapter maps them onto its concrete trace recorder without importing host
 * implementations into the pack.
 */
export interface WorkflowTraceHooks {
  startStage(input: WorkflowStageTraceInput): string | undefined;
  finishStage(spanId: string | undefined, input: WorkflowStageTraceFinish): void;
}
