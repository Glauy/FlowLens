/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AgentWorkflowStageKind =
  | 'tool'
  | 'deterministic'
  | 'llm'
  | 'human'
  | 'subworkflow';

export type AgentWorkflowFailureMode = 'fail' | 'ask' | 'retry' | 'fallback';

export type AgentWorkflowGateType =
  | 'context'
  | 'user_confirm'
  | 'cost'
  | 'quality'
  | 'destructive'
  | 'permission';

export type AgentWorkflowGateEffect = 'block' | 'ask' | 'warn';

export interface AgentWorkflowRequires {
  context?: string[];
  capabilities?: string[];
  tools?: string[];
  skills?: string[];
  prompts?: string[];
}

export interface AgentWorkflowStage {
  id: string;
  title?: string;
  kind: AgentWorkflowStageKind;
  tool?: string;
  handler?: string;
  prompt?: string;
  workflowId?: string;
  skills?: string[];
  inputSchema?: string;
  outputSchema?: string;
  dependsOn?: string[];
  parallelGroup?: string;
  onFailure?: AgentWorkflowFailureMode;
  maxRetries?: number;
  note?: string;
}

export interface AgentWorkflowGate {
  id: string;
  type: AgentWorkflowGateType;
  when: string;
  effect: AgentWorkflowGateEffect;
  message?: string;
  threshold?: number;
}

export interface AgentWorkflowCompletion {
  requiredStages: string[];
  requiredArtifacts: string[];
  requiredChecks: string[];
  requiredApprovals?: string[];
  requiresUserAcceptance?: boolean;
}

export interface AgentWorkflowOutput {
  artifacts?: string[];
  proposals?: string[];
  text?: boolean;
}

export interface AgentWorkflowDefinition {
  schemaVersion: '1.0';
  id: string;
  version: string;
  title: string;
  description?: string;
  intentExamples?: string[];
  requires?: AgentWorkflowRequires;
  stages: AgentWorkflowStage[];
  gates?: AgentWorkflowGate[];
  completion: AgentWorkflowCompletion;
  output?: AgentWorkflowOutput;
  evals?: string[];
  metadata?: Record<string, unknown>;
}
