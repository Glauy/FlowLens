/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentImageAttachment } from './runtime.ts';
import type { AgentTokenUsage } from './events.ts';

export interface ModelJsonRequest {
  systemInstruction: string;
  userPrompt: string;
  images?: AgentImageAttachment[];
  model?: string;
  sessionId?: string;
  responseSchema?: unknown;
  signal?: AbortSignal;
}

export interface ModelJsonResult<T = unknown> {
  data: T;
  providerId: string;
  model: string;
  rawText: string;
  usage?: AgentTokenUsage;
}

/**
 * Minimal structured-JSON model client. Hosts can adapt Gemini, OpenAI,
 * DeepSeek, a gateway or a local model to this interface.
 */
export interface ModelJsonClient {
  generateJson<T = unknown>(request: ModelJsonRequest): Promise<ModelJsonResult<T>>;
}
