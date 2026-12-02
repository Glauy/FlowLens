/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode, ComfyWorkflowRaw } from '../../types/workflow';
import {
  NodeClassification,
  SemanticGroupAssignment,
  SemanticStageId,
  SemanticStageMeta
} from './organizerTypes';

export const SEMANTIC_STAGES: Record<SemanticStageId, SemanticStageMeta> = {
  loaders: {
    id: 'loaders',
    order: 1,
    title: '1 · 模型与权重加载',
    color: 'var(--color-primary-text)',
    description: '基础模型、UNET、CLIP、VAE 与 LoRA 权重载入及模型采样修正'
  },
  inputs: {
    id: 'inputs',
    order: 2,
    title: '2 · 素材输入与预处理',
    color: 'var(--color-status-info-text)',
    description: '图片/视频/音频加载、遮罩处理、缩放裁剪与 VAE 编码入潜'
  },
  conditioning: {
    id: 'conditioning',
    order: 3,
    title: '3 · 提示词与条件引导',
    color: 'var(--color-status-warning-text)',
    description: '正负向提示词编码、多模态参考注入、ControlNet 与条件融合'
  },
  sampling: {
    id: 'sampling',
    order: 4,
    title: '4 · 核心采样与潜空间',
    color: 'var(--color-primary-text)',
    description: '空潜空间构建、调度器配置与 KSampler 迭代去噪生成'
  },
  decode_upscale: {
    id: 'decode_upscale',
    order: 5,
    title: '5 · 解码重建与后处理',
    color: 'var(--color-status-success-text)',
    description: 'VAE 解码、面部精修、超分辨率放大与色彩合成'
  },
  output: {
    id: 'output',
    order: 6,
    title: '6 · 成果预览与输出',
    color: 'var(--color-status-success-text)',
    description: '图像、视频、音频及遮罩的预览与保存节点'
  },
  utility: {
    id: 'utility',
    order: 0,
    title: '辅助参数与路由',
    color: 'var(--color-text-muted)',
    description: '常量参数、变量透传与路由辅助节点'
  }
};

/**
 * Rule Layer 1: Deterministic node-type & title pattern taxonomy
 */
function classifyByTypeAndTitle(node: ComfyNode): { stage: SemanticStageId; confidence: number; reason: string } | null {
  const type = (node.type || '').toLowerCase();
  const title = (node.title || '').toLowerCase();

  // 1. Utility / Routing / Notes
  if (
    type === 'reroute' ||
    type === 'note' ||
    type === 'markdownnote' ||
    type === 'primitive' ||
    type === 'primitivenode' ||
    type === 'getnode' ||
    type === 'setnode' ||
    type === 'int' ||
    type === 'float' ||
    type === 'string' ||
    type === 'boolean' ||
    /^(cr |easy )?(int|float|string|boolean|number|seed)/.test(type)
  ) {
    return { stage: 'utility', confidence: 0.9, reason: 'utility_type' };
  }

  // 2. Output / Terminal Sinks
  if (
    type.includes('saveimage') ||
    type.includes('previewimage') ||
    type.includes('saveaudio') ||
    type.includes('previewaudio') ||
    type.includes('previewvideo') ||
    type.includes('videocombine') ||
    type.includes('vhs_videocombine') ||
    type.includes('saveanimated') ||
    type.includes('savelatent') ||
    type.includes('maskpreview') ||
    type.includes('imagecompare') ||
    type.includes('showtext') ||
    type.includes('displaytext') ||
    title.includes('最终输出') ||
    title.includes('保存') ||
    title.includes('预览')
  ) {
    return { stage: 'output', confidence: 0.96, reason: 'output_type' };
  }

  // 3. Model & Weight Loaders + Model Patching
  if (
    type.includes('checkpointloader') ||
    type.includes('unetloader') ||
    type.includes('cliploader') ||
    type.includes('dualcliploader') ||
    type.includes('vaeloader') ||
    type.includes('loraloader') ||
    type.includes('controlnetloader') ||
    type.includes('ipadapterloader') ||
    type.includes('upscalemodelloader') ||
    type.includes('ggufloader') ||
    type.includes('modelsampling') ||
    type.includes('cfgnorm') ||
    type.includes('freeu') ||
    type.includes('teacache') ||
    type.includes('sageattention') ||
    type.includes('torchcompile') ||
    type.includes('patchmodel') ||
    title.includes('大模型') ||
    title.includes('lora')
  ) {
    return { stage: 'loaders', confidence: 0.94, reason: 'loader_or_model_patch' };
  }

  // 4. VAE Encode vs VAE Decode
  if (type.includes('vaeencode') || title.includes('vae编码')) {
    return { stage: 'inputs', confidence: 0.92, reason: 'vae_encode_input' };
  }
  if (type.includes('vaedecode') || title.includes('vae解码')) {
    return { stage: 'decode_upscale', confidence: 0.95, reason: 'vae_decode' };
  }

  // 5. Core Sampling & Latent Construction
  if (
    type.includes('ksampler') ||
    type.includes('samplercustom') ||
    type.includes('emptylatent') ||
    type.includes('sd3emptylatent') ||
    type.includes('fluxemptylatent') ||
    type.includes('scheduler') ||
    type.includes('guider') ||
    type.includes('randomnoise') ||
    type.includes('split_sigmas') ||
    type.includes('latent') && !type.includes('upscale') && !type.includes('decode') && !type.includes('save')
  ) {
    return { stage: 'sampling', confidence: 0.94, reason: 'sampling_or_latent' };
  }

  // 6. Conditioning & Prompt Encoding
  if (
    type.includes('cliptextencode') ||
    type.includes('textencode') ||
    type.includes('conditioning') ||
    type.includes('fluxguidance') ||
    type.includes('controlnetapply') ||
    type.includes('applycontrolnet') ||
    type.includes('ipadapterapply') ||
    type.includes('pulid') ||
    type.includes('instantid') ||
    type.includes('clipvisionencode') ||
    title.includes('提示词') ||
    title.includes('prompt') ||
    title.includes('正向') ||
    title.includes('负向')
  ) {
    return { stage: 'conditioning', confidence: 0.92, reason: 'conditioning_or_prompt' };
  }

  // 7. Decode / Upscale / Detailer / Postprocess
  if (
    type.includes('upscale') ||
    type.includes('detailer') ||
    type.includes('facedetailer') ||
    type.includes('faceswap') ||
    type.includes('reactor') ||
    type.includes('colorcorrect') ||
    type.includes('filmgrain')
  ) {
    return { stage: 'decode_upscale', confidence: 0.88, reason: 'upscale_or_postprocess' };
  }

  // 8. Input Loaders & Preprocessors
  if (
    type.includes('loadimage') ||
    type.includes('loadvideo') ||
    type.includes('loadaudio') ||
    type.includes('vhs_load') ||
    type.includes('posegallery') ||
    type.includes('preprocessor') ||
    type.includes('drawmask') ||
    type.includes('mask') ||
    type.includes('imagescale') ||
    type.includes('imageresize') ||
    type.includes('imagecrop') ||
    type.includes('rembg') ||
    type.includes('inpaint') ||
    title.includes('参考图') ||
    title.includes('输入图') ||
    title.includes('遮罩')
  ) {
    return { stage: 'inputs', confidence: 0.88, reason: 'input_or_preproc' };
  }

  return null;
}

/**
 * Rule Layer 2: Port-signature inference for unknown custom nodes
 */
function classifyByPortSignature(node: ComfyNode): { stage: SemanticStageId; confidence: number; reason: string } | null {
  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));
  const outTypes = new Set((node.outputs || []).map(o => (o.type || '').toUpperCase()));

  const hasOutgoingLinks = (node.outputs || []).some(o => Array.isArray(o.links) && o.links.length > 0);

  if (!hasOutgoingLinks && (inTypes.has('IMAGE') || inTypes.has('AUDIO') || inTypes.has('VIDEO') || inTypes.has('MASK'))) {
    return { stage: 'output', confidence: 0.78, reason: 'terminal_media_sink' };
  }

  if (
    (outTypes.has('MODEL') || outTypes.has('CLIP') || outTypes.has('VAE') || outTypes.has('CONTROL_NET')) &&
    !inTypes.has('LATENT') &&
    !inTypes.has('IMAGE') &&
    !inTypes.has('CONDITIONING')
  ) {
    return { stage: 'loaders', confidence: 0.8, reason: 'model_weight_producer' };
  }

  if (outTypes.has('CONDITIONING') || (inTypes.has('CLIP') && !outTypes.has('MODEL'))) {
    return { stage: 'conditioning', confidence: 0.82, reason: 'conditioning_port_signature' };
  }

  if (inTypes.has('MODEL') && (inTypes.has('CONDITIONING') || outTypes.has('LATENT'))) {
    return { stage: 'sampling', confidence: 0.84, reason: 'sampler_port_signature' };
  }

  if (inTypes.has('LATENT') && (outTypes.has('IMAGE') || outTypes.has('AUDIO') || outTypes.has('VIDEO'))) {
    return { stage: 'decode_upscale', confidence: 0.84, reason: 'latent_to_media_decoder' };
  }

  if (inTypes.has('IMAGE') || inTypes.has('MASK') || outTypes.has('IMAGE') || outTypes.has('MASK')) {
    return { stage: 'inputs', confidence: 0.65, reason: 'media_port_fallback' };
  }

  return null;
}

/**
 * Classifies every node in the workflow into semantic pipeline stages and builds clean stage groups.
 */
export function classifyAndGroupWorkflow(raw: ComfyWorkflowRaw): {
  classifications: NodeClassification[];
  assignments: SemanticGroupAssignment[];
} {
  const nodeMap = new Map<string, ComfyNode>();
  raw.nodes.forEach(n => nodeMap.set(String(n.id), n));

  const stageByNode = new Map<string, NodeClassification>();

  // Pass 1: Type/Title & Port Signature rules
  for (const node of raw.nodes) {
    const id = String(node.id);
    const byRule = classifyByTypeAndTitle(node);
    if (byRule) {
      stageByNode.set(id, { nodeId: id, ...byRule });
      continue;
    }

    const byPort = classifyByPortSignature(node);
    if (byPort) {
      stageByNode.set(id, { nodeId: id, ...byPort });
      continue;
    }

    stageByNode.set(id, {
      nodeId: id,
      stage: 'utility',
      confidence: 0.4,
      reason: 'unknown_fallback'
    });
  }

  // Build adjacency for topology refinement
  const upstreamMap = new Map<string, string[]>();
  const downstreamMap = new Map<string, string[]>();
  raw.nodes.forEach(n => {
    const id = String(n.id);
    upstreamMap.set(id, []);
    downstreamMap.set(id, []);
  });

  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const oId = String(link[1]);
    const tId = String(link[3]);
    if (oId === tId || !nodeMap.has(oId) || !nodeMap.has(tId)) continue;
    downstreamMap.get(oId)!.push(tId);
    upstreamMap.get(tId)!.push(oId);
  }

  // Pass 2: Topology context refinement
  // - Promote IMAGE processors downstream of VAEDecode/Sampling to 'decode_upscale'
  // - Attach 'utility' / Reroute / Primitive nodes to their direct target or source stage
  const isPostSampling = new Set<string>();
  const bfsPost: string[] = [];
  for (const [id, cls] of stageByNode.entries()) {
    if (cls.stage === 'sampling' || cls.stage === 'decode_upscale') {
      isPostSampling.add(id);
      bfsPost.push(id);
    }
  }
  while (bfsPost.length > 0) {
    const curr = bfsPost.shift()!;
    for (const nextId of downstreamMap.get(curr) || []) {
      if (!isPostSampling.has(nextId)) {
        isPostSampling.add(nextId);
        bfsPost.push(nextId);
      }
    }
  }

  for (const [id, cls] of stageByNode.entries()) {
    if (cls.stage === 'inputs' && cls.reason === 'media_port_fallback' && isPostSampling.has(id)) {
      stageByNode.set(id, {
        nodeId: id,
        stage: 'decode_upscale',
        confidence: 0.78,
        reason: 'post_sampling_media_processor'
      });
    }
  }

  // Absorb utility / low-confidence nodes into connected neighbor stages so groups stay cohesive
  for (let pass = 0; pass < 2; pass++) {
    for (const [id, cls] of stageByNode.entries()) {
      if (cls.stage !== 'utility') continue;
      const ups = upstreamMap.get(id) || [];
      const downs = downstreamMap.get(id) || [];

      const neighborStages = [...downs, ...ups]
        .map(nid => stageByNode.get(nid)?.stage)
        .filter((s): s is SemanticStageId => Boolean(s && s !== 'utility'));

      if (neighborStages.length > 0) {
        // Pick majority stage (preferring downstream target for parameter/primitive nodes)
        const counts = new Map<SemanticStageId, number>();
        neighborStages.forEach((s, idx) => {
          const weight = idx < downs.length ? 2 : 1;
          counts.set(s, (counts.get(s) || 0) + weight);
        });
        let bestStage: SemanticStageId = neighborStages[0];
        let bestScore = -1;
        counts.forEach((score, st) => {
          if (score > bestScore) {
            bestScore = score;
            bestStage = st;
          }
        });
        stageByNode.set(id, {
          nodeId: id,
          stage: bestStage,
          confidence: 0.72,
          reason: 'absorbed_into_neighbor_stage'
        });
      }
    }
  }

  // Pass 3: Build ordered semantic group assignments (skip empty stages)
  const nodesByStage = new Map<SemanticStageId, string[]>();
  for (const node of raw.nodes) {
    const id = String(node.id);
    const stage = stageByNode.get(id)?.stage || 'utility';
    if (!nodesByStage.has(stage)) nodesByStage.set(stage, []);
    nodesByStage.get(stage)!.push(id);
  }

  const stageOrder: SemanticStageId[] = [
    'loaders',
    'inputs',
    'conditioning',
    'sampling',
    'decode_upscale',
    'output',
    'utility'
  ];

  const assignments: SemanticGroupAssignment[] = [];
  for (const stageId of stageOrder) {
    const nodeIds = nodesByStage.get(stageId);
    if (!nodeIds || nodeIds.length === 0) continue;

    // Avoid creating a noisy group box for a single standalone utility note unless multiple exist
    if (stageId === 'utility' && nodeIds.length === 1 && raw.nodes.length > 3) {
      continue;
    }

    const meta = SEMANTIC_STAGES[stageId];
    assignments.push({
      groupId: `semantic_${stageId}`,
      title: meta.title,
      stage: stageId,
      order: meta.order,
      color: meta.color,
      nodeIds
    });
  }

  return {
    classifications: Array.from(stageByNode.values()),
    assignments
  };
}
