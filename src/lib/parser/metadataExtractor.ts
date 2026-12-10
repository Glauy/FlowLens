/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw, ExtractedMeta } from '../../types/workflow';
import { isModelWeightFile, resolveModelArchitecture } from './architectureResolver';

/**
 * Extracts comprehensive metadata and suggested taxonomy tags from ComfyUI nodes & widgets
 */
export function extractMetadata(raw: ComfyWorkflowRaw): {
  modelInfo: string;
  meta: ExtractedMeta;
  suggestedTags: { categoryKey: string; tagName: string }[];
} {
  const checkpoints = new Set<string>();
  const loras = new Set<string>();
  const controlnets = new Set<string>();
  const samplers = new Set<string>();
  const vaes = new Set<string>();
  const upscalers = new Set<string>();
  const textEncoders = new Set<string>();
  const customNodeTypes = new Set<string>();
  const nodeTitles: string[] = [];
  const nodeTypes: string[] = [];

  let hasInpaint = false;
  let hasVideo = false;
  let hasFaceRestore = false;
  let hasPuLID = false;
  let hasIPAdapter = false;
  let hasControlNet = false;
  let hasImageToImage = false;
  let hasAudio = false;
  let hasTTS = false;
  let hasMusic = false;

  for (const node of raw.nodes) {
    const type = node.type || '';
    const title = node.title || '';
    const typeLower = type.toLowerCase();
    const titleLower = title.toLowerCase();
    const widgets = node.widgets_values || [];

    if (title) nodeTitles.push(title);
    if (type) nodeTypes.push(type);

    if (
      typeLower.includes('tts') ||
      titleLower.includes('tts') ||
      typeLower.includes('cosyvoice') ||
      typeLower.includes('indextts') ||
      typeLower.includes('chattts') ||
      typeLower.includes('f5tts') ||
      typeLower.includes('texttospeech') ||
      typeLower.includes('voice') ||
      typeLower.includes('speech')
    ) {
      hasTTS = true;
      hasAudio = true;
    }
    if (
      typeLower.includes('ace') ||
      typeLower.includes('singing') ||
      typeLower.includes('musicgen') ||
      typeLower.includes('audiocraft') ||
      titleLower.includes('music') ||
      titleLower.includes('song')
    ) {
      hasMusic = true;
      hasAudio = true;
    }
    if (
      typeLower.includes('audio') ||
      typeLower.includes('sound') ||
      typeLower.includes('vhs_loadaudio') ||
      typeLower.includes('loadaudio')
    ) {
      hasAudio = true;
    }

    for (const w of widgets) {
      if (typeof w === 'string' && isModelWeightFile(w)) {
        if (typeLower.includes('lora') || titleLower.includes('lora')) {
          loras.add(w);
        } else if (typeLower.includes('controlnet') || titleLower.includes('controlnet')) {
          controlnets.add(w);
        } else if (typeLower.includes('vae') || titleLower.includes('vae')) {
          vaes.add(w);
        } else if (typeLower.includes('clip') || titleLower.includes('clip') || typeLower.includes('textencode')) {
          textEncoders.add(w);
        } else if (typeLower.includes('upscale') || typeLower.includes('esrgan')) {
          upscalers.add(w);
        } else {
          checkpoints.add(w);
        }
      }
    }

    if (typeLower.includes('ksampler') || typeLower.includes('sampler')) {
      for (const w of widgets) {
        if (
          typeof w === 'string' &&
          ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_sde', 'ddim', 'unipc', 'ipndm', 'heun'].some(s =>
            w.toLowerCase().includes(s)
          )
        ) {
          samplers.add(w);
        }
      }
    }

    if (typeLower.includes('upscale') || typeLower.includes('esrgan')) {
      for (const w of widgets) {
        if (
          typeof w === 'string' &&
          (w.includes('4x') || w.includes('ultrasharp') || w.includes('nmkd') || w.includes('esrgan'))
        ) {
          upscalers.add(w);
        }
      }
    }

    if (typeLower.includes('inpaint') || titleLower.includes('inpaint') || typeLower.includes('mask')) {
      hasInpaint = true;
    }
    if (
      typeLower.includes('video') ||
      typeLower.includes('animate') ||
      typeLower.includes('vhs') ||
      typeLower.includes('hunyuan') ||
      typeLower.includes('wanvideo') ||
      typeLower.includes('minimax') ||
      typeLower.includes('h3') ||
      typeLower.includes('ltx') ||
      typeLower.includes('cogvideo') ||
      typeLower.includes('krea')
    ) {
      hasVideo = true;
    }
    if (
      typeLower.includes('facedetailer') ||
      typeLower.includes('reactor') ||
      typeLower.includes('pulid') ||
      typeLower.includes('insightface')
    ) {
      hasFaceRestore = true;
    }
    if (typeLower.includes('pulid') || titleLower.includes('pulid')) {
      hasPuLID = true;
    }
    if (typeLower.includes('ipadapter') || titleLower.includes('ipadapter')) {
      hasIPAdapter = true;
    }
    if (typeLower.includes('controlnet') || titleLower.includes('controlnet')) {
      hasControlNet = true;
    }
    if (typeLower.includes('loadimage') && raw.nodes.some(n => n.type.toLowerCase().includes('vaeen'))) {
      hasImageToImage = true;
    }

    const standardPrefixes = [
      'ksampler',
      'checkpointloader',
      'cliptextencode',
      'vaedecode',
      'vaeencode',
      'saveimage',
      'emptylatent',
      'previewimage',
      'loadimage'
    ];
    if (!standardPrefixes.some(p => typeLower.startsWith(p))) {
      customNodeTypes.add(type);
    }
  }

  const primaryFilesList = Array.from(checkpoints);
  const vaesList = Array.from(vaes);
  const lorasList = Array.from(loras);
  const textEncodersList = Array.from(textEncoders);

  const { modelInfo, quantization, modelVersion } = resolveModelArchitecture(
    primaryFilesList,
    vaesList,
    lorasList,
    textEncodersList,
    nodeTitles,
    nodeTypes
  );

  const meta: ExtractedMeta = {
    checkpoints: primaryFilesList,
    loras: lorasList,
    controlnets: Array.from(controlnets),
    samplers: Array.from(samplers),
    vaes: vaesList,
    upscalers: Array.from(upscalers),
    customNodeTypes: Array.from(customNodeTypes),
    hasInpaint,
    hasVideo,
    hasFaceRestore,
    hasAudio,
    hasTTS,
    hasMusic,
    quantization,
    modelVersion
  };

  const suggestedTags: { categoryKey: string; tagName: string }[] = [];

  if (raw.nodes.length > 0) {
    suggestedTags.push({ categoryKey: 'model', tagName: modelInfo });
    if (modelInfo.startsWith('Qwen Image')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'Qwen Image' });
    } else if (modelInfo.startsWith('Flux.1')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'Flux.1' });
    } else if (modelInfo.startsWith('Wan 2.1')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'Wan 2.1' });
    } else if (modelInfo.startsWith('MiniMax')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'MiniMax H3' });
    } else if (modelInfo.startsWith('LTX-Video')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'LTX-Video' });
    } else if (modelInfo.startsWith('Z-Image')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'Z-Image' });
    } else if (modelInfo.startsWith('ACE')) {
      suggestedTags.push({ categoryKey: 'model', tagName: 'ACE Studio' });
    }

    if (raw.nodes.length > 12) {
      suggestedTags.push({ categoryKey: 'type', tagName: '完整工作流' });
    } else if (hasInpaint || upscalers.size > 0) {
      suggestedTags.push({ categoryKey: 'type', tagName: '后处理放大' });
    } else {
      suggestedTags.push({ categoryKey: 'type', tagName: '局部微调' });
    }

    if (hasTTS || ['Index-TTS', 'CosyVoice', 'F5-TTS', 'ChatTTS', 'MOSS-TTS'].includes(modelInfo)) {
      suggestedTags.push({ categoryKey: 'task', tagName: '语音合成 (TTS)' });
    } else if (hasMusic || modelInfo.includes('ACE')) {
      suggestedTags.push({ categoryKey: 'task', tagName: '歌声/音乐生成' });
    } else if (hasAudio) {
      suggestedTags.push({ categoryKey: 'task', tagName: '音视频对齐与配乐' });
    } else if (
      hasVideo ||
      ['Wan 2.1', 'MiniMax H3', 'LTX-Video', 'HunyuanVideo', 'CogVideoX', 'Krea 2'].some(v =>
        modelInfo.includes(v)
      )
    ) {
      suggestedTags.push({ categoryKey: 'task', tagName: '视频生成' });
    } else if (hasInpaint) {
      suggestedTags.push({ categoryKey: 'task', tagName: '局部重绘' });
    } else if (hasImageToImage) {
      suggestedTags.push({ categoryKey: 'task', tagName: '图生图' });
    } else {
      suggestedTags.push({ categoryKey: 'task', tagName: '文生图' });
    }

    if (hasPuLID) suggestedTags.push({ categoryKey: 'technique', tagName: 'PuLID' });
    if (hasIPAdapter) suggestedTags.push({ categoryKey: 'technique', tagName: 'IP-Adapter' });
    if (hasControlNet) suggestedTags.push({ categoryKey: 'technique', tagName: 'ControlNet' });
    if (loras.size > 0) suggestedTags.push({ categoryKey: 'technique', tagName: 'LoRA' });

    if (hasFaceRestore || hasPuLID) {
      suggestedTags.push({ categoryKey: 'scenario', tagName: '人像写真' });
    }

    if (quantization === 'INT8' || quantization === 'INT4' || quantization === 'FP8' || quantization === 'GGUF') {
      suggestedTags.push({ categoryKey: 'custom', tagName: '轻量显存' });
    }
  }

  return { modelInfo, meta, suggestedTags };
}
