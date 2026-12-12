/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type {
  ComfyInterruptResult,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiQueuedOutputDescriptor
} from '../../../src/lib/backend/comfyProtocol.ts';
import type { ComfyHttpActionResult } from './gatewayInterface.ts';
import {
  createScopedTimeoutSignal,
  EXECUTION_TIMEOUT_MS,
  isPlainObject,
  PROBE_TIMEOUT_MS
} from './httpHelpers.ts';
import {
  SAFE_CLIENT_ID_RE,
  SAFE_PROMPT_ID_RE,
  sanitizeComfyOutputParams,
  validateComfyUiBaseUrl
} from './urlValidation.ts';

export async function queueComfyPrompt(
  prompt: unknown,
  options?: {
    overrideUrl?: string;
    clientId?: string;
    signal?: AbortSignal;
  }
): Promise<ComfyHttpActionResult<ComfyUiQueuePromptPayload>> {
  const validated = validateComfyUiBaseUrl(options?.overrideUrl);
  if (!validated.ok || !validated.origin) {
    return {
      statusCode: 400,
      payload: { ok: false, error: validated.reason }
    };
  }

  if (options?.clientId !== undefined && !SAFE_CLIENT_ID_RE.test(options.clientId)) {
    return {
      statusCode: 400,
      payload: { ok: false, error: 'clientId 格式无效。' }
    };
  }

  if (!isPlainObject(prompt)) {
    return {
      statusCode: 400,
      payload: { ok: false, error: 'prompt 必须为 ComfyUI API Prompt 节点映射对象。' }
    };
  }

  const nodeEntries = Object.entries(prompt);
  if (nodeEntries.length === 0 || nodeEntries.length > 800) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        error:
          nodeEntries.length === 0 ? '工作流缺少可执行节点。' : '单次提交节点数量超过 800 上限。'
      }
    };
  }

  for (const [nodeId, nodeDef] of nodeEntries) {
    if (
      !nodeId.trim() ||
      !isPlainObject(nodeDef) ||
      typeof nodeDef.class_type !== 'string' ||
      !nodeDef.class_type.trim()
    ) {
      return {
        statusCode: 400,
        payload: {
          ok: false,
          error: `节点 #${nodeId || '?'} 缺少合法的 class_type 定义。`
        }
      };
    }
  }

  const clientId = options?.clientId || `flowlens_${crypto.randomUUID().replace(/-/g, '')}`;
  const scoped = createScopedTimeoutSignal(EXECUTION_TIMEOUT_MS, options?.signal);

  try {
    const res = await fetch(`${validated.origin}/prompt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ prompt, client_id: clientId }),
      signal: scoped.signal
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const upstreamError =
        typeof parsed.error === 'string'
          ? parsed.error
          : isPlainObject(parsed.error) && typeof parsed.error.message === 'string'
          ? parsed.error.message
          : `ComfyUI /prompt 返回 HTTP ${res.status}`;
      return {
        statusCode: res.status >= 400 && res.status < 500 ? 400 : 502,
        payload: {
          ok: false,
          baseUrl: validated.origin,
          error: upstreamError,
          nodeErrors: isPlainObject(parsed.node_errors) ? parsed.node_errors : undefined
        }
      };
    }

    const promptId = typeof parsed.prompt_id === 'string' ? parsed.prompt_id : '';
    if (!promptId || !SAFE_PROMPT_ID_RE.test(promptId)) {
      return {
        statusCode: 502,
        payload: {
          ok: false,
          baseUrl: validated.origin,
          error: 'ComfyUI 未返回有效的 prompt_id。'
        }
      };
    }

    return {
      statusCode: 200,
      payload: {
        ok: true,
        baseUrl: validated.origin,
        promptId,
        clientId,
        number: typeof parsed.number === 'number' ? parsed.number : undefined,
        nodeErrors: isPlainObject(parsed.node_errors) ? parsed.node_errors : undefined
      }
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      statusCode: 502,
      payload: {
        ok: false,
        baseUrl: validated.origin,
        error: isAbort
          ? '推送试跑任务至 ComfyUI 超时，请确认服务正常运行。'
          : err instanceof Error
          ? err.message
          : '无法推送任务到 ComfyUI'
      }
    };
  } finally {
    scoped.cleanup();
  }
}

export async function interruptComfyServer(
  overrideUrl?: string,
  signal?: AbortSignal
): Promise<ComfyHttpActionResult<ComfyInterruptResult>> {
  const validated = validateComfyUiBaseUrl(overrideUrl);
  if (!validated.ok || !validated.origin) {
    return {
      statusCode: 400,
      payload: { ok: false, error: validated.reason }
    };
  }

  const scoped = createScopedTimeoutSignal(PROBE_TIMEOUT_MS, signal);
  try {
    const res = await fetch(`${validated.origin}/interrupt`, {
      method: 'POST',
      signal: scoped.signal
    });
    if (!res.ok) {
      return {
        statusCode: 502,
        payload: {
          ok: false,
          baseUrl: validated.origin,
          error: `ComfyUI /interrupt 返回 HTTP ${res.status}`
        }
      };
    }
    return {
      statusCode: 200,
      payload: { ok: true, baseUrl: validated.origin }
    };
  } catch (err: unknown) {
    return {
      statusCode: 502,
      payload: {
        ok: false,
        baseUrl: validated.origin,
        error: err instanceof Error ? err.message : '中断本机 ComfyUI 任务失败'
      }
    };
  } finally {
    scoped.cleanup();
  }
}

export async function fetchComfyPromptStatus(
  promptId: string,
  overrideUrl?: string,
  signal?: AbortSignal
): Promise<ComfyHttpActionResult<ComfyUiPromptStatusPayload>> {
  const validated = validateComfyUiBaseUrl(overrideUrl);
  if (!validated.ok || !validated.origin) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        promptId,
        status: 'error',
        outputs: [],
        error: validated.reason
      }
    };
  }

  if (!SAFE_PROMPT_ID_RE.test(promptId)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        baseUrl: validated.origin,
        promptId,
        status: 'error',
        outputs: [],
        error: '非法的 promptId 参数格式。'
      }
    };
  }

  const scoped = createScopedTimeoutSignal(PROBE_TIMEOUT_MS, signal);
  try {
    const [historyRes, queueRes] = await Promise.all([
      fetch(`${validated.origin}/history/${encodeURIComponent(promptId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: scoped.signal
      }),
      fetch(`${validated.origin}/queue`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: scoped.signal
      }).catch(() => null)
    ]);

    if (!historyRes.ok) {
      return {
        statusCode: 502,
        payload: {
          ok: false,
          baseUrl: validated.origin,
          promptId,
          status: 'error',
          outputs: [],
          error: `ComfyUI /history 返回 HTTP ${historyRes.status}`
        }
      };
    }

    const historyJson = (await historyRes.json()) as Record<string, unknown>;
    const entry = isPlainObject(historyJson) ? historyJson[promptId] : undefined;

    if (isPlainObject(entry)) {
      const statusObj = isPlainObject(entry.status) ? entry.status : undefined;
      const statusStr = typeof statusObj?.status_str === 'string' ? statusObj.status_str : '';
      if (statusStr === 'error') {
        let errorMsg = 'ComfyUI 执行失败';
        if (Array.isArray(statusObj?.messages)) {
          const errTuple = statusObj.messages.find(
            (m): m is [string, Record<string, unknown>] =>
              Array.isArray(m) && m[0] === 'execution_error' && isPlainObject(m[1])
          );
          if (errTuple && typeof errTuple[1].exception_message === 'string') {
            errorMsg = errTuple[1].exception_message;
          }
        }
        return {
          statusCode: 200,
          payload: {
            ok: true,
            baseUrl: validated.origin,
            promptId,
            status: 'error',
            outputs: [],
            error: errorMsg
          }
        };
      }

      const outputs: ComfyUiQueuedOutputDescriptor[] = [];
      const seenKeys = new Set<string>();
      const rawOutputs = isPlainObject(entry.outputs) ? entry.outputs : {};
      for (const [nodeId, nodeOut] of Object.entries(rawOutputs)) {
        if (!isPlainObject(nodeOut) || !Array.isArray(nodeOut.images)) continue;
        for (const img of nodeOut.images) {
          if (!isPlainObject(img)) continue;
          const sanitized = sanitizeComfyOutputParams({
            filename: img.filename,
            subfolder: img.subfolder,
            type: img.type
          });
          if (!sanitized.ok) continue;
          const key = `${sanitized.type}:${sanitized.subfolder}:${sanitized.filename}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          outputs.push({
            filename: sanitized.filename,
            subfolder: sanitized.subfolder,
            type: sanitized.type,
            nodeId
          });
        }
      }

      return {
        statusCode: 200,
        payload: {
          ok: true,
          baseUrl: validated.origin,
          promptId,
          status: 'completed',
          outputs
        }
      };
    }

    if (queueRes && queueRes.ok) {
      const queueJson = (await queueRes.json()) as Record<string, unknown>;
      const running = Array.isArray(queueJson.queue_running) ? queueJson.queue_running : [];
      if (running.some(item => Array.isArray(item) && String(item[1]) === promptId)) {
        return {
          statusCode: 200,
          payload: {
            ok: true,
            baseUrl: validated.origin,
            promptId,
            status: 'running',
            queuePosition: 0,
            outputs: []
          }
        };
      }
      const pending = Array.isArray(queueJson.queue_pending) ? queueJson.queue_pending : [];
      const pendingIdx = pending.findIndex(
        item => Array.isArray(item) && String(item[1]) === promptId
      );
      if (pendingIdx >= 0) {
        return {
          statusCode: 200,
          payload: {
            ok: true,
            baseUrl: validated.origin,
            promptId,
            status: 'queued',
            queuePosition: pendingIdx + 1,
            outputs: []
          }
        };
      }
    }

    return {
      statusCode: 200,
      payload: {
        ok: true,
        baseUrl: validated.origin,
        promptId,
        status: 'unknown',
        outputs: []
      }
    };
  } catch (err: unknown) {
    return {
      statusCode: 502,
      payload: {
        ok: false,
        baseUrl: validated.origin,
        promptId,
        status: 'error',
        outputs: [],
        error: err instanceof Error ? err.message : '查询 ComfyUI 任务状态失败'
      }
    };
  } finally {
    scoped.cleanup();
  }
}
