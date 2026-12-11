/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentImageAttachment } from '../../../../src/lib/backend/protocol.ts';

export type SanitizedImageMimeType =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif';

export interface SanitizedImageInput {
  mimeType: SanitizedImageMimeType;
  base64Data: string;
  name?: string;
}

const MAX_IMAGE_ATTACHMENTS = 3;
const MAX_IMAGE_DECODED_BYTES = 4 * 1024 * 1024; // 4 MB per image
const ALLOWED_IMAGE_MIMES = new Set<SanitizedImageMimeType>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
]);

export interface SanitizedImageAttachmentsResult {
  images: SanitizedImageInput[];
  metadataSummary: {
    name: string;
    mimeType: SanitizedImageMimeType;
    bytes: number;
    source?: 'upload' | 'paste' | 'asset';
  }[];
  rejectedCount: number;
}

export function sanitizeImageAttachments(
  attachments?: AgentImageAttachment[]
): SanitizedImageAttachmentsResult {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return { images: [], metadataSummary: [], rejectedCount: 0 };
  }

  const images: SanitizedImageInput[] = [];
  const metadataSummary: SanitizedImageAttachmentsResult['metadataSummary'] = [];
  let rejectedCount = Math.max(0, attachments.length - MAX_IMAGE_ATTACHMENTS);

  for (const item of attachments.slice(0, MAX_IMAGE_ATTACHMENTS)) {
    if (!item || typeof item !== 'object' || typeof item.dataUrl !== 'string') {
      rejectedCount += 1;
      continue;
    }
    const match = item.dataUrl
      .trim()
      .match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      rejectedCount += 1;
      continue;
    }
    const detectedMime = match[1].toLowerCase() as SanitizedImageInput['mimeType'];
    if (!ALLOWED_IMAGE_MIMES.has(detectedMime)) {
      rejectedCount += 1;
      continue;
    }
    const base64Data = match[2].replace(/\s+/g, '');
    if (!base64Data) {
      rejectedCount += 1;
      continue;
    }
    const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
    if (estimatedBytes > MAX_IMAGE_DECODED_BYTES) {
      rejectedCount += 1;
      continue;
    }

    const safeName =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 80)
        : `image_${images.length + 1}.${detectedMime.split('/')[1]}`;

    images.push({
      mimeType: detectedMime,
      base64Data,
      name: safeName
    });
    metadataSummary.push({
      name: safeName,
      mimeType: detectedMime,
      bytes: estimatedBytes,
      ...(item.source ? { source: item.source } : {})
    });
  }

  return { images, metadataSummary, rejectedCount };
}
