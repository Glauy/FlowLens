/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AgentArtifactEnvelope<TPayload = unknown> {
  schemaVersion: '1.0';
  kind: string;
  title?: string;
  payload: TPayload;
  metadata?: Record<string, unknown>;
}

export type AgentActionRisk = 'low' | 'medium' | 'high' | 'costly';

export interface AgentActionEnvelope<TPayload = unknown> {
  schemaVersion: '1.0';
  type: string;
  risk: AgentActionRisk;
  requiresConfirmation: boolean;
  payload: TPayload;
  undo?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type AgentToolRisk = 'none' | 'low' | 'medium' | 'high';

export type AgentVersionSet = Record<string, string>;
