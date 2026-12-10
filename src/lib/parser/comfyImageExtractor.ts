/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Zero-dependency browser parser for extracting embedded ComfyUI workflow JSON
 * from PNG (`tEXt` / `iTXt`) and WebP (`EXIF` / `XMP`) output images.
 */

export interface ExtractedImageWorkflow {
  workflowJson: string;
  format: 'workflow' | 'prompt';
  sourceKind: 'png' | 'webp';
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function hasWebpSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function decodeAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function isValidComfyJson(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return false;
    if (Array.isArray(parsed.nodes)) return true;
    // API prompt format: object map of nodeId -> { class_type, inputs }
    return Object.values(parsed).some(
      val => Boolean(val) && typeof val === 'object' && 'class_type' in (val as object)
    );
  } catch {
    return false;
  }
}

function extractBalancedJsonFromText(text: string, markerRegex: RegExp): string | null {
  const match = markerRegex.exec(text);
  if (!match) return null;
  const startIdx = text.indexOf('{', match.index + match[0].length - 1);
  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const candidate = text.slice(startIdx, i + 1);
        return isValidComfyJson(candidate) ? candidate : null;
      }
    }
  }
  return null;
}

function extractFromPng(bytes: Uint8Array): ExtractedImageWorkflow | null {
  const utf8 = new TextDecoder('utf-8', { fatal: false });
  const latin1 = new TextDecoder('iso-8859-1');
  let workflowCandidate: string | null = null;
  let promptCandidate: string | null = null;

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const type = decodeAscii(bytes, offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.length) break;

    if (type === 'tEXt') {
      let sep = -1;
      for (let i = dataStart; i < dataEnd; i++) {
        if (bytes[i] === 0) {
          sep = i;
          break;
        }
      }
      if (sep > dataStart) {
        const keyword = decodeAscii(bytes, dataStart, sep).toLowerCase();
        if (keyword === 'workflow' || keyword === 'prompt') {
          const slice = bytes.subarray(sep + 1, dataEnd);
          const text = utf8.decode(slice);
          const candidate = isValidComfyJson(text) ? text : latin1.decode(slice);
          if (isValidComfyJson(candidate)) {
            if (keyword === 'workflow') workflowCandidate = candidate;
            else promptCandidate = candidate;
          }
        }
      }
    } else if (type === 'iTXt') {
      let sep = -1;
      for (let i = dataStart; i < dataEnd; i++) {
        if (bytes[i] === 0) {
          sep = i;
          break;
        }
      }
      if (sep > dataStart && sep + 2 < dataEnd) {
        const keyword = decodeAscii(bytes, dataStart, sep).toLowerCase();
        const compressionFlag = bytes[sep + 1];
        if ((keyword === 'workflow' || keyword === 'prompt') && compressionFlag === 0) {
          // Skip compressionFlag (1), compressionMethod (1), languageTag (null-term), translatedKeyword (null-term)
          let cursor = sep + 3;
          while (cursor < dataEnd && bytes[cursor] !== 0) cursor++;
          cursor++; // skip null after languageTag
          while (cursor < dataEnd && bytes[cursor] !== 0) cursor++;
          cursor++; // skip null after translatedKeyword
          if (cursor < dataEnd) {
            const text = utf8.decode(bytes.subarray(cursor, dataEnd));
            if (isValidComfyJson(text)) {
              if (keyword === 'workflow') workflowCandidate = text;
              else promptCandidate = text;
            }
          }
        }
      }
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4; // skip CRC
  }

  if (workflowCandidate) {
    return { workflowJson: workflowCandidate, format: 'workflow', sourceKind: 'png' };
  }
  if (promptCandidate) {
    return { workflowJson: promptCandidate, format: 'prompt', sourceKind: 'png' };
  }
  return null;
}

function extractFromWebp(bytes: Uint8Array): ExtractedImageWorkflow | null {
  const utf8 = new TextDecoder('utf-8', { fatal: false });
  let workflowCandidate: string | null = null;
  let promptCandidate: string | null = null;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourCC = decodeAscii(bytes, offset, offset + 4);
    const chunkSize = readUint32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + chunkSize);

    if (fourCC === 'EXIF' || fourCC === 'XMP ') {
      const text = utf8.decode(bytes.subarray(dataStart, dataEnd));
      if (!workflowCandidate) {
        workflowCandidate = extractBalancedJsonFromText(text, /workflow\s*[:=]\s*\{/i);
      }
      if (!promptCandidate) {
        promptCandidate = extractBalancedJsonFromText(text, /prompt\s*[:=]\s*\{/i);
      }
    }

    // RIFF chunks are padded to even sizes
    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (workflowCandidate) {
    return { workflowJson: workflowCandidate, format: 'workflow', sourceKind: 'webp' };
  }
  if (promptCandidate) {
    return { workflowJson: promptCandidate, format: 'prompt', sourceKind: 'webp' };
  }
  return null;
}

export function extractComfyWorkflowFromImage(buffer: ArrayBuffer): ExtractedImageWorkflow | null {
  const bytes = new Uint8Array(buffer);
  if (hasPngSignature(bytes)) {
    return extractFromPng(bytes);
  }
  if (hasWebpSignature(bytes)) {
    return extractFromWebp(bytes);
  }
  return null;
}
