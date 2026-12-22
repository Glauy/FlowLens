/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TraceSpanKind =
  | 'request'
  | 'router'
  | 'workflow'
  | 'stage'
  | 'skill'
  | 'tool'
  | 'prompt'
  | 'llm'
  | 'proposal'
  | 'artifact'
  | 'approval'
  | 'sse'
  | 'error'
  | 'other';

export type TraceSpanStatus = 'running' | 'completed' | 'error' | 'skipped';

export interface TraceTokenUsage {
  input?: number;
  output?: number;
  reasoning?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cache?: {
    read?: number;
    write?: number;
  };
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
  /** Agent product workflow catalog identity (not the ComfyUI workflow). */
  agentWorkflowId?: string;
  agentWorkflowName?: string;
  agentWorkflowVersion?: string;
  skillIds?: string[];
  promptIds?: string[];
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
