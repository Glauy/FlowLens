/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw, ComfyNode } from '../../types/workflow';
import {
  ComfySimulationPlan,
  ComfySimulationStage,
  ComfyStageCategory
} from './comfyTypes';

/**
 * Check if a ComfyUI node is an Output Node (Demand Root).
 * In ComfyUI Python backend (execution.py), execution is strictly pull-based
 * and driven backwards from OUTPUT_NODE = True nodes.
 */
export function isComfyOutputNode(node: ComfyNode): boolean {
  const type = (node.type || '').toLowerCase();
  const title = (node.title || '').toLowerCase();

  // Known standard and custom ComfyUI Output Nodes
  const outputTypes = [
    'saveimage',
    'previewimage',
    'saveaudio',
    'previewaudio',
    'videocombine',
    'vhs_videocombine',
    'saveanimatedwebp',
    'savelatent',
    'previewlatent',
    'showtext',
    'displaytext',
    'imagecompare'
  ];

  if (outputTypes.some(t => type.includes(t))) return true;
  if (title.includes('保存') || title.includes('预览') || title.includes('输出')) return true;

  return false;
}

/**
 * Infer human-friendly category, display name, and relative topological weight
 */
export function categorizeComfyNode(node: ComfyNode): {
  category: ComfyStageCategory;
  name: string;
} {
  const type = (node.type || '').toLowerCase();
  const title = (node.title || '').toLowerCase();

  // 1. Output Nodes
  if (isComfyOutputNode(node)) {
    return { category: 'output', name: node.title || '结果保存与呈现' };
  }

  // 2. VAE Decode / Encode
  if (type.includes('vaedecode') || type.includes('vaeencode') || title.includes('vae解码') || title.includes('vae编码')) {
    return { category: 'decode', name: node.title || 'VAE 潜在特征空间编解码' };
  }

  // 3. Upscale Nodes
  if (
    type.includes('latentupscale') ||
    type.includes('imagescalemodel') ||
    type.includes('upscalemodel') ||
    title.includes('放大') ||
    title.includes('超分')
  ) {
    return { category: 'upscale', name: node.title || '高清特征重建与超分辨率放大' };
  }

  // 4. Sampler Nodes (Diffusion Core)
  if (
    type.includes('ksampler') ||
    type.includes('sampler') ||
    type.includes('faceswap') ||
    title.includes('采样') ||
    title.includes('去噪')
  ) {
    return { category: 'sampler_pass_1', name: node.title || '核心扩散采样与迭代去噪' };
  }

  // 5. Guidance / ControlNet / Condition Injection
  if (
    type.includes('controlnet') ||
    type.includes('pulid') ||
    type.includes('ipadapter') ||
    type.includes('instantid') ||
    type.includes('conditioning') ||
    title.includes('控制') ||
    title.includes('参考') ||
    title.includes('引导')
  ) {
    return { category: 'guidance', name: node.title || '条件特征注入与联合先验引导' };
  }

  // 6. Text Prompt Encoding
  if (
    type.includes('cliptextencode') ||
    type.includes('prompt') ||
    title.includes('正向') ||
    title.includes('负向') ||
    title.includes('提示词')
  ) {
    return { category: 'prompt', name: node.title || '文本提示词向量化与语义嵌入' };
  }

  // 7. Input Media & Empty Latents
  if (
    type.includes('emptylatent') ||
    type.includes('loadimage') ||
    type.includes('loadaudio') ||
    title.includes('载入图像') ||
    title.includes('初始潜在') ||
    title.includes('输入')
  ) {
    return { category: 'input', name: node.title || '初始媒体输入与空潜空间构建' };
  }

  // 8. Model / LoRA Loaders
  if (
    type.includes('checkpointloader') ||
    type.includes('unetloader') ||
    type.includes('loraloader') ||
    type.includes('vaeloader') ||
    type.includes('clipvision') ||
    type.includes('model') ||
    title.includes('模型')
  ) {
    return { category: 'loader', name: node.title || '主干神经网络与 LoRA 权重加载' };
  }

  return { category: 'transform', name: node.title || node.type };
}

/**
 * Generate human-friendly stage narrative based on nodes executing in the stage
 */
function generateStageNarrative(
  stageNodes: ComfyNode[],
  stageIndex: number,
  totalStages: number,
  passIndex?: number
): {
  title: string;
  description: string;
  durationMs: number;
  category: ComfyStageCategory;
  isSampler: boolean;
  samplerSteps?: number;
} {
  const categories = stageNodes.map(n => categorizeComfyNode(n).category);
  const titles = stageNodes.map(n => n.title || n.type);

  const hasSampler = categories.includes('sampler_pass_1') || categories.includes('sampler_pass_2');
  const hasOutput = categories.includes('output');
  const hasDecode = categories.includes('decode');
  const hasUpscale = categories.includes('upscale');
  const hasLoader = categories.includes('loader');
  const hasInput = categories.includes('input');
  const hasPrompt = categories.includes('prompt');
  const hasGuidance = categories.includes('guidance');

  // Extract sampler steps if available
  let samplerSteps = 20;
  if (hasSampler) {
    const samplerNode = stageNodes.find(n => {
      const c = categorizeComfyNode(n).category;
      return c === 'sampler_pass_1' || c === 'sampler_pass_2';
    });
    if (samplerNode && samplerNode.widgets_values) {
      const stepVal = samplerNode.widgets_values.find(v => typeof v === 'number' && v >= 4 && v <= 150);
      if (typeof stepVal === 'number') samplerSteps = stepVal;
    }
  }

  let title = `阶段 ${stageIndex + 1}/${totalStages}: 节点运算`;
  let description = `执行 ${titles.slice(0, 3).join('、')}${titles.length > 3 ? ` 等 ${titles.length} 个节点` : ''}...`;
  let durationMs = 1500;
  let primaryCategory: ComfyStageCategory = 'transform';

  if (hasOutput) {
    primaryCategory = 'output';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 最终结果生成与保存`;
    description = `执行 ${titles.join('、')}，完成像素输出与成果持久化。`;
    durationMs = 1500;
  } else if (hasDecode) {
    primaryCategory = 'decode';
    title = `阶段 ${stageIndex + 1}/${totalStages}: VAE 潜在空间解码`;
    description = `将高维 Latent 潜空间张量解码还原为高质量 RGB 像素图像。`;
    durationMs = 1700;
  } else if (hasUpscale) {
    primaryCategory = 'upscale';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 潜在特征放大与二阶段重采样`;
    description = `对首轮潜在特征进行空间插值放大与模型超分，准备精细化细化。`;
    durationMs = 1800;
  } else if (hasSampler) {
    if (passIndex && passIndex > 1) {
      primaryCategory = 'sampler_pass_2';
      title = `阶段 ${stageIndex + 1}/${totalStages}: 二阶段精细化重采样 (Refiner / Hi-Res)`;
      description = `KSampler 执行第二阶段去噪 (${samplerSteps} 步)，增强画面微观纹理与边缘清晰度。`;
      durationMs = 3000;
    } else {
      primaryCategory = 'sampler_pass_1';
      title = `阶段 ${stageIndex + 1}/${totalStages}: 核心扩散采样与迭代去噪`;
      description = `KSampler 正在执行 ${samplerSteps} 步迭代去噪计算，潜空间特征逐步收敛成型。`;
      durationMs = 3200;
    }
  } else if (hasGuidance) {
    primaryCategory = 'guidance';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 空间引导与条件特征融合`;
    description = `注入 ControlNet 骨骼/线稿、IPAdapter 肖像特征，构建联合交叉注意力先验。`;
    durationMs = 1800;
  } else if (hasPrompt) {
    primaryCategory = 'prompt';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 文本提示词向量化与语义嵌入`;
    description = `通过 CLIP 文本编码器，将正向与负向文本投射为多维语义潜空间向量。`;
    durationMs = 1500;
  } else if (hasLoader && hasInput) {
    primaryCategory = 'loader';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 模型权重装载与初始输入解析`;
    description = `装载主干网络模型 (UNet/DiT/VAE) 权重，并初始化空潜在画布或输入素材。`;
    durationMs = 2000;
  } else if (hasLoader) {
    primaryCategory = 'loader';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 模型主干与 LoRA 权重加载`;
    description = `从磁盘将基础大模型字典与微调 LoRA 权重加载映射至计算设备内存。`;
    durationMs = 2000;
  } else if (hasInput) {
    primaryCategory = 'input';
    title = `阶段 ${stageIndex + 1}/${totalStages}: 输入媒体与参考素材预处理`;
    description = `读取本地图像/素材资产，进行尺寸归一化与色彩空间通道转换。`;
    durationMs = 1600;
  }

  return {
    title,
    description,
    durationMs,
    category: primaryCategory,
    isSampler: hasSampler,
    samplerSteps
  };
}

/**
 * Builds a deterministic, ComfyUI-compliant execution plan:
 * 1. Discovers output nodes (demand roots)
 * 2. Prunes dead subgraphs that have no path to any output node
 * 3. Handles multi-pass samplers (Base vs Refiner / Hi-Res)
 * 4. Resolves level-based topological stages with accurate outgoing wire and data type tracing
 */
export function buildComfySimulationPlan(raw: ComfyWorkflowRaw): ComfySimulationPlan {
  const nodes = raw.nodes || [];
  const links = raw.links || [];

  if (nodes.length === 0) {
    return {
      totalActiveNodes: 0,
      totalPrunedNodes: 0,
      outputNodeIds: [],
      prunedNodeIds: new Set(),
      stages: [],
      nodeToStageMap: new Map()
    };
  }

  const nodeMap = new Map<string, ComfyNode>();
  nodes.forEach(n => nodeMap.set(String(n.id), n));

  // Build incoming links map: targetId -> Array<{ originId: string; linkId: number; dataType: string }>
  const incomingLinks = new Map<string, { originId: string; linkId: number; dataType: string }[]>();
  // Build outgoing links map: originId -> Array<{ targetId: string; linkId: number; dataType: string }>
  const outgoingLinks = new Map<string, { targetId: string; linkId: number; dataType: string }[]>();

  nodes.forEach(n => {
    const id = String(n.id);
    incomingLinks.set(id, []);
    outgoingLinks.set(id, []);
  });

  links.forEach(link => {
    const [lId, originId, , targetId, , dataType] = link;
    const origStr = String(originId);
    const targetStr = String(targetId);

    if (nodeMap.has(origStr) && nodeMap.has(targetStr)) {
      incomingLinks.get(targetStr)?.push({ originId: origStr, linkId: lId, dataType });
      outgoingLinks.get(origStr)?.push({ targetId: targetStr, linkId: lId, dataType });
    }
  });

  // Step 1: Detect Output Nodes (Execution Roots)
  let outputNodes = nodes.filter(n => isComfyOutputNode(n) && (n.mode === undefined || n.mode === 0));

  // Fallback: If no node matches explicit output criteria, find sink nodes (nodes with 0 outgoing links)
  if (outputNodes.length === 0) {
    outputNodes = nodes.filter(n => {
      const outList = outgoingLinks.get(String(n.id)) || [];
      return outList.length === 0 && (n.mode === undefined || n.mode === 0);
    });
  }

  // If still empty (e.g., pure cycle), use all nodes
  if (outputNodes.length === 0) {
    outputNodes = [...nodes];
  }

  const outputNodeIds = outputNodes.map(n => String(n.id));

  // Step 2: Backward Crawl to determine the Active Subgraph (Demand-Driven Graph Pruning)
  const reachableNodeIds = new Set<string>();
  const backwardQueue = [...outputNodeIds];

  outputNodeIds.forEach(id => reachableNodeIds.add(id));

  while (backwardQueue.length > 0) {
    const currId = backwardQueue.shift()!;
    const inList = incomingLinks.get(currId) || [];

    for (const edge of inList) {
      if (!reachableNodeIds.has(edge.originId)) {
        reachableNodeIds.add(edge.originId);
        backwardQueue.push(edge.originId);
      }
    }
  }

  // Identify Pruned Nodes (Dead nodes with no path to an OutputNode)
  const prunedNodeIds = new Set<string>();
  nodes.forEach(n => {
    const id = String(n.id);
    if (!reachableNodeIds.has(id)) {
      prunedNodeIds.add(id);
    }
  });

  // Step 3: Compute in-degrees within the ACTIVE subgraph
  const activeInDegree = new Map<string, number>();
  const activeOutEdges = new Map<string, { targetId: string; linkId: number; dataType: string }[]>();

  reachableNodeIds.forEach(id => {
    activeInDegree.set(id, 0);
    activeOutEdges.set(id, []);
  });

  reachableNodeIds.forEach(origId => {
    const outList = outgoingLinks.get(origId) || [];
    for (const edge of outList) {
      if (reachableNodeIds.has(edge.targetId)) {
        activeInDegree.set(edge.targetId, (activeInDegree.get(edge.targetId) || 0) + 1);
        activeOutEdges.get(origId)?.push(edge);
      }
    }
  });

  // Step 4: Level-based Topological Sort (Kahn's Level Algorithm)
  const nodeLevels = new Map<string, number>();
  let currentLevelQueue: string[] = [];

  reachableNodeIds.forEach(id => {
    if ((activeInDegree.get(id) || 0) === 0) {
      currentLevelQueue.push(id);
      nodeLevels.set(id, 0);
    }
  });

  // Fallback if cycles exist
  if (currentLevelQueue.length === 0 && reachableNodeIds.size > 0) {
    const firstActive = Array.from(reachableNodeIds)[0];
    currentLevelQueue.push(firstActive);
    nodeLevels.set(firstActive, 0);
  }

  const inDegreeTracker = new Map(activeInDegree);
  const rawLevels: string[][] = [];

  while (currentLevelQueue.length > 0) {
    rawLevels.push([...currentLevelQueue]);
    const nextLevelQueue: string[] = [];

    for (const currId of currentLevelQueue) {
      const edges = activeOutEdges.get(currId) || [];
      for (const edge of edges) {
        const nextDeg = (inDegreeTracker.get(edge.targetId) || 1) - 1;
        inDegreeTracker.set(edge.targetId, nextDeg);
        if (nextDeg === 0) {
          nextLevelQueue.push(edge.targetId);
          nodeLevels.set(edge.targetId, rawLevels.length);
        }
      }
    }

    currentLevelQueue = nextLevelQueue;
  }

  // Ensure any active node missed due to circular links is placed in the final stage
  reachableNodeIds.forEach(id => {
    if (!nodeLevels.has(id)) {
      if (rawLevels.length === 0) rawLevels.push([]);
      rawLevels[rawLevels.length - 1].push(id);
      nodeLevels.set(id, rawLevels.length - 1);
    }
  });

  // Detect multi-sampler passes (e.g. Base -> Refiner)
  let samplerPassCount = 0;
  const samplerPassMap = new Map<number, number>(); // stageIndex -> passNumber

  rawLevels.forEach((levelNodeIds, idx) => {
    const hasSampler = levelNodeIds.some(id => {
      const node = nodeMap.get(id);
      return node && categorizeComfyNode(node).category.startsWith('sampler');
    });
    if (hasSampler) {
      samplerPassCount++;
      samplerPassMap.set(idx, samplerPassCount);
    }
  });

  // Step 5: Construct simulation stages
  const nodeToStageMap = new Map<string, number>();
  const totalStages = rawLevels.length;

  const stages: ComfySimulationStage[] = rawLevels.map((levelNodeIds, idx) => {
    const stageNodes = levelNodeIds.map(id => nodeMap.get(id)!).filter(Boolean);

    levelNodeIds.forEach(id => {
      nodeToStageMap.set(id, idx);
    });

    const outgoingLinkIds: number[] = [];
    const dataTypes = new Set<string>();

    levelNodeIds.forEach(id => {
      const edges = activeOutEdges.get(id) || [];
      edges.forEach(e => {
        outgoingLinkIds.push(e.linkId);
        if (e.dataType) dataTypes.add(e.dataType);
      });
    });

    const passNum = samplerPassMap.get(idx);
    const narrative = generateStageNarrative(stageNodes, idx, totalStages, passNum);

    return {
      stageIndex: idx,
      totalStages,
      category: narrative.category,
      stageTitle: narrative.title,
      stageDescription: narrative.description,
      nodeIds: levelNodeIds,
      activeLinkIds: outgoingLinkIds,
      dataTypes: Array.from(dataTypes),
      durationMs: narrative.durationMs,
      isSampler: narrative.isSampler,
      samplerSteps: narrative.samplerSteps,
      samplerPassIndex: passNum
    };
  });

  return {
    totalActiveNodes: reachableNodeIds.size,
    totalPrunedNodes: prunedNodeIds.size,
    outputNodeIds,
    prunedNodeIds,
    stages,
    nodeToStageMap
  };
}
