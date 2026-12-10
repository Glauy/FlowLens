/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../src/types/workflow.ts';
import type {
  ComfyObjectInfoCatalogNode,
  ComfyObjectInfoSummaryPayload,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload
} from '../../../src/lib/backend/comfyProtocol.ts';
import { isCustomComfyUrlAllowed } from '../../config/accessAuth.ts';
import type { ComfyHttpActionResult } from './gatewayInterface.ts';
import { fetchPinnedJson, isPlainObject, PROBE_TIMEOUT_MS } from './httpHelpers.ts';
import { validateComfyUiBaseUrl } from './urlValidation.ts';

const OBJECT_INFO_CACHE_TTL_MS = 60_000;
const MODEL_FILE_EXT_RE = /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx|sft)$/i;

const VIRTUAL_UI_NODE_TYPES = new Set([
  'Note',
  'MarkdownNote',
  'Reroute',
  'PrimitiveNode',
  'Subgraph',
  'SubgraphInput',
  'SubgraphOutput',
  'GetNode',
  'SetNode',
  'Anything Everywhere',
  'Anything Everywhere3',
  'Anything Everywhere?'
]);

const MODEL_LOADER_KEYS: Array<{
  category: 'checkpoint' | 'lora' | 'vae' | 'controlnet' | 'upscaler' | 'unet' | 'clip';
  nodeTypes: string[];
  inputField: string;
}> = [
  {
    category: 'checkpoint',
    nodeTypes: ['CheckpointLoaderSimple', 'CheckpointLoader'],
    inputField: 'ckpt_name'
  },
  {
    category: 'lora',
    nodeTypes: ['LoraLoader', 'LoraLoaderModelOnly'],
    inputField: 'lora_name'
  },
  {
    category: 'vae',
    nodeTypes: ['VAELoader'],
    inputField: 'vae_name'
  },
  {
    category: 'controlnet',
    nodeTypes: ['ControlNetLoader'],
    inputField: 'control_net_name'
  },
  {
    category: 'upscaler',
    nodeTypes: ['UpscaleModelLoader'],
    inputField: 'model_name'
  },
  {
    category: 'unet',
    nodeTypes: ['UNETLoader'],
    inputField: 'unet_name'
  },
  {
    category: 'clip',
    nodeTypes: ['CLIPLoader', 'DualCLIPLoader'],
    inputField: 'clip_name'
  }
];

export interface CachedComfyEnvSnapshot {
  origin: string;
  fetchedAt: number;
  installedNodeTypes: Set<string>;
  installedModelsByName: Set<string>;
  installedModelCounts: Record<string, number>;
  catalogNodes: ComfyObjectInfoCatalogNode[];
  catalogCategories: string[];
  deviceSummary?: string;
  comfyVersion?: string;
}

const envCache = new Map<string, CachedComfyEnvSnapshot>();

export function normalizeModelBasename(name: string): string {
  return name.replace(/\\/g, '/').split('/').pop()?.trim().toLowerCase() || '';
}

function extractInstalledModelsAndCatalog(objectInfo: Record<string, unknown>): {
  allNames: Set<string>;
  counts: Record<string, number>;
  catalogNodes: ComfyObjectInfoCatalogNode[];
  catalogCategories: string[];
} {
  const allNames = new Set<string>();
  const counts: Record<string, number> = {};

  for (const spec of MODEL_LOADER_KEYS) {
    const catSet = new Set<string>();
    for (const nodeType of spec.nodeTypes) {
      const def = objectInfo[nodeType] as
        | { input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } }
        | undefined;
      const fieldSpec =
        def?.input?.required?.[spec.inputField] ?? def?.input?.optional?.[spec.inputField];
      if (Array.isArray(fieldSpec) && Array.isArray(fieldSpec[0])) {
        for (const item of fieldSpec[0]) {
          if (typeof item === 'string' && item.trim()) {
            catSet.add(item.trim());
            allNames.add(item.trim().toLowerCase());
            const base = normalizeModelBasename(item);
            if (base) allNames.add(base);
          }
        }
      }
    }
    counts[spec.category] = catSet.size;
  }

  const categorySet = new Set<string>();
  const catalogNodes: ComfyObjectInfoCatalogNode[] = [];
  const entries = Object.entries(objectInfo).slice(0, 4000);

  for (const [nodeName, rawDef] of entries) {
    if (!isPlainObject(rawDef)) continue;
    const category = typeof rawDef.category === 'string' ? rawDef.category.trim() : undefined;
    if (category) categorySet.add(category);

    const displayName =
      typeof rawDef.display_name === 'string' && rawDef.display_name.trim()
        ? rawDef.display_name.trim()
        : undefined;
    const description =
      typeof rawDef.description === 'string' && rawDef.description.trim()
        ? rawDef.description.trim().slice(0, 180)
        : undefined;

    catalogNodes.push({
      name: nodeName,
      ...(displayName ? { displayName } : {}),
      ...(category ? { category } : {}),
      ...(description ? { description } : {})
    });
  }

  return {
    allNames,
    counts,
    catalogNodes,
    catalogCategories: Array.from(categorySet).sort()
  };
}

export async function loadComfyEnvSnapshot(
  origin: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<CachedComfyEnvSnapshot> {
  const cached = envCache.get(origin);
  if (
    cached &&
    !options?.forceRefresh &&
    Date.now() - cached.fetchedAt < OBJECT_INFO_CACHE_TTL_MS
  ) {
    return cached;
  }

  const [objectInfo, systemStats] = await Promise.all([
    fetchPinnedJson<Record<string, unknown>>(origin, '/object_info', options?.signal),
    fetchPinnedJson<{
      system?: { comfyui_version?: string; os?: string };
      devices?: Array<{ name?: string; type?: string; vram_total?: number }>;
    }>(origin, '/system_stats', options?.signal).catch(() => null)
  ]);

  if (!isPlainObject(objectInfo)) {
    throw new Error('目标服务返回的 /object_info 格式不符合 ComfyUI 规范。');
  }

  const installedNodeTypes = new Set<string>(Object.keys(objectInfo));
  const { allNames, counts, catalogNodes, catalogCategories } =
    extractInstalledModelsAndCatalog(objectInfo);

  const primaryDevice = systemStats?.devices?.[0];
  const vramGb =
    primaryDevice?.vram_total && primaryDevice.vram_total > 0
      ? `${(primaryDevice.vram_total / 1024 ** 3).toFixed(1)}GB VRAM`
      : '';
  const deviceSummary = primaryDevice?.name
    ? `${primaryDevice.name}${vramGb ? ` (${vramGb})` : ''}`
    : undefined;

  const snapshot: CachedComfyEnvSnapshot = {
    origin,
    fetchedAt: Date.now(),
    installedNodeTypes,
    installedModelsByName: allNames,
    installedModelCounts: counts,
    catalogNodes,
    catalogCategories,
    deviceSummary,
    comfyVersion: systemStats?.system?.comfyui_version
  };
  envCache.set(origin, snapshot);
  return snapshot;
}

export async function probeComfyStatus(
  overrideUrl?: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<ComfyUiStatusPayload> {
  const allowCustomComfyUrl = isCustomComfyUrlAllowed();
  const validated = validateComfyUiBaseUrl(overrideUrl);
  if (!validated.ok || !validated.origin) {
    return {
      connected: false,
      allowCustomComfyUrl,
      installedNodeCount: 0,
      installedModelCounts: {},
      error: validated.reason
    };
  }

  try {
    const snap = await loadComfyEnvSnapshot(validated.origin, options);
    return {
      connected: true,
      baseUrl: snap.origin,
      allowCustomComfyUrl,
      installedNodeCount: snap.installedNodeTypes.size,
      installedModelCounts: snap.installedModelCounts,
      deviceSummary: snap.deviceSummary,
      comfyVersion: snap.comfyVersion
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      connected: false,
      baseUrl: validated.origin,
      allowCustomComfyUrl,
      installedNodeCount: 0,
      installedModelCounts: {},
      error: isAbort
        ? `连接本机 ComfyUI 超时（>${PROBE_TIMEOUT_MS / 1000}s），请确认 ComfyUI 已启动。`
        : err instanceof Error
        ? err.message
        : '无法连接 ComfyUI 服务'
    };
  }
}

export async function fetchObjectInfoSummary(
  overrideUrl?: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<ComfyHttpActionResult<ComfyObjectInfoSummaryPayload>> {
  const validated = validateComfyUiBaseUrl(overrideUrl);
  if (!validated.ok || !validated.origin) {
    return {
      statusCode: 400,
      payload: {
        connected: false,
        totalNodeCount: 0,
        categories: [],
        nodes: [],
        error: validated.reason
      }
    };
  }

  try {
    const snap = await loadComfyEnvSnapshot(validated.origin, options);
    return {
      statusCode: 200,
      payload: {
        connected: true,
        baseUrl: snap.origin,
        totalNodeCount: snap.installedNodeTypes.size,
        categories: snap.catalogCategories,
        nodes: snap.catalogNodes
      }
    };
  } catch (err: unknown) {
    return {
      statusCode: 502,
      payload: {
        connected: false,
        baseUrl: validated.origin,
        totalNodeCount: 0,
        categories: [],
        nodes: [],
        error: err instanceof Error ? err.message : '读取 ComfyUI 节点目录失败'
      }
    };
  }
}

export async function verifyWorkflowSnapshot(
  rawWorkflow: ComfyWorkflowRaw,
  overrideUrl?: string,
  signal?: AbortSignal
): Promise<ComfyUiVerificationPayload> {
  const validated = validateComfyUiBaseUrl(overrideUrl);
  if (!validated.ok || !validated.origin) {
    return {
      connected: false,
      totalUniqueNodeTypes: 0,
      installedNodes: [],
      missingNodes: [],
      installedModels: [],
      missingModels: [],
      summary: validated.reason || '未配置本机 ComfyUI 地址',
      error: validated.reason
    };
  }

  try {
    const snap = await loadComfyEnvSnapshot(validated.origin, { signal });
    const nodes = Array.isArray(rawWorkflow?.nodes) ? rawWorkflow.nodes : [];

    const typeToNodeIds = new Map<string, string[]>();
    const modelRefs: Array<{ modelName: string; nodeId: string; nodeType: string }> = [];
    const seenModels = new Set<string>();

    for (const node of nodes) {
      if (!node || typeof node.type !== 'string') continue;
      const nodeType = node.type.trim();
      if (!nodeType || VIRTUAL_UI_NODE_TYPES.has(nodeType)) continue;
      const nodeId = String(node.id);
      if (!typeToNodeIds.has(nodeType)) typeToNodeIds.set(nodeType, []);
      typeToNodeIds.get(nodeType)!.push(nodeId);

      if (Array.isArray(node.widgets_values)) {
        for (const v of node.widgets_values) {
          if (typeof v === 'string' && MODEL_FILE_EXT_RE.test(v.trim())) {
            const cleanModel = v.trim();
            const key = cleanModel.toLowerCase();
            if (!seenModels.has(key)) {
              seenModels.add(key);
              modelRefs.push({ modelName: cleanModel, nodeId, nodeType });
            }
          }
        }
      }
    }

    const installedNodes: string[] = [];
    const missingNodes: Array<{ nodeType: string; nodeIds: string[] }> = [];
    for (const [nodeType, nodeIds] of typeToNodeIds.entries()) {
      if (snap.installedNodeTypes.has(nodeType)) {
        installedNodes.push(nodeType);
      } else {
        missingNodes.push({ nodeType, nodeIds });
      }
    }

    const installedModels: string[] = [];
    const missingModels: Array<{ modelName: string; nodeId: string; nodeType: string }> = [];
    for (const ref of modelRefs) {
      const lower = ref.modelName.toLowerCase();
      const base = normalizeModelBasename(ref.modelName);
      if (snap.installedModelsByName.has(lower) || (base && snap.installedModelsByName.has(base))) {
        installedModels.push(ref.modelName);
      } else {
        missingModels.push(ref);
      }
    }

    const summary =
      missingNodes.length === 0 && missingModels.length === 0
        ? `本机 ComfyUI 核验全部通过：${installedNodes.length} 类节点与 ${installedModels.length} 个模型均已就绪。`
        : `核验发现 ${missingNodes.length} 类缺失节点、${missingModels.length} 个本机未检出权重文件（已就绪 ${installedNodes.length} 类节点 / ${installedModels.length} 个模型）。`;

    return {
      connected: true,
      baseUrl: snap.origin,
      deviceSummary: snap.deviceSummary,
      comfyVersion: snap.comfyVersion,
      totalUniqueNodeTypes: typeToNodeIds.size,
      installedNodes,
      missingNodes,
      installedModels,
      missingModels,
      summary
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '本机 ComfyUI 核验失败';
    return {
      connected: false,
      baseUrl: validated.origin,
      totalUniqueNodeTypes: 0,
      installedNodes: [],
      missingNodes: [],
      installedModels: [],
      missingModels: [],
      summary: msg,
      error: msg
    };
  }
}
