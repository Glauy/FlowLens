/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyLink, ComfyNode, ComfyWorkflowRaw } from '../../types/workflow';
import {
  parseSynthesisSpecFromIntent,
  synthesizeComfyWorkflow
} from './comfyGraphSynthesizer';

export interface GraphMutationPlan {
  patchedRaw: ComfyWorkflowRaw;
  summaryTitle: string;
  operationsSummary: string[];
  highlightedNodeIds: string[];
}

function getNumericMaxNodeId(nodes: ComfyNode[]): number {
  let maxId = 0;
  for (const n of nodes) {
    const num = Number(n.id);
    if (Number.isFinite(num) && num > maxId) maxId = num;
  }
  return maxId;
}

function getNumericMaxLinkId(links: ComfyLink[]): number {
  let maxId = 0;
  for (const l of links) {
    const num = Number(l[0]);
    if (Number.isFinite(num) && num > maxId) maxId = num;
  }
  return maxId;
}

function getNodePos(
  node: ComfyNode,
  savedPositions?: Record<string, { x: number; y: number }>
): { x: number; y: number } {
  const saved = savedPositions?.[String(node.id)];
  if (saved) return saved;
  if (Array.isArray(node.pos)) return { x: node.pos[0] || 0, y: node.pos[1] || 0 };
  return { x: 0, y: 0 };
}

/**
 * Surgically patches an existing ComfyWorkflowRaw based on natural-language engineering intent.
 * When starting from a blank workflow (0 nodes), synthesizes the full requested node chain onto the canvas.
 */
export function planWorkflowMutationFromIntent(
  raw: ComfyWorkflowRaw,
  modelInfo: string,
  userIntent: string,
  savedPositions?: Record<string, { x: number; y: number }>
): GraphMutationPlan {
  const patched: ComfyWorkflowRaw = JSON.parse(JSON.stringify(raw));
  patched.nodes = patched.nodes || [];
  patched.links = patched.links || [];

  // ------------------------------------------------------------------
  // 0. Blank Canvas Assembly: Synthesize full pipeline onto empty graph
  // ------------------------------------------------------------------
  if (patched.nodes.length === 0) {
    const spec = parseSynthesisSpecFromIntent(
      userIntent || '搭建 Flux.1 Dev 文生图标准工作流'
    );
    const synthesized = synthesizeComfyWorkflow(spec);
    const chainSummary = synthesized.raw.nodes
      .map(n => `#${n.id} ${n.title || n.type}`)
      .join(' → ');

    return {
      patchedRaw: synthesized.raw,
      summaryTitle: `在空白画布构建「${spec.workflowName}」`,
      operationsSummary: [
        `识别任务意图并装配 ${spec.modelFamily} 核心链路（共 ${synthesized.raw.nodes.length} 节点 / ${synthesized.raw.links.length} 连线）`,
        `节点拓扑：${chainSummary}`
      ],
      highlightedNodeIds: synthesized.raw.nodes.map(n => String(n.id))
    };
  }

  let nextNodeId = Math.max(patched.last_node_id || 0, getNumericMaxNodeId(patched.nodes)) + 1;
  let nextLinkId = Math.max(patched.last_link_id || 0, getNumericMaxLinkId(patched.links)) + 1;

  const operations: string[] = [];
  const highlightedIds = new Set<string>();
  const lower = userIntent.toLowerCase();

  const wantsUpscale = /(超分|放大|高清修复|upscale|2x|4x)/.test(lower);
  const wantsAccel = /(加速|lightning|turbo|8步|4步|distill|快)/.test(lower);
  const wantsTiled = /(分块|tiled|防爆显存|省显存|显存优化)/.test(lower);

  const explicitStepsMatch = lower.match(/(?:步数|steps?)\s*(?:改成|设为|调为|调到|=|:|\s)\s*(\d{1,3})/);
  const explicitCfgMatch = lower.match(/(?:cfg)\s*(?:改成|设为|调为|调到|=|:|\s)\s*(\d+(?:\.\d+)?)/);

  // If user didn't specify a keyword cleanly, default to appending 2x upscale or accel
  const autoFallbackUpscale =
    !wantsUpscale && !wantsAccel && !wantsTiled && !explicitStepsMatch && !explicitCfgMatch;

  // ------------------------------------------------------------------
  // 1. Append 2x Upscale Sub-Branch Downstream of VAEDecode
  // ------------------------------------------------------------------
  if (wantsUpscale || autoFallbackUpscale) {
    const decodeNode = patched.nodes.find(n =>
      /vaedecode/.test((n.type || '').toLowerCase())
    );
    const hasUpscaleAlready = patched.nodes.some(n =>
      /upscale/i.test(n.type || '')
    );

    if (decodeNode && !hasUpscaleAlready) {
      const basePos = getNodePos(decodeNode, savedPositions);
      const decodeOutLinks = patched.links.filter(
        l => String(l[1]) === String(decodeNode.id) && l[2] === 0
      );

      const loaderId = nextNodeId++;
      const upscaleId = nextNodeId++;
      const scaleById = nextNodeId++;

      const linkModelToUpscale = nextLinkId++;
      const linkDecodeToUpscale = nextLinkId++;
      const linkUpscaleToScaleBy = nextLinkId++;

      const loaderNode: ComfyNode = {
        id: loaderId,
        type: 'UpscaleModelLoader',
        title: '加载 4x 超分模型',
        pos: [basePos.x + 250, basePos.y - 160],
        size: [260, 72],
        inputs: [],
        outputs: [
          {
            name: 'UPSCALE_MODEL',
            type: 'UPSCALE_MODEL',
            links: [linkModelToUpscale],
            slot_index: 0
          }
        ],
        widgets_values: ['4x-UltraSharp.pth']
      };

      const upscaleNode: ComfyNode = {
        id: upscaleId,
        type: 'ImageUpscaleWithModel',
        title: '模型超分放大',
        pos: [basePos.x + 280, basePos.y + 10],
        size: [240, 82],
        inputs: [
          { name: 'upscale_model', type: 'UPSCALE_MODEL', link: linkModelToUpscale },
          { name: 'image', type: 'IMAGE', link: linkDecodeToUpscale }
        ],
        outputs: [
          { name: 'IMAGE', type: 'IMAGE', links: [linkUpscaleToScaleBy], slot_index: 0 }
        ],
        widgets_values: []
      };

      const rewiredTargetLinkIds: number[] = [];
      const scaleByNode: ComfyNode = {
        id: scaleById,
        type: 'ImageScaleBy',
        title: '缩放至 2x 输出',
        pos: [basePos.x + 560, basePos.y + 10],
        size: [230, 96],
        inputs: [{ name: 'image', type: 'IMAGE', link: linkUpscaleToScaleBy }],
        outputs: [{ name: 'IMAGE', type: 'IMAGE', links: rewiredTargetLinkIds, slot_index: 0 }],
        widgets_values: ['lanczos', 0.5]
      };

      // Add new internal links
      patched.links.push([linkModelToUpscale, loaderId, 0, upscaleId, 0, 'UPSCALE_MODEL']);
      patched.links.push([linkDecodeToUpscale, decodeNode.id, 0, upscaleId, 1, 'IMAGE']);
      patched.links.push([linkUpscaleToScaleBy, upscaleId, 0, scaleById, 0, 'IMAGE']);

      // Rewire VAEDecode's old IMAGE output links so downstream Save/Preview consumes the upscaled image
      if (decodeOutLinks.length > 0) {
        for (const oldLink of decodeOutLinks) {
          oldLink[1] = scaleById;
          oldLink[2] = 0;
          rewiredTargetLinkIds.push(oldLink[0]);
        }
        if (decodeNode.outputs?.[0]) {
          decodeNode.outputs[0].links = [linkDecodeToUpscale];
        }
      } else {
        // No SaveImage downstream: create one!
        const saveId = nextNodeId++;
        const saveLinkId = nextLinkId++;
        const saveNode: ComfyNode = {
          id: saveId,
          type: 'SaveImage',
          title: '保存超分结果',
          pos: [basePos.x + 830, basePos.y + 10],
          size: [260, 120],
          inputs: [{ name: 'images', type: 'IMAGE', link: saveLinkId }],
          outputs: [],
          widgets_values: ['FlowLens_2x_Upscaled']
        };
        rewiredTargetLinkIds.push(saveLinkId);
        patched.links.push([saveLinkId, scaleById, 0, saveId, 0, 'IMAGE']);
        patched.nodes.push(saveNode);
        highlightedIds.add(String(saveId));
      }

      patched.nodes.push(loaderNode, upscaleNode, scaleByNode);
      highlightedIds.add(String(decodeNode.id));
      highlightedIds.add(String(loaderId));
      highlightedIds.add(String(upscaleId));
      highlightedIds.add(String(scaleById));

      operations.push(
        `在 #${decodeNode.id} ${decodeNode.title || decodeNode.type} 后方无缝插入超分分支（#${loaderId} → #${upscaleId} → #${scaleById}，净放大 2x）`
      );
    } else if (hasUpscaleAlready) {
      operations.push('检测到工作流已包含超分节点，跳过重复插入');
    }
  }

  // ------------------------------------------------------------------
  // 2. Attach Distilled Lightning/Turbo LoRA + Calibrate Sampler
  // ------------------------------------------------------------------
  if (wantsAccel) {
    const hasDistilledLora = patched.nodes.some(
      n =>
        (n.type || '').toLowerCase().includes('lora') &&
        JSON.stringify(n.widgets_values || []).toLowerCase().match(/lightning|turbo|lcm|4step|8step/)
    );

    const modelSourceNode = patched.nodes.find(n =>
      /unetloader|checkpointloadersimple/i.test(n.type || '')
    );

    if (modelSourceNode && !hasDistilledLora) {
      // Find outgoing MODEL links from loader
      const modelOutLinks = patched.links.filter(
        l => String(l[1]) === String(modelSourceNode.id) && String(l[5]).toUpperCase() === 'MODEL'
      );

      if (modelOutLinks.length > 0) {
        const srcPos = getNodePos(modelSourceNode, savedPositions);
        const loraId = nextNodeId++;
        const linkSrcToLora = nextLinkId++;
        const loraWeightName = /flux/i.test(modelInfo)
          ? 'Flux-Turbo-Alpha-8steps.safetensors'
          : /qwen/i.test(modelInfo)
            ? 'Qwen-Image-Lightning-8steps.safetensors'
            : 'SDXL-Lightning-8step-lora.safetensors';

        const loraOutLinkIds: number[] = [];
        const loraNode: ComfyNode = {
          id: loraId,
          type: 'LoraLoaderModelOnly',
          title: '挂载 8步蒸馏加速 LoRA',
          pos: [srcPos.x + 260, srcPos.y - 40],
          size: [260, 86],
          inputs: [{ name: 'model', type: 'MODEL', link: linkSrcToLora }],
          outputs: [{ name: 'MODEL', type: 'MODEL', links: loraOutLinkIds, slot_index: 0 }],
          widgets_values: [loraWeightName, 1.0]
        };

        for (const oldLink of modelOutLinks) {
          oldLink[1] = loraId;
          oldLink[2] = 0;
          loraOutLinkIds.push(oldLink[0]);
        }
        if (modelSourceNode.outputs?.[0]) {
          modelSourceNode.outputs[0].links = [linkSrcToLora];
        }
        patched.links.push([linkSrcToLora, modelSourceNode.id, 0, loraId, 0, 'MODEL']);
        patched.nodes.push(loraNode);
        highlightedIds.add(String(loraId));
        operations.push(`串联蒸馏加速 LoRA 节点 #${loraId}（${loraWeightName}，权重 1.0）`);
      }
    }

    // Calibrate KSampler steps & cfg
    for (const node of patched.nodes) {
      if ((node.type || '').toLowerCase() === 'ksampler' && Array.isArray(node.widgets_values)) {
        const prevSteps = node.widgets_values[2];
        const prevCfg = node.widgets_values[3];
        if (typeof prevSteps === 'number' && prevSteps > 10) {
          node.widgets_values[2] = 8;
          operations.push(`校准采样器 #${node.id} steps: ${prevSteps} → 8`);
          highlightedIds.add(String(node.id));
        }
        if (typeof prevCfg === 'number' && prevCfg > 2.0 && /flux|qwen|aura/i.test(modelInfo)) {
          node.widgets_values[3] = 1;
          operations.push(`校准采样器 #${node.id} cfg: ${prevCfg} → 1`);
          highlightedIds.add(String(node.id));
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // 3. Switch VAEDecode -> VAEDecodeTiled (VRAM Protection)
  // ------------------------------------------------------------------
  if (wantsTiled) {
    for (const node of patched.nodes) {
      if ((node.type || '').toLowerCase() === 'vaedecode') {
        node.type = 'VAEDecodeTiled';
        node.title = node.title ? `${node.title} (分块省显存)` : 'VAEDecodeTiled (分块解码)';
        node.widgets_values = [512, 64];
        highlightedIds.add(String(node.id));
        operations.push(`升级解码节点 #${node.id} 为 VAEDecodeTiled（tile_size=512, overlap=64）`);
      }
    }
  }

  // ------------------------------------------------------------------
  // 4. Explicit Sampler Steps / CFG Tuning from Prompt
  // ------------------------------------------------------------------
  if (explicitStepsMatch || explicitCfgMatch) {
    const newSteps = explicitStepsMatch ? Number(explicitStepsMatch[1]) : undefined;
    const newCfg = explicitCfgMatch ? Number(explicitCfgMatch[1]) : undefined;

    for (const node of patched.nodes) {
      if ((node.type || '').toLowerCase() === 'ksampler' && Array.isArray(node.widgets_values)) {
        if (newSteps !== undefined && Number.isFinite(newSteps)) {
          const old = node.widgets_values[2];
          node.widgets_values[2] = newSteps;
          operations.push(`调整 #${node.id} 采样步数 steps: ${old} → ${newSteps}`);
          highlightedIds.add(String(node.id));
        }
        if (newCfg !== undefined && Number.isFinite(newCfg)) {
          const old = node.widgets_values[3];
          node.widgets_values[3] = newCfg;
          operations.push(`调整 #${node.id} 引导强度 cfg: ${old} → ${newCfg}`);
          highlightedIds.add(String(node.id));
        }
      }
    }
  }

  patched.last_node_id = nextNodeId - 1;
  patched.last_link_id = nextLinkId - 1;

  const summaryTitle = wantsUpscale
    ? '追加 2x 高清超分分支'
    : wantsAccel
      ? '加速改造：挂载蒸馏 LoRA 并校准步数'
      : wantsTiled
        ? '切换分块 VAE 解码保护显存'
        : operations.length > 0
          ? '调整工作流局部节点与参数'
          : '生成工作流画布优化补丁';

  return {
    patchedRaw: patched,
    summaryTitle,
    operationsSummary:
      operations.length > 0 ? operations : ['未检测到需修改的节点（当前工作流已满足条件）'],
    highlightedNodeIds: Array.from(highlightedIds)
  };
}
