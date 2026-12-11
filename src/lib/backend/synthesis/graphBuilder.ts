/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyGroup, ComfyLink, ComfyNode, ComfyWorkflowRaw } from '../../../types/workflow';
import { clampNodeSize, getEffectiveNodeDimensions } from '../../../utils/graphGeometry';

export const SUPPORTED_WORKFLOW_MODELS = [
  'Flux.1 Dev',
  'Z-Image',
  'Qwen Image 2.1',
  'Wan 2.1',
  'SDXL',
  'Index-TTS'
] as const;

export type WorkflowModelFamily = (typeof SUPPORTED_WORKFLOW_MODELS)[number];

export interface WorkflowSynthesisSpec {
  taskKind: 't2i' | 'i2i' | 'inpaint' | 'video' | 'tts';
  modelFamily: WorkflowModelFamily;
  workflowName: string;
  positivePrompt: string;
  negativePrompt: string;
  includeLora: boolean;
  includeUpscale: boolean;
  /**
   * Set when the user explicitly names a model that has no synthesis template.
   * Callers must refuse to synthesize instead of falling back to Flux.
   */
  unsupportedModel?: string;
}

export class GraphBuilder {
  private nodes: ComfyNode[] = [];
  private links: ComfyLink[] = [];
  private groups: ComfyGroup[] = [];
  private nextNodeId = 1;
  private nextLinkId = 1;
  private nextGroupId = 1;

  addNode(spec: {
    type: string;
    title?: string;
    pos: [number, number];
    size?: [number, number];
    inputs?: { name: string; type: string }[];
    outputs?: { name: string; type: string }[];
    widgets_values?: (string | number | boolean | Record<string, unknown> | null)[];
  }): ComfyNode {
    const id = this.nextNodeId++;
    const hasLongPrompt = (spec.widgets_values || []).some(
      val => typeof val === 'string' && val.length > 56
    );
    const defaultSize: [number, number] = spec.size || (hasLongPrompt ? [300, 168] : [250, 136]);

    const node: ComfyNode = {
      id,
      type: spec.type,
      title: spec.title || spec.type,
      pos: spec.pos,
      size: defaultSize,
      flags: {},
      order: id - 1,
      mode: 0,
      inputs: (spec.inputs || []).map((inp, idx) => ({
        name: inp.name,
        type: inp.type,
        link: null,
        slot_index: idx
      })),
      outputs: (spec.outputs || []).map((out, idx) => ({
        name: out.name,
        type: out.type,
        links: [],
        slot_index: idx
      })),
      widgets_values: spec.widgets_values || []
    };

    const [, naturalHeight] = getEffectiveNodeDimensions(node);
    const preferred: [number, number] = spec.size
      ? [spec.size[0], Math.max(spec.size[1], naturalHeight)]
      : [defaultSize[0], Math.max(defaultSize[1], naturalHeight)];
    node.size = clampNodeSize(node, preferred);

    this.nodes.push(node);
    return node;
  }

  connect(
    origin: ComfyNode,
    originSlotName: string,
    target: ComfyNode,
    targetSlotName: string
  ): void {
    const oIdx = (origin.outputs || []).findIndex(o => o.name === originSlotName);
    const tIdx = (target.inputs || []).findIndex(i => i.name === targetSlotName);
    if (oIdx === -1 || tIdx === -1) return;

    const linkId = this.nextLinkId++;
    const dataType = origin.outputs![oIdx].type || 'ANY';
    this.links.push([linkId, origin.id, oIdx, target.id, tIdx, dataType]);

    origin.outputs![oIdx].links = origin.outputs![oIdx].links || [];
    origin.outputs![oIdx].links!.push(linkId);
    target.inputs![tIdx].link = linkId;
  }

  addGroup(spec: {
    id?: string | number;
    title: string;
    color?: string;
    nodes: ComfyNode[];
    padding?: number;
    headerHeight?: number;
  }): ComfyGroup | null {
    const members = spec.nodes.filter(Boolean);
    if (members.length === 0) return null;

    const padding = spec.padding ?? 26;
    const headerHeight = spec.headerHeight ?? 44;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const node of members) {
      const [nx, ny] = Array.isArray(node.pos) ? node.pos : [0, 0];
      const [nw, nh] = getEffectiveNodeDimensions(node);
      minX = Math.min(minX, nx);
      minY = Math.min(minY, ny);
      maxX = Math.max(maxX, nx + nw);
      maxY = Math.max(maxY, ny + nh);
    }

    const x = Math.round(minX - padding);
    const y = Math.round(minY - headerHeight);
    const w = Math.round(maxX - minX + padding * 2);
    const h = Math.round(maxY - minY + headerHeight + padding);

    const group: ComfyGroup = {
      id: spec.id ?? this.nextGroupId++,
      title: spec.title,
      bounding: [x, y, w, h],
      color: spec.color || '#6366f1',
      font_size: 14
    };
    this.groups.push(group);
    return group;
  }

  build(): ComfyWorkflowRaw {
    return {
      last_node_id: this.nextNodeId - 1,
      last_link_id: this.nextLinkId - 1,
      nodes: this.nodes,
      links: this.links,
      groups: this.groups,
      version: 0.4
    };
  }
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
  'turbo'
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
  'sd 1.5'
];

const UNSUPPORTED_CHINESE_MODEL_ALIASES = [
  '混元',
  '可图',
  '即梦',
  '星流',
  '秒画',
  '蓝心',
  '文心一格'
];

function extractExplicitUnsupportedModel(intent: string): string | undefined {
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
    if (/flux|qwen|wan|sdxl|z[\s-]?image|index[\s-]?tts|tts/.test(lowered)) continue;
    if (HARDWARE_PATTERN.test(lowered)) continue;
    const tokens = lowered.split(/\s+/);
    if (tokens.every(token => GENERIC_LATIN_TERMS.has(token))) continue;
    return normalized;
  }

  return undefined;
}

export function parseSynthesisSpecFromIntent(intent: string): WorkflowSynthesisSpec {
  const lower = intent.toLowerCase();

  let taskKind: WorkflowSynthesisSpec['taskKind'] = 't2i';
  if (/视频|video|i2v|t2v|动效|运镜|wan/.test(lower)) {
    taskKind = 'video';
  } else if (/重绘|inpaint|遮罩|mask|去水印|修图|擦除/.test(lower)) {
    taskKind = 'inpaint';
  } else if (/图生图|i2i|风格迁移|参考图|换装|垫图/.test(lower)) {
    taskKind = 'i2i';
  } else if (/语音|克隆|配音|tts|音频|人声/.test(lower)) {
    taskKind = 'tts';
  }

  let modelFamily: WorkflowSynthesisSpec['modelFamily'] = 'Flux.1 Dev';
  let explicitKnownModel = false;

  if (taskKind !== 'video' && taskKind !== 'tts' && /z[\s-]?image|zimage|智象/.test(lower)) {
    modelFamily = 'Z-Image';
    explicitKnownModel = true;
  } else if (/qwen|千问/.test(lower)) {
    modelFamily = 'Qwen Image 2.1';
    explicitKnownModel = true;
  } else if (/wan|万象/.test(lower)) {
    modelFamily = 'Wan 2.1';
    explicitKnownModel = true;
  } else if (taskKind === 'video') {
    modelFamily = 'Wan 2.1';
  } else if (/sdxl|xl/.test(lower)) {
    modelFamily = 'SDXL';
    explicitKnownModel = true;
  } else if (/tts|index-tts/.test(lower)) {
    modelFamily = 'Index-TTS';
    explicitKnownModel = true;
  } else if (taskKind === 'tts') {
    modelFamily = 'Index-TTS';
  } else if (/flux/.test(lower)) {
    modelFamily = 'Flux.1 Dev';
    explicitKnownModel = true;
  }

  const unsupportedModel = explicitKnownModel
    ? undefined
    : extractExplicitUnsupportedModel(intent);

  const includeLora = /lora|风格权重|微调/.test(lower);
  const includeUpscale = /高清|放大|upscale|超分|4k|精修/.test(lower);

  const taskLabels: Record<WorkflowSynthesisSpec['taskKind'], string> = {
    t2i: '文生图',
    i2i: '图生图参考生成',
    inpaint: '局部遮罩重绘',
    video: '图生视频工作流',
    tts: '零样本语音克隆'
  };

  const quotedMatch = intent.match(/[“"']([^”"']{2,60})[”"']/);
  const subjectHint = quotedMatch?.[1] || '';

  let positivePrompt =
    'masterpiece, ultra detailed studio lighting, sharp focus, editorial composition, natural film grain';
  if (subjectHint) {
    positivePrompt = `${subjectHint}, ${positivePrompt}`;
  } else if (taskKind === 'video') {
    positivePrompt =
      'cinematic camera push in, smooth atmospheric motion, volumetric rim light, 24fps film aesthetic';
  } else if (taskKind === 'inpaint') {
    positivePrompt =
      'seamless texture reconstruction matching surrounding illumination, clean natural edges';
  } else if (taskKind === 'tts') {
    positivePrompt =
      '你好，我是 FlowLens 生成的语音克隆示例，请用自然温和、清晰沉稳的语调朗读这段内容。';
  }

  const extras: string[] = [];
  if (includeLora) extras.push('LoRA');
  if (includeUpscale) extras.push('超分放大');
  const suffix = extras.length > 0 ? ` (${extras.join('+')})` : '';

  const workflowName = `${unsupportedModel ?? modelFamily} ${taskLabels[taskKind]}${suffix}`;

  return {
    taskKind,
    modelFamily,
    workflowName,
    positivePrompt,
    negativePrompt: 'blurry, low quality, artifacts, watermark, distorted anatomy',
    includeLora,
    includeUpscale,
    ...(unsupportedModel ? { unsupportedModel } : {})
  };
}
