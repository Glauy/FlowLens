/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic OpenCode runtime implementation.
 *
 * It exposes OpenCode as an AgentRuntime/AgentSession and only emits neutral
 * AgentStreamEvent values. Product prompts, tools, proposals and UI mapping
 * stay in the product pack.
 */

import type {
  AgentPrompt,
  AgentRuntime,
  AgentSession,
  CreateSessionInput,
  RuntimeCapabilities
} from '../../contracts/runtime.ts';
import type { AgentStreamEvent } from '../../contracts/events.ts';
import { createAbortError, delay, waitForPromise } from '../../streaming/asyncUtils.ts';
import { OpenCodeEventStream } from './openCodeEventStream.ts';
import {
  OpenCodeSessionClient,
  type OpenCodeMessage,
  type OpenCodeModelRef,
  type OpenCodePermissionRule,
  type OpenCodePromptResult
} from './openCodeSessionClient.ts';

export interface OpenCodeRuntimeOptions {
  baseUrl: string;
  agent?: string;
  /** Default workspace when CreateSessionInput.workspace is omitted. */
  workspace?: string;
  model?: OpenCodeModelRef;
  permissions?: OpenCodePermissionRule[];
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  streaming?: boolean;
  runTimeoutMs?: number;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  instructionKey?: string;
}

interface RunContext {
  client: OpenCodeSessionClient;
  sessionId: string;
  baseUrl: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  streaming: boolean;
  runTimeoutMs: number;
  pollIntervalMs: number;
  instructionKey: string;
}

function extractAssistantText(messages: OpenCodeMessage[]): string {
  return messages
    .filter(message => message.type === 'assistant')
    .flatMap(message =>
      (message.content || []).filter(
        part => part.type === 'text' && typeof part.text === 'string'
      )
    )
    .map(part => part.text as string)
    .join('\n\n')
    .trim();
}

class OpenCodeAgentSession implements AgentSession {
  readonly id: string;

  constructor(
    sessionId: string,
    private readonly context: RunContext
  ) {
    this.id = sessionId;
  }

  async *run(prompt: AgentPrompt, signal?: AbortSignal): AsyncGenerator<AgentStreamEvent> {
    const { client, sessionId, streaming } = this.context;
    let eventStream: OpenCodeEventStream | null = null;

    if (streaming) {
      try {
        eventStream = new OpenCodeEventStream({
          baseUrl: this.context.baseUrl,
          headers: this.context.headers,
          fetchImpl: this.context.fetchImpl,
          filter: event => event.sessionId === sessionId
        });
        await eventStream.open(signal);
      } catch {
        eventStream = null;
      }
    }

    try {
      let instructionApplied = false;
      if (prompt.systemInstruction) {
        instructionApplied = await client
          .putInstruction(
            sessionId,
            this.context.instructionKey,
            prompt.systemInstruction,
            signal
          )
          .catch(() => false);
      }

      const text =
        instructionApplied || !prompt.systemInstruction
          ? prompt.text
          : `${prompt.systemInstruction}\n\n${prompt.text}`;

      const files = (prompt.images || []).map((image, index) => ({
        uri: `data:${image.mimeType};base64,${image.dataBase64}`,
        name: image.name || `image-${index + 1}`
      }));

      const promptResult = await client.prompt(
        sessionId,
        {
          text,
          ...(files.length > 0 ? { files } : {})
        },
        signal
      );

      if (eventStream) {
        const streamResult = yield* this.consumeStream(
          eventStream,
          sessionId,
          promptResult,
          signal
        );
        if (streamResult === 'completed') return;
        if (streamResult === 'failed' || streamResult === 'interrupted') return;
      }

      const fallbackText = await this.pollFinal(sessionId, promptResult, signal);
      if (fallbackText) {
        yield { type: 'text_done', sessionId, text: fallbackText };
      }
      yield { type: 'completed', sessionId };
    } finally {
      if (eventStream) await eventStream.close();
    }
  }

  async interrupt(): Promise<void> {
    await this.context.client.interrupt(this.context.sessionId);
  }

  async close(): Promise<void> {
    // The HTTP session is server-owned; closing only releases the local handle.
  }

  private async *consumeStream(
    eventStream: OpenCodeEventStream,
    sessionId: string,
    promptResult: OpenCodePromptResult,
    signal?: AbortSignal
  ): AsyncGenerator<AgentStreamEvent, 'completed' | 'failed' | 'interrupted' | 'incomplete'> {
    const iterator = eventStream.events()[Symbol.asyncIterator]();
    const deadline = Date.now() + this.context.runTimeoutMs;
    let terminal: 'completed' | 'failed' | 'interrupted' | 'incomplete' = 'incomplete';

    while (Date.now() < deadline) {
      if (signal?.aborted) throw signal.reason ?? createAbortError();
      const remaining = Math.max(1, deadline - Date.now());
      const next = await waitForPromise(iterator.next(), Math.min(remaining, 30_000));
      if ('timeout' in next) continue;
      if (next.done) break;

      const event = next.value;
      if (event.sessionId !== sessionId) continue;
      yield event;

      if (event.type === 'completed') {
        terminal = 'completed';
        break;
      }
      if (event.type === 'failed') {
        terminal = 'failed';
        break;
      }
      if (event.type === 'interrupted') {
        terminal = 'interrupted';
        break;
      }
    }

    // If the stream ended without a terminal event, let the caller poll the
    // durable message log. Do not fabricate completion.
    return terminal;
  }

  private async pollFinal(
    sessionId: string,
    promptResult: OpenCodePromptResult,
    signal?: AbortSignal
  ): Promise<string> {
    const deadline = Date.now() + this.context.runTimeoutMs;
    const marker = promptResult.createdAt - 1500;

    while (Date.now() < deadline) {
      if (signal?.aborted) throw signal.reason ?? createAbortError();

      try {
        await this.context.client.wait(sessionId, signal);
      } catch (error) {
        if (signal?.aborted) throw error;
        // Wait timeout/unsupported endpoint: message polling continues below.
      }

      const messages = await this.context.client.listMessages(sessionId, signal);
      const ordered = [...messages].sort(
        (a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0)
      );
      const promptIndex = promptResult.messageId
        ? ordered.findIndex(message => message.id === promptResult.messageId)
        : -1;
      const afterPrompt =
        promptIndex >= 0
          ? ordered.slice(promptIndex + 1)
          : ordered.filter(message => (message.time?.created ?? 0) >= marker);
      const replies = afterPrompt.filter(message => message.type === 'assistant');
      const idleAfter = afterPrompt.some(message => message.type === 'idle');
      const lastReply = replies[replies.length - 1];
      const lastSettled = Boolean(
        lastReply &&
          typeof lastReply.finish === 'string' &&
          lastReply.finish !== 'tool-calls'
      );

      if (replies.length > 0 && (idleAfter || lastSettled)) {
        return extractAssistantText(replies);
      }

      await delay(this.context.pollIntervalMs, signal);
    }

    throw new Error(
      `OpenCode run timeout (${Math.round(this.context.runTimeoutMs / 1000)}s)`
    );
  }
}

export class OpenCodeRuntime implements AgentRuntime {
  readonly id = 'opencode';
  private readonly client: OpenCodeSessionClient;

  constructor(private readonly options: OpenCodeRuntimeOptions) {
    this.client = new OpenCodeSessionClient({
      baseUrl: options.baseUrl,
      headers: options.headers,
      fetchImpl: options.fetchImpl,
      requestTimeoutMs: options.requestTimeoutMs
    });
  }

  capabilities(): RuntimeCapabilities {
    return {
      streaming: this.options.streaming !== false,
      tools: true,
      images: true,
      sessions: true
    };
  }

  async createSession(input: CreateSessionInput = {}): Promise<AgentSession> {
    const workspace = input.workspace || this.options.workspace;
    if (!workspace) {
      throw new Error('OpenCodeRuntime requires a workspace');
    }
    const model = input.model
      ? {
          providerID: input.model.providerId,
          id: input.model.modelId,
          ...(input.model.variant ? { variant: input.model.variant } : {})
        }
      : this.options.model;

    const title = `AgentCore ${input.key || 'session'} ${Date.now()}`.slice(0, 120);
    const sessionId = await this.client.createSession(
      {
        title,
        ...(this.options.agent ? { agent: this.options.agent } : {}),
        ...(model ? { model } : {}),
        workspace,
        permissions: this.options.permissions
      },
      undefined
    );

    return new OpenCodeAgentSession(sessionId, {
      client: this.client,
      sessionId,
      baseUrl: this.options.baseUrl,
      headers: this.options.headers,
      fetchImpl: this.options.fetchImpl,
      streaming: this.options.streaming !== false,
      runTimeoutMs:
        Number.isFinite(this.options.runTimeoutMs) && (this.options.runTimeoutMs as number) > 5000
          ? Math.min(this.options.runTimeoutMs as number, 60 * 60 * 1000)
          : 10 * 60 * 1000,
      pollIntervalMs:
        Number.isFinite(this.options.pollIntervalMs) &&
        (this.options.pollIntervalMs as number) >= 50
          ? (this.options.pollIntervalMs as number)
          : 750,
      instructionKey: this.options.instructionKey || 'agent_core_system'
    });
  }
}
