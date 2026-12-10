/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import WebSocket from 'ws';
import type { ComfyExecutionSseEvent } from '../../../src/lib/backend/comfyProtocol.ts';
import {
  SAFE_CLIENT_ID_RE,
  SAFE_PROMPT_ID_RE,
  sanitizeComfyOutputParams,
  toComfyWsOrigin,
  validateComfyUiBaseUrl
} from './urlValidation.ts';

const WS_BRIDGE_IDLE_TIMEOUT_MS = 5 * 60_000;
const HEARTBEAT_INTERVAL_MS = 15_000;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Pure ComfyUI WebSocket JSON frame normalizer.
 * Converts upstream ComfyUI messages (`status`, `execution_start`, `executing`,
 * `progress`, `execution_cached`, `executed`, `execution_error`, `execution_success`)
 * into canonical language-agnostic SSE frames (`ComfyExecutionSseEvent`).
 */
export function parseComfyWsMessage(
  rawText: string,
  filterPromptId?: string
): ComfyExecutionSseEvent[] {
  let msg: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!isPlainObject(parsed)) return [];
    msg = parsed;
  } catch {
    return [];
  }

  const msgType = typeof msg.type === 'string' ? msg.type : '';
  const data = isPlainObject(msg.data) ? msg.data : {};
  const msgPromptId = typeof data.prompt_id === 'string' ? data.prompt_id : undefined;

  if (filterPromptId && msgPromptId && msgPromptId !== filterPromptId) {
    return [];
  }

  if (msgType === 'status') {
    const execInfo = isPlainObject(data.status) && isPlainObject(data.status.exec_info)
      ? data.status.exec_info
      : {};
    const queueRemaining =
      typeof execInfo.queue_remaining === 'number' ? execInfo.queue_remaining : 0;
    return [
      {
        event: 'status',
        queueRemaining,
        ...(msgPromptId ? { promptId: msgPromptId } : {})
      }
    ];
  }

  if (msgType === 'execution_start') {
    return [
      {
        event: 'execution_start',
        ...(msgPromptId ? { promptId: msgPromptId } : {})
      }
    ];
  }

  if (msgType === 'execution_cached') {
    const nodes = Array.isArray(data.nodes)
      ? data.nodes.map(n => String(n)).filter(Boolean)
      : [];
    return [
      {
        event: 'execution_cached',
        ...(msgPromptId ? { promptId: msgPromptId } : {}),
        nodes
      }
    ];
  }

  if (msgType === 'executing') {
    const rawNode = data.node;
    const nodeId = rawNode === null || rawNode === undefined ? null : String(rawNode);
    const events: ComfyExecutionSseEvent[] = [
      {
        event: 'executing',
        ...(msgPromptId ? { promptId: msgPromptId } : {}),
        nodeId
      }
    ];
    // ComfyUI emits `{ node: null, prompt_id }` when graph execution finishes
    if (nodeId === null && msgPromptId) {
      events.push({ event: 'completed', promptId: msgPromptId });
    }
    return events;
  }

  if (msgType === 'progress') {
    const value = typeof data.value === 'number' ? data.value : 0;
    const max = typeof data.max === 'number' && data.max > 0 ? data.max : 1;
    const nodeId = data.node !== undefined && data.node !== null ? String(data.node) : undefined;
    return [
      {
        event: 'progress',
        ...(msgPromptId ? { promptId: msgPromptId } : {}),
        ...(nodeId ? { nodeId } : {}),
        value,
        max
      }
    ];
  }

  if (msgType === 'executed') {
    const nodeId = data.node !== undefined && data.node !== null ? String(data.node) : '';
    const outObj = isPlainObject(data.output) ? data.output : {};
    const images = Array.isArray(outObj.images) ? outObj.images : [];
    const safeOutputs: Array<{ filename: string; subfolder: string; type: 'output' | 'temp' | 'input' }> = [];

    for (const img of images) {
      if (!isPlainObject(img)) continue;
      const sanitized = sanitizeComfyOutputParams({
        filename: img.filename,
        subfolder: img.subfolder,
        type: img.type
      });
      if (sanitized.ok) {
        safeOutputs.push({
          filename: sanitized.filename,
          subfolder: sanitized.subfolder,
          type: sanitized.type
        });
      }
    }

    return [
      {
        event: 'executed',
        ...(msgPromptId ? { promptId: msgPromptId } : {}),
        nodeId,
        outputs: safeOutputs
      }
    ];
  }

  if (msgType === 'execution_success') {
    return [
      {
        event: 'completed',
        ...(msgPromptId ? { promptId: msgPromptId } : {})
      }
    ];
  }

  if (msgType === 'execution_error') {
    return [
      {
        event: 'error',
        ...(msgPromptId ? { promptId: msgPromptId } : {}),
        ...(data.node_id !== undefined ? { nodeId: String(data.node_id) } : {}),
        ...(typeof data.node_type === 'string' ? { nodeType: data.node_type } : {}),
        message:
          typeof data.exception_message === 'string' && data.exception_message.trim()
            ? data.exception_message.trim()
            : 'ComfyUI 节点执行发生错误'
      }
    ];
  }

  return [];
}

export interface ComfyWsBridgeOptions {
  comfyUrl?: string;
  clientId: string;
  promptId?: string;
  signal: AbortSignal;
  onEvent: (ev: ComfyExecutionSseEvent) => void;
  onClose: () => void;
}

export function startComfyWsBridge(options: ComfyWsBridgeOptions): { ok: true } | { ok: false; error: string } {
  if (!SAFE_CLIENT_ID_RE.test(options.clientId)) {
    return { ok: false, error: 'clientId 格式无效，必须以 flowlens_ 开头。' };
  }
  if (options.promptId && !SAFE_PROMPT_ID_RE.test(options.promptId)) {
    return { ok: false, error: 'promptId 格式无效。' };
  }

  const validated = validateComfyUiBaseUrl(options.comfyUrl);
  if (!validated.ok || !validated.origin) {
    return { ok: false, error: validated.reason || '未配置合法 ComfyUI 地址' };
  }

  const wsOrigin = toComfyWsOrigin(validated.origin);
  const wsUrl = `${wsOrigin}/ws?clientId=${encodeURIComponent(options.clientId)}`;

  let closed = false;
  const ws = new WebSocket(wsUrl);

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const cleanup = (notifyClose: boolean) => {
    if (closed) return;
    closed = true;
    if (idleTimer) clearTimeout(idleTimer);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    options.signal.removeEventListener('abort', onAbort);
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    } catch {
      // Best-effort WS close
    }
    if (notifyClose) {
      options.onClose();
    }
  };

  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      cleanup(true);
    }, WS_BRIDGE_IDLE_TIMEOUT_MS);
  };

  const onAbort = () => cleanup(true);
  options.signal.addEventListener('abort', onAbort, { once: true });
  resetIdleTimer();

  heartbeatTimer = setInterval(() => {
    if (!closed) {
      options.onEvent({ event: 'heartbeat', ts: Date.now() });
    }
  }, HEARTBEAT_INTERVAL_MS);

  ws.on('message', (data, isBinary) => {
    if (closed || isBinary) return;
    resetIdleTimer();
    const rawText = typeof data === 'string' ? data : data.toString('utf8');
    const frames = parseComfyWsMessage(rawText, options.promptId);
    for (const frame of frames) {
      options.onEvent(frame);
      if (frame.event === 'completed' || frame.event === 'error') {
        // Give any trailing executed frames a brief tick before closing cleanly
        setTimeout(() => cleanup(true), 120);
      }
    }
  });

  ws.on('error', err => {
    if (closed) return;
    options.onEvent({
      event: 'error',
      ...(options.promptId ? { promptId: options.promptId } : {}),
      message: err instanceof Error ? err.message : '无法建立本机 ComfyUI WebSocket 实时事件连接'
    });
    cleanup(true);
  });

  ws.on('close', () => {
    cleanup(true);
  });

  return { ok: true };
}
