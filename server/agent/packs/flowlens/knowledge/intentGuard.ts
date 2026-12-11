/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Intent guard for unsupported model mentions.
 *
 * This is deliberately separate from model aliases: aliases come from the
 * catalog, while this module only answers "did the user explicitly name
 * something that looks like a model we do not know?".
 */

import type { ComfyKnowledgeCatalog, ComfyModelProfile } from './types.ts';

const GENERIC_LATIN_TERMS = new Set([
  'comfyui',
  'comfy',
  'workflow',
  'workflows',
  'pipeline',
  'prompt',
  'image',
  'images',
  'video',
  'videos',
  'audio',
  'tts',
  'api',
  'ai',
  'ml',
  'llm',
  'ui',
  'ux',
  'gpu',
  'cpu',
  'vram',
  'ram',
  'gb',
  'mb',
  'tb',
  'fp8',
  'fp16',
  'bf16',
  'int8',
  'int4',
  'gguf',
  'lora',
  'locon',
  'lycoris',
  'controlnet',
  'ipadapter',
  'upscale',
  'upscaler',
  'sampler',
  'ksampler',
  'vae',
  'clip',
  'latent',
  'batch',
  'seed',
  'steps',
  'cfg',
  'denoise',
  'inpaint',
  'inpainting',
  'txt2img',
  'img2img',
  't2i',
  'i2i',
  't2v',
  'i2v',
  'v2v',
  'json',
  'sdk',
  'cli',
  'http',
  'https',
  'url',
  'turbo',
  'plus',
  'pro',
  'max',
  'mini',
  'lite',
  'base',
  'full',
  'fast',
  'hd',
  'xl',
  'hdr',
  'uhd',
  'openpose',
  'depth',
  'canny',
  'pose',
  'lineart',
  'softedge',
  'textual',
  'inversion',
  'manager',
  'desktop',
  'portable',
  'server',
  'client',
  'plugin',
  'node',
  'nodes',
  'extension'
]);

const HARDWARE_PATTERN = /^(rtx|gtx|rx|radeon|nvidia|amd|apple|mac|m[1-4])\b/i;
const VERSION_LIKE = /^v?\d+(?:\.\d+)*$/;

const UNSUPPORTED_MODEL_ALIASES = [
  'minimax',
  'hailuo',
  'h3',
  'hunyuan',
  'kolors',
  'seedream',
  'hidream',
  'chroma',
  'lumina',
  'pixart',
  'playground',
  'cascade',
  'sana',
  'infinity',
  'janus',
  'omnigen',
  'bagel',
  'stable diffusion',
  'sd3',
  'sd 3',
  'sd1.5',
  'sd 1.5',
  'kling',
  'vidu',
  'pixverse',
  'luma',
  'runway',
  'sora',
  'veo',
  'pika'
];

const UNSUPPORTED_CHINESE_MODEL_ALIASES = [
  '混元',
  '可图',
  '即梦',
  '星流',
  '秒画',
  '蓝心',
  '文心一格',
  '海螺',
  '可灵'
];

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isGenericLatinToken(token: string): boolean {
  if (GENERIC_LATIN_TERMS.has(token)) return true;
  return GENERIC_LATIN_TERMS.has(token.replace(/[-_]/g, ''));
}

function isCatalogModelMention(candidate: string, catalog: ComfyKnowledgeCatalog): boolean {
  const normalized = normalize(candidate);
  if (catalog.modelByAlias.has(normalized)) return true;
  if (
    catalog.models.some(
      model =>
        normalize(model.id) === normalized ||
        normalize(model.displayName) === normalized
    )
  ) {
    return true;
  }

  for (const alias of catalog.modelByAlias.keys()) {
    if (!/^[a-z0-9 ._-]+$/.test(alias)) continue;
    const pattern = new RegExp(
      `(^|[^a-z0-9])${escapeRegExp(alias)}(?=$|[^a-z0-9])`,
      'i'
    );
    if (pattern.test(normalized)) return true;
  }
  return false;
}

const VERSION_SUFFIX = String.raw`[ .-]?v?\d{1,2}(?:\.\d{1,2}){0,2}`;
const VERSION_UNIT_AFTER =
  /^\s*[-–—]?\s*(?:steps?|步|cfg|seed|batch|张|帧|秒|s\b|fps|k\b|p\b|bit|%|px|分辨率)/i;

export interface UnsupportedModelVersionMention {
  mention: string;
  model: ComfyModelProfile;
}

function escapeIdentifierForPattern(identifier: string): string {
  return identifier.split(' ').map(escapeRegExp).join('\\s+');
}

/**
 * Detect a version claim attached to a known model family that the catalog
 * does not contain, e.g. "Wan 2.2" while only Wan 2.1 is supported.
 *
 * Longest catalog identifiers are matched first by exact mention, so
 * "Flux.1 Dev 8 steps" is accepted while "Flux.2" is rejected.
 */
export function extractUnsupportedModelVersionMention(
  intent: string,
  catalog: ComfyKnowledgeCatalog
): UnsupportedModelVersionMention | undefined {
  let best: UnsupportedModelVersionMention | undefined;

  for (const model of catalog.models) {
    const identifiers = new Set(
      [model.id, model.displayName, ...model.aliases].map(normalize)
    );

    for (const identifier of identifiers) {
      if (!identifier || !/^[a-z0-9 ._-]+$/.test(identifier)) continue;
      const pattern = new RegExp(
        `(^|[^a-z0-9])(${escapeIdentifierForPattern(identifier)})(${VERSION_SUFFIX})(?=$|[^a-z0-9])`,
        'gi'
      );

      let match: RegExpExecArray | null;
      while ((match = pattern.exec(intent))) {
        const mention = `${match[2]}${match[3]}`;
        if (identifiers.has(normalize(mention))) continue;

        const after = intent.slice(match.index + match[0].length);
        if (VERSION_UNIT_AFTER.test(after)) continue;

        if (!best || mention.length > best.mention.length) {
          best = { mention, model };
        }
      }
    }
  }

  return best;
}

/**
 * Return an explicitly named model that is not present in the catalog.
 * Generic terms, hardware, ComfyUI versions and feature/node names are ignored.
 */
export function extractUnknownModelMention(
  intent: string,
  catalog: ComfyKnowledgeCatalog
): string | undefined {
  for (const alias of UNSUPPORTED_CHINESE_MODEL_ALIASES) {
    if (intent.includes(alias)) return alias;
  }

  for (const alias of UNSUPPORTED_MODEL_ALIASES) {
    const match = intent.match(
      new RegExp(`\\b${escapeRegExp(alias)}\\b(?:\\s+[A-Za-z0-9][A-Za-z0-9._-]*)?`, 'i')
    );
    if (match) {
      const mentioned = match[0];
      if (!isCatalogModelMention(mentioned, catalog)) return mentioned;
    }
  }

  const candidates =
    intent.match(/\b[A-Z][A-Za-z0-9]*(?:[._-][A-Za-z0-9]+)*(?:\s+[A-Z0-9][A-Za-z0-9._-]*){0,3}\b/g) ?? [];

  for (const candidate of candidates) {
    const normalized = candidate.trim();
    const lowered = normalized.toLowerCase();
    if (isCatalogModelMention(normalized, catalog)) continue;
    if (HARDWARE_PATTERN.test(lowered)) continue;
    const tokens = lowered.split(/\s+/);
    if (tokens.every(token => isGenericLatinToken(token) || VERSION_LIKE.test(token))) {
      continue;
    }
    return normalized;
  }

  return undefined;
}
