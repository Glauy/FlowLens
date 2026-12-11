/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';
import { getActiveAgentRuntimeId } from './runtimeRegistry.ts';

export function getConfiguredPythonBackendUrl(): string {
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
 * True when Node is explicitly running in Python FastAPI Gateway mode (`AGENT_RUNTIME=python-proxy`)
 * with a valid `PYTHON_BACKEND_URL` configured. In this mode, all assistant governance, trace,
 * eval, and LLM routes forward transparently to Python to avoid Node/Python split-brain.
 */
export function isPythonProxyActive(): boolean {
  return getActiveAgentRuntimeId() === 'python-proxy' && Boolean(getConfiguredPythonBackendUrl());
}

/**
 * Forward an Express request (JSON or SSE stream) to the configured Python FastAPI backend.
 * Preserves HTTP method, query string, JSON body, content-type, status code, and abort lifecycle.
 */
export async function forwardRequestToPythonBackend(
  req: express.Request,
  res: express.Response,
  mountPrefix: string
): Promise<void> {
  const base = getConfiguredPythonBackendUrl();
  if (!base) {
    res.status(503).json({
      code: 'PYTHON_BACKEND_NOT_CONFIGURED',
      error: 'AGENT_RUNTIME=python-proxy 已启用，但尚未配置合法的 PYTHON_BACKEND_URL。'
    });
    return;
  }

  const normalizedPrefix = mountPrefix.replace(/\/+$/, '');
  const subPath = req.url.startsWith('/') ? req.url : `/${req.url}`;
  const targetUrl = `${base}${normalizedPrefix}${subPath}`;

  const controller = new AbortController();
  const isSseRoute =
    req.headers.accept?.includes('text/event-stream') ||
    subPath.startsWith('/traces/stream') ||
    (req.method.toUpperCase() === 'POST' && subPath.startsWith('/tasks'));

  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  const timeoutMs = isSseRoute ? 0 : 45_000;
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const method = req.method.toUpperCase();
    const headers: Record<string, string> = {};
    if (req.headers.accept) {
      headers['Accept'] = String(req.headers.accept);
    }
    if (req.headers['x-request-id']) {
      headers['X-Request-Id'] = String(req.headers['x-request-id']);
    }

    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      if (req.body !== undefined) {
        body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      }
    }

    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      signal: controller.signal
    });

    const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);

    if (contentType.includes('text/event-stream') && upstream.body) {
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done || controller.signal.aborted || res.writableEnded) break;
          if (value && value.byteLength > 0) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
        if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    const payloadText = await upstream.text();
    res.send(payloadText);
  } catch (err: unknown) {
    if (controller.signal.aborted && res.writableEnded) return;
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    if (!res.headersSent) {
      res.status(isTimeout ? 504 : 502).json({
        code: isTimeout ? 'PYTHON_PROXY_TIMEOUT' : 'PYTHON_PROXY_UNREACHABLE',
        error: isTimeout
          ? `Python FastAPI 代理请求超时 (${normalizedPrefix}${subPath})`
          : `无法连接 Python FastAPI 后端 (${err instanceof Error ? err.message : '网络异常'})`
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Express middleware that transparently forwards all requests under `mountPrefix`
 * to PYTHON_BACKEND_URL when `AGENT_RUNTIME=python-proxy` is active, and passes
 * through with zero overhead in local Node runtimes.
 */
export function createPythonProxyMiddleware(mountPrefix: string): express.RequestHandler {
  return (req, res, next) => {
    if (!isPythonProxyActive()) {
      next();
      return;
    }
    void forwardRequestToPythonBackend(req, res, mountPrefix);
  };
}
