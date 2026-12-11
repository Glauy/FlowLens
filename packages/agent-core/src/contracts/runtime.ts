/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentStreamEvent } from './events.ts';

export interface RuntimeCapabilities {
  streaming: boolean;
  tools: boolean;
  images: boolean;
  sessions: boolean;
}

export interface ModelRef {
  providerId: string;
  modelId: string;
  variant?: string;
}

export interface AgentImageAttachment {
  mimeType: string;
  dataBase64: string;
  name?: string;
}

export interface CreateSessionInput {
  /** Stable caller-side key, e.g. a workflow or conversation scope. */
  key?: string;
  /** Workspace/root the runtime should operate in. */
  workspace?: string;
  model?: ModelRef;
  metadata?: Record<string, unknown>;
}

export interface AgentPrompt {
  text: string;
  systemInstruction?: string;
  images?: AgentImageAttachment[];
  metadata?: Record<string, unknown>;
}

export interface AgentSession {
  readonly id: string;
  run(prompt: AgentPrompt, signal?: AbortSignal): AsyncIterable<AgentStreamEvent>;
  interrupt(): Promise<void>;
  close(): Promise<void>;
}

export interface AgentRuntime {
  readonly id: string;
  capabilities(): RuntimeCapabilities;
  createSession(input: CreateSessionInput): Promise<AgentSession>;
}
