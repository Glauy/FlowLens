/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Deterministic, valid mono 16-bit PCM WAV placeholder for simulated audio
 * outputs. It is intentionally a simple tone, not model-generated speech/music.
 */
export function renderSimulatedOutputWav(params: {
  seed?: number;
  durationSec?: number;
}): Buffer {
  const sampleRate = 8000;
  const duration = Math.max(0.25, Math.min(2, params.durationSec ?? 0.9));
  const sampleCount = Math.round(sampleRate * duration);
  const baseSeed = Math.abs(params.seed ?? 42);
  const frequency = 320 + (baseSeed % 280);
  const data = Buffer.alloc(sampleCount * 2);

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate;
    const progress = i / Math.max(1, sampleCount - 1);
    const fade = Math.min(1, progress * 12, (1 - progress) * 12);
    const sample =
      Math.sin(2 * Math.PI * frequency * t) * 0.22 * fade +
      Math.sin(2 * Math.PI * frequency * 2 * t) * 0.06 * fade;
    data.writeInt16LE(Math.round(sample * 32767), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
