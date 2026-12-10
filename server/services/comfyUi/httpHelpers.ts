/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const PROBE_TIMEOUT_MS = 6_000;
export const EXECUTION_TIMEOUT_MS = 15_000;
export const MAX_RESPONSE_BYTES = 18 * 1024 * 1024;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function createScopedTimeoutSignal(
  timeoutMs: number,
  callerSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  };
}

export async function fetchPinnedJson<T>(
  origin: string,
  pinnedPath: '/object_info' | '/system_stats',
  signal?: AbortSignal
): Promise<T> {
  const scoped = createScopedTimeoutSignal(PROBE_TIMEOUT_MS, signal);
  try {
    const res = await fetch(`${origin}${pinnedPath}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: scoped.signal
    });
    if (!res.ok) {
      throw new Error(`ComfyUI ${pinnedPath} 返回 HTTP ${res.status}`);
    }
    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > MAX_RESPONSE_BYTES) {
      throw new Error(`ComfyUI ${pinnedPath} 响应体超过上限`);
    }
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) {
      throw new Error(`ComfyUI ${pinnedPath} 响应体超过上限`);
    }
    return JSON.parse(text) as T;
  } finally {
    scoped.cleanup();
  }
}
