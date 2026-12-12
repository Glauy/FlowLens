/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AgentTraceStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export type AgentSpanKind =
  | 'request'
  | 'router'
  | 'workflow'
  | 'stage'
  | 'skill'
  | 'prompt'
  | 'tool'
  | 'llm'
  | 'proposal'
  | 'artifact'
  | 'approval'
  | 'error'
  | 'other';

export type AgentSpanStatus = 'running' | 'completed' | 'failed' | 'skipped';

export interface AgentTokenUsage {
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

export interface AgentSpanError {
  code: string;
  message: string;
}

export interface AgentTraceSpan {
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: AgentSpanKind;
  status: AgentSpanStatus;
  startedAt: string;
  endedAt?: string;
  summary?: string;
  input?: unknown;
  output?: unknown;
  attributes?: Record<string, unknown>;
  usage?: AgentTokenUsage;
  cost?: number;
  error?: AgentSpanError;
  metadata?: Record<string, unknown>;
}

export interface AgentTraceRecord {
  schemaVersion: '1.0';
  traceId: string;
  productId: string;
  taskId?: string;
  workflowId?: string;
  workflowVersion?: string;
  sessionId?: string;
  status: AgentTraceStatus;
  startedAt: string;
  endedAt?: string;
  spans: AgentTraceSpan[];
  usage?: AgentTokenUsage;
  cost?: number;
  metadata?: Record<string, unknown>;
}
