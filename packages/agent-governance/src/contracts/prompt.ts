/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AgentPromptVariable {
  key: string;
  description: string;
  sample?: string;
}

export interface AgentPromptDefinition {
  schemaVersion: '1.0';
  id: string;
  version: string;
  scope?: string;
  description?: string;
  coreContract: string;
  defaultPolicy: string;
  variables?: AgentPromptVariable[];
  policyEditable?: boolean;
  metadata?: Record<string, unknown>;
}
