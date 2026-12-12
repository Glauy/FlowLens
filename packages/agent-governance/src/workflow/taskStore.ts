/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentTask } from '../contracts/index.ts';
import type { WorkflowStageHandler, WorkflowStageHandlerRegistry } from './types.ts';

export interface AgentTaskStore {
  get(id: string): Promise<AgentTask | null> | AgentTask | null;
  save(task: AgentTask): Promise<void> | void;
}

function cloneTask(task: AgentTask): AgentTask {
  return JSON.parse(JSON.stringify(task)) as AgentTask;
}

/**
 * Test/development store. Hosts should provide a durable implementation.
 */
export class InMemoryAgentTaskStore implements AgentTaskStore {
  private readonly tasks = new Map<string, AgentTask>();

  async get(id: string): Promise<AgentTask | null> {
    const task = this.tasks.get(id);
    return task ? cloneTask(task) : null;
  }

  async save(task: AgentTask): Promise<void> {
    this.tasks.set(task.id, cloneTask(task));
  }

  async list(): Promise<AgentTask[]> {
    return [...this.tasks.values()].map(cloneTask);
  }

  clear(): void {
    this.tasks.clear();
  }
}

/**
 * In-memory stage handler registry. Keys are resolved from a stage:
 * - `tool` stages use `stage.tool`
 * - other stages use `stage.handler`, falling back to `stage.id`
 */
export class InMemoryStageHandlerRegistry implements WorkflowStageHandlerRegistry {
  private readonly handlers = new Map<string, WorkflowStageHandler>();

  register(key: string, handler: WorkflowStageHandler): void {
    const name = key.trim();
    if (!name) throw new Error('Stage handler key must not be empty');
    if (this.handlers.has(name)) {
      throw new Error(`Stage handler already registered: ${name}`);
    }
    this.handlers.set(name, handler);
  }

  registerMany(handlers: Record<string, WorkflowStageHandler>): void {
    for (const [key, handler] of Object.entries(handlers)) {
      this.register(key, handler);
    }
  }

  has(key: string): boolean {
    return this.handlers.has(key);
  }

  get(key: string): WorkflowStageHandler | undefined {
    return this.handlers.get(key);
  }

  listKeys(): string[] {
    return [...this.handlers.keys()];
  }
}
