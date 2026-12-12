/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AgentPackManifest {
  schemaVersion: '1.0';
  id: string;
  version: string;
  displayName?: string;
  description?: string;
  agentCore?: string;
  governance?: string;
  entry: string;
  workflows?: string[];
  skills?: string[];
  prompts?: string[];
  tools?: string[];
  evals?: string[];
  metadata?: Record<string, unknown>;
}
