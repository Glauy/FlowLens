/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';

export function writeFileAtomicSync(targetPath: string, data: string | Buffer): void {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup
    }
    throw err;
  }
}

export function sanitizeFilenameSegment(input: string): string {
  const cleaned = String(input || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 96);
  return cleaned || 'item';
}

export function inferExtension(mimeType: string, name: string): string {
  const extFromName = path.extname(name || '').toLowerCase();
  if (/^\.[a-z0-9]{1,8}$/.test(extFromName)) return extFromName;
  if (mimeType.includes('png')) return '.png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return '.jpg';
  if (mimeType.includes('webp')) return '.webp';
  if (mimeType.includes('svg')) return '.svg';
  if (mimeType.includes('mp4')) return '.mp4';
  if (mimeType.includes('webm')) return '.webm';
  if (mimeType.includes('wav')) return '.wav';
  if (mimeType.includes('mpeg')) return '.mp3';
  if (mimeType.includes('json')) return '.json';
  return '.bin';
}

export function resolveConfinedPath(baseDir: string, ...segments: string[]): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, ...segments);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('文件路径超出工作区安全目录边界');
  }
  return resolved;
}
