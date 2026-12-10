/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Tag } from '../types/workflow';

export const TECHNIQUE_AND_TRAIT_TAGS: Tag[] = [
  { id: 'tag_controlnet', categoryId: 'cat_technique', name: 'ControlNet', isFeatured: true, description: '深度/线稿/姿态/法线等精准空间结构控制' },
  { id: 'tag_ipadapter', categoryId: 'cat_technique', name: 'IP-Adapter', isFeatured: true, description: '图像特征提示器，画风、构图与角色特征无损迁移' },
  { id: 'tag_lora', categoryId: 'cat_technique', name: 'LoRA', isFeatured: true, description: '低秩适应风格、人物、服饰微调权重注入' },
  { id: 'tag_pulid', categoryId: 'cat_technique', name: 'PuLID', isFeatured: true, description: '高保真免微调纯纯人脸特征一致性 ID 注入' },
  { id: 'tag_instantid', categoryId: 'cat_technique', name: 'InstantID', isFeatured: true, description: '零样本单图人脸强结构一致性保留技术' },
  { id: 'tag_facedetailer', categoryId: 'cat_technique', name: 'FaceDetailer', isFeatured: true, description: '面部/手部自动定位与分块超分辨率局部精修' },
  { id: 'tag_iclight', categoryId: 'cat_technique', name: 'IC-Light', isFeatured: true, description: '前景智能打光重构与背景光影自然融合' },
  { id: 'tag_supir', categoryId: 'cat_technique', name: 'SUPIR', isFeatured: true, description: '照片级极端细节修复与超分辨率画质重建' },
  { id: 'tag_animatediff', categoryId: 'cat_technique', name: 'AnimateDiff', isFeatured: true, description: '连续时序动态扩散帧间平滑驱动' },
  { id: 'tag_sam', categoryId: 'cat_technique', name: 'Segment Anything (SAM)', isFeatured: true, description: '高精度语义点击与文字引导智能掩码分割' },
  { id: 'tag_depth_anything', categoryId: 'cat_technique', name: 'Depth Anything', isFeatured: false, description: '单目精准深度空间估计与视差图生成' },
  { id: 'tag_liveportrait', categoryId: 'cat_technique', name: 'LivePortrait', isFeatured: false, description: '可控面部微表情与头部动态口型驱动' },
  { id: 'tag_hypersd', categoryId: 'cat_technique', name: 'Hyper-SD / LCM', isFeatured: false, description: '1~8 步少步数极速推理加速器' },
  { id: 'tag_brushnet', categoryId: 'cat_technique', name: 'BrushNet / PowerPaint', isFeatured: false, description: '精准笔刷边缘无缝融合重绘' },
  { id: 'tag_tile_upscale', categoryId: 'cat_technique', name: 'Tile / Ultimate Upscale', isFeatured: false, description: '分块切片放大技术，彻底避免显存溢出' },
  { id: 'tag_freeu', categoryId: 'cat_technique', name: 'FreeU', isFeatured: false, description: '零显存零时间开销的 U-Net 特征优化质感提升' },

  { id: 'tag_portrait', categoryId: 'cat_scenario', name: '人像写真', isFeatured: true, description: '时尚大片、影棚质感、真实胶片人像与证件照' },
  { id: 'tag_ecommerce', categoryId: 'cat_scenario', name: '电商商拍', isFeatured: true, description: '虚拟模特换装、服饰上身与静物商品场景' },
  { id: 'tag_anime', categoryId: 'cat_scenario', name: '二次元动漫', isFeatured: true, description: '日漫风格、立绘设计与国风二次元插画' },
  { id: 'tag_landscape', categoryId: 'cat_scenario', name: '场景概念', isFeatured: true, description: '科幻未来、奇幻世界观场景与影视概念图' },
  { id: 'tag_film_vfx', categoryId: 'cat_scenario', name: '影视短剧', isFeatured: true, description: '电影级运镜、分镜脚本与短剧特效' },
  { id: 'tag_product_render', categoryId: 'cat_scenario', name: '产品渲染', isFeatured: false, description: '工业造型、3C 数码与汽车写实质感渲染' },
  { id: 'tag_architecture', categoryId: 'cat_scenario', name: '建筑空间', isFeatured: false, description: '室内家装设计、园林与建筑外观效果图' },
  { id: 'tag_poster_design', categoryId: 'cat_scenario', name: '海报设计', isFeatured: false, description: '字体艺术、电商 Banner 与排版版式合成' },
  { id: 'tag_game_art', categoryId: 'cat_scenario', name: '游戏美术', isFeatured: true, description: '游戏角色原画、UI 纹理与游戏资产打样' },

  { id: 'tag_full_wf', categoryId: 'cat_type', name: '完整工作流', isFeatured: true, description: '包含完整提示词、输入、生成与后处理的端到端管线' },
  { id: 'tag_finetune', categoryId: 'cat_type', name: '局部微调', isFeatured: true, description: '专用于特定局部或单一特征微调优化的子流程' },
  { id: 'tag_upscale', categoryId: 'cat_type', name: '后处理放大', isFeatured: true, description: '专注画质重建、材质纹理丰富与超高清输出' },
  { id: 'tag_template', categoryId: 'cat_type', name: '节点组模板', isFeatured: true, description: '即插即用的模块化组件或 API 封装模版' },
  { id: 'tag_subgraph', categoryId: 'cat_type', name: '模块化子流', isFeatured: false, description: '功能明确的可嵌套子图模块' },
  { id: 'tag_benchmark', categoryId: 'cat_type', name: '评测靶场', isFeatured: false, description: '提示词、采样器、模型多分支效果对照实验流程' },

  { id: 'tag_production', categoryId: 'cat_custom', name: '生产就绪', isFeatured: true, description: '经高强度验证、无缺失自定义节点、参数完备可稳定投产' },
  { id: 'tag_starred', categoryId: 'cat_custom', name: '标杆典藏', isFeatured: true, description: '架构严谨、效果出众的高价值参考范例' },
  { id: 'tag_highspeed', categoryId: 'cat_custom', name: '秒级极速', isFeatured: true, description: '5秒内快速出图出结果，极适合打样或实时交互' },
  { id: 'tag_low_vram', categoryId: 'cat_custom', name: '轻量显存 (<8G)', isFeatured: true, description: '消费级轻薄本或低显存设备可畅通运行' },
  { id: 'tag_high_vram', categoryId: 'cat_custom', name: '旗舰算力 (≥16G)', isFeatured: false, description: '包含大型多模态模型或高分辨率长视频重度流程' },
  { id: 'tag_beginner', categoryId: 'cat_custom', name: '新手友好', isFeatured: true, description: '连线清爽直观、附带丰富注释说明、零门槛上手' },
  { id: 'tag_classic', categoryId: 'cat_custom', name: '经典推荐', isFeatured: true, description: '广受好评的高频经典工作流组合' }
];
