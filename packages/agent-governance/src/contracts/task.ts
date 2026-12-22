/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentActionEnvelope, AgentArtifactEnvelope } from './common.ts';

export type AgentTaskStatus =
  | 'pending'
  | 'running'
  | 'awaiting_input'
  | 'awaiting_approval'
  | 'completed'
  | 'applied'
  | 'verified'
  | 'failed'
  | 'cancelled';

export type AgentTaskStageStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped';

export interface AgentApproval {
  id: string;
  gateId: string;
  actor?: string;
  decision: 'allow' | 'deny';
  decidedAt: string;
  note?: string;
}

export interface AgentCheck {
  id: string;
  status: 'pass' | 'fail' | 'skip';
  detail?: string;
}

export interface AgentTaskError {
  code: string;
  message: string;
}

export interface AgentTaskStageState {
  stageId: string;
  status: AgentTaskStageStatus;
  attempts?: number;
  startedAt?: string;
  endedAt?: string;
  error?: AgentTaskError;
  output?: unknown;
}

export interface AgentTask {
  schemaVersion: '1.0';
  id: string;
  productId: string;
  workflowId: string;
  workflowVersion?: string;
  stageId?: string;
  status: AgentTaskStatus;
  stages?: AgentTaskStageState[];
  input?: Record<string, unknown>;
  artifacts?: AgentArtifactEnvelope[];
  proposals?: AgentActionEnvelope[];
  approvals?: AgentApproval[];
  checks?: AgentCheck[];
  error?: AgentTaskError;
  versions?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown>;
}
