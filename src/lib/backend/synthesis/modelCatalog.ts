/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Workflow synthesis model catalog.
 *
 * This is product capability metadata, not graph-building logic. Keep model
 * aliases and unsupported-model detection here so the parser and synthesizer
 * cannot drift into different notions of "supported".
 */

export const SUPPORTED_WORKFLOW_MODELS = [
  'Flux.1 Dev',
  'Z-Image',
  'Qwen Image 2.1',
  'Wan 2.1',
  'SDXL',
  'Index-TTS'
] as const;

export type WorkflowModelFamily = (typeof SUPPORTED_WORKFLOW_MODELS)[number];

export type WorkflowTaskKind = 't2i' | 'i2i' | 'inpaint' | 'video' | 'tts';

interface WorkflowModelPreset {
  family: WorkflowModelFamily;
  aliases: readonly RegExp[];
  tasks: readonly WorkflowTaskKind[];
}

const MODEL_PRESETS: readonly WorkflowModelPreset[] = [
  {
    family: 'Z-Image',
    aliases: [/z[\s-]?image|zimage|智象/i],
    tasks: ['t2i']
  },
  {
    family: 'Qwen Image 2.1',
    aliases: [/\bqwen\b|千问/i],
    tasks: ['t2i']
  },
  {
    family: 'Wan 2.1',
    aliases: [/\bwan\b|万象|万相/i],
    tasks: ['video']
  },
  {
    family: 'SDXL',
    aliases: [/\bsdxl\b|\bstable diffusion xl\b/i],
    tasks: ['t2i', 'i2i', 'inpaint']
  },
  {
    family: 'Index-TTS',
    aliases: [/index[\s-]?tts/i],
    tasks: ['tts']
  },
  {
    family: 'Flux.1 Dev',
    aliases: [/\bflux\b/i],
    tasks: ['t2i', 'i2i', 'inpaint']
  }
];

export const SUPPORTED_WORKFLOW_TASKS = Object.fromEntries(
  MODEL_PRESETS.map(preset => [preset.family, preset.tasks])
) as Record<WorkflowModelFamily, readonly WorkflowTaskKind[]>;

export function detectExplicitWorkflowModel(intent: string): WorkflowModelFamily | undefined {
  return MODEL_PRESETS.find(preset => preset.aliases.some(alias => alias.test(intent)))
    ?.family;
}

export const WORKFLOW_TASK_LABELS: Record<WorkflowTaskKind, string> = {
  t2i: '文生图',
  i2i: '图生图',
  inpaint: '局部重绘',
  video: '图生视频',
  tts: '语音克隆'
};

export function isWorkflowTaskSupported(
  modelFamily: WorkflowModelFamily,
  taskKind: WorkflowTaskKind
): boolean {
  return SUPPORTED_WORKFLOW_TASKS[modelFamily].includes(taskKind);
}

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
  'manager',
  'desktop',
  'portable',
  'server',
  'client',
  'plugin',
  'node',
  'nodes',
  'extension',
  'hdr',
  'uhd',
  'openpose',
  'depth',
  'canny',
  'pose',
  'lineart',
  'softedge',
  'textual',
  'inversion'
]);

const HARDWARE_PATTERN = /^(rtx|gtx|rx|radeon|nvidia|amd|apple|mac|m[1-4])\b/i;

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

const VERSION_LIKE = /^v?\d+(?:\.\d+)*$/;

function isGenericLatinToken(token: string): boolean {
  if (GENERIC_LATIN_TERMS.has(token)) return true;
  return GENERIC_LATIN_TERMS.has(token.replace(/[-_]/g, ''));
}

/**
 * Extract an explicitly named model that has no synthesis template.
 * Returns undefined when the intent only mentions generic terms, hardware or
 * a supported model.
 */
export function extractUnsupportedModelMention(intent: string): string | undefined {
  for (const alias of UNSUPPORTED_CHINESE_MODEL_ALIASES) {
    if (intent.includes(alias)) return alias;
  }

  for (const alias of UNSUPPORTED_MODEL_ALIASES) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = intent.match(
      new RegExp(`\\b${escaped}\\b(?:\\s+[A-Za-z0-9][A-Za-z0-9._-]*)?`, 'i')
    );
    if (match) return match[0];
  }

  const candidates =
    intent.match(/\b[A-Z][A-Za-z0-9]*(?:[._-][A-Za-z0-9]+)*(?:\s+[A-Z0-9][A-Za-z0-9._-]*){0,3}\b/g) ?? [];

  for (const candidate of candidates) {
    const normalized = candidate.trim();
    const lowered = normalized.toLowerCase();
    if (detectExplicitWorkflowModel(normalized)) continue;
    if (HARDWARE_PATTERN.test(lowered)) continue;
    const tokens = lowered.split(/\s+/);
    if (tokens.every(token => isGenericLatinToken(token) || VERSION_LIKE.test(token))) {
      continue;
    }
    return normalized;
  }

  return undefined;
}
