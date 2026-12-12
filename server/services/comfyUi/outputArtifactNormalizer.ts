/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Normalizes ComfyUI history/WS output payloads into typed artifacts.
 * ComfyUI is not image-only: nodes may emit images, gifs/videos, audio,
 * text or arbitrary files.
 */

import type { ComfyUiQueuedOutputDescriptor } from '../../../src/lib/backend/comfyProtocol.ts';
import { isPlainObject } from './httpHelpers.ts';
import {
  inferComfyArtifactKind,
  inferComfyArtifactMimeType,
  sanitizeComfyOutputParams
} from './urlValidation.ts';

const BINARY_OUTPUT_KEYS = new Set([
  'images',
  'gifs',
  'videos',
  'audio',
  'files',
  'file',
  'attachments',
  'latent'
]);
const TEXT_OUTPUT_KEYS = new Set(['text', 'texts', 'strings']);

export function normalizeComfyOutputNodeArtifacts(
  nodeId: string,
  nodeOut: Record<string, unknown>
): ComfyUiQueuedOutputDescriptor[] {
  const artifacts: ComfyUiQueuedOutputDescriptor[] = [];
  const seen = new Set<string>();

  const pushBinary = (raw: unknown, keyHint: string) => {
    if (!isPlainObject(raw)) return;
    const sanitized = sanitizeComfyOutputParams({
      filename: raw.filename,
      subfolder: raw.subfolder,
      type: raw.type
    });
    if (!sanitized.ok) return;
    const kind = inferComfyArtifactKind(sanitized.filename, keyHint);
    const mimeType = inferComfyArtifactMimeType(sanitized.filename);
    const key = `${nodeId}:${kind}:${sanitized.type}:${sanitized.subfolder}:${sanitized.filename}`;
    if (seen.has(key)) return;
    seen.add(key);
    artifacts.push({
      filename: sanitized.filename,
      subfolder: sanitized.subfolder,
      type: sanitized.type,
      nodeId,
      kind,
      mimeType
    });
  };

  const pushText = (raw: unknown) => {
    const rawText =
      typeof raw === 'string'
        ? raw
        : isPlainObject(raw) && typeof raw.text === 'string'
          ? raw.text
          : '';
    const text =
      rawText.length > 200_000 ? `${rawText.slice(0, 200_000)}\n…[truncated]` : rawText;
    if (!text.trim()) return;
    const filename = `text_${nodeId}_${artifacts.length + 1}.txt`;
    const key = `${nodeId}:text:${filename}`;
    if (seen.has(key)) return;
    seen.add(key);
    artifacts.push({
      filename,
      subfolder: '',
      type: 'output',
      nodeId,
      kind: 'text',
      mimeType: 'text/plain',
      text
    });
  };

  for (const [key, value] of Object.entries(nodeOut)) {
    if (BINARY_OUTPUT_KEYS.has(key) && Array.isArray(value)) {
      for (const item of value) pushBinary(item, key);
      continue;
    }
    if (TEXT_OUTPUT_KEYS.has(key)) {
      if (Array.isArray(value)) {
        for (const item of value) pushText(item);
      } else {
        pushText(value);
      }
      continue;
    }

    // Custom nodes often expose unknown arrays. Normalize objects with filenames
    // and string arrays, while ignoring scalar metadata.
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isPlainObject(item) && typeof item.filename === 'string') {
          pushBinary(item, key);
        } else if (typeof item === 'string') {
          pushText(item);
        }
      }
    }
  }

  return artifacts;
}

export function normalizeComfyOutputPayload(
  output: unknown,
  nodeId: string
): ComfyUiQueuedOutputDescriptor[] {
  if (!isPlainObject(output)) return [];
  return normalizeComfyOutputNodeArtifacts(nodeId, output);
}
