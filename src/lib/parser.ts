/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyWorkflowRaw,
  ComfyNode,
  ComfyLink,
  ComfyGroup,
  ExtractedMeta,
  WorkflowRecord
} from '../types/workflow';

// Simple deterministic string hash for fingerprints
export function computeFingerprint(raw: ComfyWorkflowRaw): string {
  try {
    const nodeSignatures = raw.nodes
      .map(n => `${n.type}:${(n.inputs || []).map(i => `${i.name}:${i.type}`).join(',')}`)
      .sort()
      .join('|');
    const linkSignatures = raw.links
      .map(l => `${l[1]}-${l[2]}->${l[3]}-${l[4]}`)
      .sort()
      .join(';');
    
    let hash = 0;
    const str = `${nodeSignatures}#${linkSignatures}`;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0; // Convert to 32bit integer
    }
    return 'fp_' + Math.abs(hash).toString(16).padStart(8, '0');
  } catch {
    return 'fp_' + Math.random().toString(36).substring(2, 10);
  }
}

/**
 * Normalizes node size to [width, height]
 */
export function getNodeDimensions(node: ComfyNode): [number, number] {
  if (Array.isArray(node.size)) {
    return [Math.max(160, node.size[0] || 220), Math.max(80, node.size[1] || 120)];
  } else if (node.size && typeof node.size === 'object') {
    const s = node.size as { 0: number; 1: number };
    return [Math.max(160, s[0] || 220), Math.max(80, s[1] || 120)];
  }
  return [220, 120];
}

/**
 * Extracts comprehensive metadata from ComfyUI nodes & widgets
 */
/**
 * Helper to identify model weight files across any ComfyUI loader
 */
function isModelWeightFile(s: string): boolean {
  const l = s.toLowerCase().trim();
  return (
    l.endsWith('.safetensors') ||
    l.endsWith('.ckpt') ||
    l.endsWith('.gguf') ||
    l.endsWith('.pt') ||
    l.endsWith('.bin') ||
    l.endsWith('.sft')
  );
}

/**
 * Resolves model architecture, version, and quantization format
 */
export function resolveModelArchitecture(
  primaryModelFiles: string[],
  vaes: string[],
  loras: string[],
  textEncoders: string[],
  nodeTitles: string[],
  nodeTypes: string[]
): { modelInfo: string; quantization?: string; modelVersion?: string } {
  // Combine all signals into an aggregate searchable context
  const allSignals = [
    ...primaryModelFiles,
    ...vaes,
    ...loras,
    ...textEncoders,
    ...nodeTitles,
    ...nodeTypes
  ].map(s => s.toLowerCase());

  const fullText = allSignals.join(' | ');

  // 1. Detect Quantization & Precision format
  let quantization: string | undefined;
  if (/int8|int_8|q8_0|q8_1/.test(fullText)) {
    quantization = 'INT8';
  } else if (/int4|int_4|q4_k|q4_0|q4_1/.test(fullText)) {
    quantization = 'INT4';
  } else if (/fp8|fp_8|e4m3fn|e5m2/.test(fullText)) {
    quantization = 'FP8';
  } else if (/bnb-nf4|nf4/.test(fullText)) {
    quantization = 'NF4';
  } else if (/gguf/.test(fullText)) {
    quantization = 'GGUF';
  } else if (/bf16/.test(fullText)) {
    quantization = 'BF16';
  } else if (/fp16/.test(fullText)) {
    quantization = 'FP16';
  }

  // 2. Identify Architecture & Version

  // A. Audio & Speech Models (Index-TTS, ACE Studio, CosyVoice, F5-TTS, ChatTTS, MOSS-TTS)
  if (/index[-_]?tts|indextts/.test(fullText)) {
    return { modelInfo: 'Index-TTS', quantization, modelVersion: '1.0' };
  }
  if (/ace[-_]?step|acestep|ace[-_]?studio|acesinging/.test(fullText)) {
    if (/step/.test(fullText)) {
      return { modelInfo: 'ACE-Step', quantization, modelVersion: 'Step' };
    }
    return { modelInfo: 'ACE Studio', quantization, modelVersion: '1.0' };
  }
  if (/cosy[-_]?voice|cosyvoice/.test(fullText)) {
    if (/2\.0|2_0|v2/.test(fullText)) {
      return { modelInfo: 'CosyVoice 2.0', quantization, modelVersion: '2.0' };
    }
    return { modelInfo: 'CosyVoice', quantization, modelVersion: '1.0' };
  }
  if (/f5[-_]?tts|f5tts/.test(fullText)) {
    return { modelInfo: 'F5-TTS', quantization, modelVersion: '1.0' };
  }
  if (/chat[-_]?tts|chattts/.test(fullText)) {
    return { modelInfo: 'ChatTTS', quantization, modelVersion: '1.0' };
  }

  // B. Mainstream Video Diffusion Models (MiniMax H3, Wan 2.1, LTX-Video, Krea 2, HunyuanVideo, CogVideoX)
  if (/minimax[-_]?h3|minimax|hailuo|h3[-_]?video/.test(fullText)) {
    if (/video[-_]?01|video01/.test(fullText)) {
      return { modelInfo: 'MiniMax Video-01', quantization, modelVersion: 'Video-01' };
    }
    return { modelInfo: 'MiniMax H3', quantization, modelVersion: 'H3' };
  }

  if (/wan2\.1|wan_2\.1|wan[-_]2\.1|wanvideo|wan[-_]video/.test(fullText) || (/wan/.test(fullText) && /14b|1\.3b|video|i2v|t2v/.test(fullText))) {
    if (/14b/.test(fullText)) {
      return { modelInfo: 'Wan 2.1 14B', quantization, modelVersion: '14B' };
    }
    if (/1\.3b/.test(fullText)) {
      return { modelInfo: 'Wan 2.1 1.3B', quantization, modelVersion: '1.3B' };
    }
    return { modelInfo: 'Wan 2.1', quantization, modelVersion: '2.1' };
  }

  if (/ltx[-_]?video|ltxv|ltx/.test(fullText)) {
    if (/0\.9\.5|0_9_5|v0\.9\.5/.test(fullText)) {
      return { modelInfo: 'LTX-Video 0.9.5', quantization, modelVersion: '0.9.5' };
    }
    if (/0\.9\.1|0_9_1|v0\.9\.1/.test(fullText)) {
      return { modelInfo: 'LTX-Video 0.9.1', quantization, modelVersion: '0.9.1' };
    }
    return { modelInfo: 'LTX-Video', quantization, modelVersion: '0.9' };
  }

  if (/krea[-_]?2|krea2|krea[-_]?video/.test(fullText)) {
    return { modelInfo: 'Krea 2', quantization, modelVersion: '2.0' };
  }

  if (/hunyuan|hyvideo/.test(fullText)) {
    if (/i2v/.test(fullText)) {
      return { modelInfo: 'HunyuanVideo I2V', quantization, modelVersion: 'I2V' };
    }
    return { modelInfo: 'HunyuanVideo', quantization, modelVersion: '1.0' };
  }

  if (/cogvideo/.test(fullText)) {
    if (/2b/.test(fullText)) {
      return { modelInfo: 'CogVideoX 2B', quantization, modelVersion: '2B' };
    }
    return { modelInfo: 'CogVideoX', quantization, modelVersion: '5B' };
  }

  // C. Qwen Image Family (通义千问生图系列: 2.1 / 2.0 / 1.0)
  const hasQwen = /qwen|qi2/.test(fullText);
  if (hasQwen && (/image|img|2\.1|2_1|2\.0|2_0|vl/.test(fullText) || allSignals.some(s => s.includes('qwen image') || s.includes('qwen_image')))) {
    if (/2\.1|2_1|qi2/.test(fullText)) {
      return { modelInfo: 'Qwen Image 2.1', quantization, modelVersion: '2.1' };
    }
    if (/2\.0|2_0|v2/.test(fullText)) {
      return { modelInfo: 'Qwen Image 2.0', quantization, modelVersion: '2.0' };
    }
    return { modelInfo: 'Qwen Image', quantization, modelVersion: '1.0' };
  }

  // D. MOSS Series (复旦 MOSS 多模态体系)
  if (/moss[-_]?(tts|audio|speech)/.test(fullText)) {
    return { modelInfo: 'MOSS-TTS', quantization, modelVersion: '1.0' };
  }
  if (/moss/.test(fullText)) {
    return { modelInfo: 'MOSS', quantization, modelVersion: '2.0' };
  }

  // E. Z-Image Family (智象生图各版本: Turbo / 2.0 / 1.0)
  if (/z[-_]?image|zhixiang/.test(fullText)) {
    if (/turbo/.test(fullText)) {
      return { modelInfo: 'Z-Image Turbo', quantization, modelVersion: 'Turbo' };
    }
    if (/2\.1|2_1|v2\.1/.test(fullText)) {
      return { modelInfo: 'Z-Image 2.1', quantization, modelVersion: '2.1' };
    }
    if (/2\.0|2_0|v2/.test(fullText)) {
      return { modelInfo: 'Z-Image 2.0', quantization, modelVersion: '2.0' };
    }
    return { modelInfo: 'Z-Image', quantization, modelVersion: '1.0' };
  }

  // F. Flux.1 Family (Black Forest Labs)
  if (/flux/.test(fullText)) {
    if (/schnell/.test(fullText)) {
      return { modelInfo: 'Flux.1 Schnell', quantization, modelVersion: 'Schnell' };
    }
    if (/dev/.test(fullText)) {
      return { modelInfo: 'Flux.1 Dev', quantization, modelVersion: 'Dev' };
    }
    if (/fill/.test(fullText)) {
      return { modelInfo: 'Flux.1 Fill', quantization, modelVersion: 'Fill' };
    }
    if (/depth|canny/.test(fullText)) {
      return { modelInfo: 'Flux.1 Tools', quantization, modelVersion: 'Tools' };
    }
    if (/krea/.test(fullText)) {
      return { modelInfo: 'Flux.1 Krea', quantization, modelVersion: 'Krea' };
    }
    return { modelInfo: 'Flux.1', quantization, modelVersion: '1.0' };
  }

  // G. SDXL Family & Variants
  if (/pony/.test(fullText)) {
    return { modelInfo: 'Pony XL', quantization, modelVersion: 'V6' };
  }
  if (/illustrious/.test(fullText)) {
    return { modelInfo: 'Illustrious XL', quantization, modelVersion: 'XL' };
  }
  if (/sdxl|sd_xl|xl_base|animagine/.test(fullText)) {
    if (/turbo|lightning/.test(fullText)) {
      return { modelInfo: 'SDXL Turbo', quantization, modelVersion: 'Turbo' };
    }
    return { modelInfo: 'SDXL', quantization, modelVersion: '1.0' };
  }

  // H. SD 3 / SD 3.5
  if (/sd3\.5|sd_3\.5/.test(fullText)) {
    return { modelInfo: 'SD 3.5', quantization, modelVersion: '3.5' };
  }
  if (/sd3|sd_3/.test(fullText)) {
    return { modelInfo: 'SD 3', quantization, modelVersion: '3.0' };
  }

  // I. SD 1.5
  if (/1\.5|v1-5|sd1\.5|realisticvision|dreamshaper/.test(fullText)) {
    return { modelInfo: 'SD 1.5', quantization, modelVersion: '1.5' };
  }

  // J. Other Modern Architectural Variants
  if (/kolors|chatglm/.test(fullText)) {
    return { modelInfo: 'Kolors', quantization, modelVersion: '1.0' };
  }
  if (/pixart/.test(fullText)) {
    return { modelInfo: 'PixArt-Sigma', quantization, modelVersion: 'Sigma' };
  }

  // K. Fallback heuristic from primary checkpoint file
  if (primaryModelFiles.length > 0) {
    const rawName = primaryModelFiles[0].replace(/\.[^/.]+$/, '').split(/[-_]/)[0];
    if (rawName && rawName.length > 2) {
      return { modelInfo: rawName, quantization };
    }
  }

  return { modelInfo: 'Universal', quantization };
}

/**
 * Extracts comprehensive metadata from ComfyUI nodes & widgets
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

    // Audio & Speech node detection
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

    // Collect model weight files from ANY node's widgets
    for (const w of widgets) {
      if (typeof w === 'string' && isModelWeightFile(w)) {
        // 1. LoRA
        if (typeLower.includes('lora') || titleLower.includes('lora')) {
          loras.add(w);
        }
        // 2. ControlNet
        else if (typeLower.includes('controlnet') || titleLower.includes('controlnet')) {
          controlnets.add(w);
        }
        // 3. VAE
        else if (typeLower.includes('vae') || titleLower.includes('vae')) {
          vaes.add(w);
        }
        // 4. CLIP / Text Encoder
        else if (typeLower.includes('clip') || titleLower.includes('clip') || typeLower.includes('textencode')) {
          textEncoders.add(w);
        }
        // 5. Upscaler
        else if (typeLower.includes('upscale') || typeLower.includes('esrgan')) {
          upscalers.add(w);
        }
        // 6. Primary Diffusion / UNET / Checkpoint
        else {
          checkpoints.add(w);
        }
      }
    }

    // Sampler detection
    if (typeLower.includes('ksampler') || typeLower.includes('sampler')) {
      for (const w of widgets) {
        if (typeof w === 'string' && ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_sde', 'ddim', 'unipc', 'ipndm', 'heun'].some(s => w.toLowerCase().includes(s))) {
          samplers.add(w);
        }
      }
    }

    // Upscale detection
    if (typeLower.includes('upscale') || typeLower.includes('esrgan')) {
      for (const w of widgets) {
        if (typeof w === 'string' && (w.includes('4x') || w.includes('ultrasharp') || w.includes('nmkd') || w.includes('esrgan'))) {
          upscalers.add(w);
        }
      }
    }

    // Specialized features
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
    if (typeLower.includes('facedetailer') || typeLower.includes('reactor') || typeLower.includes('pulid') || typeLower.includes('insightface')) {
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

    // Custom nodes identification
    const standardPrefixes = ['ksampler', 'checkpointloader', 'cliptextencode', 'vaedecode', 'vaeencode', 'saveimage', 'emptylatent', 'previewimage', 'loadimage'];
    if (!standardPrefixes.some(p => typeLower.startsWith(p))) {
      customNodeTypes.add(type);
    }
  }

  // Robust Architecture, Version & Quantization Resolution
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

  // Suggest tags across dimensions (skip when workflow is an empty blank canvas)
  const suggestedTags: { categoryKey: string; tagName: string }[] = [];

  if (raw.nodes.length > 0) {
    // 1. Model Dimension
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

    // 2. Workflow Type Dimension
    if (raw.nodes.length > 12) {
      suggestedTags.push({ categoryKey: 'type', tagName: '完整工作流' });
    } else if (hasInpaint || upscalers.size > 0) {
      suggestedTags.push({ categoryKey: 'type', tagName: '后处理放大' });
    } else {
      suggestedTags.push({ categoryKey: 'type', tagName: '局部微调' });
    }

    // 3. Task Dimension
    if (hasTTS || ['Index-TTS', 'CosyVoice', 'F5-TTS', 'ChatTTS', 'MOSS-TTS'].includes(modelInfo)) {
      suggestedTags.push({ categoryKey: 'task', tagName: '语音合成 (TTS)' });
    } else if (hasMusic || modelInfo.includes('ACE')) {
      suggestedTags.push({ categoryKey: 'task', tagName: '歌声/音乐生成' });
    } else if (hasAudio) {
      suggestedTags.push({ categoryKey: 'task', tagName: '音视频对齐与配乐' });
    } else if (hasVideo || ['Wan 2.1', 'MiniMax H3', 'LTX-Video', 'HunyuanVideo', 'CogVideoX', 'Krea 2'].some(v => modelInfo.includes(v))) {
      suggestedTags.push({ categoryKey: 'task', tagName: '视频生成' });
    } else if (hasInpaint) {
      suggestedTags.push({ categoryKey: 'task', tagName: '局部重绘' });
    } else if (hasImageToImage) {
      suggestedTags.push({ categoryKey: 'task', tagName: '图生图' });
    } else {
      suggestedTags.push({ categoryKey: 'task', tagName: '文生图' });
    }

    // 4. Technique Dimension
    if (hasPuLID) suggestedTags.push({ categoryKey: 'technique', tagName: 'PuLID' });
    if (hasIPAdapter) suggestedTags.push({ categoryKey: 'technique', tagName: 'IP-Adapter' });
    if (hasControlNet) suggestedTags.push({ categoryKey: 'technique', tagName: 'ControlNet' });
    if (loras.size > 0) suggestedTags.push({ categoryKey: 'technique', tagName: 'LoRA' });

    // 5. Scenario Dimension (heuristics)
    if (hasFaceRestore || hasPuLID) {
      suggestedTags.push({ categoryKey: 'scenario', tagName: '人像写真' });
    }

    // 6. Traits Dimension (based on quantization)
    if (quantization === 'INT8' || quantization === 'INT4' || quantization === 'FP8' || quantization === 'GGUF') {
      suggestedTags.push({ categoryKey: 'custom', tagName: '轻量显存' });
    }
  }

  return { modelInfo, meta, suggestedTags };
}

/**
 * Parses ComfyUI workflow JSON string (supports Web UI format and API format)
 */
export function parseComfyUIWorkflow(
  jsonStr: string,
  fileName?: string
): {
  raw: ComfyWorkflowRaw;
  record: WorkflowRecord;
  suggestedTags: { categoryKey: string; tagName: string }[];
} {
  let parsed: any;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (err: any) {
    throw new Error('无效的 JSON 格式: ' + err.message);
  }

  let raw: ComfyWorkflowRaw;

  // Case A: ComfyUI Web UI standard format with `nodes` and `links`
  if (parsed && Array.isArray(parsed.nodes)) {
    raw = {
      last_node_id: parsed.last_node_id || parsed.nodes.length,
      last_link_id: parsed.last_link_id || (parsed.links ? parsed.links.length : 0),
      nodes: parsed.nodes.map((n: any, idx: number) => ({
        id: n.id ?? idx + 1,
        type: n.type || 'UnknownNode',
        pos: Array.isArray(n.pos) ? [Number(n.pos[0]) || 0, Number(n.pos[1]) || 0] : [0, 0],
        size: getNodeDimensions(n),
        flags: n.flags || {},
        order: n.order ?? idx,
        mode: n.mode ?? 0,
        inputs: Array.isArray(n.inputs) ? n.inputs : [],
        outputs: Array.isArray(n.outputs) ? n.outputs : [],
        properties: n.properties || {},
        widgets_values: Array.isArray(n.widgets_values) ? n.widgets_values : [],
        title: n.title || n.type,
        color: n.color,
        bgcolor: n.bgcolor
      })),
      links: Array.isArray(parsed.links) ? parsed.links : [],
      groups: Array.isArray(parsed.groups)
        ? parsed.groups.map((g: any) => ({
            title: g.title || 'Group',
            bounding: Array.isArray(g.bounding) && g.bounding.length === 4 ? g.bounding : [0, 0, 400, 300],
            color: g.color || '#3f3f46',
            font_size: g.font_size || 24
          }))
        : [],
      config: parsed.config || {},
      extra: parsed.extra || {}
    };
  }
  // Case B: ComfyUI API Prompt format (object where keys are node IDs, and values have class_type, inputs)
  else if (typeof parsed === 'object' && parsed !== null) {
    const nodes: ComfyNode[] = [];
    const links: ComfyLink[] = [];
    let linkIdCounter = 1;

    const entries = Object.entries(parsed);
    entries.forEach(([idStr, nodeData]: [string, any], index) => {
      const classType = nodeData.class_type || 'Unknown';
      const inputsObj = nodeData.inputs || {};
      const nodeInputs: any[] = [];
      const widgetsValues: any[] = [];

      Object.entries(inputsObj).forEach(([inputName, val]: [string, any]) => {
        if (Array.isArray(val) && val.length === 2) {
          // Link to another node: [source_node_id, slot_index]
          const sourceNodeId = val[0];
          const sourceSlot = Number(val[1]) || 0;
          const currentLinkId = linkIdCounter++;
          links.push([currentLinkId, sourceNodeId, sourceSlot, idStr, nodeInputs.length, 'ANY']);
          nodeInputs.push({
            name: inputName,
            type: 'ANY',
            link: currentLinkId,
            slot_index: nodeInputs.length
          });
        } else {
          // Normal widget input
          widgetsValues.push(val);
          nodeInputs.push({
            name: inputName,
            type: typeof val === 'number' ? 'FLOAT' : 'STRING',
            link: null,
            slot_index: nodeInputs.length
          });
        }
      });

      nodes.push({
        id: idStr,
        type: classType,
        pos: [index * 280, 100],
        size: [240, 140],
        inputs: nodeInputs,
        outputs: [
          { name: 'OUTPUT', type: 'ANY', links: [], slot_index: 0 }
        ],
        widgets_values: widgetsValues,
        title: classType
      });
    });

    raw = {
      nodes,
      links,
      groups: []
    };
  } else {
    throw new Error('未识别的 ComfyUI 工作流格式');
  }

  const { modelInfo, meta, suggestedTags } = extractMetadata(raw);
  const fingerprint = computeFingerprint(raw);
  const derivedName = fileName
    ? fileName.replace(/\.json$/i, '')
    : `${modelInfo} ${suggestedTags.find(t => t.categoryKey === 'task')?.tagName || 'Workflow'}`;

  const id = 'wf_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7);

  const record: WorkflowRecord = {
    id,
    name: derivedName,
    description:
      raw.nodes.length === 0
        ? '空白工作流画布，等待添加或通过智能副驾构建节点。'
        : `包含 ${raw.nodes.length} 个节点和 ${raw.links.length} 条连接的 ${modelInfo} 工作流。`,
    source: fileName || 'Imported File',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isFavorite: false,
    fingerprint,
    nodeCount: raw.nodes.length,
    linkCount: raw.links.length,
    modelInfo,
    extractedMeta: meta,
    rawJson: jsonStr
  };

  return { raw, record, suggestedTags };
}
