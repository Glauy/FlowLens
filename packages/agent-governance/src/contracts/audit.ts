/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AgentAuditDecision = 'allow' | 'deny' | 'ask';

export interface AgentAuditRecord {
  schemaVersion: '1.0';
  id: string;
  productId: string;
  taskId?: string;
  traceId?: string;
  actor?: string;
  action: string;
  resource?: string;
  decision?: AgentAuditDecision;
  timestamp: string;
  details?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}
