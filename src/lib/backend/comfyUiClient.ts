/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../types/workflow';
import { apiFetch, getAccessToken } from '../accessToken';
import type {
  ComfyExecutionMode,
  ComfyExecutionSseEvent,
  ComfyInterruptResult,
  ComfyObjectInfoSummaryPayload,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiQueuedOutputDescriptor,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload,
  ComfyUploadImageResult
} from './comfyProtocol';

export type {
  ComfyExecutionMode,
  ComfyExecutionSseEvent,
  ComfyInterruptResult,
  ComfyObjectInfoCatalogNode,
  ComfyObjectInfoSummaryPayload,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiQueuedOutputDescriptor,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload,
  ComfyUploadImageResult,
  LiveComfyExecutionState
} from './comfyProtocol';

export function createComfyClientId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `flowlens_${rand.slice(0, 32)}`;
}

export async function probeLocalComfyUiStatus(
  comfyUrl?: string,
  forceRefresh = false,
  mode: ComfyExecutionMode = 'live'
): Promise<ComfyUiStatusPayload> {
  const res = await apiFetch('/api/v1/comfyui/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      ...(comfyUrl && comfyUrl.trim() ? { comfyUrl: comfyUrl.trim() } : {}),
      forceRefresh
    })
  });
  const data = (await res.json()) as ComfyUiStatusPayload & { error?: string };
  if (!res.ok) {
    return {
      connected: false,
      mode,
      installedNodeCount: 0,
      installedModelCounts: {},
      error: data.error || `请求失败 (HTTP ${res.status})`
    };
  }
  return data;
}

export async function fetchComfyUiObjectInfoSummary(
  comfyUrl?: string,
  forceRefresh = false,
  mode: ComfyExecutionMode = 'live'
): Promise<ComfyObjectInfoSummaryPayload> {
  const query = new URLSearchParams();
  query.set('mode', mode);
  if (comfyUrl && comfyUrl.trim()) {
    query.set('comfyUrl', comfyUrl.trim());
  }
  if (forceRefresh) {
    query.set('forceRefresh', '1');
  }
  const res = await apiFetch(`/api/v1/comfyui/object-info/summary?${query.toString()}`, {
    method: 'GET'
  });
  const data = (await res.json()) as ComfyObjectInfoSummaryPayload & { error?: string };
  if (!res.ok) {
    return {
      connected: false,
      mode,
      totalNodeCount: 0,
      categories: [],
      nodes: [],
      error: data.error || `读取 ComfyUI 节点目录失败 (HTTP ${res.status})`
    };
  }
  return data;
}

export async function verifyWorkflowWithLocalComfyUi(
  rawWorkflow: ComfyWorkflowRaw,
  comfyUrl?: string,
  mode: ComfyExecutionMode = 'live'
): Promise<ComfyUiVerificationPayload> {
  const res = await apiFetch('/api/v1/comfyui/verify-workflow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      rawWorkflow,
      ...(comfyUrl && comfyUrl.trim() ? { comfyUrl: comfyUrl.trim() } : {})
    })
  });
  const data = (await res.json()) as ComfyUiVerificationPayload & { error?: string };
  if (!res.ok) {
    return {
      connected: false,
      mode,
      totalUniqueNodeTypes: 0,
      installedNodes: [],
      missingNodes: [],
      installedModels: [],
      missingModels: [],
      summary: data.error || `请求失败 (HTTP ${res.status})`,
      error: data.error || `HTTP ${res.status}`
    };
  }
  return data;
}

export async function uploadInputImageToLocalComfyUi(params: {
  filename: string;
  dataUrl: string;
  subfolder?: string;
  overwrite?: boolean;
  comfyUrl?: string;
  mode?: ComfyExecutionMode;
  signal?: AbortSignal;
}): Promise<ComfyUploadImageResult> {
  const mode = params.mode ?? 'live';
  const res = await apiFetch('/api/v1/comfyui/upload-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      filename: params.filename,
      dataUrl: params.dataUrl,
      ...(params.subfolder ? { subfolder: params.subfolder } : {}),
      ...(params.overwrite !== undefined ? { overwrite: params.overwrite } : {}),
      ...(params.comfyUrl && params.comfyUrl.trim() ? { comfyUrl: params.comfyUrl.trim() } : {})
    }),
    signal: params.signal
  });
  const data = (await res.json()) as ComfyUploadImageResult & { error?: string };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      mode,
      baseUrl: data.baseUrl,
      error: data.error || `上传输入图像失败 (HTTP ${res.status})`
    };
  }
  return data;
}

export async function queuePromptToLocalComfyUi(
  prompt: Record<string, unknown>,
  comfyUrl?: string,
  signal?: AbortSignal,
  clientId?: string,
  options?: {
    mode?: ComfyExecutionMode;
    speed?: number;
    useCache?: boolean;
  }
): Promise<ComfyUiQueuePromptPayload> {
  const mode = options?.mode ?? 'live';
  const res = await apiFetch('/api/v1/comfyui/queue-prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      prompt,
      ...(clientId ? { clientId } : {}),
      ...(options?.speed !== undefined ? { speed: options.speed } : {}),
      ...(options?.useCache !== undefined ? { useCache: options.useCache } : {}),
      ...(comfyUrl && comfyUrl.trim() ? { comfyUrl: comfyUrl.trim() } : {})
    }),
    signal
  });
  const data = (await res.json()) as ComfyUiQueuePromptPayload & { error?: string };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      mode,
      baseUrl: data.baseUrl,
      nodeErrors: data.nodeErrors,
      error: data.error || `提交运行任务失败 (HTTP ${res.status})`
    };
  }
  return data;
}

export async function interruptLocalComfyUi(
  comfyUrl?: string,
  signal?: AbortSignal,
  options?: { mode?: ComfyExecutionMode; promptId?: string }
): Promise<ComfyInterruptResult> {
  const mode = options?.mode ?? 'live';
  const res = await apiFetch('/api/v1/comfyui/interrupt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      ...(options?.promptId ? { promptId: options.promptId } : {}),
      ...(comfyUrl && comfyUrl.trim() ? { comfyUrl: comfyUrl.trim() } : {})
    }),
    signal
  });
  const data = (await res.json()) as ComfyInterruptResult & { error?: string };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      mode,
      baseUrl: data.baseUrl,
      error: data.error || `中断执行失败 (HTTP ${res.status})`
    };
  }
  return data;
}

export async function getLocalComfyUiPromptStatus(
  promptId: string,
  comfyUrl?: string,
  signal?: AbortSignal,
  mode: ComfyExecutionMode = 'live'
): Promise<ComfyUiPromptStatusPayload> {
  const query = new URLSearchParams();
  query.set('mode', mode);
  if (comfyUrl && comfyUrl.trim()) {
    query.set('comfyUrl', comfyUrl.trim());
  }
  const res = await apiFetch(
    `/api/v1/comfyui/prompt-status/${encodeURIComponent(promptId)}?${query.toString()}`,
    {
      method: 'GET',
      signal
    }
  );
  const data = (await res.json()) as ComfyUiPromptStatusPayload & { error?: string };
  if (!res.ok) {
    return {
      ok: false,
      mode,
      promptId,
      status: 'error',
      outputs: [],
      error: data.error || `查询执行状态失败 (HTTP ${res.status})`
    };
  }
  return data;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('读取图像数据失败'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Resolves either an inline `data:image/...` URL or a workspace binary route (`/api/v1/storage/assets/.../content`)
 * into a base64 `dataUrl` suitable for uploading to ComfyUI.
 */
export async function resolveAssetInlineDataUrl(
  rawUrl: string,
  signal?: AbortSignal
): Promise<string> {
  if (rawUrl.startsWith('data:')) {
    return rawUrl;
  }
  if (!rawUrl.startsWith('/api/')) {
    throw new Error('仅支持上传工作区内联或本地托管的图像资源');
  }
  const res = await apiFetch(rawUrl, { method: 'GET', signal });
  if (!res.ok) {
    throw new Error(`读取关联输入底图失败 (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  return blobToDataUrl(blob);
}

export async function fetchLocalComfyUiOutputDataUrl(
  output: ComfyUiQueuedOutputDescriptor,
  comfyUrl?: string,
  signal?: AbortSignal,
  mode: ComfyExecutionMode = 'live'
): Promise<{
  filename: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  nodeId?: string;
}> {
  const query = new URLSearchParams({
    mode,
    filename: output.filename,
    subfolder: output.subfolder || '',
    type: output.type || 'output'
  });
  if (comfyUrl && comfyUrl.trim()) {
    query.set('comfyUrl', comfyUrl.trim());
  }
  const res = await apiFetch(`/api/v1/comfyui/output-image?${query.toString()}`, {
    method: 'GET',
    signal
  });
  if (!res.ok) {
    let errMsg = `拉取出图失败 (HTTP ${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload?.error) errMsg = payload.error;
    } catch {
      // Ignore parse error on non-JSON body
    }
    throw new Error(errMsg);
  }
  const blob = await res.blob();
  const dataUrl = await blobToDataUrl(blob);
  return {
    filename: output.filename,
    mimeType: blob.type || 'image/png',
    size: blob.size,
    dataUrl,
    nodeId: output.nodeId
  };
}

async function subscribeViaSseFallback(params: {
  query: URLSearchParams;
  signal: AbortSignal;
  onEvent: (ev: ComfyExecutionSseEvent) => void;
  onError?: (err: Error) => void;
}): Promise<void> {
  try {
    const res = await apiFetch(`/api/v1/comfyui/events?${params.query.toString()}`, {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal: params.signal
    });

    if (!res.ok || !res.body) {
      let msg = `SSE 事件连接失败 (HTTP ${res.status})`;
      try {
        const parsed = (await res.json()) as { error?: string };
        if (parsed?.error) msg = parsed.error;
      } catch {
        // Ignore
      }
      params.onError?.(new Error(msg));
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (!params.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const lines = chunk.split(/\r?\n/);
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const ev = JSON.parse(jsonStr) as ComfyExecutionSseEvent;
            params.onEvent(ev);
          } catch {
            // Ignore malformed SSE line
          }
        }
      }
    }
  } catch (err: unknown) {
    if (params.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return;
    }
    params.onError?.(err instanceof Error ? err : new Error('ComfyUI 实时事件流断开'));
  }
}

export async function subscribeComfyUiExecutionEvents(params: {
  clientId: string;
  promptId?: string;
  comfyUrl?: string;
  mode?: ComfyExecutionMode;
  signal: AbortSignal;
  onEvent: (ev: ComfyExecutionSseEvent) => void;
  onError?: (err: Error) => void;
}): Promise<void> {
  const mode = params.mode ?? 'live';
  const query = new URLSearchParams({ clientId: params.clientId, mode });
  if (params.promptId) query.set('promptId', params.promptId);
  if (params.comfyUrl && params.comfyUrl.trim()) {
    query.set('comfyUrl', params.comfyUrl.trim());
  }

  // Prefer real WebSocket push (`/api/v1/comfyui/ws`), transparently falling back to SSE if WS upgrade fails
  if (typeof window !== 'undefined' && typeof WebSocket !== 'undefined' && window.location?.host) {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/api/v1/comfyui/ws?${query.toString()}`;

    const wsCompletedCleanly = await new Promise<boolean>(resolve => {
      let opened = false;
      let settled = false;
      const ws = new WebSocket(wsUrl);

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        params.signal.removeEventListener('abort', onAbort);
        resolve(ok);
      };

      const onAbort = () => {
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        } catch {
          // Ignore
        }
        finish(true);
      };
      params.signal.addEventListener('abort', onAbort, { once: true });

      ws.addEventListener('open', () => {
        opened = true;
        const token = getAccessToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
      });

      ws.addEventListener('message', event => {
        if (params.signal.aborted || typeof event.data !== 'string') return;
        try {
          const ev = JSON.parse(event.data) as ComfyExecutionSseEvent;
          params.onEvent(ev);
        } catch {
          // Ignore malformed WS message
        }
      });

      ws.addEventListener('error', () => {
        if (!opened) {
          finish(false); // Fallback to SSE immediately
        }
      });

      ws.addEventListener('close', () => {
        if (!opened) {
          finish(false);
          return;
        }
        finish(true);
      });
    });

    if (wsCompletedCleanly || params.signal.aborted) {
      return;
    }
  }

  await subscribeViaSseFallback({
    query,
    signal: params.signal,
    onEvent: params.onEvent,
    onError: params.onError
  });
}
