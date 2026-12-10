/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyExecutionSseEvent } from '../../../../src/lib/backend/comfyProtocol.ts';
import { parseComfyWsMessage } from '../wsBridge.ts';

interface SimSubscriber {
  clientId: string;
  promptId?: string;
  onEvent: (ev: ComfyExecutionSseEvent) => void;
  onClose: () => void;
}

const MAX_REPLAY_PROMPTS = 24;
const MAX_EVENTS_PER_PROMPT = 120;

/**
 * In-process ComfyUI WebSocket frame bus for Simulated Backend Runtime.
 * Emits authentic native ComfyUI WS JSON payloads (`status`, `execution_start`,
 * `execution_cached`, `executing`, `progress`, `executed`, `execution_success`,
 * `execution_error`) and normalizes them through the exact same `parseComfyWsMessage`
 * pipeline used by real upstream ComfyUI WebSockets.
 */
export class SimComfyEventBus {
  private subscribers = new Set<SimSubscriber>();
  private replayByPrompt = new Map<string, ComfyExecutionSseEvent[]>();

  publishNativeWsMessage(
    msg: { type: string; data: Record<string, unknown> },
    options?: { targetClientId?: string; promptId?: string }
  ): void {
    const rawJson = JSON.stringify(msg);
    const events = parseComfyWsMessage(rawJson);
    if (events.length === 0) return;

    const pId =
      options?.promptId ||
      (typeof msg.data.prompt_id === 'string' ? msg.data.prompt_id : undefined);

    if (pId) {
      const hist = this.replayByPrompt.get(pId) || [];
      for (const ev of events) {
        hist.push(ev);
      }
      if (hist.length > MAX_EVENTS_PER_PROMPT) {
        hist.splice(0, hist.length - MAX_EVENTS_PER_PROMPT);
      }
      this.replayByPrompt.set(pId, hist);
      while (this.replayByPrompt.size > MAX_REPLAY_PROMPTS) {
        const oldestKey = this.replayByPrompt.keys().next().value;
        if (oldestKey) this.replayByPrompt.delete(oldestKey);
        else break;
      }
    }

    for (const sub of Array.from(this.subscribers)) {
      if (options?.targetClientId && sub.clientId !== options.targetClientId) {
        continue;
      }
      if (sub.promptId && pId && sub.promptId !== pId) {
        continue;
      }
      for (const ev of events) {
        try {
          sub.onEvent(ev);
        } catch {
          // Ignore individual subscriber delivery errors
        }
      }
    }
  }

  subscribe(params: {
    clientId: string;
    promptId?: string;
    signal: AbortSignal;
    onEvent: (ev: ComfyExecutionSseEvent) => void;
    onClose: () => void;
  }): void {
    const sub: SimSubscriber = {
      clientId: params.clientId,
      promptId: params.promptId,
      onEvent: params.onEvent,
      onClose: params.onClose
    };
    this.subscribers.add(sub);

    let closed = false;
    const heartbeat = setInterval(() => {
      if (!closed) {
        sub.onEvent({ event: 'heartbeat', ts: Date.now() });
      }
    }, 15_000);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      this.subscribers.delete(sub);
      params.signal.removeEventListener('abort', cleanup);
      sub.onClose();
    };

    params.signal.addEventListener('abort', cleanup, { once: true });

    // Replay early events for this promptId so queue->subscribe race never drops initial frames
    if (params.promptId) {
      const replay = this.replayByPrompt.get(params.promptId);
      if (replay && replay.length > 0) {
        queueMicrotask(() => {
          if (closed) return;
          for (const ev of replay) {
            sub.onEvent(ev);
          }
        });
      }
    }
  }
}
