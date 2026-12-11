/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentTokenUsage } from './events.ts';

export type TraceStatus = 'running' | 'completed' | 'error';

export interface TraceSpan {
  id: string;
  parentId?: string;
  name: string;
  kind?: string;
  status?: TraceStatus;
  startedAt: number;
  endedAt?: number;
  attributes?: Record<string, unknown>;
  input?: unknown;
  output?: unknown;
  error?: string;
  usage?: AgentTokenUsage;
}

export interface TraceSink {
  recordSpan(span: TraceSpan): void;
}
