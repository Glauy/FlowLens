/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyNode, ComfyWorkflowRaw } from '../types/workflow';
import type { ComfyUiVerificationPayload } from './backend/comfyProtocol';

export interface ComfyBomModelItem {
  role: string;
  fileName: string;
  targetDir: string;
  nodeIds: string[];
  status: 'unknown' | 'installed' | 'missing';
}

export interface ComfyBomPackageItem {
  packageName: string;
  nodeTypes: string[];
  nodeIds: string[];
  installHint: string;
  missingNodeTypes: string[];
  status: 'unknown' | 'installed' | 'missing';
}

export interface ComfyBomReport {
  workflowName: string;
  modelInfo: string;
  models: ComfyBomModelItem[];
  customPackages: ComfyBomPackageItem[];
  coreNodeCount: number;
  customNodeCount: number;
}

const VIRTUAL_UI_TYPES = new Set([
  'Note',
  'MarkdownNote',
  'Reroute',
  'PrimitiveNode',
  'Subgraph',
  'SubgraphInput',
  'SubgraphOutput',
  'GetNode',
  'SetNode',
  'Anything Everywhere',
  'Anything Everywhere3',
  'Anything Everywhere?'
]);

const KNOWN_CORE_NODE_TYPES = new Set([
  'CheckpointLoaderSimple',
  'CheckpointLoader',
  'UNETLoader',
  'CLIPLoader',
  'DualCLIPLoader',
  'VAELoader',
  'LoraLoader',
  'LoraLoaderModelOnly',
  'ControlNetLoader',
  'CLIPTextEncode',
  'CLIPTextEncodeFlux',
  'KSampler',
  'KSamplerAdvanced',
  'SamplerCustom',
  'SamplerCustomAdvanced',
  'KSamplerSelect',
  'BasicScheduler',
  'FluxGuidance',
  'ModelSamplingFlux',
  'EmptyLatentImage',
  'EmptySD3LatentImage',
  'VAEDecode',
  'VAEDecodeTiled',
  'VAEEncode',
  'VAEEncodeTiled',
  'LoadImage',
  'LoadImageMask',
  'SaveImage',
  'PreviewImage',
  'UpscaleModelLoader',
  'ImageUpscaleWithModel',
  'ImageScale',
  'ImageScaleBy',
  'ConditioningZeroOut',
  'ConditioningCombine',
  'ConditioningSetArea',
  'ConditioningSetMask',
  'SetLatentNoiseMask',
  'ControlNetApply',
  'ControlNetApplyAdvanced'
]);

const PACKAGE_MATCHERS: Array<{ pattern: RegExp; packageName: string; installHint: string }> = [
  {
    pattern: /^VHS_|VideoHelper/i,
    packageName: 'ComfyUI-VideoHelperSuite',
    installHint: 'ComfyUI-Manager 搜索安装 ComfyUI-VideoHelperSuite'
  },
  {
    pattern: /Impact|FaceDetailer|SAMLoader|Ultralytics/i,
    packageName: 'ComfyUI-Impact-Pack',
    installHint: 'ComfyUI-Manager 搜索安装 ComfyUI-Impact-Pack'
  },
  {
    pattern: /PuLID/i,
    packageName: 'ComfyUI-PuLID / PuLID_ComfyUI',
    installHint: 'ComfyUI-Manager 搜索安装 PuLID 节点包'
  },
  {
    pattern: /IPAdapter/i,
    packageName: 'ComfyUI_IPAdapter_plus',
    installHint: 'ComfyUI-Manager 搜索安装 ComfyUI_IPAdapter_plus'
  },
  {
    pattern: /KJNodes|ImageResizeKJ|ColorMatch/i,
    packageName: 'ComfyUI-KJNodes',
    installHint: 'ComfyUI-Manager 搜索安装 ComfyUI-KJNodes'
  },
  {
    pattern: /rgthree|Power Lora Loader/i,
    packageName: 'rgthree-comfy',
    installHint: 'ComfyUI-Manager 搜索安装 rgthree-comfy'
  },
  {
    pattern: /GGUF|UnetLoaderGGUF|DualCLIPLoaderGGUF/i,
    packageName: 'ComfyUI-GGUF',
    installHint: 'ComfyUI-Manager 搜索安装 ComfyUI-GGUF'
  },
  {
    pattern: /WanVideo|WanImageToVideo/i,
    packageName: 'ComfyUI-WanVideoWrapper',
    installHint: '升级原生 ComfyUI 或安装 WanVideoWrapper'
  },
  {
    pattern: /ControlNetAux|CannyEdge|DWPreprocessor|DepthAnything|LineArt/i,
    packageName: 'comfyui_controlnet_aux',
    installHint: 'ComfyUI-Manager 搜索安装 comfyui_controlnet_aux'
  },
  {
    pattern: /Reactor/i,
    packageName: 'comfyui-reactor-node',
    installHint: 'ComfyUI-Manager 搜索安装 ReActor 换脸扩展'
  }
];

const MODEL_FILE_RE = /\.(safetensors|ckpt|pt|pth|bin|gguf|sft|onnx)$/i;

function inferRoleAndDir(nodeType: string): { role: string; targetDir: string } {
  const t = nodeType.toLowerCase();
  if (t.includes('checkpoint')) return { role: 'Checkpoint 底模', targetDir: 'models/checkpoints/' };
  if (t.includes('unet') || t.includes('diffusionmodel') || t.includes('gguf')) {
    return { role: 'UNet / Diffusion 主模型', targetDir: 'models/diffusion_models/' };
  }
  if (t.includes('lora')) return { role: 'LoRA 微调权重', targetDir: 'models/loras/' };
  if (t.includes('clip') || t.includes('t5') || t.includes('text_encoder')) {
    return { role: 'Text Encoder (CLIP/T5)', targetDir: 'models/text_encoders/' };
  }
  if (t.includes('vae')) return { role: 'VAE 解码器', targetDir: 'models/vae/' };
  if (t.includes('controlnet')) return { role: 'ControlNet 条件模型', targetDir: 'models/controlnet/' };
  if (t.includes('upscale')) return { role: '高清放大模型', targetDir: 'models/upscale_models/' };
  if (t.includes('pulid') || t.includes('ipadapter')) {
    return { role: '特征参考权重', targetDir: 'models/ipadapter/' };
  }
  return { role: '扩展权重文件', targetDir: 'models/' };
}

function collectNodeModelFiles(node: ComfyNode): string[] {
  const found: string[] = [];
  if (Array.isArray(node.widgets_values)) {
    for (const v of node.widgets_values) {
      if (typeof v === 'string' && MODEL_FILE_RE.test(v.trim())) {
        found.push(v.trim());
      }
    }
  }
  return found;
}

export function buildComfyBomReport(params: {
  raw: ComfyWorkflowRaw;
  workflowName?: string;
  modelInfo?: string;
  liveVerification?: ComfyUiVerificationPayload | null;
}): ComfyBomReport {
  const { raw, workflowName = '当前工作流', modelInfo = 'Universal', liveVerification } = params;
  const nodes = Array.isArray(raw?.nodes) ? raw.nodes : [];

  const installedModelsLower = new Set(
    (liveVerification?.installedModels || []).map(m => m.toLowerCase())
  );
  const missingModelsLower = new Set(
    (liveVerification?.missingModels || []).map(m => m.modelName.toLowerCase())
  );
  const installedNodesSet = new Set(liveVerification?.installedNodes || []);
  const missingNodesSet = new Set((liveVerification?.missingNodes || []).map(m => m.nodeType));
  const hasVerification = Boolean(liveVerification?.connected);

  const modelMap = new Map<string, ComfyBomModelItem>();
  const packageMap = new Map<string, ComfyBomPackageItem>();
  let coreNodeCount = 0;
  let customNodeCount = 0;

  for (const node of nodes) {
    if (!node || typeof node.type !== 'string') continue;
    const nodeType = node.type.trim();
    if (!nodeType || VIRTUAL_UI_TYPES.has(nodeType)) continue;
    const nodeId = String(node.id);

    const files = collectNodeModelFiles(node);
    if (files.length > 0) {
      const { role, targetDir } = inferRoleAndDir(nodeType);
      for (const fileName of files) {
        const key = `${targetDir}:${fileName.toLowerCase()}`;
        const existing = modelMap.get(key);
        if (existing) {
          if (!existing.nodeIds.includes(nodeId)) {
            existing.nodeIds.push(nodeId);
          }
        } else {
          let status: ComfyBomModelItem['status'] = 'unknown';
          if (hasVerification) {
            if (missingModelsLower.has(fileName.toLowerCase())) {
              status = 'missing';
            } else if (installedModelsLower.has(fileName.toLowerCase())) {
              status = 'installed';
            }
          }
          modelMap.set(key, {
            role,
            fileName,
            targetDir,
            nodeIds: [nodeId],
            status
          });
        }
      }
    }

    if (KNOWN_CORE_NODE_TYPES.has(nodeType)) {
      coreNodeCount += 1;
      continue;
    }

    customNodeCount += 1;
    const matched = PACKAGE_MATCHERS.find(m => m.pattern.test(nodeType));
    const pkgKey = matched ? matched.packageName : `第三方节点: ${nodeType}`;
    const pkgHint = matched
      ? matched.installHint
      : '使用 ComfyUI-Manager 「Install Missing Custom Nodes」自动识别安装';

    let pkg = packageMap.get(pkgKey);
    if (!pkg) {
      pkg = {
        packageName: pkgKey,
        nodeTypes: [],
        nodeIds: [],
        installHint: pkgHint,
        missingNodeTypes: [],
        status: 'unknown'
      };
      packageMap.set(pkgKey, pkg);
    }

    if (!pkg.nodeTypes.includes(nodeType)) pkg.nodeTypes.push(nodeType);
    if (!pkg.nodeIds.includes(nodeId)) pkg.nodeIds.push(nodeId);
    if (hasVerification && missingNodesSet.has(nodeType) && !pkg.missingNodeTypes.includes(nodeType)) {
      pkg.missingNodeTypes.push(nodeType);
    }
  }

  for (const pkg of packageMap.values()) {
    if (!hasVerification) {
      pkg.status = 'unknown';
    } else if (pkg.missingNodeTypes.length > 0) {
      pkg.status = 'missing';
    } else if (pkg.nodeTypes.every(nt => installedNodesSet.has(nt))) {
      pkg.status = 'installed';
    }
  }

  // Sort missing items to the top
  const rankStatus = (s: 'missing' | 'unknown' | 'installed') =>
    s === 'missing' ? 0 : s === 'unknown' ? 1 : 2;

  const models = Array.from(modelMap.values()).sort(
    (a, b) => rankStatus(a.status) - rankStatus(b.status) || a.targetDir.localeCompare(b.targetDir)
  );
  const customPackages = Array.from(packageMap.values()).sort(
    (a, b) => rankStatus(a.status) - rankStatus(b.status) || b.nodeIds.length - a.nodeIds.length
  );

  return {
    workflowName,
    modelInfo,
    models,
    customPackages,
    coreNodeCount,
    customNodeCount
  };
}

export function formatComfyBomAsMarkdown(report: ComfyBomReport): string {
  const lines: string[] = [
    `## ${report.workflowName} — ComfyUI 装机清单 (${report.modelInfo})`,
    ''
  ];

  lines.push(`### 1. 模型权重清单 (${report.models.length})`);
  if (report.models.length === 0) {
    lines.push('- 未检出显式声明的模型权重文件。');
  } else {
    for (const m of report.models) {
      const badge =
        m.status === 'missing' ? '[缺失] ' : m.status === 'installed' ? '[已就绪] ' : '';
      lines.push(`- ${badge}**${m.role}**：\`${m.fileName}\` → 放入 \`${m.targetDir}\` (节点 #${m.nodeIds.join(', #')})`);
    }
  }

  lines.push('');
  lines.push(`### 2. 自定义扩展节点清单 (${report.customPackages.length} 类 / ${report.customNodeCount} 节点)`);
  if (report.customPackages.length === 0) {
    lines.push('- 全部节点均属 ComfyUI 原生核心节点，无需额外插件包。');
  } else {
    for (const pkg of report.customPackages) {
      const badge =
        pkg.status === 'missing' ? '[缺失] ' : pkg.status === 'installed' ? '[已安装] ' : '';
      lines.push(`- ${badge}**${pkg.packageName}**（包含节点：\`${pkg.nodeTypes.join('`, `')}\`）— ${pkg.installHint}`);
    }
  }

  return lines.join('\n');
}
