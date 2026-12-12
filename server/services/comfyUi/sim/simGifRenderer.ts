/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const color = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * Math.max(0, Math.min(1, color)));
  };
  return [f(0), f(8), f(4)];
}

function writeSubBlocks(bytes: Buffer): Buffer {
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < bytes.length; offset += 255) {
    const chunk = bytes.subarray(offset, offset + 255);
    chunks.push(Buffer.from([chunk.length]), chunk);
  }
  chunks.push(Buffer.from([0]));
  return Buffer.concat(chunks);
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Buffer {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const bytes: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let dictionary = new Map<string, number>();

  const writeCode = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuffer & 0xff);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  };

  const resetDictionary = () => {
    dictionary = new Map();
    nextCode = endCode + 1;
    codeSize = minCodeSize + 1;
  };

  writeCode(clearCode);
  if (indices.length === 0) {
    writeCode(endCode);
  } else {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const char = indices[i];
      const key = `${prefix}:${char}`;
      const existing = dictionary.get(key);
      if (existing !== undefined) {
        prefix = existing;
        continue;
      }

      writeCode(prefix);
      dictionary.set(key, nextCode);
      nextCode += 1;

      if (nextCode > 1 << codeSize && codeSize < 12) {
        codeSize += 1;
      }
      if (nextCode >= 4096) {
        writeCode(clearCode);
        resetDictionary();
      }
      prefix = char;
    }
    writeCode(prefix);
    writeCode(endCode);
  }

  if (bitCount > 0) {
    bytes.push(bitBuffer & 0xff);
  }
  return writeSubBlocks(Buffer.from(bytes));
}

/**
 * Renders a small animated GIF placeholder for simulated video outputs.
 * The GIF is a real, playable animation; it is not model-generated video.
 */
export function renderSimulatedOutputGif(params: {
  seed?: number;
  width?: number;
  height?: number;
  frames?: number;
}): Buffer {
  const rawWidth = params.width ?? 640;
  const rawHeight = params.height ?? 360;
  const scale = Math.min(1, 200 / Math.max(rawWidth, rawHeight, 1));
  const width = Math.max(48, Math.min(200, Math.round(rawWidth * scale)));
  const height = Math.max(48, Math.min(200, Math.round(rawHeight * scale)));
  const frameCount = Math.max(2, Math.min(8, params.frames ?? 4));
  const seed = Math.abs(params.seed ?? 42);
  const hue = (seed % 360) / 360;

  const palette: Buffer = Buffer.alloc(16 * 3);
  for (let i = 0; i < 16; i++) {
    const [r, g, b] = hslToRgb((hue + i / 24) % 1, 0.62, 0.2 + i * 0.035);
    palette[i * 3] = r;
    palette[i * 3 + 1] = g;
    palette[i * 3 + 2] = b;
  }

  const parts: Buffer[] = [];
  const header = Buffer.alloc(13);
  header.write('GIF89a', 0, 'ascii');
  header.writeUInt16LE(width, 6);
  header.writeUInt16LE(height, 8);
  header[10] = 0xf3; // global table, 8-bit color resolution, 16 entries
  header[11] = 0;
  header[12] = 0;
  parts.push(header, palette);

  // NETSCAPE2.0 looping extension
  parts.push(
    Buffer.from([
      0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03,
      0x01, 0x00, 0x00, 0x00
    ])
  );

  for (let frame = 0; frame < frameCount; frame++) {
    // Graphics control extension: disposal=1, delay=12/100s
    parts.push(Buffer.from([0x21, 0xf9, 0x04, 0x04, 0x0c, 0x00, 0x00, 0x00]));

    const descriptor = Buffer.alloc(10);
    descriptor[0] = 0x2c;
    descriptor.writeUInt16LE(0, 1);
    descriptor.writeUInt16LE(0, 3);
    descriptor.writeUInt16LE(width, 5);
    descriptor.writeUInt16LE(height, 7);
    descriptor[9] = 0;
    parts.push(descriptor);

    const indices = new Uint8Array(width * height);
    const phase = (frame / frameCount) * Math.PI * 2;
    for (let y = 0; y < height; y++) {
      const ny = y / Math.max(1, height - 1);
      for (let x = 0; x < width; x++) {
        const nx = x / Math.max(1, width - 1);
        const wave = 0.5 + 0.5 * Math.sin(nx * 6.2 + ny * 4.1 + phase + (seed % 17));
        const dist = Math.hypot(nx - 0.5 - Math.sin(phase) * 0.08, (ny - 0.5) * 1.2);
        const orb = dist < 0.14 ? 4 : 0;
        const border = x < 2 || x >= width - 2 || y < 2 || y >= height - 2 ? 2 : 0;
        const value = Math.min(15, Math.floor((wave * 0.72 + ny * 0.2) * 15) + orb + border);
        indices[y * width + x] = value;
      }
    }

    parts.push(Buffer.from([0x04]), lzwEncode(indices, 4));
  }

  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}
