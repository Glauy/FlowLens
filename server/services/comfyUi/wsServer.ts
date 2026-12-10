/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { ComfyExecutionMode } from '../../../src/lib/backend/comfyProtocol.ts';
import { isAccessTokenRequired, verifyAccessToken } from '../../config/accessAuth.ts';
import type { IComfyUiGateway } from './gatewayInterface.ts';
import { resolveComfyUiGateway } from './gatewayRegistry.ts';

export const COMFY_WS_PATH = '/api/v1/comfyui/ws';
const AUTH_HANDSHAKE_TIMEOUT_MS = 5_000;

export interface AttachComfyWsOptions {
  gatewayOverrides?: Partial<Record<ComfyExecutionMode, IComfyUiGateway>>;
}

function extractUpgradeHeaderToken(req: http.IncomingMessage): string {
  const rawAuth = req.headers.authorization;
  if (typeof rawAuth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(rawAuth.trim());
    if (match && match[1]) return match[1].trim();
  }
  const rawToken = req.headers['x-flowlens-token'];
  if (typeof rawToken === 'string') return rawToken.trim();
  return '';
}

/**
 * Attaches a real WebSocket push endpoint (`WS /api/v1/comfyui/ws`) on the main
 * HTTP server (same port 3000) serving unified ComfyUI execution events for both
 * `mode=sim` (Backend Simulator) and `mode=live` (Upstream Local ComfyUI bridge).
 */
export function attachComfyWsServer(
  httpServer: http.Server,
  options?: AttachComfyWsOptions
): () => void {
  const wss = new WebSocketServer({ noServer: true });

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let urlObj: URL;
    try {
      urlObj = new URL(req.url || '/', 'http://localhost');
    } catch {
      return;
    }
    if (urlObj.pathname !== COMFY_WS_PATH) {
      return;
    }

    wss.handleUpgrade(req, socket, head, ws => {
      wss.emit('connection', ws, req, urlObj);
    });
  };

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage, urlObj: URL) => {
    const clientId = (urlObj.searchParams.get('clientId') || '').trim();
    const promptIdRaw = (urlObj.searchParams.get('promptId') || '').trim();
    const promptId = promptIdRaw || undefined;
    const comfyUrlRaw = urlObj.searchParams.get('comfyUrl');
    const comfyUrl = comfyUrlRaw && comfyUrlRaw.trim() ? comfyUrlRaw.trim() : undefined;
    const { gateway } = resolveComfyUiGateway(
      urlObj.searchParams.get('mode'),
      options?.gatewayOverrides
    );

    const abortController = new AbortController();
    let started = false;
    let closed = false;
    let authTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (closeCode?: number, closeReason?: string) => {
      if (closed) return;
      closed = true;
      if (authTimer) {
        clearTimeout(authTimer);
        authTimer = null;
      }
      abortController.abort();
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(closeCode, closeReason);
        }
      } catch {
        // Ignore close errors
      }
    };

    const startSubscription = () => {
      if (started || closed) return;
      started = true;
      if (authTimer) {
        clearTimeout(authTimer);
        authTimer = null;
      }

      const sub = gateway.subscribeEvents({
        comfyUrl,
        clientId,
        promptId,
        signal: abortController.signal,
        onEvent: ev => {
          if (closed || ws.readyState !== WebSocket.OPEN) return;
          ws.send(JSON.stringify(ev));
          if (ev.event === 'completed' || ev.event === 'error') {
            setTimeout(() => cleanup(1000, 'execution_finished'), 120);
          }
        },
        onClose: () => cleanup(1000, 'upstream_closed')
      });

      if (!sub.ok) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              event: 'error',
              ...(promptId ? { promptId } : {}),
              message: sub.error
            })
          );
        }
        cleanup(4400, 'invalid_params');
      }
    };

    ws.on('close', () => cleanup());
    ws.on('error', () => cleanup());

    ws.on('message', rawData => {
      if (closed) return;
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
      let parsed: Record<string, unknown> | null = null;
      try {
        const obj = JSON.parse(text) as unknown;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsed = obj as Record<string, unknown>;
        }
      } catch {
        return;
      }
      if (!parsed) return;

      if (parsed.type === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event: 'heartbeat', ts: Date.now() }));
        }
        return;
      }

      if (!started && parsed.type === 'auth') {
        const token = typeof parsed.token === 'string' ? parsed.token : '';
        if (verifyAccessToken(token)) {
          startSubscription();
        } else {
          cleanup(4401, 'unauthorized');
        }
      }
    });

    if (!isAccessTokenRequired()) {
      startSubscription();
      return;
    }

    const headerToken = extractUpgradeHeaderToken(req);
    if (headerToken && verifyAccessToken(headerToken)) {
      startSubscription();
      return;
    }

    // Wait briefly for in-band first-frame `{ type: 'auth', token }` so secrets never enter URL queries
    authTimer = setTimeout(() => {
      if (!started) cleanup(4401, 'auth_timeout');
    }, AUTH_HANDSHAKE_TIMEOUT_MS);
  });

  httpServer.on('upgrade', handleUpgrade);

  return () => {
    httpServer.off('upgrade', handleUpgrade);
    for (const client of wss.clients) {
      try {
        client.close(1001, 'server_shutdown');
      } catch {
        // Ignore
      }
    }
    wss.close();
  };
}
