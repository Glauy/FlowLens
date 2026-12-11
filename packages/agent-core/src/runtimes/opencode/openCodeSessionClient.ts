/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic OpenCode v2 HTTP session client.
 *
 * This module knows the OpenCode HTTP API but nothing about FlowLens,
 * ComfyUI, proposals or UI. Keep it reusable by other products.
 */

import { withTimeoutSignal } from '../../streaming/asyncUtils.ts';

export interface OpenCodePermissionRule {
  action: string;
  resource: string;
  effect: 'allow' | 'deny' | 'ask';
}

export interface OpenCodeModelRef {
  providerID: string;
  id: string;
  variant?: string;
}

export interface OpenCodePromptFile {
  uri: string;
  name?: string;
  description?: string;
}

export interface OpenCodeCreateSessionInput {
  title: string;
  agent?: string;
  model?: OpenCodeModelRef;
  workspace: string;
  permissions?: OpenCodePermissionRule[];
}

export interface OpenCodePromptInput {
  text: string;
  files?: OpenCodePromptFile[];
}

export interface OpenCodeMessagePart {
  type?: string;
  text?: string;
  [key: string]: unknown;
}

export interface OpenCodeMessage {
  id?: string;
  type?: string;
  time?: {
    created?: number;
    completed?: number;
  };
  content?: OpenCodeMessagePart[];
  finish?: string;
  error?: unknown;
  text?: string;
}

export interface OpenCodePromptResult {
  messageId?: string;
  createdAt: number;
}

export class OpenCodeApiError extends Error {
  readonly status: number;
  readonly path: string;
  readonly body: string;

  constructor(path: string, status: number, body: string) {
    super(`OpenCode ${path} -> HTTP ${status}${body ? `: ${body.slice(0, 300)}` : ''}`);
    this.name = 'OpenCodeApiError';
    this.path = path;
    this.status = status;
    this.body = body;
  }
}

export interface OpenCodeSessionClientOptions {
  baseUrl: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  /** Timeout for ordinary REST calls (not the long-running wait endpoint). */
  requestTimeoutMs?: number;
}

export class OpenCodeSessionClient {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof fetch;
  private readonly requestTimeoutMs: number;

  constructor(options: OpenCodeSessionClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.headers = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    this.fetchImpl = options.fetchImpl || fetch;
    this.requestTimeoutMs =
      Number.isFinite(options.requestTimeoutMs) && (options.requestTimeoutMs as number) > 0
        ? Math.min(options.requestTimeoutMs as number, 10 * 60 * 1000)
        : 60_000;
  }

  async request(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
    const timeout = withTimeoutSignal(signal, this.requestTimeoutMs);
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          ...this.headers,
          ...(init.headers || {})
        },
        signal: timeout.signal
      });
    } finally {
      timeout.dispose();
    }
  }

  async createSession(
    input: OpenCodeCreateSessionInput,
    signal?: AbortSignal
  ): Promise<string> {
    const res = await this.request(
      '/api/session',
      {
        method: 'POST',
        body: JSON.stringify({
          title: input.title,
          ...(input.agent ? { agent: input.agent } : {}),
          ...(input.model ? { model: input.model } : {}),
          location: { directory: input.workspace },
          ...(input.permissions ? { permissions: input.permissions } : {})
        })
      },
      signal
    );
    if (!res.ok) {
      throw new OpenCodeApiError('/api/session', res.status, await this.readBody(res));
    }
    const payload = (await res.json()) as { data?: { id?: string } };
    const sessionId = payload?.data?.id;
    if (!sessionId) {
      throw new OpenCodeApiError('/api/session', res.status, 'missing session.id');
    }
    return sessionId;
  }

  async putInstruction(
    sessionId: string,
    key: string,
    value: string,
    signal?: AbortSignal
  ): Promise<boolean> {
    const res = await this.request(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ value })
      },
      signal
    );
    if (res.status === 404) return false;
    if (!res.ok) {
      throw new OpenCodeApiError(
        `/api/experimental/session/${sessionId}/instructions/entries/${key}`,
        res.status,
        await this.readBody(res)
      );
    }
    return true;
  }

  async prompt(
    sessionId: string,
    input: OpenCodePromptInput,
    signal?: AbortSignal
  ): Promise<OpenCodePromptResult> {
    const res = await this.request(
      `/api/session/${encodeURIComponent(sessionId)}/prompt`,
      {
        method: 'POST',
        body: JSON.stringify({
          text: input.text,
          ...(input.files && input.files.length > 0 ? { files: input.files } : {})
        })
      },
      signal
    );
    if (!res.ok) {
      throw new OpenCodeApiError(
        `/api/session/${sessionId}/prompt`,
        res.status,
        await this.readBody(res)
      );
    }
    const payload = (await res.json().catch(() => null)) as {
      data?: { id?: string; time?: { created?: number } };
    } | null;
    return {
      messageId: payload?.data?.id,
      createdAt: payload?.data?.time?.created ?? Date.now()
    };
  }

  /** Resolves true when the session becomes idle, false when unsupported (404). */
  async wait(sessionId: string, signal?: AbortSignal): Promise<boolean> {
    const res = await this.request(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/wait`,
      { method: 'POST' },
      signal
    );
    if (res.status === 404) return false;
    if (!res.ok) {
      throw new OpenCodeApiError(
        `/api/experimental/session/${sessionId}/wait`,
        res.status,
        await this.readBody(res)
      );
    }
    return true;
  }

  async listMessages(
    sessionId: string,
    signal?: AbortSignal
  ): Promise<OpenCodeMessage[]> {
    const res = await this.request(
      `/api/session/${encodeURIComponent(sessionId)}/message?order=desc&limit=100`,
      { method: 'GET' },
      signal
    );
    if (!res.ok) {
      throw new OpenCodeApiError(
        `/api/session/${sessionId}/message`,
        res.status,
        await this.readBody(res)
      );
    }
    const payload = (await res.json()) as { data?: OpenCodeMessage[] };
    return Array.isArray(payload?.data) ? payload.data : [];
  }

  async interrupt(sessionId: string): Promise<void> {
    try {
      const res = await this.request(
        `/api/session/${encodeURIComponent(sessionId)}/interrupt`,
        { method: 'POST' },
        undefined
      );
      if (!res.ok && res.status !== 404) {
        // Best-effort cleanup; do not throw.
      }
    } catch {
      // Best-effort cleanup only.
    }
  }

  private async readBody(res: Response): Promise<string> {
    try {
      return (await res.text()).trim().slice(0, 600);
    } catch {
      return '';
    }
  }
}
