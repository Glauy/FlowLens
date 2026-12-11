/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import type {
  AgentTraceRecord,
  AgentTraceSnapshotResponse,
  TraceStreamEvent
} from '../lib/backend/traceProtocol';
import { apiFetch } from '../lib/accessToken';

const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env || {};

function sanitizeApiBase(raw?: unknown): string {
  const trimmed = (typeof raw === 'string' ? raw : '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1';
}

const API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);
const IS_CLIENT_DEV = Boolean(ENV.DEV);

function mergeUpsertTrace(prev: AgentTraceRecord[], incoming: AgentTraceRecord): AgentTraceRecord[] {
  const idx = prev.findIndex(t => t.traceId === incoming.traceId);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = incoming;
    return next;
  }
  return [incoming, ...prev].slice(0, 50);
}

/**
 * Live asynchronous Agent Trace subscriber for development mode.
 * Completely inactive in production builds (`import.meta.env.DEV === false`).
 */
export function useAgentTraces() {
  const [serverEnabled, setServerEnabled] = useState<boolean>(IS_CLIENT_DEV);
  const [traces, setTraces] = useState<AgentTraceRecord[]>([]);
  const [isStreamConnected, setIsStreamConnected] = useState(false);

  const refreshTraces = useCallback(async () => {
    if (!IS_CLIENT_DEV) return;
    try {
      const res = await apiFetch(`${API_BASE}/assistant/traces`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) return;
      const data = (await res.json()) as AgentTraceSnapshotResponse;
      setServerEnabled(Boolean(data.enabled));
      if (data.enabled && Array.isArray(data.traces)) {
        setTraces(data.traces);
      }
    } catch {
      // Ignore transient dev server restart failures
    }
  }, []);

  const clearTraces = useCallback(async () => {
    if (!IS_CLIENT_DEV) return;
    try {
      await apiFetch(`${API_BASE}/assistant/traces`, { method: 'DELETE' });
      setTraces([]);
    } catch {
      // Ignore clear failures
    }
  }, []);

  const replayTrace = useCallback(async (traceId: string): Promise<string | null> => {
    if (!IS_CLIENT_DEV || !traceId) return null;
    try {
      const res = await apiFetch(`${API_BASE}/assistant/traces/${encodeURIComponent(traceId)}/replay`, {
        method: 'POST',
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { replayedTraceId?: string };
      return data.replayedTraceId || null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!IS_CLIENT_DEV) return;

    let closed = false;
    let controller: AbortController | null = null;
    let retryTimer: number | undefined;

    const applyEvent = (event: TraceStreamEvent) => {
      if (event.type === 'snapshot') {
        setServerEnabled(true);
        setTraces(event.traces);
      } else if (event.type === 'upsert') {
        setServerEnabled(true);
        setTraces(prev => mergeUpsertTrace(prev, event.trace));
      } else if (event.type === 'clear') {
        setTraces([]);
      }
    };

    const connect = async () => {
      if (closed) return;
      controller = new AbortController();
      try {
        // fetch-based SSE: unlike EventSource it can carry the access token header.
        const res = await apiFetch(`${API_BASE}/assistant/traces/stream`, {
          headers: { Accept: 'text/event-stream' },
          cache: 'no-store',
          signal: controller.signal
        });
        if (!res.ok || !res.body) throw new Error(`Trace stream unavailable (${res.status})`);
        setIsStreamConnected(true);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.search(/\r?\n\r?\n/);
          while (boundary >= 0) {
            const frame = buffer.slice(0, boundary);
            const separator = /\r?\n\r?\n/.exec(buffer.slice(boundary))?.[0] || '\n\n';
            buffer = buffer.slice(boundary + separator.length);
            const payload = frame
              .split(/\r?\n/)
              .filter(line => line.startsWith('data:'))
              .map(line => line.slice(5).trimStart())
              .join('\n');
            if (payload) {
              try {
                applyEvent(JSON.parse(payload) as TraceStreamEvent);
              } catch {
                // Ignore malformed SSE frames
              }
            }
            boundary = buffer.search(/\r?\n\r?\n/);
          }
        }
      } catch {
        // Handled by the reconnect path below.
      } finally {
        if (!closed) {
          setIsStreamConnected(false);
          retryTimer = window.setTimeout(() => {
            void refreshTraces();
            void connect();
          }, 3000);
        }
      }
    };

    void refreshTraces();
    void connect();

    return () => {
      closed = true;
      controller?.abort();
      setIsStreamConnected(false);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [refreshTraces]);

  const runningCount = useMemo(
    () => traces.filter(t => t.status === 'running').length,
    [traces]
  );

  return {
    enabled: IS_CLIENT_DEV && serverEnabled,
    traces,
    runningCount,
    isStreamConnected,
    refreshTraces,
    clearTraces,
    replayTrace
  };
}
