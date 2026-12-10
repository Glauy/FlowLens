/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BackendAgentProfile,
  BackendStreamEvent,
  WorkflowAssistRequest
} from './protocol';
import { loadLlmProviderPreference } from '../llm/workflowLlmClient';
import { apiFetch } from '../accessToken';

const ENV = (import.meta as unknown as { env?: Record<string, string> }).env || {};
function sanitizeApiBase(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1';
}
const DEFAULT_API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);
const LEGACY_TRANSPORT_STORAGE_KEY = 'flowlens_agent_transport_mode';

function purgeLegacyTransportPreference(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LEGACY_TRANSPORT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage cleanup error
  }
}

/**
 * Pure server-authoritative API client over /api/v1/assistant/*.
 * All Agent runtimes, LLM providers, models, and credentials execute and reside
 * strictly on the backend (Node Pi/OpenCode runtime or Python FastAPI gateway).
 */
export class PythonBackendClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string = DEFAULT_API_BASE) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    purgeLegacyTransportPreference();
  }

  async listAssistantProfiles(signal?: AbortSignal): Promise<BackendAgentProfile[]> {
    const res = await apiFetch(`${this.baseUrl}/assistant/profiles`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal
    });
    if (!res.ok) {
      throw new Error(`无法读取服务端智能助手配置 (${res.status})`);
    }
    return (await res.json()) as BackendAgentProfile[];
  }

  async *streamAssistTask(
    request: WorkflowAssistRequest,
    signal?: AbortSignal
  ): AsyncIterable<BackendStreamEvent> {
    const llmPreference = request.llmPreference ?? loadLlmProviderPreference();
    const res = await apiFetch(`${this.baseUrl}/assistant/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({
        ...request,
        llmPreference
      }),
      signal
    });

    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        errBody ? `服务端助手请求失败 (${res.status}): ${errBody.slice(0, 140)}` : `服务端助手请求失败 (${res.status})`
      );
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
