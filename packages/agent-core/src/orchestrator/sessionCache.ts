/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentSession } from '../contracts/runtime.ts';

interface CachedSession {
  session: AgentSession;
  runtimeId: string;
  lastUsedAt: number;
}

/**
 * Small in-memory session cache shared by orchestrators. Persistent session
 * stores can sit behind this in a host; eviction never closes the session
 * automatically because ownership stays with the runtime/host.
 */
export class AgentSessionCache {
  private readonly entries = new Map<string, CachedSession>();

  constructor(
    private readonly maxEntries = 30,
    private readonly ttlMs = 30 * 60 * 1000,
    private readonly clock: () => number = Date.now
  ) {}

  get(key: string, runtimeId: string): AgentSession | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.runtimeId !== runtimeId) {
      this.entries.delete(key);
      return null;
    }
    if (this.clock() - entry.lastUsedAt > this.ttlMs) {
      this.entries.delete(key);
      return null;
    }
    entry.lastUsedAt = this.clock();
    return entry.session;
  }

  set(key: string, runtimeId: string, session: AgentSession): void {
    this.entries.set(key, {
      session,
      runtimeId,
      lastUsedAt: this.clock()
    });
    this.prune();
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }

  private prune(): void {
    if (this.entries.size <= this.maxEntries) return;
    const oldest = Array.from(this.entries.entries()).sort(
      (a, b) => a[1].lastUsedAt - b[1].lastUsedAt
    )[0];
    if (oldest) this.entries.delete(oldest[0]);
  }
}
