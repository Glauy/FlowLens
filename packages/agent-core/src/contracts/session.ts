/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ModelRef } from './runtime.ts';

export type SessionKey = string;

export interface SessionRecord {
  key: SessionKey;
  runtimeId: string;
  sessionId: string;
  workspace?: string;
  model?: ModelRef;
  createdAt: number;
  lastUsedAt: number;
  metadata?: Record<string, unknown>;
}

export interface SessionStore {
  get(key: SessionKey): Promise<SessionRecord | null>;
  set(record: SessionRecord): Promise<void>;
  delete(key: SessionKey): Promise<void>;
}
