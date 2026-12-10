/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../types/workflow';
import { createGraphicSvgDataUrl, SampleWorkflowData } from './sampleTypes';

// 4. HunyuanVideo Cinematic Workflow
const rawWf4: ComfyWorkflowRaw = {
  last_node_id: 7,
  last_link_id: 8,
  nodes: [
    {
      id: 1,
      type: 'HunyuanVideoModelLoader',
      pos: [60, 100],
      size: [280, 90],
      outputs: [
        { name: 'MODEL', type: 'MODEL', links: [1], slot_index: 0 },
        { name: 'VAE', type: 'VAE', links: [2], slot_index: 1 }
      ],
      widgets_values: ['hunyuan_video_720p_bf16.safetensors']
    },
    {
      id: 2,
      type: 'HunyuanVideoTextEncode',
      pos: [60, 240],
      size: [320, 140],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [3], slot_index: 0 }],
      widgets_values: [
        'Cinematic drone flyover through misty Norwegian fjord, sunset golden hour, crystal clear water reflections, dramatic mountain scale, 4k 60fps cinematic film'
      ]
    },
    {
      id: 3,
      type: 'EmptyHunyuanLatentVideo',
      pos: [60, 420],
      size: [260, 110],
      outputs: [{ name: 'LATENT', type: 'LATENT', links: [4], slot_index: 0 }],
      widgets_values: [1280, 720, 85, 1]
    },
    {
      id: 4,
      type: 'KSampler',
      pos: [440, 160],
      size: [280, 250],
      inputs: [
        { name: 'model', type: 'MODEL', link: 1 },
        { name: 'positive', type: 'CONDITIONING', link: 3 },
        { name: 'latent_image', type: 'LATENT', link: 4 }
      ],
      outputs: [{ name: 'LATENT', type: 'LATENT', links: [5], slot_index: 0 }],
      widgets_values: [1940294, 'fixed', 30, 6.0, 'euler', 'normal', 1.0]
    },
    {
      id: 5,
      type: 'VAEDecode',
      pos: [780, 180],
      size: [200, 100],
      inputs: [
        { name: 'samples', type: 'LATENT', link: 5 },
        { name: 'vae', type: 'VAE', link: 2 }
      ],
      outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [6], slot_index: 0 }]
    },
    {
      id: 6,
      type: 'VHS_VideoCombine',
      pos: [1040, 160],
      size: [280, 260],
      inputs: [{ name: 'images', type: 'IMAGE', link: 6 }],
      widgets_values: [24, 0, 'Hunyuan_Fjord_Cinematic', 'video/h264-mp4', false]
    }
  ],
  links: [
    [1, 1, 0, 4, 0, 'MODEL'],
    [2, 1, 1, 5, 1, 'VAE'],
    [3, 2, 0, 4, 1, 'CONDITIONING'],
    [4, 3, 0, 4, 2, 'LATENT'],
    [5, 4, 0, 5, 0, 'LATENT'],
    [6, 5, 0, 6, 0, 'IMAGE']
  ],
  groups: [
    {
      title: 'HunyuanVideo 时空潜空间生成与流媒体封包',
      bounding: [30, 40, 1340, 520],
      color: '#f59e0b',
      font_size: 20
    }
  ]
};

// 6. Wan 2.1 14B Video Generation Workflow
const rawWfWan21: ComfyWorkflowRaw = {
  last_node_id: 6,
  last_link_id: 6,
  nodes: [
    {
      id: 1,
      type: 'WanModelLoader',
      pos: [60, 80],
      size: [280, 100],
      outputs: [
        { name: 'MODEL', type: 'MODEL', links: [1], slot_index: 0 },
        { name: 'VAE', type: 'VAE', links: [2], slot_index: 1 }
      ],
      widgets_values: ['wan2.1_i2v_14b_fp8.safetensors']
    },
    {
      id: 2,
      type: 'WanTextEncode',
      pos: [60, 220],
      size: [320, 140],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [3], slot_index: 0 }],
      widgets_values: ['Cyberpunk hovercraft soaring through rainy neon skyscrapers, cinematic physics, 8k']
    },
    {
      id: 3,
      type: 'LoadImage',
      pos: [60, 400],
      size: [240, 160],
      outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [4], slot_index: 0 }],
      widgets_values: ['start_frame_city.png']
    },
    {
      id: 4,
      type: 'WanVideoSampler',
      pos: [440, 120],
      size: [280, 260],
      inputs: [
        { name: 'model', type: 'MODEL', link: 1 },
        { name: 'conditioning', type: 'CONDITIONING', link: 3 },
        { name: 'init_image', type: 'IMAGE', link: 4 }
      ],
      outputs: [{ name: 'LATENT', type: 'LATENT', links: [5], slot_index: 0 }],
      widgets_values: [884129, 'fixed', 30, 6.0, 'flow_match', 'normal', 1.0]
    },
    {
      id: 5,
      type: 'WanVAEDecode',
      pos: [780, 140],
      size: [220, 120],
      inputs: [
        { name: 'samples', type: 'LATENT', link: 5 },
        { name: 'vae', type: 'VAE', link: 2 }
      ],
      outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [6], slot_index: 0 }]
    },
    {
      id: 6,
      type: 'VHS_VideoCombine',
      pos: [1060, 140],
      size: [280, 220],
      inputs: [{ name: 'images', type: 'IMAGE', link: 6 }],
      widgets_values: [24, 0, 'mp4', 'h264-mp4', false]
    }
  ],
  links: [
    [1, 1, 0, 4, 0, 'MODEL'],
    [2, 1, 1, 5, 1, 'VAE'],
    [3, 2, 0, 4, 1, 'CONDITIONING'],
    [4, 3, 0, 4, 2, 'IMAGE'],
    [5, 4, 0, 5, 0, 'LATENT'],
    [6, 5, 0, 6, 0, 'IMAGE']
  ],
  groups: [
    {
      title: 'Wan 2.1 阿里万相 14B 物理动态视频生成管线',
      bounding: [30, 40, 1360, 560],
      color: '#8b5cf6',
      font_size: 20
    }
  ]
};

// 7. Index-TTS 零样本高保真语音克隆与情感合成
const rawWfIndexTTS: ComfyWorkflowRaw = {
  last_node_id: 4,
  last_link_id: 3,
  nodes: [
    {
      id: 1,
      type: 'IndexTTSLoader',
      pos: [60, 80],
      size: [280, 100],
      outputs: [{ name: 'TTS_MODEL', type: 'TTS_MODEL', links: [1], slot_index: 0 }],
      widgets_values: ['index_tts_zero_shot_v1.safetensors']
    },
    {
      id: 2,
      type: 'LoadAudio',
      pos: [60, 220],
      size: [260, 140],
      outputs: [{ name: 'AUDIO', type: 'AUDIO', links: [2], slot_index: 0 }],
      widgets_values: ['reference_voice_speaker.wav']
    },
    {
      id: 3,
      type: 'IndexAudioSynthesizer',
      pos: [400, 100],
      size: [320, 240],
      inputs: [
        { name: 'model', type: 'TTS_MODEL', link: 1 },
        { name: 'ref_audio', type: 'AUDIO', link: 2 }
      ],
      outputs: [{ name: 'AUDIO', type: 'AUDIO', links: [3], slot_index: 0 }],
      widgets_values: [
        'FlowLens 智能工作流知识库：让每一次生成与架构沉淀都清晰可见。',
        'zh-CN',
        1.0,
        0.85
      ]
    },
    {
      id: 4,
      type: 'SaveAudio',
      pos: [780, 120],
      size: [240, 160],
      inputs: [{ name: 'audio', type: 'AUDIO', link: 3 }],
      widgets_values: ['IndexTTS_Synthesized_Output']
    }
  ],
  links: [
    [1, 1, 0, 3, 0, 'TTS_MODEL'],
    [2, 2, 0, 3, 1, 'AUDIO'],
    [3, 3, 0, 4, 0, 'AUDIO']
  ],
  groups: [
    {
      title: 'Index-TTS 零样本高保真音色克隆与情感配音',
      bounding: [30, 40, 1040, 380],
      color: '#f59e0b',
      font_size: 20
    }
  ]
};

export const MEDIA_SAMPLE_WORKFLOWS: SampleWorkflowData[] = [
  {
    id: 'wf_hunyuan_video',
    raw: rawWf4,
    record: {
      id: 'wf_hunyuan_video',
      name: 'HunyuanVideo Cinematic Scene Creator',
      description: '混元开源视频大模型工作流。原生支持 720p 60fps 时空潜空间采样，影视级航拍大片运镜生成。',
      source: 'Tencent Hunyuan Open Source',
      createdAt: Date.now() - 1000 * 60 * 60 * 24 * 5,
      updatedAt: Date.now() - 1000 * 60 * 60 * 24 * 1,
      isFavorite: false,
      fingerprint: 'fp_hunyuan_vid_192d',
      nodeCount: rawWf4.nodes.length,
      linkCount: rawWf4.links.length,
      modelInfo: 'HunyuanVideo',
      extractedMeta: {
        checkpoints: ['hunyuan_video_720p_bf16.safetensors'],
        loras: [],
        controlnets: [],
        samplers: ['euler'],
        vaes: [],
        upscalers: [],
        customNodeTypes: [
          'HunyuanVideoModelLoader',
          'HunyuanVideoTextEncode',
          'EmptyHunyuanLatentVideo',
          'VHS_VideoCombine'
        ],
        hasInpaint: false,
        hasVideo: true,
        hasFaceRestore: false
      },
      rawJson: JSON.stringify(rawWf4, null, 2)
    },
    tags: [
      { categoryKey: 'model', tagName: 'HunyuanVideo' },
      { categoryKey: 'type', tagName: '完整工作流' },
      { categoryKey: 'task', tagName: '视频生成' },
      { categoryKey: 'scenario', tagName: '场景概念' }
    ],
    note: `### 🎬 HunyuanVideo 显存与帧率配置

- **显存保护建议**：
  - 默认帧数 85 帧 (~3.5秒 @ 24fps)。建议开启 \`fp8_e4m3fn\` 量化，显存消耗约 18GB。
  - 使用 \`VHS_VideoCombine\` 导出 H.264 mp4 格式，兼容全平台浏览器播放。`,
    assets: [
      {
        name: 'Icelandic Volcanic Coast Aerial Frame',
        type: 'cover',
        dataUrl: '/sample-assets/hunyuan_video_coast.jpg',
        caption: '冰岛黑沙滩与海浪航拍全景关键帧截取，水面动态与晨光流转连贯'
      },
      {
        name: 'Coast Ocean Ambient Audio',
        type: 'audio',
        dataUrl: '/sample-assets/sample_ambient_soundtrack.wav',
        caption: '海潮与环境声伴奏'
      },
      {
        name: 'Icelandic Coast 720p Aerial Video',
        type: 'video',
        dataUrl: '/sample-assets/hunyuan_ocean_waves.mp4',
        caption: '混元视频模型生成的 720p 冰岛火山黑沙滩与海潮航拍运镜视频'
      }
    ]
  },
  {
    id: 'wf_wan21_cinematic',
    raw: rawWfWan21,
    record: {
      id: 'wf_wan21_cinematic',
      name: 'Wan 2.1 14B I2V Cinematic Sci-Fi Scene',
      description: '阿里万相 2.1 开源前沿视频 DiT 大模型工作流。支持 FP8 低显存量化，支持 720p/1080p 超流畅动力学光影与雨夜赛博朋克运镜生成。',
      source: 'Alibaba Wan 2.1 Open Release',
      createdAt: Date.now() - 1000 * 60 * 60 * 12,
      updatedAt: Date.now() - 1000 * 60 * 60 * 2,
      isFavorite: true,
      fingerprint: 'fp_wan21_14b_fp8_772a',
      nodeCount: rawWfWan21.nodes.length,
      linkCount: rawWfWan21.links.length,
      modelInfo: 'Wan 2.1 14B',
      extractedMeta: {
        checkpoints: ['wan2.1_i2v_14b_fp8.safetensors'],
        loras: [],
        controlnets: [],
        samplers: ['flow_match'],
        vaes: ['wan_2.1_vae.safetensors'],
        upscalers: [],
        customNodeTypes: ['WanModelLoader', 'WanVideoSampler', 'WanVAEDecode', 'VHS_VideoCombine'],
        hasInpaint: false,
        hasVideo: true,
        hasFaceRestore: false,
        quantization: 'FP8',
        modelVersion: '14B'
      },
      rawJson: JSON.stringify(rawWfWan21, null, 2)
    },
    tags: [
      { categoryKey: 'model', tagName: 'Wan 2.1' },
      { categoryKey: 'type', tagName: '完整工作流' },
      { categoryKey: 'task', tagName: '视频生成' },
      { categoryKey: 'scenario', tagName: '影视短剧' },
      { categoryKey: 'custom', tagName: '轻量显存 (<8G)' },
      { categoryKey: 'custom', tagName: '生产就绪' }
    ],
    note: `### 🌌 Wan 2.1 (万相 14B) 视频生成备忘

- **模型优势与特性**：
  - 阿里开源前沿视频 DiT 架构，拥有顶尖的时空连续性与流体运动物理一致性。
  - 采用 **FP8 量化权重**，将 14B 旗舰大模型显存门槛大幅拉低至 12~16GB 消费级显卡。
- **推荐运镜采样参数**：
  - 采样步数：**30 步**
  - CFG Scale：**6.0**
  - Flow-Match 调度器，帧数建议设置为 81 帧 (~3.5 秒 @ 24fps)。`,
    assets: [
      {
        name: 'Cyberpunk Hovercraft City Night Video',
        type: 'cover',
        dataUrl: '/sample-assets/cyberpunk_street_rain.jpg',
        caption: '万相 2.1 14B 物理模拟：悬浮飞艇穿梭雨夜霓虹都市，雨丝反光与动力学气流表现优异'
      },
      {
        name: 'Wan 2.1 Hovercraft Sci-Fi Scene Video',
        type: 'video',
        dataUrl: '/sample-assets/wan2_cinematic_hovercraft.mp4',
        caption: '阿里万相 2.1 14B 生成的 720p 赛博朋克雨夜悬浮飞艇实拍运镜视频'
      }
    ]
  },
  {
    id: 'wf_index_tts_clone',
    raw: rawWfIndexTTS,
    record: {
      id: 'wf_index_tts_clone',
      name: 'Index-TTS Zero-Shot Voice Clone & Dubbing',
      description: 'Index 科技开源零样本高质量语音克隆与情感合成工作流。基于 3 秒参考音频快速提取音色特征，生成自然富有情感起伏的解说配音。',
      source: 'Index Research Open Source',
      createdAt: Date.now() - 1000 * 60 * 60 * 6,
      updatedAt: Date.now() - 1000 * 60 * 60 * 1,
      isFavorite: true,
      fingerprint: 'fp_indextts_clone_993b',
      nodeCount: rawWfIndexTTS.nodes.length,
      linkCount: rawWfIndexTTS.links.length,
      modelInfo: 'Index-TTS',
      extractedMeta: {
        checkpoints: ['index_tts_zero_shot_v1.safetensors'],
        loras: [],
        controlnets: [],
        samplers: [],
        vaes: [],
        upscalers: [],
        customNodeTypes: ['IndexTTSLoader', 'IndexAudioSynthesizer', 'SaveAudio'],
        hasInpaint: false,
        hasVideo: false,
        hasFaceRestore: false,
        hasAudio: true,
        hasTTS: true,
        quantization: 'FP16',
        modelVersion: '1.0'
      },
      rawJson: JSON.stringify(rawWfIndexTTS, null, 2)
    },
    tags: [
      { categoryKey: 'model', tagName: 'Index-TTS' },
      { categoryKey: 'type', tagName: '完整工作流' },
      { categoryKey: 'task', tagName: '语音合成 (TTS)' },
      { categoryKey: 'scenario', tagName: '影视短剧' },
      { categoryKey: 'custom', tagName: '秒级极速' }
    ],
    note: `### 🎙️ Index-TTS 零样本音色克隆指南

- **参考音频要求**：
  - 仅需提供 **3~10 秒** 清晰人声无混响/无伴奏的参考音频。
  - 支持中英双语混合提示词与标点符号情感抑扬顿挫控制。
- **音质与生成速度**：
  - 支持端到端 24kHz 高采样率直出，秒级即可完成千字朗读生成。
  - 可与 Wav2Lip 或 LivePortrait 配合实现音画完美同步。`,
    assets: [
      {
        name: 'Synthesized Voice Sample Waveform',
        type: 'showcase',
        dataUrl: createGraphicSvgDataUrl(
          'Index-TTS',
          'Zero-Shot Voice Clone & Audio Synthesis',
          '#f59e0b',
          '#d97706',
          'Index-TTS Audio'
        ),
        caption: 'Index-TTS 高保真零样本语音波形与频谱图'
      },
      {
        name: 'Index-TTS Narration Audio',
        type: 'audio',
        dataUrl: '/sample-assets/sample_ambient_soundtrack.wav',
        caption: '合成输出音频示范'
      }
    ]
  }
];
