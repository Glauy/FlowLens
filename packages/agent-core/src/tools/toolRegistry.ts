/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic tool registry/executor. Product packs register domain tools; the
 * core owns lookup, duplicate protection and execution/error shaping.
 */

import type { AgentTool, ToolContext, ToolRegistry } from '../contracts/tools.ts';

export interface ToolExecutionResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export class InMemoryToolRegistry implements ToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  register(tool: AgentTool): void {
    const name = tool.name.trim();
    if (!name) throw new Error('AgentTool.name must not be empty');
    if (this.tools.has(name)) {
      throw new Error(`Agent tool already registered: ${name}`);
    }
    this.tools.set(name, tool);
  }

  get(name: string): AgentTool | undefined {
    return this.tools.get(name);
  }

  list(): AgentTool[] {
    return Array.from(this.tools.values());
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  unregister(name: string): boolean {
    return this.tools.delete(name);
  }
}

export class ToolExecutor {
  constructor(private readonly registry: ToolRegistry) {}

  async execute(
    name: string,
    input: unknown,
    context: ToolContext = {}
  ): Promise<ToolExecutionResult> {
    const tool = this.registry.get(name);
    if (!tool) {
      return { ok: false, error: `Unknown tool: ${name}` };
    }
    try {
      const result = await tool.execute(input, context);
      return { ok: true, result };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Tool execution failed'
      };
    }
  }
}
