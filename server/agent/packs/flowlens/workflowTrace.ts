/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentTaskCheck,
  AgentTaskStageStatus,
  AgentTaskStatus
} from '../../../../src/lib/backend/agentTaskProtocol.ts';

export type WorkflowStageTraceStatus = 'completed' | 'error' | 'skipped';

export interface WorkflowEngineStageSummary {
  stageId: string;
  status: AgentTaskStageStatus;
  attempts?: number;
}

export interface WorkflowEngineRunSummary {
  taskId: string;
  workflowId: string;
  workflowVersion: string;
  status: AgentTaskStatus;
  stages: WorkflowEngineStageSummary[];
  checks: AgentTaskCheck[];
  versions: Record<string, string>;
}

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
  reportEngineRun?(summary: WorkflowEngineRunSummary): void;
}

export function withTracedStage<T>(
  trace: WorkflowTraceHooks | undefined,
  input: WorkflowStageTraceInput,
  fn: () => T,
  mapOutput?: (result: T) => unknown
): T {
  const spanId = trace?.startStage(input);
  try {
    const result = fn();
    trace?.finishStage(spanId, {
      status: 'completed',
      ...(mapOutput ? { output: mapOutput(result) } : {})
    });
    return result;
  } catch (error) {
    trace?.finishStage(spanId, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
}

export async function withTracedStageAsync<T>(
  trace: WorkflowTraceHooks | undefined,
  input: WorkflowStageTraceInput,
  fn: () => Promise<T>,
  mapOutput?: (result: T) => unknown
): Promise<T> {
  const spanId = trace?.startStage(input);
  try {
    const result = await fn();
    trace?.finishStage(spanId, {
      status: 'completed',
      ...(mapOutput ? { output: mapOutput(result) } : {})
    });
    return result;
  } catch (error) {
    trace?.finishStage(spanId, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
}
