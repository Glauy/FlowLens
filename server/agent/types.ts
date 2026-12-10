/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BackendAgentProfile,
  BackendStreamEvent,
  WorkflowAssistRequest
} from '../../src/lib/backend/protocol.ts';
import type { LlmProviderId } from '../llm/types.ts';
import type { AgentTraceRecorder } from './observability/traceStore.ts';

export type AgentRuntimeId = 'pi-embedded' | 'opencode' | 'python-proxy';

export interface AgentLlmPreference {
  providerId?: LlmProviderId | string;
  model?: string;
}

export interface ExtendedWorkflowAssistRequest extends WorkflowAssistRequest {
  llmPreference?: AgentLlmPreference;
}

export interface AgentExecutionContext {
  request: ExtendedWorkflowAssistRequest;
  signal?: AbortSignal;
  trace?: AgentTraceRecorder;
}

export interface AgentToolContext {
  request: ExtendedWorkflowAssistRequest;
}

export interface AgentToolDefinition<TInput = Record<string, unknown>, TOutput = unknown> {
  readonly name: string;
  readonly description: string;
  execute(input: TInput, ctx: AgentToolContext): Promise<TOutput>;
}

/**
 * Strategy / Adapter interface for pluggable Agent execution runtimes.
 * Allows switching seamlessly between Pi-style Embedded TS Agent, OpenCode Serve,
 * and future Python FastAPI Gateway without touching frontend or router code.
 */
export interface IAgentRuntimeAdapter {
  readonly runtimeId: AgentRuntimeId;
  readonly displayName: string;

  isAvailable(): Promise<boolean>;
  listProfiles(signal?: AbortSignal): Promise<BackendAgentProfile[]>;
  executeTask(ctx: AgentExecutionContext): AsyncIterable<BackendStreamEvent>;
}
