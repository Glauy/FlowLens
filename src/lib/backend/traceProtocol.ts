/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TraceSpanKind =
  | 'request'
  | 'router'
  | 'skill'
  | 'tool'
  | 'prompt'
  | 'llm'
  | 'proposal'
  | 'sse';

export type TraceSpanStatus = 'running' | 'completed' | 'error' | 'skipped';

export interface TraceTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AgentTraceSpan {
  spanId: string;
  parentSpanId?: string;
  /** Causal predecessor span IDs for rendering Execution Flow DAG */
  dependsOnSpanIds?: string[];
  name: string;
  /** Human-readable concise label for graph & narrative display */
  label?: string;
  kind: TraceSpanKind;
  status: TraceSpanStatus;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  summary: string;
  usage?: TraceTokenUsage;
  attributes?: Record<string, string | number | boolean | null>;
  input?: unknown;
  output?: unknown;
  error?: string;
}

export interface AgentTraceRecord {
  traceId: string;
  runtimeId: string;
  profileId: string;
  taskType: string;
  workflowId?: string;
  workflowName?: string;
  userIntent: string;
  providerId?: string;
  model?: string;
  status: 'running' | 'completed' | 'error';
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  spanCount: number;
  toolCallCount: number;
  llmCallCount: number;
  tokenUsage?: TraceTokenUsage;
  errorMessage?: string;
  spans: AgentTraceSpan[];
  sseEventsSummary?: { event: string; count: number }[];
  canReplay?: boolean;
  replayedFromTraceId?: string;
}

export interface AgentTraceSnapshotResponse {
  enabled: boolean;
  runtimeEnv: 'development' | 'production';
  traces: AgentTraceRecord[];
}

export type TraceStreamEvent =
  | { type: 'snapshot'; traces: AgentTraceRecord[] }
  | { type: 'upsert'; trace: AgentTraceRecord }
  | { type: 'clear' };

/* ============================================================================
 * Trace-Replay Golden Eval Suite Contracts (Development-Only)
 * ============================================================================ */

export type EvalAssertionKind =
  | 'status_completed'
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


