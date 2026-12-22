/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Trace-replay Golden Eval contracts.
 *
 * Kept separate from traceProtocol.ts so trace ingestion and eval execution can
 * evolve independently while sharing the same development-only API envelope.
 */

export type EvalAssertionKind =
  | 'status_completed'
  | 'status_error'
  | 'must_emit_artifact'
  | 'must_emit_proposal'
  | 'must_call_tool'
  | 'must_use_skill'
  | 'answer_contains'
  | 'max_duration_ms'
  | 'max_tokens';

export interface EvalAssertion {
  kind: EvalAssertionKind;
  expected?: string | number;
  label: string;
}

export interface AgentEvalCase {
  id: string;
  name: string;
  description?: string;
  source: 'builtin' | 'trace';
  sourceTraceId?: string;
  taskType: string;
  /** Bound Agent workflow catalog id when applicable. */
  workflowId?: string;
  /** Bound domain skill ids covered by this case. */
  skillIds?: string[];
  userIntent: string;
  workflowName?: string;
  assertions: EvalAssertion[];
  createdAt: number;
}

export interface EvalAssertionResult {
  assertion: EvalAssertion;
  passed: boolean;
  actual: string;
}

export interface AgentEvalCaseResult {
  caseId: string;
  caseName: string;
  passed: boolean;
  status: 'completed' | 'error';
  durationMs: number;
  totalTokens?: number;
  replayedTraceId: string;
  assertions: EvalAssertionResult[];
  errorMessage?: string;
  executedAt: number;
}

export interface AgentEvalRunSummary {
  runId: string;
  startedAt: number;
  completedAt: number;
  total: number;
  passed: number;
  failed: number;
  totalDurationMs?: number;
  totalTokens?: number;
  results: AgentEvalCaseResult[];
}

export interface AgentEvalSuiteResponse {
  enabled: boolean;
  runtimeEnv: 'development' | 'production';
  storeLabel: string;
  isRunning: boolean;
  cases: AgentEvalCase[];
  lastRun: AgentEvalRunSummary | null;
  previousRun?: AgentEvalRunSummary | null;
  history?: AgentEvalRunSummary[];
}
