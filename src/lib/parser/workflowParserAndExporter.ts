/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyWorkflowRaw,
  ComfyNode,
  ComfyLink,
  WorkflowRecord
} from '../../types/workflow';
import { computeFingerprint, getNodeDimensions } from './topologyDigest';
import { extractMetadata } from './metadataExtractor';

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
  const isUiFormat = Boolean(parsed && Array.isArray(parsed.nodes));

  if (isUiFormat) {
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
  } else if (typeof parsed === 'object' && parsed !== null) {
    const nodes: ComfyNode[] = [];
    const links: ComfyLink[] = [];
    let linkIdCounter = 1;

    const entries = Object.entries(parsed);
    entries.forEach(([idStr, nodeData]: [string, any], index) => {
      const classType = nodeData.class_type || 'Unknown';
      const inputsObj = nodeData.inputs || {};
      const nodeInputs: any[] = [];
      const widgetsValues: any[] = [];
      const widgetNames: string[] = [];

      Object.entries(inputsObj).forEach(([inputName, val]: [string, any]) => {
        if (Array.isArray(val) && val.length === 2) {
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
          widgetsValues.push(val);
          widgetNames.push(String(inputName));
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
        outputs: [{ name: 'OUTPUT', type: 'ANY', links: [], slot_index: 0 }],
        widgets_values: widgetsValues,
        api_widget_names: widgetNames,
        title: classType
      });
    });

    raw = { nodes, links, groups: [] };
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
    // API-format prompts must be persisted as the normalized UI graph. Keeping the
    // original API object here makes the imported record unreadable in the canvas
    // (raw.nodes is undefined) and poisons backups / portable bundles.
    rawJson: isUiFormat ? jsonStr : JSON.stringify(raw, null, 2)
  };

  return { raw, record, suggestedTags };
}

/**
 * Repairs legacy records that stored a ComfyUI API-format prompt as `rawJson`.
 * Returns the parsed UI graph plus a JSON string that is safe to persist/reopen.
 */
export function normalizeComfyWorkflowRawJson(jsonStr: string): {
  raw: ComfyWorkflowRaw;
  rawJson: string;
  repaired: boolean;
} {
  const parsed = JSON.parse(jsonStr);
  if (parsed && Array.isArray(parsed.nodes)) {
    // Return the stored UI graph untouched: re-running the UI-format normalizer would
    // drop extended fields such as definitions.subgraphs and api_widget_names.
    return {
      raw: parsed as ComfyWorkflowRaw,
      rawJson: jsonStr,
      repaired: false
    };
  }
  const { raw } = parseComfyUIWorkflow(jsonStr);
  return { raw, rawJson: JSON.stringify(raw, null, 2), repaired: true };
}

export interface ComfyApiPromptNode {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: { title?: string };
}

const API_EXPORT_SKIP_TYPES = new Set([
  'Note',
  'MarkdownNote',
  'Reroute',
  'Subgraph',
  'SubgraphInput',
  'SubgraphOutput'
]);

const KNOWN_WIDGET_NAMES_BY_TYPE: Record<string, string[]> = {
  CheckpointLoaderSimple: ['ckpt_name'],
  VAELoader: ['vae_name'],
  LoraLoader: ['lora_name', 'strength_model', 'strength_clip'],
  LoraLoaderModelOnly: ['lora_name', 'strength_model'],
  ControlNetLoader: ['control_net_name'],
  UpscaleModelLoader: ['model_name'],
  UNETLoader: ['unet_name', 'weight_dtype'],
  CLIPLoader: ['clip_name', 'type'],
  CLIPTextEncode: ['text'],
  EmptyLatentImage: ['width', 'height', 'batch_size'],
  EmptySD3LatentImage: ['width', 'height', 'batch_size'],
  KSampler: ['seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
  KSamplerAdvanced: [
    'add_noise',
    'noise_seed',
    'control_after_generate',
    'steps',
    'cfg',
    'sampler_name',
    'scheduler',
    'start_at_step',
    'end_at_step',
    'return_with_leftover_noise'
  ],
  SaveImage: ['filename_prefix'],
  LoadImage: ['image', 'upload']
};

/**
 * Converts a ComfyUI UI workflow graph (`nodes` + `links`) into ComfyUI API Prompt JSON format
 * suitable for `POST /prompt` automation pipelines. Automatically skips muted/bypassed/note nodes
 * and resolves Reroute pass-through links.
 */
export function convertComfyWorkflowToApiPrompt(
  raw: ComfyWorkflowRaw
): { prompt: Record<string, ComfyApiPromptNode>; exportedNodeCount: number; skippedNodeCount: number } {
  const nodes = Array.isArray(raw?.nodes) ? raw.nodes : [];
  const links = Array.isArray(raw?.links) ? raw.links : [];

  const nodeById = new Map(nodes.map(n => [String(n.id), n]));
  const linkById = new Map<number | string, ComfyLink>();
  for (const link of links) {
    if (Array.isArray(link) && link.length >= 5) {
      linkById.set(link[0], link);
    }
  }

  const resolveOrigin = (linkId: number | string, depth = 0): [string, number] | null => {
    if (depth > 16) return null;
    const link = linkById.get(linkId);
    if (!link) return null;
    const srcId = String(link[1]);
    const srcSlot = Number(link[2]) || 0;
    const srcNode = nodeById.get(srcId);
    if (!srcNode) return [srcId, srcSlot];
    if (srcNode.type === 'Reroute') {
      const upstreamLink = srcNode.inputs?.[0]?.link;
      if (upstreamLink !== null && upstreamLink !== undefined) {
        return resolveOrigin(upstreamLink, depth + 1);
      }
      return null;
    }
    return [srcId, srcSlot];
  };

  const prompt: Record<string, ComfyApiPromptNode> = {};
  let exportedNodeCount = 0;
  let skippedNodeCount = 0;

  for (const node of nodes) {
    const mode = Number(node.mode ?? 0);
    if (API_EXPORT_SKIP_TYPES.has(node.type) || mode === 2 || mode === 4) {
      skippedNodeCount += 1;
      continue;
    }

    const inputs: Record<string, unknown> = {};
    const linkedInputNames = new Set<string>();
    const unlinkedWidgetInputNames: string[] = [];

    for (const inp of node.inputs || []) {
      if (!inp?.name) continue;
      if (inp.link !== null && inp.link !== undefined) {
        const origin = resolveOrigin(inp.link);
        if (origin) {
          inputs[inp.name] = origin;
          linkedInputNames.add(inp.name);
        }
      } else if (
        Boolean((inp as { widget?: unknown }).widget) ||
        (Array.isArray(node.widgets_values) && node.widgets_values.length > 0)
      ) {
        unlinkedWidgetInputNames.push(inp.name);
      }
    }

    const knownNames = KNOWN_WIDGET_NAMES_BY_TYPE[node.type] || [];
    const apiWidgetNames = Array.isArray(node.api_widget_names) ? node.api_widget_names : [];
    const widgetVals = Array.isArray(node.widgets_values) ? node.widgets_values : [];
    let unlinkedCursor = 0;

    for (let idx = 0; idx < widgetVals.length; idx++) {
      const val = widgetVals[idx];
      if (val === undefined) continue;
      const apiWidgetName = apiWidgetNames[idx];
      const knownName = knownNames[idx];
      if (!apiWidgetName && (knownName === 'control_after_generate' || knownName === 'upload')) {
        continue;
      }

      let fieldName = apiWidgetName || knownName;
      if (!fieldName) {
        while (
          unlinkedCursor < unlinkedWidgetInputNames.length &&
          linkedInputNames.has(unlinkedWidgetInputNames[unlinkedCursor])
        ) {
          unlinkedCursor += 1;
        }
        fieldName = unlinkedWidgetInputNames[unlinkedCursor++] || `widget_${idx}`;
      }

      if (!linkedInputNames.has(fieldName)) {
        inputs[fieldName] = val;
      }
    }

    prompt[String(node.id)] = {
      class_type: node.type,
      inputs,
      ...(node.title && node.title !== node.type ? { _meta: { title: node.title } } : {})
    };
    exportedNodeCount += 1;
  }

  return { prompt, exportedNodeCount, skippedNodeCount };
}
