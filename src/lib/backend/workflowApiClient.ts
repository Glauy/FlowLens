/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BackendAgentProfile,
  BackendStreamEvent,
  WorkflowAssistRequest
} from './protocol';
import { tsPythonAgentSimulator } from './tsPythonSimulator';

const ENV = (import.meta as unknown as { env?: Record<string, string> }).env || {};
const DEFAULT_API_BASE = ENV.VITE_PYTHON_API_BASE || '/api/v1';
export type BackendTransportMode = 'ts-simulator' | 'remote';
const DEFAULT_TRANSPORT_MODE: BackendTransportMode =
  ENV.VITE_PYTHON_TRANSPORT === 'remote' ? 'remote' : 'ts-simulator';

/**
 * Transport client communicating strictly with the Python Backend API Gateway
 * (or the local TS Python Simulator for closed-loop frontend verification).
 * Contains zero Agent/OpenCode/LLM protocol specifics.
 */
export class PythonBackendClient {
  private readonly baseUrl: string;
  private mode: BackendTransportMode;

  constructor(
    baseUrl: string = DEFAULT_API_BASE,
    mode: BackendTransportMode = DEFAULT_TRANSPORT_MODE
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.mode = mode;
  }

  getTransportMode(): BackendTransportMode {
    return this.mode;
  }

  setTransportMode(mode: BackendTransportMode): void {
    this.mode = mode;
  }

  async listAssistantProfiles(signal?: AbortSignal): Promise<BackendAgentProfile[]> {
    if (this.mode === 'ts-simulator') {
      return tsPythonAgentSimulator.listProfiles();
    }

    const res = await fetch(`${this.baseUrl}/assistant/profiles`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal
    });
    if (!res.ok) {
      throw new Error(`Backend responded with ${res.status}`);
    }
    return (await res.json()) as BackendAgentProfile[];
  }

  async *streamAssistTask(
    request: WorkflowAssistRequest,
    signal?: AbortSignal
  ): AsyncIterable<BackendStreamEvent> {
    if (this.mode === 'ts-simulator') {
      yield* tsPythonAgentSimulator.streamSimulateTask(request, signal);
      return;
    }

    const res = await fetch(`${this.baseUrl}/assistant/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify(request),
      signal
    });

    if (!res.ok || !res.body) {
      throw new Error(`Assistant task failed with status ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const dataLine = frame
            .split('\n')
            .find(line => line.startsWith('data:'));
          if (!dataLine) continue;

          const payload = dataLine.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            yield JSON.parse(payload) as BackendStreamEvent;
          } catch {
            // Ignore malformed keepalive/partial SSE frames
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

export const pythonBackendClient = new PythonBackendClient();
