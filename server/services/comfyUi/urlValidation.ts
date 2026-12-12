/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyArtifactKind } from '../../../src/lib/backend/comfyProtocol.ts';
import { isCustomComfyUrlAllowed } from '../../config/accessAuth.ts';

export const SAFE_PROMPT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
export const SAFE_CLIENT_ID_RE = /^flowlens_[a-zA-Z0-9_-]{4,64}$/;
export const SAFE_IMAGE_FILENAME_RE = /^[a-zA-Z0-9._\-\u4e00-\u9fa5 ()]+\.(png|jpe?g|webp)$/i;
export const SAFE_OUTPUT_FILENAME_RE =
  /^[a-zA-Z0-9._\-\u4e00-\u9fa5 ()]+\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|wav|mp3|ogg|flac|txt|md|json|latent)$/i;
export const SAFE_SUBFOLDER_RE = /^[a-zA-Z0-9._\-/\u4e00-\u9fa5 ]*$/;
export const ALLOWED_VIEW_TYPES = new Set(['output', 'temp', 'input']);
export const ALLOWED_RASTER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const ALLOWED_OUTPUT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/ogg',
  'audio/flac',
  'audio/webm',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/octet-stream'
]);
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

const EXTENSION_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  latent: 'application/json'
};

export function inferComfyArtifactMimeType(filename: string): string {
  const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  return EXTENSION_MIME[ext] || 'application/octet-stream';
}

export function inferComfyArtifactKind(
  filename: string,
  keyHint?: string
): ComfyArtifactKind {
  const hint = (keyHint || '').toLowerCase();
  if (hint.includes('audio')) return 'audio';
  if (hint.includes('video') || hint.includes('gif')) return 'video';
  if (hint.includes('text') || hint.includes('string')) return 'text';
  if (hint.includes('latent')) return 'latent';
  if (hint.includes('file')) return 'file';
  if (hint.includes('image')) return 'image';

  const mime = inferComfyArtifactMimeType(filename);
  if (mime.startsWith('image/gif')) return 'video';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('text/') || mime === 'application/json') return 'text';
  if (filename.toLowerCase().endsWith('.latent')) return 'latent';
  return 'file';
}

function isBlockedCloudMetadataHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === 'fd00:ec2::254' ||
    host.startsWith('fe80:') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

export interface ComfyUrlValidationResult {
  ok: boolean;
  origin?: string;
  reason?: string;
}

/**
 * Validates a user- or env-provided local/LAN ComfyUI server address.
 * Always restricts to http/https origin only (stripping path/query/credentials),
 * permanently blocks cloud metadata / link-local hosts, and enforces
 * FLOWLENS_ALLOW_CUSTOM_COMFY_URL policy.
 */
export function validateComfyUiBaseUrl(rawUrl?: string): ComfyUrlValidationResult {
  const override = (rawUrl || '').trim();
  const envUrl = (process.env.COMFYUI_API_URL || '').trim();
  const candidate = override || envUrl;

  if (!candidate) {
    return {
      ok: false,
      reason: isCustomComfyUrlAllowed()
        ? '尚未配置本地 ComfyUI 服务地址（可在设置中填写如 http://127.0.0.1:8188 或配置 COMFYUI_API_URL）。'
        : '当前部署环境已锁定使用服务端预设地址，但尚未配置 COMFYUI_API_URL。'
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: 'ComfyUI 服务地址格式无效，请填写完整 http:// 或 https:// 地址。' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'ComfyUI 服务仅支持 http 或 https 协议。' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'ComfyUI 服务地址不允许携带内联认证凭据。' };
  }

  if (isBlockedCloudMetadataHost(parsed.hostname)) {
    return { ok: false, reason: '禁止指向链路本地或云平台元数据地址。' };
  }

  if (override && !isCustomComfyUrlAllowed()) {
    let envOrigin = '';
    if (envUrl) {
      try {
        envOrigin = new URL(envUrl).origin;
      } catch {
        envOrigin = '';
      }
    }
    if (!envOrigin || parsed.origin !== envOrigin) {
      return {
        ok: false,
        reason:
          '当前部署模式已锁定仅使用服务端预设的 ComfyUI 地址；如需允许自定义本机地址，请设置 FLOWLENS_ALLOW_CUSTOM_COMFY_URL=true。'
      };
    }
  }

  return { ok: true, origin: parsed.origin };
}

export function toComfyWsOrigin(httpOrigin: string): string {
  const url = new URL(httpOrigin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.origin;
}

export function sanitizeComfyOutputParams(raw: {
  filename?: unknown;
  subfolder?: unknown;
  type?: unknown;
}):
  | { ok: true; filename: string; subfolder: string; type: 'output' | 'temp' | 'input' }
  | { ok: false; reason: string } {
  const filename = typeof raw.filename === 'string' ? raw.filename.trim() : '';
  const subfolder = typeof raw.subfolder === 'string' ? raw.subfolder.trim() : '';
  const type = typeof raw.type === 'string' && raw.type.trim() ? raw.type.trim() : 'output';

  if (
    !filename ||
    filename.length > 255 ||
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('\0') ||
    !SAFE_OUTPUT_FILENAME_RE.test(filename)
  ) {
    return {
      ok: false,
      reason: '输出文件名不合法（仅允许标准图像/视频/音频/文本文件名且不可含路径字符）。'
    };
  }

  if (
    subfolder.length > 255 ||
    subfolder.includes('..') ||
    subfolder.includes('\\') ||
    subfolder.includes('\0') ||
    subfolder.startsWith('/') ||
    subfolder.includes('//') ||
    !SAFE_SUBFOLDER_RE.test(subfolder)
  ) {
    return {
      ok: false,
      reason: '输出子目录参数包含非法路径字符。'
    };
  }

  if (!ALLOWED_VIEW_TYPES.has(type)) {
    return { ok: false, reason: '不支持的 ComfyUI 输出目录类型。' };
  }

  return {
    ok: true,
    filename,
    subfolder,
    type: type as 'output' | 'temp' | 'input'
  };
}

export function sanitizeUploadImageInput(raw: {
  filename?: unknown;
  dataUrl?: unknown;
  subfolder?: unknown;
}):
  | { ok: true; filename: string; subfolder: string; mimeType: string; buffer: Buffer }
  | { ok: false; reason: string } {
  const rawName = typeof raw.filename === 'string' ? raw.filename.trim() : '';
  const cleanedName = rawName
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5 ()]/g, '_')
    .trim() || 'flowlens_input.png';

  const finalFilename = SAFE_IMAGE_FILENAME_RE.test(cleanedName)
    ? cleanedName
    : `${cleanedName.replace(/\.[^.]+$/, '') || 'flowlens_input'}.png`;

  if (finalFilename.length > 180 || finalFilename.includes('..')) {
    return { ok: false, reason: '输入图像文件名长度或字符不合法。' };
  }

  const subfolder = typeof raw.subfolder === 'string' ? raw.subfolder.trim() : '';
  if (
    subfolder.length > 128 ||
    subfolder.includes('..') ||
    subfolder.includes('\\') ||
    subfolder.includes('\0') ||
    subfolder.startsWith('/') ||
    subfolder.includes('//') ||
    !SAFE_SUBFOLDER_RE.test(subfolder)
  ) {
    return { ok: false, reason: '输入子目录包含非法路径字符。' };
  }

  const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl.trim() : '';
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) {
    return {
      ok: false,
      reason: '仅支持上传 base64 编码的 PNG / JPEG / WebP 光栅图像。'
    };
  }

  const mimeType = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      reason:
        buffer.byteLength === 0
          ? '上传图像内容为空。'
          : '上传图像体积超过 20MB 上限。'
    };
  }

  return {
    ok: true,
    filename: finalFilename,
    subfolder,
    mimeType,
    buffer
  };
}
