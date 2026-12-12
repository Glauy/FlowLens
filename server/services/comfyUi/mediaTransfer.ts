/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyArtifactKind, ComfyUploadImageResult } from '../../../src/lib/backend/comfyProtocol.ts';
import type { ComfyHttpActionResult, ComfyOutputBinaryResult } from './gatewayInterface.ts';
import { createScopedTimeoutSignal, EXECUTION_TIMEOUT_MS } from './httpHelpers.ts';
import {
  ALLOWED_OUTPUT_MIMES,
  MAX_IMAGE_BYTES,
  MAX_OUTPUT_BYTES,
  inferComfyArtifactKind,
  inferComfyArtifactMimeType,
  sanitizeComfyOutputParams,
  sanitizeUploadImageInput,
  validateComfyUiBaseUrl
} from './urlValidation.ts';

export async function uploadComfyInputImage(
  params: {
    filename: unknown;
    dataUrl: unknown;
    subfolder?: unknown;
    overwrite?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
): Promise<ComfyHttpActionResult<ComfyUploadImageResult>> {
  const validated = validateComfyUiBaseUrl(params.comfyUrl);
  if (!validated.ok || !validated.origin) {
    return {
      statusCode: 400,
      payload: { ok: false, error: validated.reason }
    };
  }

  const sanitized = sanitizeUploadImageInput({
    filename: params.filename,
    dataUrl: params.dataUrl,
    subfolder: params.subfolder
  });
  if (!sanitized.ok) {
    return {
      statusCode: 400,
      payload: { ok: false, baseUrl: validated.origin, error: sanitized.reason }
    };
  }

  const scoped = createScopedTimeoutSignal(EXECUTION_TIMEOUT_MS, signal);
  try {
    const form = new FormData();
    const uint8 = new Uint8Array(sanitized.buffer);
    const blob = new Blob([uint8], { type: sanitized.mimeType });
    form.append('image', blob, sanitized.filename);
    form.append('type', 'input');
    if (sanitized.subfolder) {
      form.append('subfolder', sanitized.subfolder);
    }
    form.append('overwrite', params.overwrite === false ? 'false' : 'true');

    const res = await fetch(`${validated.origin}/upload/image`, {
      method: 'POST',
      body: form,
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
      return {
        statusCode: res.status >= 400 && res.status < 500 ? 400 : 502,
        payload: {
          ok: false,
          baseUrl: validated.origin,
          error:
            typeof parsed.error === 'string'
              ? parsed.error
              : `ComfyUI /upload/image 返回 HTTP ${res.status}`
        }
      };
    }

    const uploadedName =
      typeof parsed.name === 'string' && parsed.name.trim()
        ? parsed.name.trim()
        : sanitized.filename;
    const uploadedSubfolder =
      typeof parsed.subfolder === 'string' ? parsed.subfolder.trim() : sanitized.subfolder;
    const comfyRef = uploadedSubfolder ? `${uploadedSubfolder}/${uploadedName}` : uploadedName;

    return {
      statusCode: 200,
      payload: {
        ok: true,
        baseUrl: validated.origin,
        name: uploadedName,
        subfolder: uploadedSubfolder,
        type: 'input',
        comfyRef
      }
    };
  } catch (err: unknown) {
    return {
      statusCode: 502,
      payload: {
        ok: false,
        baseUrl: validated.origin,
        error: err instanceof Error ? err.message : '上传输入图片到 ComfyUI 失败'
      }
    };
  } finally {
    scoped.cleanup();
  }
}

export async function downloadComfyOutputArtifact(
  params: {
    filename?: unknown;
    subfolder?: unknown;
    type?: unknown;
    kind?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
): Promise<ComfyOutputBinaryResult> {
  const validated = validateComfyUiBaseUrl(params.comfyUrl);
  if (!validated.ok || !validated.origin) {
    return { ok: false, statusCode: 400, error: validated.reason || '未配置合法 ComfyUI 地址' };
  }

  const sanitized = sanitizeComfyOutputParams({
    filename: params.filename,
    subfolder: params.subfolder,
    type: params.type
  });
  if (!sanitized.ok) {
    return { ok: false, statusCode: 400, error: sanitized.reason };
  }

  const declaredKind =
    typeof params.kind === 'string' &&
    ['image', 'video', 'audio', 'text', 'latent', 'file'].includes(params.kind)
      ? (params.kind as ComfyArtifactKind)
      : undefined;
  const inferredKind = declaredKind ?? inferComfyArtifactKind(sanitized.filename);
  const inferredMime = inferComfyArtifactMimeType(sanitized.filename);
  const maxBytes = inferredKind === 'image' ? MAX_IMAGE_BYTES : MAX_OUTPUT_BYTES;

  const scoped = createScopedTimeoutSignal(EXECUTION_TIMEOUT_MS, signal);
  try {
    const query = new URLSearchParams({
      filename: sanitized.filename,
      subfolder: sanitized.subfolder,
      type: sanitized.type
    });
    const res = await fetch(`${validated.origin}/view?${query.toString()}`, {
      method: 'GET',
      signal: scoped.signal
    });

    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status === 404 ? 404 : 502,
        error: `读取 ComfyUI 输出文件失败 (HTTP ${res.status})`
      };
    }

    const rawMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const mimeType = ALLOWED_OUTPUT_MIMES.has(rawMime)
      ? rawMime
      : (!rawMime || rawMime === 'application/octet-stream') &&
          ALLOWED_OUTPUT_MIMES.has(inferredMime)
        ? inferredMime
        : '';
    if (!mimeType) {
      return {
        ok: false,
        statusCode: 415,
        error: `输出内容类型不受支持 (${rawMime || inferredMime || 'unknown'})。`
      };
    }

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > maxBytes) {
      return {
        ok: false,
        statusCode: 413,
        error: `单个输出文件体积超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限。`
      };
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > maxBytes) {
      return {
        ok: false,
        statusCode: 413,
        error:
          arrayBuf.byteLength === 0
            ? 'ComfyUI 返回了空输出文件。'
            : `单个输出文件体积超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限。`
      };
    }

    return {
      ok: true,
      mimeType,
      kind: inferredKind,
      buffer: Buffer.from(arrayBuf)
    };
  } catch (err: unknown) {
    return {
      ok: false,
      statusCode: 502,
      error: err instanceof Error ? err.message : '拉取 ComfyUI 输出文件失败'
    };
  } finally {
    scoped.cleanup();
  }
}

/** @deprecated Use downloadComfyOutputArtifact. */
export async function downloadComfyOutputImage(
  params: {
    filename?: unknown;
    subfolder?: unknown;
    type?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
): Promise<ComfyOutputBinaryResult> {
  return downloadComfyOutputArtifact({ ...params, kind: 'image' }, signal);
}
