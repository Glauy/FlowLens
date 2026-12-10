/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyNode } from '../types/workflow';

export type NodeColorStyle = 'header' | 'full';

export type NodeColorCategoryId =
  | 'checkpoint'
  | 'clip'
  | 'sampler'
  | 'vae'
  | 'latent'
  | 'lora'
  | 'controlnet'
  | 'face'
  | 'inpaint'
  | 'video'
  | 'output'
  | 'default';

export interface CustomNodeColorRule {
  id: string;
  pattern: string;
  color: string;
  enabled: boolean;
}

export interface NodeColorConfig {
  categoryColors: Partial<Record<NodeColorCategoryId, string>>;
  customRules: CustomNodeColorRule[];
}

export const DEFAULT_NODE_COLOR_CONFIG: NodeColorConfig = {
  categoryColors: {},
  customRules: []
};

export interface NodeColorCategoryMeta {
  id: NodeColorCategoryId;
  label: string;
  examples: string;
  defaultToken: string;
  suggestedHex: string;
}

export const NODE_COLOR_CATEGORY_META: NodeColorCategoryMeta[] = [
  {
    id: 'checkpoint',
    label: '主模型 / UNET 加载',
    examples: 'CheckpointLoaderSimple, UNETLoader, GGUFLoader',
    defaultToken: 'var(--canvas-header-checkpoint)',
    suggestedHex: '#6344e5'
  },
  {
    id: 'clip',
    label: '文本编码 / 提示词',
    examples: 'CLIPTextEncode, DualCLIPLoader, CLIPLoader',
    defaultToken: 'var(--canvas-header-clip)',
    suggestedHex: '#c87f0a'
  },
  {
    id: 'sampler',
    label: '采样器 / 调度器',
    examples: 'KSampler, SamplerCustom, BasicScheduler',
    defaultToken: 'var(--canvas-header-sampler)',
    suggestedHex: '#10895c'
  },
  {
    id: 'vae',
    label: 'VAE 模型与编解码',
    examples: 'VAELoader, VAEDecode, VAEEncode',
    defaultToken: 'var(--canvas-header-vae)',
    suggestedHex: '#d13250'
  },
  {
    id: 'latent',
    label: '潜空间构建与变换',
    examples: 'EmptyLatentImage, LatentUpscale',
    defaultToken: 'var(--canvas-header-latent)',
    suggestedHex: '#c9347c'
  },
  {
    id: 'lora',
    label: 'LoRA 权重加载',
    examples: 'LoraLoader, LoraLoaderModelOnly',
    defaultToken: 'var(--canvas-header-lora)',
    suggestedHex: '#8438d6'
  },
  {
    id: 'controlnet',
    label: 'ControlNet / 条件控制',
    examples: 'ControlNetLoader, ControlNetApply',
    defaultToken: 'var(--canvas-header-controlnet)',
    suggestedHex: '#0d8f82'
  },
  {
    id: 'face',
    label: '人脸 / 视觉参考 (PuLID/IPAdapter)',
    examples: 'PuLID, InstantID, IPAdapter, FaceDetailer',
    defaultToken: 'var(--canvas-header-face)',
    suggestedHex: '#4f46e5'
  },
  {
    id: 'inpaint',
    label: '局部重绘 / 遮罩处理',
    examples: 'InpaintModelConditioning, LoadImageMask',
    defaultToken: 'var(--canvas-header-inpaint)',
    suggestedHex: '#b42343'
  },
  {
    id: 'video',
    label: '视频生成与合成',
    examples: 'WanImageToVideo, AnimateDiff, VHS_VideoCombine',
    defaultToken: 'var(--canvas-header-video)',
    suggestedHex: '#b8780a'
  },
  {
    id: 'output',
    label: '素材输入 / 成果保存预览',
    examples: 'LoadImage, SaveImage, PreviewImage, SaveAudio',
    defaultToken: 'var(--canvas-header-output)',
    suggestedHex: '#2563eb'
  },
  {
    id: 'default',
    label: '其他通用 / 路由节点',
    examples: 'Reroute, Primitive, Note, ImageScale',
    defaultToken: 'var(--canvas-header-default)',
    suggestedHex: '#64748b'
  }
];

const CATEGORY_TOKEN_MAP: Record<NodeColorCategoryId, string> = NODE_COLOR_CATEGORY_META.reduce(
  (acc, item) => {
    acc[item.id] = item.defaultToken;
    return acc;
  },
  {} as Record<NodeColorCategoryId, string>
);

export const NODE_COLOR_SWATCHES = [
  '#6366f1', // Indigo
  '#2563eb', // Cobalt
  '#0d9488', // Teal
  '#10b981', // Emerald
  '#ca8a04', // Ochre
  '#ea580c', // Amber Orange
  '#dc2626', // Crimson
  '#db2777', // Magenta
  '#9333ea', // Violet
  '#64748b'  // Neutral Slate
] as const;

export interface NodeColorPreset {
  id: string;
  label: string;
  description: string;
  categoryColors: Partial<Record<NodeColorCategoryId, string>>;
}

export const NODE_COLOR_PRESETS: NodeColorPreset[] = [
  {
    id: 'theme_default',
    label: '跟随主题校准',
    description: '自适应亮/暗双模式与当前视觉主题的工程色板',
    categoryColors: {}
  },
  {
    id: 'comfy_classic',
    label: 'ComfyUI 高辨识',
    description: '高区分度工作流环节着色（紫模型 · 橙提示词 · 绿采样 · 蓝输出）',
    categoryColors: {
      checkpoint: '#6366f1',
      clip: '#d97706',
      sampler: '#10b981',
      vae: '#dc2626',
      latent: '#db2777',
      lora: '#9333ea',
      controlnet: '#0d9488',
      face: '#4f46e5',
      inpaint: '#e11d48',
      video: '#ea580c',
      output: '#2563eb',
      default: '#64748b'
    }
  },
  {
    id: 'soft_mineral',
    label: '柔和矿石色系',
    description: '低刺激柔和色调，适合长时间编排复杂大型工作流',
    categoryColors: {
      checkpoint: '#6b72c9',
      clip: '#b5834b',
      sampler: '#3f8f72',
      vae: '#b55764',
      latent: '#a85f89',
      lora: '#8869b8',
      controlnet: '#418c87',
      face: '#5c6bc0',
      inpaint: '#aa4f61',
      video: '#b47c45',
      output: '#4a7ab8',
      default: '#6e7987'
    }
  }
];

export function classifyNodeColorCategory(type: string = ''): NodeColorCategoryId {
  const t = type.toLowerCase();
  if (t === 'subgraphinput') return 'controlnet';
  if (t === 'subgraphoutput') return 'output';
  if (t.includes('checkpoint') || t.includes('unet') || t.includes('diffusionmodel') || t.includes('gguf')) {
    return 'checkpoint';
  }
  if (t.includes('lora')) return 'lora';
  if (t.includes('clip') || t.includes('textencode')) return 'clip';
  if (t.includes('ksampler') || t.includes('sampler') || t.includes('guider') || t.includes('scheduler')) {
    return 'sampler';
  }
  if (t.includes('vae')) return 'vae';
  if (t.includes('latent')) return 'latent';
  if (t.includes('controlnet')) return 'controlnet';
  if (t.includes('pulid') || t.includes('face') || t.includes('ipadapter') || t.includes('instantid')) {
    return 'face';
  }
  if (t.includes('inpaint') || t.includes('mask')) return 'inpaint';
  if (t.includes('video') || t.includes('animate') || t.includes('wan') || t.includes('vhs_')) {
    return 'video';
  }
  if (
    t.includes('save') ||
    t.includes('preview') ||
    t.includes('loadimage') ||
    t.includes('loadaudio') ||
    t.includes('combine')
  ) {
    return 'output';
  }
  return 'default';
}

export function getCategoryLabel(category: NodeColorCategoryId): string {
  return NODE_COLOR_CATEGORY_META.find(c => c.id === category)?.label || '通用节点';
}

function matchesColorRulePattern(node: Pick<ComfyNode, 'type' | 'title'>, pattern: string): boolean {
  const tokens = pattern
    .split(/[,，\s]+/)
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return false;
  const hay = `${node.type || ''} ${node.title || ''}`.toLowerCase();
  return tokens.some(tok => hay.includes(tok));
}

export type ResolvedNodeColorSource =
  | 'subgraph'
  | 'node_override'
  | 'custom_rule'
  | 'category_custom'
  | 'category_default';

export interface ResolvedNodeColor {
  color: string;
  source: ResolvedNodeColorSource;
  category: NodeColorCategoryId;
  matchedRule?: CustomNodeColorRule;
}

/**
 * Resolves the active accent color for a node using deterministic precedence:
 *   1. Subgraph container custom color (when node.type === 'Subgraph')
 *   2. Explicit per-node override (`node.color` or `node.bgcolor`)
 *   3. Site custom pattern rule (`customRules`)
 *   4. Site category color override (`categoryColors[category]`)
 *   5. Theme-calibrated category default (`var(--canvas-header-*)`)
 */
export function resolveNodeColor(
  node: Pick<ComfyNode, 'type' | 'title' | 'color' | 'bgcolor' | 'properties'>,
  config?: NodeColorConfig
): ResolvedNodeColor {
  const category = classifyNodeColorCategory(node.type);

  if (node.type === 'Subgraph') {
    const sgColor =
      typeof node.properties?.subgraphColor === 'string' && node.properties.subgraphColor.trim()
        ? node.properties.subgraphColor.trim()
        : 'var(--color-primary-text)';
    return {
      color: sgColor,
      source: 'subgraph',
      category
    };
  }

  const explicitNodeColor =
    (typeof node.color === 'string' && node.color.trim()) ||
    (typeof node.bgcolor === 'string' && node.bgcolor.trim()) ||
    '';
  if (explicitNodeColor) {
    return {
      color: explicitNodeColor,
      source: 'node_override',
      category
    };
  }

  if (config?.customRules && config.customRules.length > 0) {
    for (const rule of config.customRules) {
      if (!rule.enabled || !rule.color?.trim()) continue;
      if (matchesColorRulePattern(node, rule.pattern)) {
        return {
          color: rule.color.trim(),
          source: 'custom_rule',
          category,
          matchedRule: rule
        };
      }
    }
  }

  const categoryColor = config?.categoryColors?.[category]?.trim();
  if (categoryColor) {
    return {
      color: categoryColor,
      source: 'category_custom',
      category
    };
  }

  return {
    color: CATEGORY_TOKEN_MAP[category] || 'var(--canvas-header-default)',
    source: 'category_default',
    category
  };
}

export function sanitizeNodeColorConfig(rawConfig: unknown): NodeColorConfig {
  if (!rawConfig || typeof rawConfig !== 'object') {
    return { categoryColors: {}, customRules: [] };
  }
  const obj = rawConfig as Partial<NodeColorConfig>;
  const validCategories = new Set<string>(NODE_COLOR_CATEGORY_META.map(c => c.id));
  const categoryColors: Partial<Record<NodeColorCategoryId, string>> = {};
  if (obj.categoryColors && typeof obj.categoryColors === 'object') {
    for (const [k, v] of Object.entries(obj.categoryColors)) {
      if (validCategories.has(k) && typeof v === 'string' && v.trim()) {
        categoryColors[k as NodeColorCategoryId] = v.trim();
      }
    }
  }
  const customRules: CustomNodeColorRule[] = Array.isArray(obj.customRules)
    ? obj.customRules
        .filter(
          (r): r is CustomNodeColorRule =>
            Boolean(r && typeof r === 'object' && typeof r.pattern === 'string' && typeof r.color === 'string')
        )
        .map((r, idx) => ({
          id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `rule_${idx}`,
          pattern: r.pattern.trim(),
          color: r.color.trim(),
          enabled: r.enabled !== false
        }))
        .filter(r => r.pattern.length > 0 && r.color.length > 0)
    : [];

  return { categoryColors, customRules };
}
