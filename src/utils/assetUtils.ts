/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Decodes text stored in an AssetRecord's dataUrl field.
 * Supports UTF-8 Base64 Data URLs (e.g., data:text/plain;base64,...),
 * URL-encoded Data URLs, and raw plain-text strings.
 */
export function decodeTextAssetContent(raw: string): string {
  if (!raw) return '';
  if (!raw.startsWith('data:')) return raw;

  const commaIdx = raw.indexOf(',');
  if (commaIdx === -1) return raw;

  const meta = raw.slice(0, commaIdx);
  const payload = raw.slice(commaIdx + 1);

  if (meta.includes(';base64')) {
    try {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      return raw;
    }
  }

  try {
    return decodeURIComponent(payload);
  } catch {
    return payload;
  }
}

/**
 * Produces a clean download filename without duplicating existing extensions.
 */
export function getAssetDownloadFilename(name: string, mimeType?: string): string {
  const cleanName = (name || 'asset').trim();
  const hasExtension = /\.[a-zA-Z0-9]{2,5}$/.test(cleanName);
  if (hasExtension) return cleanName;

  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('png')) return `${cleanName}.png`;
  if (mime.includes('webp')) return `${cleanName}.webp`;
  if (mime.includes('gif')) return `${cleanName}.gif`;
  if (mime.includes('jpeg') || mime.includes('jpg')) return `${cleanName}.jpg`;
  if (mime.includes('svg')) return `${cleanName}.svg`;
  if (mime.includes('mp4')) return `${cleanName}.mp4`;
  if (mime.includes('webm')) return `${cleanName}.webm`;
  if (mime.includes('wav')) return `${cleanName}.wav`;
  if (mime.includes('mpeg') || mime.includes('mp3')) return `${cleanName}.mp3`;
  if (mime.includes('ogg')) return `${cleanName}.ogg`;
  if (mime.includes('json')) return `${cleanName}.json`;
  if (mime.includes('text')) return `${cleanName}.txt`;

  return cleanName;
}
