/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CompactNodeSnapshot, WorkflowGraphSnapshot } from '../../../../../../src/lib/backend/protocol.ts';
import type { FlowLensToolContext, RegisteredAgentTool } from './toolTypes.ts';

export interface DeploymentModelEntry {
  role: string;
  fileName: string;
  targetDir: string;
  nodeId: string;
  nodeTitle?: string;
}

export interface CustomNodePackageHint {
  packageName: string;
  nodeTypes: string[];
  installHint: string;
}

export interface DeploymentBomReport {
  workflowName: string;
  modelInfo: string;
  models: DeploymentModelEntry[];
  customPackages: CustomNodePackageHint[];
}

const KNOWN_CORE_PREFIXES = new Set([
  'CheckpointLoaderSimple',
  'UNETLoader',
  'CLIPLoader',
  'DualCLIPLoader',
  'VAELoader',
  'LoraLoader',
  'LoraLoaderModelOnly',
  'ControlNetLoader',
  'CLIPTextEncode',
  'KSampler',
  'KSamplerAdvanced',
  'SamplerCustom',
  'SamplerCustomAdvanced',
  'EmptyLatentImage',
  'EmptySD3LatentImage',
  'VAEDecode',
  'VAEDecodeTiled',
  'VAEEncode',
  'LoadImage',
  'SaveImage',
  'PreviewImage',
  'UpscaleModelLoader',
  'ImageUpscaleWithModel',
  'ImageScale',
  'ConditioningZeroOut'
]);

const PACKAGE_MATCHERS: { pattern: RegExp; packageName: string; installHint: string }[] = [
  {
    pattern: /^VHS_|VideoHelper/i,
    packageName: 'ComfyUI-VideoHelperSuite',
    installHint: 'Manager 搜索 ComfyUI-VideoHelperSuite'
  },
  {
    pattern: /Impact|FaceDetailer|SAMLoader|Ultralytics/i,
    packageName: 'ComfyUI-Impact-Pack',
    installHint: 'Manager 搜索 ComfyUI-Impact-Pack'
  },
  {
    pattern: /PuLID/i,
    packageName: 'ComfyUI-PuLID / PuLID_ComfyUI',
    installHint: 'Manager 搜索 PuLID'
  },
  {
    pattern: /KJNodes|SetNode|GetNode|ImageResizeKJ/i,
    packageName: 'ComfyUI-KJNodes',
    installHint: 'Manager 搜索 ComfyUI-KJNodes'
  },
  {
    pattern: /rgthree|Power Lora Loader/i,
    packageName: 'rgthree-comfy',
    installHint: 'Manager 搜索 rgthree-comfy'
  },
  {
    pattern: /GGUF|UnetLoaderGGUF|DualCLIPLoaderGGUF/i,
    packageName: 'ComfyUI-GGUF',
    installHint: 'Manager 搜索 ComfyUI-GGUF'
  },
  {
    pattern: /WanVideo|WanImageToVideo/i,
    packageName: 'ComfyUI-WanVideoWrapper',
    installHint: 'Manager 搜索 WanVideoWrapper 或升级原生 ComfyUI'
  },
  {
    pattern: /ControlNetAux|CannyEdge|DWPreprocessor|DepthAnything/i,
    packageName: 'comfyui_controlnet_aux',
    installHint: 'Manager 搜索 comfyui_controlnet_aux'
  }
];

function inferModelRoleAndDir(node: CompactNodeSnapshot): { role: string; targetDir: string } | null {
  const t = (node.type || '').toLowerCase();
  if (t.includes('checkpoint')) return { role: 'Checkpoint 底模', targetDir: 'models/checkpoints/' };
  if (t.includes('unet') || t.includes('diffusionmodel')) return { role: 'UNet / Diffusion 主模型', targetDir: 'models/diffusion_models/' };
  if (t.includes('lora')) return { role: 'LoRA 微调权重', targetDir: 'models/loras/' };
  if (t.includes('clip')) return { role: 'Text Encoder (CLIP)', targetDir: 'models/text_encoders/' };
  if (t.includes('vae')) return { role: 'VAE 解码器', targetDir: 'models/vae/' };
  if (t.includes('controlnet')) return { role: 'ControlNet 条件模型', targetDir: 'models/controlnet/' };
  if (t.includes('upscale')) return { role: '高清放大模型', targetDir: 'models/upscale_models/' };
  if (t.includes('pulid') || t.includes('ipadapter')) return { role: '特征保持权重', targetDir: 'models/ipadapter/' };
  return null;
}

function findModelFilename(params: (string | number | boolean)[]): string | null {
  for (const p of params) {
    if (typeof p !== 'string') continue;
    if (/\.(safetensors|ckpt|pt|pth|bin|gguf|sft|onnx)$/i.test(p.trim())) {
      return p.trim();
    }
  }
  return null;
}

export function computeDeploymentBom(snapshot: WorkflowGraphSnapshot): DeploymentBomReport {
  const models: DeploymentModelEntry[] = [];
  const packageMap = new Map<string, CustomNodePackageHint>();

  for (const node of snapshot.nodes) {
    const roleInfo = inferModelRoleAndDir(node);
    const fileName = findModelFilename(node.summaryParams || []);
    if (roleInfo && fileName) {
      models.push({
        role: roleInfo.role,
        fileName,
        targetDir: roleInfo.targetDir,
        nodeId: node.id,
        nodeTitle: node.title
      });
    }

    if (!KNOWN_CORE_PREFIXES.has(node.type)) {
      const matched = PACKAGE_MATCHERS.find(m => m.pattern.test(node.type));
      if (matched) {
        const existing = packageMap.get(matched.packageName);
        if (existing) {
          if (!existing.nodeTypes.includes(node.type)) {
            existing.nodeTypes.push(node.type);
          }
        } else {
          packageMap.set(matched.packageName, {
            packageName: matched.packageName,
            nodeTypes: [node.type],
            installHint: matched.installHint
          });
        }
      }
    }
  }

  return {
    workflowName: snapshot.workflowName || '未命名工作流',
    modelInfo: snapshot.modelInfo || 'Universal',
    models,
    customPackages: Array.from(packageMap.values())
  };
}

export const extractDeploymentBomTool: RegisteredAgentTool = {
  name: 'extract_deployment_bom',
  label: '提取装机模型与插件清单',
  description: '抽取当前画布工作流所需的模型权重文件名、ComfyUI 标准存放目录与第三方 Custom Node 插件清单。',
  inputHint: '{}（需处于工作流画布上下文）',
  readonlyTool: true,
  async execute(_input, ctx: FlowLensToolContext) {
    const snap = ctx.request.snapshot;
    if (!snap) {
      return {
        available: false,
        message: '当前处于全局知识库视图，请先打开某个具体工作流画布后再提取其模型与插件清单。'
      };
    }
    return computeDeploymentBom(snap);
  }
};

export const verifyLocalComfyUiEnvTool: RegisteredAgentTool = {
  name: 'verify_local_comfyui_env',
  label: '本机 ComfyUI 环境真核验',
  description:
    '连接用户本机运行中的 ComfyUI 服务（/object_info 与 /system_stats），100% 精准核验当前工作流所需的节点类与模型权重是否已在本机安装。',
  inputHint: '{"comfyUrl"?: string}',
  readonlyTool: true,
  async execute(input, { request, services }) {
    if (!request.activeRawWorkflow) {
      return {
        connected: false,
        error: '当前未打开具体工作流画布，无法执行本机 ComfyUI 节点与模型核验。'
      };
    }
    if (!services?.comfyUi) {
      return {
        connected: false,
        error: '当前运行环境未提供 ComfyUI 探针能力，无法执行本机核验。'
      };
    }
    const overrideUrl =
      typeof input.comfyUrl === 'string' && input.comfyUrl.trim()
        ? input.comfyUrl.trim()
        : request.comfyUiUrl;
    return services.comfyUi.verifyWorkflow(request.activeRawWorkflow, overrideUrl);
  }
};
