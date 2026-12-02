/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyLink, ComfyNode, ComfyWorkflowRaw } from '../../types/workflow';

export interface WorkflowSynthesisSpec {
  taskKind: 't2i' | 'i2i' | 'inpaint' | 'video' | 'tts';
  modelFamily: 'Flux.1 Dev' | 'Qwen Image 2.1' | 'Wan 2.1' | 'SDXL' | 'Index-TTS';
  workflowName: string;
  positivePrompt: string;
  negativePrompt: string;
  includeLora: boolean;
  includeUpscale: boolean;
}

class GraphBuilder {
  private nodes: ComfyNode[] = [];
  private links: ComfyLink[] = [];
  private nextNodeId = 1;
  private nextLinkId = 1;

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
    const node: ComfyNode = {
      id,
      type: spec.type,
      title: spec.title || spec.type,
      pos: spec.pos,
      size: spec.size || [240, 140],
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

  build(): ComfyWorkflowRaw {
    return {
      last_node_id: this.nextNodeId - 1,
      last_link_id: this.nextLinkId - 1,
      nodes: this.nodes,
      links: this.links,
      groups: [],
      version: 0.4
    };
  }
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
  if (/qwen|千问/.test(lower)) {
    modelFamily = 'Qwen Image 2.1';
  } else if (/wan|万象/.test(lower) || taskKind === 'video') {
    modelFamily = 'Wan 2.1';
  } else if (/sdxl|xl/.test(lower)) {
    modelFamily = 'SDXL';
  } else if (/tts|index-tts|语音/.test(lower) || taskKind === 'tts') {
    modelFamily = 'Index-TTS';
  }

  const includeLora = /lora|风格权重|微调/.test(lower);
  const includeUpscale = /高清|放大|upscale|超分|4k|精修/.test(lower);

  const taskLabels: Record<WorkflowSynthesisSpec['taskKind'], string> = {
    t2i: '文生图',
    i2i: '图生图参考生成',
    inpaint: '局部遮罩重绘',
    video: '图生视频工作流',
    tts: '零样本语音克隆'
  };

  // Extract optional custom subject for prompt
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

  const workflowName = `${modelFamily} ${taskLabels[taskKind]}${suffix}`;

  return {
    taskKind,
    modelFamily,
    workflowName,
    positivePrompt,
    negativePrompt: 'blurry, low quality, artifacts, watermark, distorted anatomy',
    includeLora,
    includeUpscale
  };
}

export function synthesizeComfyWorkflow(spec: WorkflowSynthesisSpec): {
  raw: ComfyWorkflowRaw;
  description: string;
  noteMarkdown: string;
  tags: { category: string; name: string }[];
} {
  const gb = new GraphBuilder();

  // Branch A: Speech / TTS Pipeline
  if (spec.taskKind === 'tts') {
    const loadAudio = gb.addNode({
      type: 'LoadAudio',
      title: '参考音色音频加载',
      pos: [60, 120],
      size: [240, 110],
      outputs: [{ name: 'AUDIO', type: 'AUDIO' }],
      widgets_values: ['reference_voice.wav']
    });
    const ttsLoader = gb.addNode({
      type: 'IndexTTSLoader',
      title: 'Index-TTS 模型加载器',
      pos: [60, 290],
      size: [260, 120],
      outputs: [{ name: 'TTS_MODEL', type: 'TTS_MODEL' }],
      widgets_values: ['index_tts_v1.safetensors', 'fp16']
    });
    const ttsPrompt = gb.addNode({
      type: 'IndexTTSSynthesize',
      title: '零样本语音克隆合成',
      pos: [400, 180],
      size: [300, 180],
      inputs: [
        { name: 'model', type: 'TTS_MODEL' },
        { name: 'ref_audio', type: 'AUDIO' }
      ],
      outputs: [{ name: 'AUDIO', type: 'AUDIO' }],
      widgets_values: [spec.positivePrompt, 1.0, 0.75]
    });
    const saveAudio = gb.addNode({
      type: 'SaveAudio',
      title: '合成音频预览与保存',
      pos: [780, 180],
      size: [240, 110],
      inputs: [{ name: 'audio', type: 'AUDIO' }],
      widgets_values: ['indextts_output']
    });

    gb.connect(ttsLoader, 'TTS_MODEL', ttsPrompt, 'model');
    gb.connect(loadAudio, 'AUDIO', ttsPrompt, 'ref_audio');
    gb.connect(ttsPrompt, 'AUDIO', saveAudio, 'audio');

    const raw = gb.build();
    return {
      raw,
      description: `由助手根据意图合成的 ${spec.modelFamily} 语音克隆工作流（${raw.nodes.length} 节点）。`,
      noteMarkdown: `## ${spec.workflowName} 结构说明\n\n- **目标架构**：${spec.modelFamily}\n- **核心链路**：参考音色加载 (\`LoadAudio\`) + 模型加载 (\`IndexTTSLoader\`) → 合成节点 (\`IndexTTSSynthesize\`) → 保存输出 (\`SaveAudio\`)\n- **可绑定资产**：可在右侧「绑定素材」中为 \`LoadAudio\` 绑定真实音频参考素材。`,
      tags: [
        { category: 'model', name: 'Index-TTS' },
        { category: 'task', name: '语音合成 (TTS)' },
        { category: 'type', name: '完整工作流' }
      ]
    };
  }

  // Branch B: Diffusion Image / Video Pipeline
  const isFlux = spec.modelFamily.startsWith('Flux');
  const isQwen = spec.modelFamily.startsWith('Qwen');
  const isWan = spec.modelFamily.startsWith('Wan') || spec.taskKind === 'video';

  const modelFile = isFlux
    ? 'flux1-dev-fp8.safetensors'
    : isQwen
      ? 'qwen_image_2.1_bf16.safetensors'
      : isWan
        ? 'wan2.1_i2v_14B_fp8.safetensors'
        : 'sd_xl_base_1.0.safetensors';

  const unetLoader = gb.addNode({
    type: isFlux || isQwen || isWan ? 'UNETLoader' : 'CheckpointLoaderSimple',
    title: isFlux || isQwen || isWan ? '主扩散模型加载 (UNET)' : 'SDXL 主模型加载',
    pos: [60, 80],
    size: [260, 120],
    outputs:
      isFlux || isQwen || isWan
        ? [{ name: 'MODEL', type: 'MODEL' }]
        : [
            { name: 'MODEL', type: 'MODEL' },
            { name: 'CLIP', type: 'CLIP' },
            { name: 'VAE', type: 'VAE' }
          ],
    widgets_values: isFlux || isQwen || isWan ? [modelFile, 'fp8_e4m3fn'] : [modelFile]
  });

  let modelOutNode = unetLoader;
  let clipNode: ComfyNode = unetLoader;
  let vaeNode: ComfyNode = unetLoader;

  if (isFlux || isQwen || isWan) {
    clipNode = gb.addNode({
      type: isFlux ? 'DualCLIPLoader' : 'CLIPLoader',
      title: isQwen ? 'Qwen VL 文本编码器' : isWan ? 'UMT5 文本编码器' : 'DualCLIP 编码器',
      pos: [60, 250],
      size: [260, 130],
      outputs: [{ name: 'CLIP', type: 'CLIP' }],
      widgets_values: isFlux
        ? ['clip_l.safetensors', 't5xxl_fp8_e4m3fn.safetensors', 'flux']
        : isQwen
          ? ['qwen_2.5_vl_7b_fp8.safetensors', 'qwen_image']
          : ['umt5_xxl_fp8_e4m3fn.safetensors', 'wan']
    });

    vaeNode = gb.addNode({
      type: 'VAELoader',
      title: 'VAE 解码模型加载',
      pos: [60, 420],
      size: [250, 100],
      outputs: [{ name: 'VAE', type: 'VAE' }],
      widgets_values: [isWan ? 'wan_2.1_vae.safetensors' : isQwen ? 'qwen_image_vae.safetensors' : 'ae.safetensors']
    });
  }

  if (spec.includeLora) {
    const loraNode = gb.addNode({
      type: 'LoraLoaderModelOnly',
      title: '风格 / 加速 LoRA 加载',
      pos: [360, 80],
      size: [250, 120],
      inputs: [{ name: 'model', type: 'MODEL' }],
      outputs: [{ name: 'MODEL', type: 'MODEL' }],
      widgets_values: ['lightning_4steps_lora.safetensors', 0.85]
    });
    gb.connect(modelOutNode, 'MODEL', loraNode, 'model');
    modelOutNode = loraNode;
  }

  const posCond = gb.addNode({
    type: 'CLIPTextEncode',
    title: '正向提示词编码',
    pos: [380, 240],
    size: [270, 140],
    inputs: [{ name: 'clip', type: 'CLIP' }],
    outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING' }],
    widgets_values: [spec.positivePrompt]
  });
  gb.connect(clipNode, 'CLIP', posCond, 'clip');

  const negCond = gb.addNode({
    type: 'CLIPTextEncode',
    title: '负向提示词编码',
    pos: [380, 420],
    size: [270, 130],
    inputs: [{ name: 'clip', type: 'CLIP' }],
    outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING' }],
    widgets_values: [spec.negativePrompt]
  });
  gb.connect(clipNode, 'CLIP', negCond, 'clip');

  // Latent or Input Image Branch
  let latentSourceNode: ComfyNode;
  let latentSlotName = 'LATENT';
  let loadImageNode: ComfyNode | null = null;

  if (spec.taskKind === 'i2i' || spec.taskKind === 'inpaint' || spec.taskKind === 'video') {
    loadImageNode = gb.addNode({
      type: 'LoadImage',
      title: spec.taskKind === 'video' ? '首帧参考图输入' : '输入原图 / 遮罩加载',
      pos: [380, 590],
      size: [240, 150],
      outputs: [
        { name: 'IMAGE', type: 'IMAGE' },
        { name: 'MASK', type: 'MASK' }
      ],
      widgets_values: ['input_reference.png', 'image']
    });

    if (spec.taskKind === 'inpaint') {
      const inpaintCond = gb.addNode({
        type: 'InpaintModelConditioning',
        title: '局部遮罩潜空间条件编码',
        pos: [690, 560],
        size: [260, 150],
        inputs: [
          { name: 'positive', type: 'CONDITIONING' },
          { name: 'negative', type: 'CONDITIONING' },
          { name: 'vae', type: 'VAE' },
          { name: 'pixels', type: 'IMAGE' },
          { name: 'mask', type: 'MASK' }
        ],
        outputs: [
          { name: 'positive', type: 'CONDITIONING' },
          { name: 'negative', type: 'CONDITIONING' },
          { name: 'latent', type: 'LATENT' }
        ]
      });
      gb.connect(posCond, 'CONDITIONING', inpaintCond, 'positive');
      gb.connect(negCond, 'CONDITIONING', inpaintCond, 'negative');
      gb.connect(vaeNode, 'VAE', inpaintCond, 'vae');
      gb.connect(loadImageNode, 'IMAGE', inpaintCond, 'pixels');
      gb.connect(loadImageNode, 'MASK', inpaintCond, 'mask');
      latentSourceNode = inpaintCond;
      latentSlotName = 'latent';
    } else if (spec.taskKind === 'video') {
      const wanI2V = gb.addNode({
        type: 'WanImageToVideo',
        title: 'Wan 2.1 首帧潜空间构建',
        pos: [690, 560],
        size: [260, 150],
        inputs: [
          { name: 'positive', type: 'CONDITIONING' },
          { name: 'negative', type: 'CONDITIONING' },
          { name: 'vae', type: 'VAE' },
          { name: 'start_image', type: 'IMAGE' }
        ],
        outputs: [
          { name: 'positive', type: 'CONDITIONING' },
          { name: 'negative', type: 'CONDITIONING' },
          { name: 'latent', type: 'LATENT' }
        ],
        widgets_values: [832, 480, 81, 1]
      });
      gb.connect(posCond, 'CONDITIONING', wanI2V, 'positive');
      gb.connect(negCond, 'CONDITIONING', wanI2V, 'negative');
      gb.connect(vaeNode, 'VAE', wanI2V, 'vae');
      gb.connect(loadImageNode, 'IMAGE', wanI2V, 'start_image');
      latentSourceNode = wanI2V;
      latentSlotName = 'latent';
    } else {
      const vaeEncode = gb.addNode({
        type: 'VAEEncode',
        title: '输入图像 VAE 编码',
        pos: [690, 590],
        size: [220, 100],
        inputs: [
          { name: 'pixels', type: 'IMAGE' },
          { name: 'vae', type: 'VAE' }
        ],
        outputs: [{ name: 'LATENT', type: 'LATENT' }]
      });
      gb.connect(loadImageNode, 'IMAGE', vaeEncode, 'pixels');
      gb.connect(vaeNode, 'VAE', vaeEncode, 'vae');
      latentSourceNode = vaeEncode;
    }
  } else {
    latentSourceNode = gb.addNode({
      type: 'EmptyLatentImage',
      title: '空潜空间画布尺寸',
      pos: [380, 590],
      size: [240, 120],
      outputs: [{ name: 'LATENT', type: 'LATENT' }],
      widgets_values: [1024, 1024, 1]
    });
  }

  const ksampler = gb.addNode({
    type: 'KSampler',
    title: 'KSampler 核心去噪采样器',
    pos: [740, 230],
    size: [260, 230],
    inputs: [
      { name: 'model', type: 'MODEL' },
      { name: 'positive', type: 'CONDITIONING' },
      { name: 'negative', type: 'CONDITIONING' },
      { name: 'latent_image', type: 'LATENT' }
    ],
    outputs: [{ name: 'LATENT', type: 'LATENT' }],
    widgets_values: [
      Math.floor(Math.random() * 900000000) + 100000,
      'randomize',
      spec.includeLora ? 8 : 20,
      isFlux ? 1.0 : isWan ? 6.0 : 4.5,
      isFlux ? 'euler' : 'uni_pc',
      isFlux || isWan ? 'simple' : 'normal',
      spec.taskKind === 'i2i' ? 0.65 : 1.0
    ]
  });

  gb.connect(modelOutNode, 'MODEL', ksampler, 'model');
  if (spec.taskKind === 'inpaint' || spec.taskKind === 'video') {
    gb.connect(latentSourceNode, 'positive', ksampler, 'positive');
    gb.connect(latentSourceNode, 'negative', ksampler, 'negative');
  } else {
    gb.connect(posCond, 'CONDITIONING', ksampler, 'positive');
    gb.connect(negCond, 'CONDITIONING', ksampler, 'negative');
  }
  gb.connect(latentSourceNode, latentSlotName, ksampler, 'latent_image');

  const vaeDecode = gb.addNode({
    type: 'VAEDecode',
    title: 'VAE 图像解码重建',
    pos: [1060, 240],
    size: [210, 100],
    inputs: [
      { name: 'samples', type: 'LATENT' },
      { name: 'vae', type: 'VAE' }
    ],
    outputs: [{ name: 'IMAGE', type: 'IMAGE' }]
  });
  gb.connect(ksampler, 'LATENT', vaeDecode, 'samples');
  gb.connect(vaeNode, 'VAE', vaeDecode, 'vae');

  let imageOutNode = vaeDecode;

  if (spec.includeUpscale && spec.taskKind !== 'video') {
    const upscaleLoader = gb.addNode({
      type: 'UpscaleModelLoader',
      title: '超分辨率放大模型',
      pos: [1060, 400],
      size: [240, 100],
      outputs: [{ name: 'UPSCALE_MODEL', type: 'UPSCALE_MODEL' }],
      widgets_values: ['4x-UltraSharp.pth']
    });
    const upscaleImage = gb.addNode({
      type: 'ImageUpscaleWithModel',
      title: '图像超分放大精修',
      pos: [1340, 260],
      size: [240, 110],
      inputs: [
        { name: 'upscale_model', type: 'UPSCALE_MODEL' },
        { name: 'image', type: 'IMAGE' }
      ],
      outputs: [{ name: 'IMAGE', type: 'IMAGE' }]
    });
    gb.connect(upscaleLoader, 'UPSCALE_MODEL', upscaleImage, 'upscale_model');
    gb.connect(vaeDecode, 'IMAGE', upscaleImage, 'image');
    imageOutNode = upscaleImage;
  }

  if (spec.taskKind === 'video') {
    const videoSave = gb.addNode({
      type: 'VHS_VideoCombine',
      title: '视频帧合成与保存',
      pos: [1340, 240],
      size: [250, 150],
      inputs: [{ name: 'images', type: 'IMAGE' }],
      widgets_values: [16, 0, 'video/h264-mp4', 'wan21_output']
    });
    gb.connect(imageOutNode, 'IMAGE', videoSave, 'images');
  } else {
    const saveImage = gb.addNode({
      type: 'SaveImage',
      title: '最终成果输出保存',
      pos: [spec.includeUpscale ? 1620 : 1340, 240],
      size: [230, 110],
      inputs: [{ name: 'images', type: 'IMAGE' }],
      widgets_values: ['FlowLens_Output']
    });
    gb.connect(imageOutNode, 'IMAGE', saveImage, 'images');
  }

  const raw = gb.build();
  const tags: { category: string; name: string }[] = [
    { category: 'model', name: spec.modelFamily },
    {
      category: 'task',
      name:
        spec.taskKind === 'video'
          ? '视频生成'
          : spec.taskKind === 'inpaint'
            ? '局部重绘'
            : spec.taskKind === 'i2i'
              ? '图生图'
              : '文生图'
    },
    { category: 'type', name: '完整工作流' }
  ];
  if (spec.includeLora) tags.push({ category: 'technique', name: 'LoRA' });

  const inputHint = loadImageNode
    ? `\n- **输入挂载位**：节点 \`#${loadImageNode.id} (${loadImageNode.title})\` 已预留输入端口，可直接通过「绑定素材」或助手指令挂载素材。`
    : '';

  const noteMarkdown = [
    `## ${spec.workflowName} 结构说明`,
    '',
    `- **模型架构**：${spec.modelFamily}（${modelFile}）`,
    `- **节点规模**：${raw.nodes.length} 个核心节点 · ${raw.links.length} 条信号连线`,
    `- **采样配置**：${spec.includeLora ? '8 步加速调度' : '20 步标准去噪'}${spec.includeUpscale ? ' + 4x-UltraSharp 超分精修' : ''}${inputHint}`,
    '',
    '> 由智能助手按自然语言描述自动构建拓扑结构，支持在画布中「智能分组」重排与编辑备忘。'
  ].join('\n');

  return {
    raw,
    description: `包含 ${raw.nodes.length} 个节点的 ${spec.modelFamily} ${spec.taskKind === 'video' ? '视频生成' : spec.taskKind === 'inpaint' ? '局部重绘' : '图像生成'}工作流。`,
    noteMarkdown,
    tags
  };
}
