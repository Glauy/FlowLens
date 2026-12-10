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

export interface AgentRegistrySnapshot {
  runtimeEnv: 'development' | 'production';
  overrideStoreLabel: string;
  prompts: PromptTemplateRecord[];
  skills: AgentSkillRecord[];
  tools: AgentToolPublicMeta[];
}
