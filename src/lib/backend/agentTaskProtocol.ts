/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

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

export interface AgentTaskStageRecord {
  stageId: string;
  title?: string;
  status: AgentTaskStageStatus;
  attempts?: number;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  error?: string;
}

export interface AgentTaskArtifactSummary {
  kind: string;
  title?: string;
}

export interface AgentTaskProposalSummary {
  type: string;
  count?: number;
}

export type AgentTaskProposalOutcomeStatus = 'applied' | 'undone' | 'error';

export interface AgentTaskProposalOutcome {
  actionIndex: number;
  type: string;
  status: AgentTaskProposalOutcomeStatus;
  message?: string;
  at: string;
}

export interface AgentTaskCheck {
  id: string;
  status: 'pass' | 'fail' | 'skip';
  detail?: string;
}

export interface AgentTaskApproval {
  id: string;
  gateId: string;
  decision: 'allow' | 'deny';
  decidedAt: string;
  note?: string;
}

export interface AgentTaskEngineRun {
  engine: 'governance-workflow-engine';
  taskId: string;
  workflowId: string;
  workflowVersion: string;
  status: AgentTaskStatus;
  updatedAt: string;
}

export interface AgentTaskError {
  code: string;
  message: string;
}

export interface AgentTaskInputSummary {
  workflowId?: string;
  userIntent?: string;
  selectedNodeCount?: number;
  attachedImageCount?: number;
}

export interface AgentTaskRecord {
  schemaVersion: '1.0';
  id: string;
  productId: string;
  workflowId: string;
  workflowName: string;
  workflowVersion: string;
  taskType: string;
  profileId: string;
  runtimeId: string;
  traceId?: string;
  status: AgentTaskStatus;
  stageId?: string;
  stages: AgentTaskStageRecord[];
  skillIds: string[];
  promptIds: string[];
  artifacts: AgentTaskArtifactSummary[];
  proposals: AgentTaskProposalSummary[];
  proposalResults?: AgentTaskProposalOutcome[];
  checks: AgentTaskCheck[];
  approvals: AgentTaskApproval[];
  engine?: AgentTaskEngineRun;
  error?: AgentTaskError;
  inputSummary?: AgentTaskInputSummary;
  versions: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  endedAt?: string;
}

export interface AgentTaskListResponse {
  tasks: AgentTaskRecord[];
}
