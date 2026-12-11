/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyNode, ComfyWorkflowRaw } from '../../../types/workflow';
import { GraphBuilder, type WorkflowSynthesisSpec } from './graphBuilder';

export interface SynthesizedWorkflowResult {
  raw: ComfyWorkflowRaw;
  description: string;
  noteMarkdown: string;
  tags: { category: string; name: string }[];
}

export function synthesizeTtsWorkflow(spec: WorkflowSynthesisSpec): SynthesizedWorkflowResult {
  const gb = new GraphBuilder();
  const loadAudio = gb.addNode({
    type: 'LoadAudio',
    title: '参考音色音频加载',
    pos: [60, 100],
    size: [250, 118],
    outputs: [{ name: 'AUDIO', type: 'AUDIO' }],
    widgets_values: ['reference_voice.wav']
  });
  const ttsLoader = gb.addNode({
    type: 'IndexTTSLoader',
    title: 'Index-TTS 模型加载器',
    pos: [60, 290],
    size: [260, 128],
    outputs: [{ name: 'TTS_MODEL', type: 'TTS_MODEL' }],
    widgets_values: ['index_tts_v1.safetensors', 'fp16']
  });
  const ttsPrompt = gb.addNode({
    type: 'IndexTTSSynthesize',
    title: '零样本语音克隆合成',
    pos: [430, 150],
    size: [300, 188],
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
    pos: [840, 165],
    size: [240, 118],
    inputs: [{ name: 'audio', type: 'AUDIO' }],
    widgets_values: ['indextts_output']
  });

  gb.connect(ttsLoader, 'TTS_MODEL', ttsPrompt, 'model');
  gb.connect(loadAudio, 'AUDIO', ttsPrompt, 'ref_audio');
  gb.connect(ttsPrompt, 'AUDIO', saveAudio, 'audio');

  gb.addGroup({
    title: '1 · 音色与模型加载',
    color: '#6366f1',
    nodes: [loadAudio, ttsLoader]
  });
  gb.addGroup({
    title: '2 · 语音克隆合成',
    color: '#3b82f6',
    nodes: [ttsPrompt]
  });
  gb.addGroup({
    title: '3 · 音频成果输出',
    color: '#22c55e',
    nodes: [saveAudio]
  });

  const raw = gb.build();
  const builtGroups = raw.groups || [];
  return {
    raw,
    description: `由助手根据意图合成的 ${spec.modelFamily} 语音克隆工作流（${raw.nodes.length} 节点 · ${builtGroups.length} 分组）。`,
    noteMarkdown: `## ${spec.workflowName} 结构说明\n\n- **目标架构**：${spec.modelFamily}\n- **语义分组**：${builtGroups.map(g => g.title).join(' → ')}\n- **核心链路**：参考音色加载 (\`LoadAudio\`) + 模型加载 (\`IndexTTSLoader\`) → 合成节点 (\`IndexTTSSynthesize\`) → 保存输出 (\`SaveAudio\`)\n- **可绑定资产**：可在右侧「绑定素材」中为 \`LoadAudio\` 绑定真实音频参考素材。`,
    tags: [
      { category: 'model', name: 'Index-TTS' },
      { category: 'task', name: '语音合成 (TTS)' },
      { category: 'type', name: '完整工作流' }
    ]
  };
}

export function synthesizeDiffusionWorkflow(
  spec: WorkflowSynthesisSpec
): SynthesizedWorkflowResult {
  const gb = new GraphBuilder();
  const isFlux = spec.modelFamily.startsWith('Flux');
  const isQwen = spec.modelFamily.startsWith('Qwen');
  const isWan = spec.modelFamily.startsWith('Wan') || spec.taskKind === 'video';
  const isZImage = spec.modelFamily.startsWith('Z-Image') && spec.taskKind !== 'video';

  const modelFile = isFlux
    ? 'flux1-dev-fp8.safetensors'
    : isZImage
      ? 'z_image_turbo_bf16.safetensors'
      : isQwen
        ? 'qwen_image_2.1_bf16.safetensors'
        : isWan
          ? 'wan2.1_i2v_14B_fp8.safetensors'
          : 'sd_xl_base_1.0.safetensors';

  const stage1Nodes: ComfyNode[] = [];
  const stage2Nodes: ComfyNode[] = [];
  const stage3Nodes: ComfyNode[] = [];
  const stage4Nodes: ComfyNode[] = [];
  const stage5Nodes: ComfyNode[] = [];

  const unetLoader = gb.addNode({
    type: isFlux || isQwen || isWan || isZImage ? 'UNETLoader' : 'CheckpointLoaderSimple',
    title:
      isZImage
        ? 'Z-Image Turbo 扩散模型加载 (UNET)'
        : isFlux || isQwen || isWan
          ? '主扩散模型加载 (UNET)'
          : 'SDXL 主模型加载',
    pos: [60, 100],
    size: [260, 124],
    outputs:
      isFlux || isQwen || isWan || isZImage
        ? [{ name: 'MODEL', type: 'MODEL' }]
        : [
            { name: 'MODEL', type: 'MODEL' },
            { name: 'CLIP', type: 'CLIP' },
            { name: 'VAE', type: 'VAE' }
          ],
    widgets_values:
      isFlux || isQwen || isWan || isZImage
        ? [modelFile, isZImage ? 'default' : 'fp8_e4m3fn']
        : [modelFile]
  });
  stage1Nodes.push(unetLoader);

  let modelOutNode = unetLoader;
  let clipNode: ComfyNode = unetLoader;
  let vaeNode: ComfyNode = unetLoader;

  if (isFlux || isQwen || isWan || isZImage) {
    clipNode = gb.addNode({
      type: isFlux ? 'DualCLIPLoader' : 'CLIPLoader',
      title:
        isZImage
          ? 'Qwen3-4B 文本编码器'
          : isQwen
            ? 'Qwen VL 文本编码器'
            : isWan
              ? 'UMT5 文本编码器'
              : 'DualCLIP 编码器',
      pos: [60, 275],
      size: [260, 134],
      outputs: [{ name: 'CLIP', type: 'CLIP' }],
      widgets_values: isFlux
        ? ['clip_l.safetensors', 't5xxl_fp8_e4m3fn.safetensors', 'flux']
        : isZImage
          ? ['qwen_3_4b.safetensors', 'lumina2', 'default']
          : isQwen
            ? ['qwen_2.5_vl_7b_fp8.safetensors', 'qwen_image']
            : ['umt5_xxl_fp8_e4m3fn.safetensors', 'wan']
    });
    stage1Nodes.push(clipNode);

    vaeNode = gb.addNode({
      type: 'VAELoader',
      title: 'VAE 解码模型加载',
      pos: [60, 455],
      size: [260, 108],
      outputs: [{ name: 'VAE', type: 'VAE' }],
      widgets_values: [
        isWan
          ? 'wan_2.1_vae.safetensors'
          : isQwen
            ? 'qwen_image_vae.safetensors'
            : 'ae.safetensors'
      ]
    });
    stage1Nodes.push(vaeNode);
  }

  if (spec.includeLora) {
    const loraNode = gb.addNode({
      type: 'LoraLoaderModelOnly',
      title: '风格 / 加速 LoRA 加载',
      pos: [370, 100],
      size: [260, 124],
      inputs: [{ name: 'model', type: 'MODEL' }],
      outputs: [{ name: 'MODEL', type: 'MODEL' }],
      widgets_values: ['lightning_4steps_lora.safetensors', 0.85]
    });
    gb.connect(modelOutNode, 'MODEL', loraNode, 'model');
    modelOutNode = loraNode;
    stage1Nodes.push(loraNode);
  }

  if (isZImage) {
    const modelSampling = gb.addNode({
      type: 'ModelSamplingAuraFlow',
      title: 'Z-Image AuraFlow 采样偏移',
      pos: [370, 250],
      size: [240, 108],
      inputs: [{ name: 'model', type: 'MODEL' }],
      outputs: [{ name: 'MODEL', type: 'MODEL' }],
      widgets_values: [3, 'flow']
    });
    gb.connect(modelOutNode, 'MODEL', modelSampling, 'model');
    modelOutNode = modelSampling;
    stage1Nodes.push(modelSampling);
  }

  const stage2X = spec.includeLora ? 720 : isZImage ? 680 : 410;

  const posCond = gb.addNode({
    type: 'CLIPTextEncode',
    title: '正向提示词编码',
    pos: [stage2X, 100],
    size: [300, 168],
    inputs: [{ name: 'clip', type: 'CLIP' }],
    outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING' }],
    widgets_values: [spec.positivePrompt]
  });
  gb.connect(clipNode, 'CLIP', posCond, 'clip');
  stage2Nodes.push(posCond);

  let negCond: ComfyNode;
  if (isZImage) {
    negCond = gb.addNode({
      type: 'ConditioningZeroOut',
      title: '负向条件归零 (Z-Image)',
      pos: [stage2X, 315],
      size: [300, 108],
      inputs: [{ name: 'conditioning', type: 'CONDITIONING' }],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING' }]
    });
    gb.connect(posCond, 'CONDITIONING', negCond, 'conditioning');
  } else {
    negCond = gb.addNode({
      type: 'CLIPTextEncode',
      title: '负向提示词编码',
      pos: [stage2X, 315],
      size: [300, 152],
      inputs: [{ name: 'clip', type: 'CLIP' }],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING' }],
      widgets_values: [spec.negativePrompt]
    });
    gb.connect(clipNode, 'CLIP', negCond, 'clip');
  }
  stage2Nodes.push(negCond);

  let latentSourceNode: ComfyNode;
  let latentSlotName = 'LATENT';
  let loadImageNode: ComfyNode | null = null;
  const stage3Y = 580;

  if (spec.taskKind === 'i2i' || spec.taskKind === 'inpaint' || spec.taskKind === 'video') {
    loadImageNode = gb.addNode({
      type: 'LoadImage',
      title: spec.taskKind === 'video' ? '首帧参考图输入' : '输入原图 / 遮罩加载',
      pos: [stage2X, stage3Y],
      size: [250, 160],
      outputs: [
        { name: 'IMAGE', type: 'IMAGE' },
        { name: 'MASK', type: 'MASK' }
      ],
      widgets_values: ['input_reference.png', 'image']
    });
    stage3Nodes.push(loadImageNode);

    if (spec.taskKind === 'inpaint') {
      const inpaintCond = gb.addNode({
        type: 'InpaintModelConditioning',
        title: '局部遮罩潜空间条件编码',
        pos: [stage2X + 310, stage3Y],
        size: [270, 178],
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
      stage3Nodes.push(inpaintCond);
    } else if (spec.taskKind === 'video') {
      const wanI2V = gb.addNode({
        type: 'WanImageToVideo',
        title: 'Wan 2.1 首帧潜空间构建',
        pos: [stage2X + 310, stage3Y],
        size: [270, 172],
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
      stage3Nodes.push(wanI2V);
    } else {
      const vaeEncode = gb.addNode({
        type: 'VAEEncode',
        title: '输入图像 VAE 编码',
        pos: [stage2X + 310, stage3Y],
        size: [240, 112],
        inputs: [
          { name: 'pixels', type: 'IMAGE' },
          { name: 'vae', type: 'VAE' }
        ],
        outputs: [{ name: 'LATENT', type: 'LATENT' }]
      });
      gb.connect(loadImageNode, 'IMAGE', vaeEncode, 'pixels');
      gb.connect(vaeNode, 'VAE', vaeEncode, 'vae');
      latentSourceNode = vaeEncode;
      stage3Nodes.push(vaeEncode);
    }
  } else {
    latentSourceNode = gb.addNode({
      type: isZImage ? 'EmptySD3LatentImage' : 'EmptyLatentImage',
      title: isZImage ? 'SD3 空潜空间画布尺寸' : '空潜空间画布尺寸',
      pos: [stage2X, stage3Y],
      size: [250, 128],
      outputs: [{ name: 'LATENT', type: 'LATENT' }],
      widgets_values: [1024, 1024, 1]
    });
    stage3Nodes.push(latentSourceNode);
  }

  const stage4X = loadImageNode ? stage2X + 680 : stage2X + 390;

  const ksampler = gb.addNode({
    type: 'KSampler',
    title: 'KSampler 核心去噪采样器',
    pos: [stage4X, 175],
    size: [270, 240],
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
      spec.includeLora || isZImage ? 8 : 20,
      isFlux || isZImage ? 1.0 : isWan ? 6.0 : 4.5,
      isFlux ? 'euler' : isZImage ? 'res_multistep' : 'uni_pc',
      isFlux || isWan || isZImage ? 'simple' : 'normal',
      spec.taskKind === 'i2i' ? 0.65 : 1.0
    ]
  });
  stage4Nodes.push(ksampler);

  gb.connect(modelOutNode, 'MODEL', ksampler, 'model');
  if (spec.taskKind === 'inpaint' || spec.taskKind === 'video') {
    gb.connect(latentSourceNode, 'positive', ksampler, 'positive');
    gb.connect(latentSourceNode, 'negative', ksampler, 'negative');
  } else {
    gb.connect(posCond, 'CONDITIONING', ksampler, 'positive');
    gb.connect(negCond, 'CONDITIONING', ksampler, 'negative');
  }
  gb.connect(latentSourceNode, latentSlotName, ksampler, 'latent_image');

  const stage5X = stage4X + 365;

  const vaeDecode = gb.addNode({
    type: 'VAEDecode',
    title: 'VAE 图像解码重建',
    pos: [stage5X, 175],
    size: [220, 108],
    inputs: [
      { name: 'samples', type: 'LATENT' },
      { name: 'vae', type: 'VAE' }
    ],
    outputs: [{ name: 'IMAGE', type: 'IMAGE' }]
  });
  gb.connect(ksampler, 'LATENT', vaeDecode, 'samples');
  gb.connect(vaeNode, 'VAE', vaeDecode, 'vae');
  stage5Nodes.push(vaeDecode);

  let imageOutNode = vaeDecode;

  if (spec.includeUpscale && spec.taskKind !== 'video') {
    const upscaleLoader = gb.addNode({
      type: 'UpscaleModelLoader',
      title: '超分辨率放大模型',
      pos: [stage5X, 340],
      size: [240, 108],
      outputs: [{ name: 'UPSCALE_MODEL', type: 'UPSCALE_MODEL' }],
      widgets_values: ['4x-UltraSharp.pth']
    });
    const upscaleImage = gb.addNode({
      type: 'ImageUpscaleWithModel',
      title: '图像超分放大精修',
      pos: [stage5X + 295, 195],
      size: [240, 118],
      inputs: [
        { name: 'upscale_model', type: 'UPSCALE_MODEL' },
        { name: 'image', type: 'IMAGE' }
      ],
      outputs: [{ name: 'IMAGE', type: 'IMAGE' }]
    });
    gb.connect(upscaleLoader, 'UPSCALE_MODEL', upscaleImage, 'upscale_model');
    gb.connect(vaeDecode, 'IMAGE', upscaleImage, 'image');
    imageOutNode = upscaleImage;
    stage5Nodes.push(upscaleLoader, upscaleImage);
  }

  if (spec.taskKind === 'video') {
    const videoSave = gb.addNode({
      type: 'VHS_VideoCombine',
      title: '视频帧合成与保存',
      pos: [stage5X + 295, 175],
      size: [250, 152],
      inputs: [{ name: 'images', type: 'IMAGE' }],
      widgets_values: [16, 0, 'video/h264-mp4', 'wan21_output']
    });
    gb.connect(imageOutNode, 'IMAGE', videoSave, 'images');
    stage5Nodes.push(videoSave);
  } else {
    const saveImage = gb.addNode({
      type: 'SaveImage',
      title: '最终成果输出保存',
      pos: [spec.includeUpscale ? stage5X + 590 : stage5X + 295, 175],
      size: [230, 118],
      inputs: [{ name: 'images', type: 'IMAGE' }],
      widgets_values: ['FlowLens_Output']
    });
    gb.connect(imageOutNode, 'IMAGE', saveImage, 'images');
    stage5Nodes.push(saveImage);
  }

  gb.addGroup({
    title: '1 · 模型与权重加载',
    color: '#6366f1',
    nodes: stage1Nodes
  });
  gb.addGroup({
    title: '2 · 提示词与条件编码',
    color: '#f59e0b',
    nodes: stage2Nodes
  });
  gb.addGroup({
    title: '3 · 潜空间与参考输入',
    color: '#3b82f6',
    nodes: stage3Nodes
  });
  gb.addGroup({
    title: '4 · 核心去噪采样',
    color: '#6366f1',
    nodes: stage4Nodes
  });
  gb.addGroup({
    title: '5 · 解码超分与输出',
    color: '#22c55e',
    nodes: stage5Nodes
  });

  const raw = gb.build();
  const builtGroups = raw.groups || [];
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

  const samplingNote = isZImage
    ? '8 步 Turbo 去噪（res_multistep / simple · CFG 1.0）'
    : spec.includeLora
      ? '8 步加速调度'
      : '20 步标准去噪';

  const noteMarkdown = [
    `## ${spec.workflowName} 结构说明`,
    '',
    `- **模型架构**：${spec.modelFamily}（\`${modelFile}\`）`,
    `- **节点规模**：${raw.nodes.length} 个核心节点 · ${raw.links.length} 条信号连线 · ${builtGroups.length} 个语义分组`,
    `- **分组阶段**：${builtGroups.map(g => g.title).join(' → ')}`,
    `- **采样配置**：${samplingNote}${spec.includeUpscale ? ' + 4x-UltraSharp 超分精修' : ''}${inputHint}`,
    '',
    '> 由智能助手按语义分组拓扑自动构建，可在画布中拖拽调整分组或编辑备忘。'
  ].join('\n');

  return {
    raw,
    description: `包含 ${raw.nodes.length} 个节点与 ${builtGroups.length} 个语义分组的 ${spec.modelFamily} ${spec.taskKind === 'video' ? '视频生成' : spec.taskKind === 'inpaint' ? '局部重绘' : '图像生成'}工作流。`,
    noteMarkdown,
    tags
  };
}
