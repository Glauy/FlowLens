/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Ephemeral in-memory access token store for shared/cloud deployments protected by
 * server FLOWLENS_ACCESS_TOKEN. Deliberately kept strictly in JS memory — never
 * written to localStorage, sessionStorage, or cookies.
 */
let sessionAccessToken: string | null = null;
let pendingPromptPromise: Promise<string | null> | null = null;
let pendingPromptResolve: ((token: string | null) => void) | null = null;

export const AUTH_REQUIRED_EVENT = 'flowlens:auth-required';

export function getAccessToken(): string | null {
  return sessionAccessToken;
}

export function setAccessToken(token: string | null): void {
  const clean = (token || '').trim();
  sessionAccessToken = clean.length > 0 ? clean : null;
}

export function clearAccessToken(): void {
  sessionAccessToken = null;
}

export function resolveAccessTokenPrompt(token: string | null): void {
  if (token && token.trim()) {
    setAccessToken(token);
  }
  const resolver = pendingPromptResolve;
  pendingPromptResolve = null;
  pendingPromptPromise = null;
  resolver?.(token && token.trim() ? token.trim() : null);
}

export function requestAccessTokenFromUser(reason?: string): Promise<string | null> {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (pendingPromptPromise) {
    return pendingPromptPromise;
  }

  pendingPromptPromise = new Promise<string | null>(resolve => {
    pendingPromptResolve = resolve;
    window.dispatchEvent(
      new CustomEvent<{ reason?: string }>(AUTH_REQUIRED_EVENT, {
        detail: { reason }
      })
    );
  });

  return pendingPromptPromise;
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(init?.headers || undefined);
    if (token && !headers.has('X-FlowLens-Token') && !headers.has('Authorization')) {
      headers.set('X-FlowLens-Token', token);
    }
    return headers;
  };

  const res = await fetch(input, {
    ...init,
    headers: buildHeaders(sessionAccessToken)
  });

  if (res.status !== 401 || init?.signal?.aborted) {
    return res;
  }

  const entered = await requestAccessTokenFromUser(
    sessionAccessToken ? '口令无效或已更新，请重新输入访问口令。' : '当前服务已开启访问口令保护。'
  );
  if (!entered || init?.signal?.aborted) {
    return res;
  }

  return fetch(input, {
    ...init,
    headers: buildHeaders(entered)
  });
}
