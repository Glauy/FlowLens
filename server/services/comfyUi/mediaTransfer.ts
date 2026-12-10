/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyUploadImageResult } from '../../../src/lib/backend/comfyProtocol.ts';
import type { ComfyHttpActionResult, ComfyOutputImageBinaryResult } from './gatewayInterface.ts';
import { createScopedTimeoutSignal, EXECUTION_TIMEOUT_MS } from './httpHelpers.ts';
import {
  ALLOWED_RASTER_MIMES,
  MAX_IMAGE_BYTES,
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

export async function downloadComfyOutputImage(
  params: {
    filename?: unknown;
    subfolder?: unknown;
    type?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
): Promise<ComfyOutputImageBinaryResult> {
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
        error: `读取 ComfyUI 出图失败 (HTTP ${res.status})`
      };
    }

    const rawMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_RASTER_MIMES.has(rawMime)) {
      return {
        ok: false,
        statusCode: 415,
        error: `出图内容类型不受支持 (${rawMime || 'unknown'})，仅允许 PNG / JPEG / WebP 光栅图像。`
      };
    }

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error: '单张出图体积超过 20MB 回收上限。'
      };
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error:
          arrayBuf.byteLength === 0
            ? 'ComfyUI 返回了空图像响应。'
            : '单张出图体积超过 20MB 回收上限。'
      };
    }

    return {
      ok: true,
      mimeType: rawMime,
      buffer: Buffer.from(arrayBuf)
    };
  } catch (err: unknown) {
    return {
      ok: false,
      statusCode: 502,
      error: err instanceof Error ? err.message : '拉取 ComfyUI 输出图像失败'
    };
  } finally {
    scoped.cleanup();
  }
}
