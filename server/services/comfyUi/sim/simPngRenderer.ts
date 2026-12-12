/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import zlib from 'node:zlib';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const color = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * Math.max(0, Math.min(1, color)));
  };
  return [f(0), f(8), f(4)];
}

/**
 * Renders a deterministic, valid RGBA PNG buffer in pure Node.js (zero native deps)
 * so simulated ComfyUI SaveImage / PreviewImage outputs return authentic PNG bytes
 * via `/api/v1/comfyui/output-artifact?mode=sim`.
 */
export function renderSimulatedOutputPng(params: {
  seed?: number;
  nodeCount?: number;
  labelSeed?: string;
  width?: number;
  height?: number;
}): Buffer {
  const rawWidth = params.width ?? 320;
  const rawHeight = params.height ?? 200;
  const scale = Math.min(1, 512 / Math.max(rawWidth, rawHeight, 1));
  const width = Math.max(64, Math.min(512, Math.round(rawWidth * scale)));
  const height = Math.max(64, Math.min(512, Math.round(rawHeight * scale)));
  const baseSeed = Math.abs(params.seed ?? 42);
  let hashAcc = baseSeed;
  for (const ch of params.labelSeed || 'flowlens') {
    hashAcc = (hashAcc * 31 + ch.charCodeAt(0)) >>> 0;
  }

  const hueA = (hashAcc % 360) / 360;
  const hueB = ((hashAcc + 88) % 360) / 360;
  const stride = 1 + width * 4;
  const rawScanlines = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * stride;
    rawScanlines[rowOffset] = 0; // filter None
    const ny = y / (height - 1);

    for (let x = 0; x < width; x++) {
      const nx = x / (width - 1);
      const wave = 0.5 + 0.5 * Math.sin(nx * 6.2 + ny * 4.1 + (baseSeed % 17));
      const hue = (hueA * (1 - nx) + hueB * nx + wave * 0.08) % 1;
      const lum = 0.24 + 0.42 * (0.6 * (1 - ny) + 0.4 * wave);

      // Subtle architectural frame & node grid accent
      const isBorder = x < 3 || x >= width - 3 || y < 3 || y >= height - 3;
      const isGrid = x % 32 === 0 || y % 32 === 0;
      const distCenter = Math.hypot(nx - 0.5, (ny - 0.5) * (height / width));
      const isOrb = distCenter < 0.19 && distCenter > 0.145;

      let [r, g, b] = hslToRgb(hue, 0.62, lum);
      if (isGrid) {
        r = Math.min(255, r + 14);
        g = Math.min(255, g + 14);
        b = Math.min(255, b + 14);
      }
      if (isOrb) {
        [r, g, b] = hslToRgb((hue + 0.5) % 1, 0.78, 0.72);
      }
      if (isBorder) {
        [r, g, b] = hslToRgb(hueA, 0.72, 0.58);
      }

      const px = rowOffset + 1 + x * 4;
      rawScanlines[px] = r;
      rawScanlines[px + 1] = g;
      rawScanlines[px + 2] = b;
      rawScanlines[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(rawScanlines, { level: 6 });

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0))
  ]);
}
