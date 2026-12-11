/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ToolContext {
  sessionId?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentTool {
  name: string;
  description: string;
  /** JSON Schema; intentionally framework-neutral. */
  inputSchema?: Record<string, unknown>;
  execute(input: unknown, context: ToolContext): Promise<unknown>;
}

export interface ToolRegistry {
  register(tool: AgentTool): void;
  get(name: string): AgentTool | undefined;
  list(): AgentTool[];
}
