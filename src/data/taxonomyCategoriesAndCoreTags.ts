/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TagCategory, Tag } from '../types/workflow';

export const DEFAULT_CATEGORIES: TagCategory[] = [
  {
    id: 'cat_task',
    key: 'task',
    name: '任务 / 功能',
    description: '文生图、图生图、视频生成、局部重绘等核心生成与编辑目标',
    color: '#10b981',
    isSystem: true,
    order: 1,
    icon: 'Target'
  },
  {
    id: 'cat_model',
    key: 'model',
    name: '模型 / 架构',
    description: 'Flux、SDXL、SD 1.5、HunyuanVideo、Wan 2.1 等底模生态体系',
    color: '#8b5cf6',
    isSystem: true,
    order: 2,
    icon: 'Cpu'
  },
  {
    id: 'cat_technique',
    key: 'technique',
    name: '技术 / 方法',
    description: 'ControlNet, IP-Adapter, LoRA, PuLID, FaceDetailer 等核心技术组件',
    color: '#ec4899',
    isSystem: true,
    order: 3,
    icon: 'Zap'
  },
  {
    id: 'cat_scenario',
    key: 'scenario',
    name: '应用场景',
    description: '人像写真、二次元动漫、电商商拍、概念设计等垂直业务场景',
    color: '#f59e0b',
    isSystem: true,
    order: 4,
    icon: 'Palette'
  },
  {
    id: 'cat_type',
    key: 'type',
    name: '工作流类型',
    description: '完整端到端生产流、模块化子流、节点组模板、后处理重绘链',
    color: '#06b6d4',
    isSystem: true,
    order: 5,
    icon: 'Layers'
  },
  {
    id: 'cat_custom',
    key: 'custom',
    name: '特征与特质',
    description: '标杆典藏、生产就绪、秒级极速、轻量显存等工程就绪度与体验特质',
    color: '#6366f1',
    isSystem: true,
    order: 6,
    icon: 'Sparkles'
  }
];

export const TASK_AND_MODEL_TAGS: Tag[] = [
  { id: 'tag_t2i', categoryId: 'cat_task', name: '文生图', isFeatured: true, description: '纯文本提示词引导的高清图像生成' },
  { id: 'tag_i2i', categoryId: 'cat_task', name: '图生图', isFeatured: true, description: '基于垫图/参考图的风格转绘与重构' },
  { id: 'tag_t2v', categoryId: 'cat_task', name: '视频生成', isFeatured: true, description: '文生视频或时空潜空间动态视频生成' },
  { id: 'tag_i2v', categoryId: 'cat_task', name: '图生视频', isFeatured: true, description: '单张或首尾帧静态图片动态化运镜' },
  { id: 'tag_v2v', categoryId: 'cat_task', name: '视频重绘', isFeatured: true, description: '逐帧风格化重绘与视频重构渲染' },
  { id: 'tag_inpaint', categoryId: 'cat_task', name: '局部重绘', isFeatured: true, description: '基于 Mask 蒙版的局部内容替换与修补' },
  { id: 'tag_outpaint', categoryId: 'cat_task', name: '扩图外绘', isFeatured: false, description: '向画布边界外无限延展扩展视野' },
  { id: 'tag_faceswap', categoryId: 'cat_task', name: '换脸修复', isFeatured: true, description: '精准人脸特征一致性替换与融合' },
  { id: 'tag_facedetail', categoryId: 'cat_task', name: '面部精修', isFeatured: true, description: '面部局部检测、手部修复与高清细化 (Impact Pack)' },
  { id: 'tag_task_upscale', categoryId: 'cat_task', name: '后处理放大', isFeatured: true, description: 'SUPIR / 4x-UltraSharp 画质重建与超分无损放大' },
  { id: 'tag_sketch2img', categoryId: 'cat_task', name: '线稿草图转图', isFeatured: false, description: '手绘涂鸦或线稿快速上色生成完稿' },
  { id: 'tag_relight', categoryId: 'cat_task', name: '光照重构', isFeatured: false, description: '前景打光、阴影重建与环境光效重塑' },
  { id: 'tag_pose_motion', categoryId: 'cat_task', name: '姿态动作迁移', isFeatured: false, description: '骨骼姿态、动作捕捉与相机运镜迁移' },
  { id: 'tag_matting', categoryId: 'cat_task', name: '智能抠图分离', isFeatured: false, description: 'SAM / RMBG 前景主体智能抠除与分层' },
  { id: 'tag_tts', categoryId: 'cat_task', name: '语音合成 (TTS)', isFeatured: true, description: 'Index-TTS / CosyVoice / F5-TTS 零样本音色克隆与自然配音朗读' },
  { id: 'tag_music', categoryId: 'cat_task', name: '歌声/音乐生成', isFeatured: true, description: 'ACE Studio / ACE-Step 歌声合成、情感伴奏与旋律编曲' },
  { id: 'tag_audio_tts', categoryId: 'cat_task', name: '音视频对齐与配乐', isFeatured: false, description: 'Wav2Lip 唇形同步、视频配音对齐与背景音效' },

  { id: 'tag_wan', categoryId: 'cat_model', name: 'Wan 2.1', isFeatured: true, description: '阿里万相 2.1 开源前沿视频 DiT (14B / 1.3B / I2V / T2V)' },
  { id: 'tag_minimax_h3', categoryId: 'cat_model', name: 'MiniMax H3', isFeatured: true, description: 'MiniMax 海螺 Hailuo H3 / Video-01 原生高质量物理动力学视频大模型' },
  { id: 'tag_ltx_video', categoryId: 'cat_model', name: 'LTX-Video', isFeatured: true, description: 'Lightricks 实时超低延迟视频扩散底模 (0.9.1 / 0.9.5)' },
  { id: 'tag_hunyuan', categoryId: 'cat_model', name: 'HunyuanVideo', isFeatured: true, description: '腾讯混元开源工业级高清视频生成底模 (720p / 1080p)' },
  { id: 'tag_krea2', categoryId: 'cat_model', name: 'Krea 2', isFeatured: true, description: 'Krea 2 实时渲染与视频扩散大模型，高审美多尺度动态生成' },
  { id: 'tag_cogvideox', categoryId: 'cat_model', name: 'CogVideoX', isFeatured: false, description: '清华智谱开源前沿视频生成模型 (2B / 5B / Fun)' },
  { id: 'tag_flux', categoryId: 'cat_model', name: 'Flux.1', isFeatured: true, description: 'Black Forest Labs 开源旗舰 12B DiT 架构 (Dev / Schnell / Fill)' },
  { id: 'tag_qwen_2_1', categoryId: 'cat_model', name: 'Qwen Image 2.1', isFeatured: true, description: '阿里通义千问生图 2.1 最新前沿生图底模，支持 int8/fp8 与姿态控制' },
  { id: 'tag_qwen', categoryId: 'cat_model', name: 'Qwen Image', isFeatured: true, description: '阿里通义千问多模态理解与图像生成方案' },
  { id: 'tag_z_image', categoryId: 'cat_model', name: 'Z-Image', isFeatured: true, description: '智象及社区生图系列大模型，包含 Turbo、2.0 与各量化版本' },
  { id: 'tag_moss', categoryId: 'cat_model', name: 'MOSS', isFeatured: true, description: '复旦 MOSS 开源多模态与智能基座模型体系' },
  { id: 'tag_sdxl', categoryId: 'cat_model', name: 'SDXL', isFeatured: true, description: 'Stability AI 1024 级生态基石大模型 (Pony / Turbo / Lightning)' },
  { id: 'tag_sd35', categoryId: 'cat_model', name: 'SD 3.5', isFeatured: true, description: 'Stability AI 最新多模态 MMDiT 架构 (Large / Medium)' },
  { id: 'tag_index_tts', categoryId: 'cat_model', name: 'Index-TTS', isFeatured: true, description: 'Index 科技开源高质量零样本语音克隆与音色情感合成模型' },
  { id: 'tag_ace_audio', categoryId: 'cat_model', name: 'ACE Studio', isFeatured: true, description: 'ACE Studio / ACE-Step 歌声与多风格音乐情感合成模型' },
  { id: 'tag_cosyvoice', categoryId: 'cat_model', name: 'CosyVoice', isFeatured: true, description: '阿里通义开源多语言自然语音合成与零样本音色克隆模型' },
  { id: 'tag_f5_tts', categoryId: 'cat_model', name: 'F5-TTS', isFeatured: true, description: '非自回归流匹配极速零样本语音克隆与自然配音模型' },
  { id: 'tag_kolors', categoryId: 'cat_model', name: 'Kolors 可图', isFeatured: false, description: '快手中文语义理解与高质量东方审美底模' },
  { id: 'tag_pony', categoryId: 'cat_model', name: 'Pony Diffusion', isFeatured: true, description: '二次元插画与动漫领域特定强化模型' },
  { id: 'tag_illustrious', categoryId: 'cat_model', name: 'Illustrious', isFeatured: false, description: '经典二次元唯美插画特化大模型' },
  { id: 'tag_pixart', categoryId: 'cat_model', name: 'PixArt-Sigma', isFeatured: false, description: '4K 级极速 Transformer 图像生成架构' },
  { id: 'tag_supir_model', categoryId: 'cat_model', name: 'SUPIR / AuraSR', isFeatured: false, description: '超分重建与细节重生专用底模架构' },
  { id: 'tag_universal', categoryId: 'cat_model', name: 'Universal', isFeatured: true, description: '通用跨架构或自定义组合管线' }
];

export const QUICK_TRAIT_TAG_IDS: string[] = [
  'tag_production',
  'tag_starred',
  'tag_highspeed',
  'tag_low_vram'
];

export function getCategoryTags(categoryId: string, allTags: Tag[]): Tag[] {
  return allTags
    .filter(t => t.categoryId === categoryId)
    .sort((a, b) => {
      if (a.isFeatured && !b.isFeatured) return -1;
      if (!a.isFeatured && b.isFeatured) return 1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
}
