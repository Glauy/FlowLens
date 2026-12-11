/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BackendAgentProfile,
  BackendStreamEvent
} from '../../../../../src/lib/backend/protocol.ts';
import type { FlowLensAgentExecutionContext, FlowLensRuntimeAdapter } from '../types.ts';
import { TRACE_SPANS } from '../observability/traceNames.ts';

function getPythonBackendUrl(): string {
  const raw = (process.env.PYTHON_BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? raw : '';
  } catch {
    return '';
  }
}

/**
 * Python FastAPI Proxy Adapter.
 * Enables gradual, zero-downtime migration from transitional Node (server.ts)
 * to your dedicated Python FastAPI + SQLite + OpenCode/LangGraph/Pi backend.
 */
export class PythonProxyAgentAdapter implements FlowLensRuntimeAdapter {
  readonly runtimeId = 'python-proxy' as const;
  readonly displayName = 'Python FastAPI 网关透传';

  async isAvailable(): Promise<boolean> {
    return Boolean(getPythonBackendUrl());
  }

  async listProfiles(signal?: AbortSignal): Promise<BackendAgentProfile[]> {
    const base = getPythonBackendUrl();
    if (!base) return [];
    const res = await fetch(`${base}/api/v1/assistant/profiles`, { signal });
    if (!res.ok) {
      throw new Error(`Python backend /profiles failed (${res.status})`);
    }
    return (await res.json()) as BackendAgentProfile[];
  }

  async *executeTask(ctx: FlowLensAgentExecutionContext): AsyncIterable<BackendStreamEvent> {
    const { trace } = ctx;
    const base = getPythonBackendUrl();
    if (!base) {
      trace?.recordInstantSpan({
        name: TRACE_SPANS.pythonProxyConfigCheck,
        kind: 'router',
        status: 'error',
        summary: 'PYTHON_BACKEND_URL 未配置',
        error: 'PYTHON_BACKEND_NOT_CONFIGURED'
      });
      yield {
        event: 'error',
        code: 'PYTHON_BACKEND_NOT_CONFIGURED',
        message: '尚未配置 PYTHON_BACKEND_URL。'
      };
      yield { event: 'done', requestId: ctx.request.requestId };
      return;
    }

    const proxySpanId = trace?.startSpan({
      name: TRACE_SPANS.pythonProxyForwardSse,
      kind: 'tool',
      summary: `透传 SSE 请求至 Python FastAPI (${base}/api/v1/assistant/tasks)`,
      input: {
        base,
        taskType: ctx.request.taskType,
        userIntent: ctx.request.userIntent || ''
      }
    });

    const res = await fetch(`${base}/api/v1/assistant/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify(ctx.request),
      signal: ctx.signal
    });

    if (!res.ok || !res.body) {
      if (proxySpanId) {
        trace?.finishSpan(proxySpanId, {
          status: 'error',
          error: `HTTP ${res.status}`
        });
      }
      yield {
        event: 'error',
        code: 'PYTHON_PROXY_ERROR',
        message: `Python 网关返回异常状态 (${res.status})`
      };
      yield { event: 'done', requestId: ctx.request.requestId };
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let forwardedCount = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          const line = frame.split('\n').find(l => l.startsWith('data:'));
          if (!line) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const ev = JSON.parse(payload) as BackendStreamEvent;
            forwardedCount++;
            yield ev;
          } catch {
            // Skip malformed chunks
          }
        }
      }
      if (proxySpanId) {
        trace?.finishSpan(proxySpanId, {
          status: 'completed',
          summary: `Python 网关透传完成，共转发 ${forwardedCount} 条 SSE 事件`,
          output: { forwardedCount }
        });
      }
    } finally {
      reader.releaseLock();
    }
  }
}
