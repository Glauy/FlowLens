/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentTokenUsage } from './trace.ts';

export type AgentEvalAssertionKind =
  | 'status_completed'
  | 'must_call_tool'
  | 'must_emit_artifact'
  | 'must_emit_proposal'
  | 'must_emit_check'
  | 'max_tokens'
  | 'max_cost';

export interface AgentEvalAssertion {
  kind: AgentEvalAssertionKind;
  expected?: unknown;
  label?: string;
}

export interface AgentEvalCase {
  schemaVersion: '1.0';
  id: string;
  productId: string;
  workflowId?: string;
  skillIds?: string[];
  description?: string;
  input: Record<string, unknown>;
  assertions: AgentEvalAssertion[];
  enabled?: boolean;
  metadata?: Record<string, unknown>;
}

export type AgentEvalRunStatus =
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AgentEvalAssertionResult {
  kind: AgentEvalAssertionKind;
  status: 'pass' | 'fail' | 'skip';
  expected?: unknown;
  actual?: unknown;
  detail?: string;
}

export interface AgentEvalRun {
  schemaVersion: '1.0';
  id: string;
  caseId: string;
  status: AgentEvalRunStatus;
  traceId?: string;
  startedAt: string;
  endedAt?: string;
  results: AgentEvalAssertionResult[];
  usage?: AgentTokenUsage;
  cost?: number;
  error?: {
    code: string;
    message: string;
  };
  metadata?: Record<string, unknown>;
}
