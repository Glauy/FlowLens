/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type PromptTemplateId = 'pi_copilot_core' | 'workflow_semantic_organizer';

export interface PromptTemplateVariable {
  key: string;
  description: string;
  sample: string;
}

export interface PromptTemplateRecord {
  id: PromptTemplateId;
  name: string;
  scope: 'copilot' | 'organizer';
  description: string;
  /** Code-locked invariant contract (JSON schema, safety & anti-hallucination boundaries). Read-only in UI. */
  coreContract: string;
  /** Out-of-the-box default editable domain policy */
  defaultPolicy: string;
  /** Current active editable domain policy */
  policy: string;
  variables: PromptTemplateVariable[];
  isCustomized: boolean;
  updatedAt?: number;
}

export type SkillCategory =
  | 'reading'
  | 'diagnostics'
  | 'deployment'
  | 'curation'
  | 'authoring';

export interface AgentSkillRecord {
  id: string;
  name: string;
  category: SkillCategory;
  description: string;
  defaultTriggers: string[];
  triggers: string[];
  toolNames: string[];
  defaultInstructions: string;
  instructions: string;
  enabled: boolean;
  isCustomized: boolean;
  updatedAt?: number;
}

export interface AgentToolPublicMeta {
  name: string;
  label: string;
  description: string;
  inputHint: string;
  readonly: boolean;
}

export type AgentWorkflowStatus = 'active' | 'prototype' | 'alias' | 'entry';
export type AgentWorkflowExecution = 'deterministic' | 'hybrid' | 'agent';

export interface AgentWorkflowStageSummary {
  id: string;
  title: string;
}

export interface AgentWorkflowCatalogRecord {
  id: string;
  version: string;
  title: string;
  description: string;
  category: string;
  status: AgentWorkflowStatus;
  execution: AgentWorkflowExecution;
  /** Request task types / intents routed to this workflow. */
  routing: string[];
  requiresContext: string[];
  stages: AgentWorkflowStageSummary[];
  skills: string[];
  prompts: string[];
  outputs: {
    artifacts: string[];
    proposals: string[];
    text?: boolean;
  };
  source: string;
  aliasOf?: string;
  /** Eval case ids bound to this workflow. */
  evals?: string[];
}

export interface AgentProductInfo {
  id: string;
  name: string;
  version: string;
}

export interface AgentRegistrySnapshot {
  runtimeEnv: 'development' | 'production';
  overrideStoreLabel: string;
  product: AgentProductInfo;
  workflows: AgentWorkflowCatalogRecord[];
  prompts: PromptTemplateRecord[];
  skills: AgentSkillRecord[];
  tools: AgentToolPublicMeta[];
}

export interface AgentRegistryReleaseSummary {
  id: string;
  productId: string;
  productVersion: string;
  label: string;
  createdAt: string;
  createdBy?: string;
  active: boolean;
  workflowCount: number;
  promptCount: number;
  skillCount: number;
  toolCount: number;
}

export interface AgentObservabilityConfig {
  traceSamplingRate: number;
  traceMaxTraces: number;
  traceMaxAgeMs: number;
  auditMaxRecords: number;
  auditMaxAgeMs: number;
  redactedKeys: string[];
  alertOnError: boolean;
  latencyAlertMs: number;
}

export interface AgentObservabilityAlert {
  id: string;
  traceId?: string;
  kind: 'error' | 'latency';
  message: string;
  createdAt: string;
}

export interface AgentRegistryReleaseState {
  activeReleaseId: string | null;
  releases: AgentRegistryReleaseSummary[];
  observability: AgentObservabilityConfig;
}

export interface AgentObservabilityState {
  config: AgentObservabilityConfig;
  alerts: AgentObservabilityAlert[];
  governanceTraceCount: number;
  auditRecordCount: number;
}
