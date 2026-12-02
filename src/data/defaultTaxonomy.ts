/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TagCategory, Tag } from '../types/workflow';

/**
 * 规范化系统默认维度 (Default Taxonomy Dimensions)
 * 严格按照 ComfyUI 专业生产与创作者心智路径排序 (Mental-Model Order):
 * 1. 任务 / 功能 (Task) - 用户最先考虑的目标
 * 2. 模型 / 架构 (Model) - 工作流依托的底模与算力要求
 * 3. 技术 / 方法 (Technique) - 核心控制依赖与特化方案
 * 4. 应用场景 (Scenario) - 业务落地与行业领域
 * 5. 工作流类型 (Type) - 架构组织形态
 * 6. 特征与特质 (Custom / Traits) - 运行体验与生产就绪状态
 */
export const DEFAULT_CATEGORIES: TagCategory[] = [
  {
    id: 'cat_task',
    key: 'task',
    name: '任务 / 功能',
    description: '文生图、图生图、视频生成、局部重绘等核心生成与编辑目标',
    color: '#10b981', // emerald
    isSystem: true,
    order: 1,
    icon: 'Target'
  },
  {
    id: 'cat_model',
    key: 'model',
    name: '模型 / 架构',
    description: 'Flux、SDXL、SD 1.5、HunyuanVideo、Wan 2.1 等底模生态体系',
    color: '#8b5cf6', // purple
    isSystem: true,
    order: 2,
    icon: 'Cpu'
  },
  {
    id: 'cat_technique',
    key: 'technique',
    name: '技术 / 方法',
    description: 'ControlNet, IP-Adapter, LoRA, PuLID, FaceDetailer 等核心技术组件',
    color: '#ec4899', // pink
    isSystem: true,
    order: 3,
    icon: 'Zap'
  },
  {
    id: 'cat_scenario',
    key: 'scenario',
    name: '应用场景',
    description: '人像写真、二次元动漫、电商商拍、概念设计等垂直业务场景',
    color: '#f59e0b', // amber
    isSystem: true,
    order: 4,
    icon: 'Palette'
  },
  {
    id: 'cat_type',
    key: 'type',
    name: '工作流类型',
    description: '完整端到端生产流、模块化子流、节点组模板、后处理重绘链',
    color: '#06b6d4', // cyan
    isSystem: true,
    order: 5,
    icon: 'Layers'
  },
  {
    id: 'cat_custom',
    key: 'custom',
    name: '特征与特质',
    description: '标杆典藏、生产就绪、秒级极速、轻量显存等工程就绪度与体验特质',
    color: '#6366f1', // indigo
    isSystem: true,
    order: 6,
    icon: 'Sparkles'
  }
];

/**
 * 完整权威系统标签池 (Standard Default Tags Pool)
 * 覆盖真实 ComfyUI 前沿开源生态与高频场景，最大化免除用户手动重复输入的负担。
 */
export const DEFAULT_TAGS: Tag[] = [
  // ================= 1. 任务 / 功能 (Task) =================
  {
    id: 'tag_t2i',
    categoryId: 'cat_task',
    name: '文生图',
    isFeatured: true,
    description: '纯文本提示词引导的高清图像生成'
  },
  {
    id: 'tag_i2i',
    categoryId: 'cat_task',
    name: '图生图',
    isFeatured: true,
    description: '基于垫图/参考图的风格转绘与重构'
  },
  {
    id: 'tag_t2v',
    categoryId: 'cat_task',
    name: '视频生成',
    isFeatured: true,
    description: '文生视频或时空潜空间动态视频生成'
  },
  {
    id: 'tag_i2v',
    categoryId: 'cat_task',
    name: '图生视频',
    isFeatured: true,
    description: '单张或首尾帧静态图片动态化运镜'
  },
  {
    id: 'tag_v2v',
    categoryId: 'cat_task',
    name: '视频重绘',
    isFeatured: true,
    description: '逐帧风格化重绘与视频重构渲染'
  },
  {
    id: 'tag_inpaint',
    categoryId: 'cat_task',
    name: '局部重绘',
    isFeatured: true,
    description: '基于 Mask 蒙版的局部内容替换与修补'
  },
  {
    id: 'tag_outpaint',
    categoryId: 'cat_task',
    name: '扩图外绘',
    isFeatured: false,
    description: '向画布边界外无限延展扩展视野'
  },
  {
    id: 'tag_faceswap',
    categoryId: 'cat_task',
    name: '换脸修复',
    isFeatured: true,
    description: '精准人脸特征一致性替换与融合'
  },
  {
    id: 'tag_facedetail',
    categoryId: 'cat_task',
    name: '面部精修',
    isFeatured: true,
    description: '面部局部检测、手部修复与高清细化 (Impact Pack)'
  },
  {
    id: 'tag_task_upscale',
    categoryId: 'cat_task',
    name: '后处理放大',
    isFeatured: true,
    description: 'SUPIR / 4x-UltraSharp 画质重建与超分无损放大'
  },
  {
    id: 'tag_sketch2img',
    categoryId: 'cat_task',
    name: '线稿草图转图',
    isFeatured: false,
    description: '手绘涂鸦或线稿快速上色生成完稿'
  },
  {
    id: 'tag_relight',
    categoryId: 'cat_task',
    name: '光照重构',
    isFeatured: false,
    description: '前景打光、阴影重建与环境光效重塑'
  },
  {
    id: 'tag_pose_motion',
    categoryId: 'cat_task',
    name: '姿态动作迁移',
    isFeatured: false,
    description: '骨骼姿态、动作捕捉与相机运镜迁移'
  },
  {
    id: 'tag_matting',
    categoryId: 'cat_task',
    name: '智能抠图分离',
    isFeatured: false,
    description: 'SAM / RMBG 前景主体智能抠除与分层'
  },
  {
    id: 'tag_tts',
    categoryId: 'cat_task',
    name: '语音合成 (TTS)',
    isFeatured: true,
    description: 'Index-TTS / CosyVoice / F5-TTS 零样本音色克隆与自然配音朗读'
  },
  {
    id: 'tag_music',
    categoryId: 'cat_task',
    name: '歌声/音乐生成',
    isFeatured: true,
    description: 'ACE Studio / ACE-Step 歌声合成、情感伴奏与旋律编曲'
  },
  {
    id: 'tag_audio_tts',
    categoryId: 'cat_task',
    name: '音视频对齐与配乐',
    isFeatured: false,
    description: 'Wav2Lip 唇形同步、视频配音对齐与背景音效'
  },

  // ================= 2. 模型 / 架构 (Model) =================
  // --- 视频生成主流架构 ---
  {
    id: 'tag_wan',
    categoryId: 'cat_model',
    name: 'Wan 2.1',
    isFeatured: true,
    description: '阿里万相 2.1 开源前沿视频 DiT (14B / 1.3B / I2V / T2V)'
  },
  {
    id: 'tag_minimax_h3',
    categoryId: 'cat_model',
    name: 'MiniMax H3',
    isFeatured: true,
    description: 'MiniMax 海螺 Hailuo H3 / Video-01 原生高质量物理动力学视频大模型'
  },
  {
    id: 'tag_ltx_video',
    categoryId: 'cat_model',
    name: 'LTX-Video',
    isFeatured: true,
    description: 'Lightricks 实时超低延迟视频扩散底模 (0.9.1 / 0.9.5)'
  },
  {
    id: 'tag_hunyuan',
    categoryId: 'cat_model',
    name: 'HunyuanVideo',
    isFeatured: true,
    description: '腾讯混元开源工业级高清视频生成底模 (720p / 1080p)'
  },
  {
    id: 'tag_krea2',
    categoryId: 'cat_model',
    name: 'Krea 2',
    isFeatured: true,
    description: 'Krea 2 实时渲染与视频扩散大模型，高审美多尺度动态生成'
  },
  {
    id: 'tag_cogvideox',
    categoryId: 'cat_model',
    name: 'CogVideoX',
    isFeatured: false,
    description: '清华智谱开源前沿视频生成模型 (2B / 5B / Fun)'
  },

  // --- 图像生成主流架构 ---
  {
    id: 'tag_flux',
    categoryId: 'cat_model',
    name: 'Flux.1',
    isFeatured: true,
    description: 'Black Forest Labs 开源旗舰 12B DiT 架构 (Dev / Schnell / Fill)'
  },
  {
    id: 'tag_qwen_2_1',
    categoryId: 'cat_model',
    name: 'Qwen Image 2.1',
    isFeatured: true,
    description: '阿里通义千问生图 2.1 最新前沿生图底模，支持 int8/fp8 与姿态控制'
  },
  {
    id: 'tag_qwen',
    categoryId: 'cat_model',
    name: 'Qwen Image',
    isFeatured: true,
    description: '阿里通义千问多模态理解与图像生成方案'
  },
  {
    id: 'tag_z_image',
    categoryId: 'cat_model',
    name: 'Z-Image',
    isFeatured: true,
    description: '智象及社区生图系列大模型，包含 Turbo、2.0 与各量化版本'
  },
  {
    id: 'tag_moss',
    categoryId: 'cat_model',
    name: 'MOSS',
    isFeatured: true,
    description: '复旦 MOSS 开源多模态与智能基座模型体系'
  },
  {
    id: 'tag_sdxl',
    categoryId: 'cat_model',
    name: 'SDXL',
    isFeatured: true,
    description: 'Stability AI 1024 级生态基石大模型 (Pony / Turbo / Lightning)'
  },
  {
    id: 'tag_sd35',
    categoryId: 'cat_model',
    name: 'SD 3.5',
    isFeatured: true,
    description: 'Stability AI 最新多模态 MMDiT 架构 (Large / Medium)'
  },

  // --- 音频 / 语音 / 歌声主流大模型 ---
  {
    id: 'tag_index_tts',
    categoryId: 'cat_model',
    name: 'Index-TTS',
    isFeatured: true,
    description: 'Index 科技开源高质量零样本语音克隆与音色情感合成模型'
  },
  {
    id: 'tag_ace_audio',
    categoryId: 'cat_model',
    name: 'ACE Studio',
    isFeatured: true,
    description: 'ACE Studio / ACE-Step 歌声与多风格音乐情感合成模型'
  },
  {
    id: 'tag_cosyvoice',
    categoryId: 'cat_model',
    name: 'CosyVoice',
    isFeatured: true,
    description: '阿里通义开源多语言自然语音合成与零样本音色克隆模型'
  },
  {
    id: 'tag_f5_tts',
    categoryId: 'cat_model',
    name: 'F5-TTS',
    isFeatured: true,
    description: '非自回归流匹配极速零样本语音克隆与自然配音模型'
  },
  {
    id: 'tag_kolors',
    categoryId: 'cat_model',
    name: 'Kolors 可图',
    isFeatured: false,
    description: '快手中文语义理解与高质量东方审美底模'
  },
  {
    id: 'tag_pony',
    categoryId: 'cat_model',
    name: 'Pony Diffusion',
    isFeatured: true,
    description: '二次元插画与动漫领域特定强化模型'
  },
  {
    id: 'tag_illustrious',
    categoryId: 'cat_model',
    name: 'Illustrious',
    isFeatured: false,
    description: '经典二次元唯美插画特化大模型'
  },
  {
    id: 'tag_pixart',
    categoryId: 'cat_model',
    name: 'PixArt-Sigma',
    isFeatured: false,
    description: '4K 级极速 Transformer 图像生成架构'
  },
  {
    id: 'tag_supir_model',
    categoryId: 'cat_model',
    name: 'SUPIR / AuraSR',
    isFeatured: false,
    description: '超分重建与细节重生专用底模架构'
  },
  {
    id: 'tag_universal',
    categoryId: 'cat_model',
    name: 'Universal',
    isFeatured: true,
    description: '通用跨架构或自定义组合管线'
  },

  // ================= 3. 技术 / 方法 (Technique) =================
  {
    id: 'tag_controlnet',
    categoryId: 'cat_technique',
    name: 'ControlNet',
    isFeatured: true,
    description: '深度/线稿/姿态/法线等精准空间结构控制'
  },
  {
    id: 'tag_ipadapter',
    categoryId: 'cat_technique',
    name: 'IP-Adapter',
    isFeatured: true,
    description: '图像特征提示器，画风、构图与角色特征无损迁移'
  },
  {
    id: 'tag_lora',
    categoryId: 'cat_technique',
    name: 'LoRA',
    isFeatured: true,
    description: '低秩适应风格、人物、服饰微调权重注入'
  },
  {
    id: 'tag_pulid',
    categoryId: 'cat_technique',
    name: 'PuLID',
    isFeatured: true,
    description: '高保真免微调纯纯人脸特征一致性 ID 注入'
  },
  {
    id: 'tag_instantid',
    categoryId: 'cat_technique',
    name: 'InstantID',
    isFeatured: true,
    description: '零样本单图人脸强结构一致性保留技术'
  },
  {
    id: 'tag_facedetailer',
    categoryId: 'cat_technique',
    name: 'FaceDetailer',
    isFeatured: true,
    description: '面部/手部自动定位与分块超分辨率局部精修'
  },
  {
    id: 'tag_iclight',
    categoryId: 'cat_technique',
    name: 'IC-Light',
    isFeatured: true,
    description: '前景智能打光重构与背景光影自然融合'
  },
  {
    id: 'tag_supir',
    categoryId: 'cat_technique',
    name: 'SUPIR',
    isFeatured: true,
    description: '照片级极端细节修复与超分辨率画质重建'
  },
  {
    id: 'tag_animatediff',
    categoryId: 'cat_technique',
    name: 'AnimateDiff',
    isFeatured: true,
    description: '连续时序动态扩散帧间平滑驱动'
  },
  {
    id: 'tag_sam',
    categoryId: 'cat_technique',
    name: 'Segment Anything (SAM)',
    isFeatured: true,
    description: '高精度语义点击与文字引导智能掩码分割'
  },
  {
    id: 'tag_depth_anything',
    categoryId: 'cat_technique',
    name: 'Depth Anything',
    isFeatured: false,
    description: '单目精准深度空间估计与视差图生成'
  },
  {
    id: 'tag_liveportrait',
    categoryId: 'cat_technique',
    name: 'LivePortrait',
    isFeatured: false,
    description: '可控面部微表情与头部动态口型驱动'
  },
  {
    id: 'tag_hypersd',
    categoryId: 'cat_technique',
    name: 'Hyper-SD / LCM',
    isFeatured: false,
    description: '1~8 步少步数极速推理加速器'
  },
  {
    id: 'tag_brushnet',
    categoryId: 'cat_technique',
    name: 'BrushNet / PowerPaint',
    isFeatured: false,
    description: '精准笔刷边缘无缝融合重绘'
  },
  {
    id: 'tag_tile_upscale',
    categoryId: 'cat_technique',
    name: 'Tile / Ultimate Upscale',
    isFeatured: false,
    description: '分块切片放大技术，彻底避免显存溢出'
  },
  {
    id: 'tag_freeu',
    categoryId: 'cat_technique',
    name: 'FreeU',
    isFeatured: false,
    description: '零显存零时间开销的 U-Net 特征优化质感提升'
  },

  // ================= 4. 应用场景 (Scenario) =================
  {
    id: 'tag_portrait',
    categoryId: 'cat_scenario',
    name: '人像写真',
    isFeatured: true,
    description: '时尚大片、影棚质感、真实胶片人像与证件照'
  },
  {
    id: 'tag_ecommerce',
    categoryId: 'cat_scenario',
    name: '电商商拍',
    isFeatured: true,
    description: '虚拟模特换装、服饰上身与静物商品场景'
  },
  {
    id: 'tag_anime',
    categoryId: 'cat_scenario',
    name: '二次元动漫',
    isFeatured: true,
    description: '日漫风格、立绘设计与国风二次元插画'
  },
  {
    id: 'tag_landscape',
    categoryId: 'cat_scenario',
    name: '场景概念',
    isFeatured: true,
    description: '科幻未来、奇幻世界观场景与影视概念图'
  },
  {
    id: 'tag_film_vfx',
    categoryId: 'cat_scenario',
    name: '影视短剧',
    isFeatured: true,
    description: '电影级运镜、分镜脚本与短剧特效'
  },
  {
    id: 'tag_product_render',
    categoryId: 'cat_scenario',
    name: '产品渲染',
    isFeatured: false,
    description: '工业造型、3C 数码与汽车写实质感渲染'
  },
  {
    id: 'tag_architecture',
    categoryId: 'cat_scenario',
    name: '建筑空间',
    isFeatured: false,
    description: '室内家装设计、园林与建筑外观效果图'
  },
  {
    id: 'tag_poster_design',
    categoryId: 'cat_scenario',
    name: '海报设计',
    isFeatured: false,
    description: '字体艺术、电商 Banner 与排版版式合成'
  },
  {
    id: 'tag_game_art',
    categoryId: 'cat_scenario',
    name: '游戏美术',
    isFeatured: true,
    description: '游戏角色原画、UI 纹理与游戏资产打样'
  },

  // ================= 5. 工作流类型 (Type) =================
  {
    id: 'tag_full_wf',
    categoryId: 'cat_type',
    name: '完整工作流',
    isFeatured: true,
    description: '包含完整提示词、输入、生成与后处理的端到端管线'
  },
  {
    id: 'tag_finetune',
    categoryId: 'cat_type',
    name: '局部微调',
    isFeatured: true,
    description: '专用于特定局部或单一特征微调优化的子流程'
  },
  {
    id: 'tag_upscale',
    categoryId: 'cat_type',
    name: '后处理放大',
    isFeatured: true,
    description: '专注画质重建、材质纹理丰富与超高清输出'
  },
  {
    id: 'tag_template',
    categoryId: 'cat_type',
    name: '节点组模板',
    isFeatured: true,
    description: '即插即用的模块化组件或 API 封装模版'
  },
  {
    id: 'tag_subgraph',
    categoryId: 'cat_type',
    name: '模块化子流',
    isFeatured: false,
    description: '功能明确的可嵌套子图模块'
  },
  {
    id: 'tag_benchmark',
    categoryId: 'cat_type',
    name: '评测靶场',
    isFeatured: false,
    description: '提示词、采样器、模型多分支效果对照实验流程'
  },

  // ================= 6. 特征与特质 (Custom / Traits) =================
  {
    id: 'tag_production',
    categoryId: 'cat_custom',
    name: '生产就绪',
    isFeatured: true,
    description: '经高强度验证、无缺失自定义节点、参数完备可稳定投产'
  },
  {
    id: 'tag_starred',
    categoryId: 'cat_custom',
    name: '标杆典藏',
    isFeatured: true,
    description: '架构严谨、效果出众的高价值参考范例'
  },
  {
    id: 'tag_highspeed',
    categoryId: 'cat_custom',
    name: '秒级极速',
    isFeatured: true,
    description: '5秒内快速出图出结果，极适合打样或实时交互'
  },
  {
    id: 'tag_low_vram',
    categoryId: 'cat_custom',
    name: '轻量显存 (<8G)',
    isFeatured: true,
    description: '消费级轻薄本或低显存设备可畅通运行'
  },
  {
    id: 'tag_high_vram',
    categoryId: 'cat_custom',
    name: '旗舰算力 (≥16G)',
    isFeatured: false,
    description: '包含大型多模态模型或高分辨率长视频重度流程'
  },
  {
    id: 'tag_beginner',
    categoryId: 'cat_custom',
    name: '新手友好',
    isFeatured: true,
    description: '连线清爽直观、附带丰富注释说明、零门槛上手'
  },
  {
    id: 'tag_classic',
    categoryId: 'cat_custom',
    name: '经典推荐',
    isFeatured: true,
    description: '广受好评的高频经典工作流组合'
  }
];

/**
 * 快捷特质标签（置于侧边栏顶部快速开关区）
 */
export const QUICK_TRAIT_TAG_IDS: string[] = [
  'tag_production',
  'tag_starred',
  'tag_highspeed',
  'tag_low_vram'
];

/**
 * 辅助方法：按 categoryId 获取对应的所有标签并按 isFeatured 排序
 */
export function getCategoryTags(categoryId: string, allTags: Tag[]): Tag[] {
  return allTags
    .filter(t => t.categoryId === categoryId)
    .sort((a, b) => {
      // Featured tags first
      if (a.isFeatured && !b.isFeatured) return -1;
      if (!a.isFeatured && b.isFeatured) return 1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
}
