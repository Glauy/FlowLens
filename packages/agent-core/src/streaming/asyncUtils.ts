/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Small, framework-agnostic async primitives shared by agent runtime adapters.
 * These helpers intentionally avoid FlowLens-specific concepts so other agent
 * products can reuse the same streaming/transport layer.
 */

export function createAbortError(message = 'OPENCODE_ABORTED'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' ||
      error.message === 'OPENCODE_ABORTED' ||
      error.message === 'ABORTED')
  );
}

export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? createAbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason ?? createAbortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Combine several signals into one. Returns the original signal when only one
 * signal is supplied so callers do not pay for an extra controller.
 */
export function combineSignals(...signals: Array<AbortSignal | undefined>): AbortSignal {
  const active = signals.filter((signal): signal is AbortSignal => Boolean(signal));
  if (active.length === 0) return new AbortController().signal;
  if (active.length === 1) return active[0];
  return AbortSignal.any(active);
}

export function withTimeoutSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(createAbortError()), timeoutMs);
  let disposed = false;
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };
}

/**
 * Resolve with `{ timeout: true }` when a promise does not settle in time.
 * The timer is always cleared, so repeated calls do not leak timers.
 */
export function waitForPromise<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T | { timeout: true }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
