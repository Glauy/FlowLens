/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentRuntime } from '../contracts/runtime.ts';

/**
 * Runtime registry used by hosts and orchestrators to switch between Pi,
 * OpenCode and future runtimes without touching product code.
 */
export class AgentRuntimeRegistry {
  private readonly runtimes = new Map<string, AgentRuntime>();

  constructor(private readonly fallbackId?: string) {}

  register(runtime: AgentRuntime): void {
    if (this.runtimes.has(runtime.id)) {
      throw new Error(`Agent runtime already registered: ${runtime.id}`);
    }
    this.runtimes.set(runtime.id, runtime);
  }

  get(id: string): AgentRuntime | undefined {
    return this.runtimes.get(id);
  }

  resolve(id?: string): AgentRuntime {
    const key = id?.trim() || this.fallbackId;
    if (!key) {
      throw new Error('No agent runtime selected and no fallback configured');
    }
    const runtime = this.runtimes.get(key);
    if (!runtime) {
      throw new Error(`Unknown agent runtime: ${key}`);
    }
    return runtime;
  }

  list(): AgentRuntime[] {
    return Array.from(this.runtimes.values());
  }

  ids(): string[] {
    return Array.from(this.runtimes.keys());
  }
}
