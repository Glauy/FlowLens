/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AgentImageAttachment, WorkflowAssistTaskType } from '../../../lib/backend';

export const MAX_ATTACHED_IMAGES = 3;
const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024;
const COMPRESS_THRESHOLD_BYTES = 1.2 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1280;

export const ALLOWED_MIME_TYPES = new Set<AgentImageAttachment['mimeType']>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
]);

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsDataURL(file);
  });
}

export function compressDataUrlIfNeeded(
  dataUrl: string,
  mimeType: AgentImageAttachment['mimeType'],
  rawBytes: number
): Promise<{ dataUrl: string; mimeType: AgentImageAttachment['mimeType'] }> {
  if (mimeType === 'image/gif') {
    return Promise.resolve({ dataUrl, mimeType });
  }
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      const needsResize = w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION;
      if (!needsResize && rawBytes <= COMPRESS_THRESHOLD_BYTES) {
        resolve({ dataUrl, mimeType });
        return;
      }
      const scale = needsResize ? Math.min(MAX_IMAGE_DIMENSION / w, MAX_IMAGE_DIMENSION / h) : 1;
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mimeType });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const outMime: AgentImageAttachment['mimeType'] =
        mimeType === 'image/png' && rawBytes <= 2 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
      const compressed = canvas.toDataURL(outMime, 0.85);
      resolve({ dataUrl: compressed, mimeType: outMime });
    };
    img.onerror = () => resolve({ dataUrl, mimeType });
    img.src = dataUrl;
  });
}

export async function prepareImageAttachment(
  file: File,
  source: 'upload' | 'paste'
): Promise<AgentImageAttachment> {
  const mime = (file.type || '').toLowerCase() as AgentImageAttachment['mimeType'];
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new Error('仅支持 PNG / JPEG / WebP / GIF 格式的图片');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('单张图片不能超过 15 MB');
  }
  const rawDataUrl = await readFileAsDataUrl(file);
  const { dataUrl, mimeType } = await compressDataUrlIfNeeded(rawDataUrl, mime, file.size);
  return {
    id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name || `screenshot.${mimeType.split('/')[1]}`,
    mimeType,
    dataUrl,
    source
  };
}

export interface CopilotPresetItem {
  title: string;
  subtitle: string;
  prompt: string;
  taskType: WorkflowAssistTaskType;
}

export function buildCopilotPresets(
  scopeMode: 'library' | 'canvas',
  isBlankWorkflow: boolean
): CopilotPresetItem[] {
  if (scopeMode === 'canvas' && isBlankWorkflow) {
    return [
      {
        title: '在空白画布搭建 Flux.1 Dev 文生图 + 2x 超分链路',
        subtitle: '自动装配 UNET/CLIP/VAE 加载、正向提示词、采样器、超分放大与保存节点',
        prompt: '在当前空白画布搭建 Flux.1 Dev 文生图并追加 2x 超分放大链路',
        taskType: 'modify_workflow'
      },
      {
        title: '在空白画布搭建 Qwen Image 2.1 文生图链路',
        subtitle: '生成完整千问生图节点链与工程连线并聚光定位全部节点',
        prompt: '在当前空白画布搭建 Qwen Image 2.1 文生图标准工作流',
        taskType: 'modify_workflow'
      },
      {
        title: '在空白画布搭建 Wan 2.1 图生视频 (I2V) 链路',
        subtitle: '装配视频输入、模型加载、时序采样与视频导出节点',
        prompt: '在当前空白画布搭建 Wan 2.1 图生视频工作流',
        taskType: 'modify_workflow'
      },
      {
        title: '在空白画布搭建局部遮罩重绘 (Inpaint) 链路',
        subtitle: '创建加载图像、遮罩重绘编码与采样输出链路',
        prompt: '在当前空白画布搭建局部重绘（Inpaint）工作流节点',
        taskType: 'modify_workflow'
      }
    ];
  }
  if (scopeMode === 'canvas') {
    return [
      {
        title: '分步导览当前工作流（画布聚光灯）',
        subtitle: '拆解为顺序执行章节，步进时自动框选并聚光高亮对应子图',
        prompt: '请分步导览讲解当前工作流，按阶段用画布聚光灯带我梳理核心链路',
        taskType: 'guided_tour'
      },
      {
        title: 'AI 应用式调参控制面与导出 JSON',
        subtitle: '直接修改提示词、步数、CFG 与权重，应用到画布或复制可运行 JSON',
        prompt: '提取当前工作流的核心可调参数面，让我直接改参并导出可运行 JSON',
        taskType: 'extract_controls'
      },
      {
        title: '画布局部改写：追加 2x 超分或 8步加速',
        subtitle: '自动在 VAEDecode 后接高清放大链路或插接蒸馏 LoRA，改动可一键撤销',
        prompt: '在当前工作流 VAEDecode 后追加 2x 高清放大链路（Upscale），并聚光定位新增节点',
        taskType: 'modify_workflow'
      },
      {
        title: '运行前参数冲突与断路体检',
        subtitle: '排查蒸馏 LoRA 与步数冲突、高 CFG、未连线节点与爆显存风险（也可粘贴崩图排查）',
        prompt: '对当前工作流做运行前工程体检，标出风险节点和配置建议',
        taskType: 'preflight_audit'
      }
    ];
  }
  return [
    {
      title: '按素材与任务智能召回工作流',
      subtitle: '自动匹配兼容工作流与空闲输入槽位，生成装配提案并在打开后聚光定位',
      prompt: '我有一张人像素材图，帮我匹配最合适的高画质工作流并装配好输入节点',
      taskType: 'match_workflow'
    },
    {
      title: '全库文档盲区巡检与素材槽位匹配',
      subtitle: '扫描缺少工程备忘的工作流与未绑定素材的输入节点，一键补齐',
      prompt: '请巡检知识库里所有工作流，找出缺少工程文档或未绑定输入素材的条目',
      taskType: 'audit_library'
    },
    {
      title: '语义对比两个工作流版本差异',
      subtitle: '生成节点规模、模型精度、LoRA 与采样参数对照表及选型结论',
      prompt: '语义对比知识库中两个相似工作流的节点、模型和采样参数差异',
      taskType: 'compare_workflows'
    },
    {
      title: '按显存条件检索或新建骨架流',
      subtitle: '筛选低显存 / FP8 工作流，或用自然语言生成可运行的 ComfyUI 骨架',
      prompt: '帮我创建一个适合 8G 显存的文生图加 2x 高清放大工作流并打开画布',
      taskType: 'product_command'
    }
  ];
}
