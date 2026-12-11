/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * OpenCode v2 `/api/event` subscription.
 *
 * The stream is global to the OpenCode server; callers normally pass a
 * `filter` to keep only events for the session they own. Parsing and queueing
 * are delegated to the generic SSE/async building blocks.
 */

import { combineSignals } from '../../streaming/asyncUtils.ts';
import { AsyncEventQueue } from '../../streaming/asyncEventQueue.ts';
import type { AgentStreamEvent } from '../../contracts/events.ts';
import { normalizeOpenCodeEvent } from './openCodeEventNormalizer.ts';
import { parseSseStream } from '../../streaming/sseParser.ts';

export class OpenCodeEventStreamError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'OpenCodeEventStreamError';
    this.status = status;
  }
}

export interface OpenCodeEventStreamOptions {
  baseUrl: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  /** Optional client-side filter, normally `event => event.sessionId === sessionId`. */
  filter?: (event: AgentStreamEvent) => boolean;
}

export class OpenCodeEventStream {
  private readonly queue = new AsyncEventQueue<AgentStreamEvent>();
  private readonly controller = new AbortController();
  private pumpPromise: Promise<void> | null = null;

  constructor(private readonly options: OpenCodeEventStreamOptions) {}

  /**
   * Open the HTTP connection and start pumping events. Resolves after response
   * headers are received; the first event may arrive slightly later.
   */
  async open(signal?: AbortSignal): Promise<void> {
    const requestSignal = combineSignals(signal, this.controller.signal);
    const fetchImpl = this.options.fetchImpl || fetch;
    const res = await fetchImpl(`${this.options.baseUrl.replace(/\/+$/, '')}/api/event`, {
      method: 'GET',
      headers: {
        Accept: 'text/event-stream',
        ...(this.options.headers || {})
      },
      signal: requestSignal
    });

    if (!res.ok) {
      throw new OpenCodeEventStreamError(
        `OpenCode 事件流连接失败 (${res.status})`,
        res.status
      );
    }
    if (!res.body) {
      throw new OpenCodeEventStreamError('OpenCode 事件流没有响应体');
    }

    this.pumpPromise = this.pump(res.body, requestSignal);
  }

  /** Neutral event iterator. Only one consumer is supported. */
  events(): AsyncIterable<AgentStreamEvent> {
    return this.queue;
  }

  async close(): Promise<void> {
    this.controller.abort();
    if (this.pumpPromise) {
      await this.pumpPromise.catch(() => undefined);
    }
    this.queue.close();
  }

  private async pump(
    body: ReadableStream<Uint8Array>,
    signal: AbortSignal
  ): Promise<void> {
    try {
      for await (const message of parseSseStream(body, signal)) {
        if (!message.data) continue;
        let raw: unknown;
        try {
          raw = JSON.parse(message.data);
        } catch {
          // A malformed frame must not kill the subscription.
          continue;
        }
        const event = normalizeOpenCodeEvent(raw);
        if (!event) continue;
        if (this.options.filter && !this.options.filter(event)) continue;
        this.queue.push(event);
      }
      this.queue.close();
    } catch (error) {
      if (signal.aborted) {
        this.queue.close();
        return;
      }
      this.queue.fail(error);
    }
  }
}
