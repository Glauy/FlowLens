/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentToolRisk } from './common.ts';

export interface AgentToolManifest {
  schemaVersion: '1.0';
  name: string;
  title?: string;
  version: string;
  description: string;
  capabilities?: string[];
  readonly: boolean;
  risk?: AgentToolRisk;
  requiresConfirmation?: boolean;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  timeoutMs?: number;
  maxResultBytes?: number;
  handler?: string;
  metadata?: Record<string, unknown>;
}
