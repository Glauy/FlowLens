/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * FlowLens read-only MCP tools.
 *
 * The MCP process must never open the SQLite database or touch workspace files
 * directly. Every tool goes through the FlowLens HTTP read API so SQLite stays
 * the single source of truth and all writes remain inside FlowLens proposals.
 */

import { z } from 'zod';
import { buildComfyBomReport } from '../../src/lib/comfyBom.ts';
import { normalizeComfyWorkflowRawJson } from '../../src/lib/parser/workflowParserAndExporter.ts';
import type {
  AssetRecord,
  ComfyLink,
  ComfyNode,
  ComfyWorkflowRaw,
  WorkflowAssetRecord,
  WorkflowRecord,
  WorkflowSummaryRecord
} from '../../src/types/workflow.ts';

const MAX_NOTE_CHARS = 20_000;
const MAX_NODES = 400;
const MAX_LINKS = 800;
const MAX_ASSETS = 100;

export class FlowLensToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlowLensToolError';
  }
}

export interface FlowLensToolOptions {
  baseUrl: string;
  accessToken?: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}

export function resolveFlowLensToolOptions(
  overrides: Partial<FlowLensToolOptions> = {}
): FlowLensToolOptions {
  const rawTimeout = Number(
    overrides.timeoutMs ?? process.env.FLOWLENS_MCP_TIMEOUT_MS ?? 10_000
  );
  return {
    baseUrl: (
      overrides.baseUrl ||
      process.env.FLOWLENS_BASE_URL ||
      `http://127.0.0.1:${process.env.PORT || 3000}`
    ).replace(/\/+$/, ''),
    accessToken:
      overrides.accessToken?.trim() || (process.env.FLOWLENS_ACCESS_TOKEN || '').trim() || undefined,
    timeoutMs:
      Number.isFinite(rawTimeout) && rawTimeout > 500
        ? Math.min(rawTimeout, 120_000)
        : 10_000,
    fetchImpl: overrides.fetchImpl || fetch
  };
}

async function requestJson<T>(pathName: string, options: FlowLensToolOptions): Promise<T> {
  const resolvedFetch = options.fetchImpl || fetch;
  if (typeof resolvedFetch !== 'function') {
    throw new FlowLensToolError('当前运行环境不提供 fetch，无法访问 FlowLens Read API');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.accessToken) {
      headers.Authorization = `Bearer ${options.accessToken}`;
      headers['X-FlowLens-Token'] = options.accessToken;
    }
    const res = await resolvedFetch(`${options.baseUrl}${pathName}`, {
      method: 'GET',
      headers,
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new FlowLensToolError(
        `FlowLens API ${res.status} ${pathName}` + (text ? `: ${text.slice(0, 300)}` : '')
      );
    }
    return (await res.json()) as T;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new FlowLensToolError(
        `FlowLens API 请求超时（${options.timeoutMs}ms）：${pathName}`
      );
    }
    if (error instanceof FlowLensToolError) throw error;
    throw new FlowLensToolError(
      `FlowLens API 请求失败：${error instanceof Error ? error.message : '未知网络错误'}`
    );
  } finally {
    clearTimeout(timer);
  }
}

function encodeId(id: string): string {
  return encodeURIComponent(id);
}

function truncateText(value: unknown, max = 240): string {
  const text = typeof value === 'string' ? value : '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function summarizeSearchWorkflow(record: WorkflowSummaryRecord) {
  return {
    id: record.id,
    name: record.name,
    description: truncateText(record.description),
    modelInfo: record.modelInfo,
    nodeCount: record.nodeCount,
    linkCount: record.linkCount,
    isFavorite: record.isFavorite,
    updatedAt: record.updatedAt,
    customNodeTypes: record.extractedMeta?.customNodeTypes?.slice(0, 12) || []
  };
}

function parseUiWorkflow(rawJson: string): ComfyWorkflowRaw {
  try {
    return normalizeComfyWorkflowRawJson(rawJson).raw;
  } catch (error) {
    throw new FlowLensToolError(
      `工作流 JSON 解析失败：${error instanceof Error ? error.message : '未知格式'}`
    );
  }
}

function summarizeNode(node: ComfyNode) {
  const params: Array<{ name: string; value: string | number | boolean }> = [];
  const widgetNames = Array.isArray(node.api_widget_names) ? node.api_widget_names : [];
  if (Array.isArray(node.widgets_values)) {
    node.widgets_values.forEach((value, index) => {
      if (params.length >= 16) return;
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        params.push({
          name: widgetNames[index] || `widget[${index}]`,
          value: typeof value === 'string' ? truncateText(value, 120) : value
        });
      }
    });
  }
  return {
    id: String(node.id),
    type: String(node.type || ''),
    title: node.title ? String(node.title) : undefined,
    mode: typeof node.mode === 'number' ? node.mode : undefined,
    inputs: Array.isArray(node.inputs)
      ? node.inputs.slice(0, 24).map(input => ({
          name: input.name,
          type: input.type,
          link: input.link
        }))
      : [],
    outputs: Array.isArray(node.outputs)
      ? node.outputs.slice(0, 16).map(output => ({
          name: output.name,
          type: output.type,
          links: output.links
        }))
      : [],
    params
  };
}

function normalizeLink(link: ComfyLink) {
  return {
    id: link[0],
    fromNodeId: String(link[1]),
    fromSlot: link[2],
    toNodeId: String(link[3]),
    toSlot: link[4],
    type: link[5]
  };
}

function buildAdjacency(raw: ComfyWorkflowRaw) {
  const upstream = new Map<string, ComfyLink[]>();
  const downstream = new Map<string, ComfyLink[]>();
  for (const link of raw.links || []) {
    const from = String(link[1]);
    const to = String(link[3]);
    if (!downstream.has(from)) downstream.set(from, []);
    downstream.get(from)!.push(link);
    if (!upstream.has(to)) upstream.set(to, []);
    upstream.get(to)!.push(link);
  }
  return { upstream, downstream };
}

const searchWorkflowsSchema = z
  .object({
    query: z.string().trim().max(200).optional().describe('关键词，匹配名称、描述、模型与节点类型'),
    model: z.string().trim().max(120).optional().describe('模型/架构关键词，例如 SDXL、Flux'),
    limit: z.number().int().min(1).max(50).optional().describe('返回数量上限，默认 10')
  })
  .strict();

const getWorkflowGraphSchema = z
  .object({
    workflowId: z.string().min(1).max(200).describe('工作流 ID'),
    includeWidgets: z.boolean().optional().describe('是否返回节点参数摘要，默认 true'),
    maxNodes: z.number().int().min(1).max(MAX_NODES).optional().describe('节点数量上限，默认 120'),
    maxLinks: z.number().int().min(1).max(MAX_LINKS).optional().describe('连线数量上限，默认 300')
  })
  .strict();

const inspectNodeNeighborhoodSchema = z
  .object({
    workflowId: z.string().min(1).max(200).describe('工作流 ID'),
    nodeId: z.string().min(1).max(80).describe('节点 ID'),
    depth: z.number().int().min(1).max(3).optional().describe('上下游跳数，默认 1'),
    direction: z.enum(['both', 'upstream', 'downstream']).optional().describe('方向，默认 both')
  })
  .strict();

const readWorkflowNoteSchema = z
  .object({
    workflowId: z.string().min(1).max(200).describe('工作流 ID')
  })
  .strict();

const listWorkflowAssetsSchema = z
  .object({
    workflowId: z.string().min(1).max(200).describe('工作流 ID'),
    limit: z.number().int().min(1).max(50).optional().describe('返回数量上限，默认 20')
  })
  .strict();

const extractWorkflowBomSchema = z
  .object({
    workflowId: z.string().min(1).max(200).describe('工作流 ID')
  })
  .strict();

export interface FlowLensToolDefinition {
  name: string;
  title: string;
  description: string;
  schema: z.ZodTypeAny;
  handler: (input: never, options: FlowLensToolOptions) => Promise<unknown>;
}

async function getWorkflowRecord(
  workflowId: string,
  options: FlowLensToolOptions
): Promise<WorkflowRecord> {
  const record = await requestJson<WorkflowRecord | null>(
    `/api/v1/storage/workflows/${encodeId(workflowId)}`,
    options
  );
  if (!record || typeof record !== 'object') {
    throw new FlowLensToolError(`工作流不存在：${workflowId}`);
  }
  return record;
}

export const flowLensToolDefinitions: FlowLensToolDefinition[] = [
  {
    name: 'search_workflows',
    title: '搜索工作流',
    description:
      '按关键词或模型检索 FlowLens 工作区中的工作流摘要。只读，不返回完整原始 JSON。',
    schema: searchWorkflowsSchema,
    handler: (async (input: z.infer<typeof searchWorkflowsSchema>, options) => {
      const summaries = await requestJson<WorkflowSummaryRecord[]>(
        '/api/v1/storage/workflows/summaries',
        options
      );
      const summaryList = Array.isArray(summaries) ? summaries : [];
      const query = (input.query || '').toLowerCase();
      const model = (input.model || '').toLowerCase();
      const matched = summaryList.filter(record => {
        const meta = record.extractedMeta || ({} as WorkflowSummaryRecord['extractedMeta']);
        const haystack = [
          record.name,
          record.description,
          record.modelInfo,
          meta.checkpoints?.join(' '),
          meta.loras?.join(' '),
          meta.samplers?.join(' '),
          meta.customNodeTypes?.join(' ')
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (query && !haystack.includes(query)) return false;
        if (model && !`${record.modelInfo} ${haystack}`.toLowerCase().includes(model)) return false;
        return true;
      });
      const limit = input.limit ?? 10;
      const workflows = matched
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, limit)
        .map(summarizeSearchWorkflow);
      return { total: matched.length, returned: workflows.length, workflows };
    }) as FlowLensToolDefinition['handler']
  },
  {
    name: 'get_workflow_graph',
    title: '读取工作流图结构',
    description:
      '读取指定工作流的节点、连线、分组与参数摘要（截断大图，避免把完整 rawJson 塞进上下文）。',
    schema: getWorkflowGraphSchema,
    handler: (async (input: z.infer<typeof getWorkflowGraphSchema>, options) => {
      const record = await getWorkflowRecord(input.workflowId, options);
      const raw = parseUiWorkflow(record.rawJson);
      const maxNodes = input.maxNodes ?? 120;
      const maxLinks = input.maxLinks ?? 300;
      const includeWidgets = input.includeWidgets !== false;
      const nodes = (raw.nodes || []).slice(0, maxNodes).map(node =>
        includeWidgets
          ? summarizeNode(node)
          : {
              id: String(node.id),
              type: String(node.type || ''),
              title: node.title ? String(node.title) : undefined,
              mode: typeof node.mode === 'number' ? node.mode : undefined
            }
      );
      const links = (raw.links || []).slice(0, maxLinks).map(normalizeLink);
      return {
        workflow: {
          id: record.id,
          name: record.name,
          description: truncateText(record.description, 500),
          modelInfo: record.modelInfo,
          nodeCount: record.nodeCount,
          linkCount: record.linkCount
        },
        truncated: {
          nodes: (raw.nodes || []).length > nodes.length,
          links: (raw.links || []).length > links.length
        },
        nodes,
        links,
        groups: Array.isArray(raw.groups)
          ? raw.groups.slice(0, 40).map(group => ({
              id: group.id,
              title: group.title,
              bounding: group.bounding
            }))
          : []
      };
    }) as FlowLensToolDefinition['handler']
  },
  {
    name: 'inspect_node_neighborhood',
    title: '检查节点邻域',
    description:
      '给定节点 ID，返回其上下游 1-3 跳内的节点与连线，适合定位局部改图影响范围。',
    schema: inspectNodeNeighborhoodSchema,
    handler: (async (input: z.infer<typeof inspectNodeNeighborhoodSchema>, options) => {
      const record = await getWorkflowRecord(input.workflowId, options);
      const raw = parseUiWorkflow(record.rawJson);
      const nodeById = new Map((raw.nodes || []).map(node => [String(node.id), node]));
      const selected = nodeById.get(input.nodeId);
      if (!selected) {
        throw new FlowLensToolError(`节点不存在：${input.nodeId}`);
      }
      const { upstream, downstream } = buildAdjacency(raw);
      const depth = input.depth ?? 1;
      const direction = input.direction || 'both';
      const visited = new Set<string>([input.nodeId]);
      const includedLinks = new Map<number, ComfyLink>();
      let frontier = new Set<string>([input.nodeId]);

      for (let step = 0; step < depth; step++) {
        const next = new Set<string>();
        for (const nodeId of frontier) {
          const links = [
            ...(direction !== 'downstream' ? upstream.get(nodeId) || [] : []),
            ...(direction !== 'upstream' ? downstream.get(nodeId) || [] : [])
          ];
          for (const link of links) {
            includedLinks.set(link[0], link);
            const other = String(link[1]) === nodeId ? String(link[3]) : String(link[1]);
            if (!visited.has(other)) {
              visited.add(other);
              next.add(other);
            }
          }
        }
        frontier = next;
        if (frontier.size === 0) break;
      }

      const nodes = [...visited]
        .map(id => nodeById.get(id))
        .filter((node): node is ComfyNode => Boolean(node))
        .slice(0, 60)
        .map(summarizeNode);
      const links = [...includedLinks.values()].map(normalizeLink);
      return {
        workflowId: record.id,
        selectedNodeId: input.nodeId,
        depth,
        direction,
        nodeCount: visited.size,
        nodes,
        links
      };
    }) as FlowLensToolDefinition['handler']
  },
  {
    name: 'read_workflow_note',
    title: '读取工作流备忘',
    description: '读取工作流的 Markdown 备忘/说明，最多返回 20000 字符。',
    schema: readWorkflowNoteSchema,
    handler: (async (input: z.infer<typeof readWorkflowNoteSchema>, options) => {
      const payload = await requestJson<{ markdown?: string }>(
        `/api/v1/storage/workflows/${encodeId(input.workflowId)}/notes`,
        options
      );
      const markdown = typeof payload?.markdown === 'string' ? payload.markdown : '';
      return {
        workflowId: input.workflowId,
        markdown: markdown.slice(0, MAX_NOTE_CHARS),
        truncated: markdown.length > MAX_NOTE_CHARS,
        isEmpty: markdown.trim().length === 0
      };
    }) as FlowLensToolDefinition['handler']
  },
  {
    name: 'list_workflow_assets',
    title: '列出工作流素材',
    description:
      '列出工作流关联素材的元数据（图片/视频/音频/文本），不返回 base64 或大体积内容。',
    schema: listWorkflowAssetsSchema,
    handler: (async (input: z.infer<typeof listWorkflowAssetsSchema>, options) => {
      const rows = await requestJson<
        Array<{ link?: WorkflowAssetRecord; asset?: AssetRecord }>
      >(`/api/v1/storage/workflows/${encodeId(input.workflowId)}/assets`, options);
      const rowList = Array.isArray(rows) ? rows : [];
      const limit = input.limit ?? 20;
      const assets = rowList
        .filter(row => row?.asset)
        .slice(0, Math.min(limit, MAX_ASSETS))
        .map(row => {
          const asset = row.asset as AssetRecord;
          return {
            id: asset.id,
            name: asset.name,
            type: asset.type,
            mimeType: asset.mimeType,
            size: asset.size,
            width: asset.width,
            height: asset.height,
            createdAt: asset.createdAt,
            link: row.link
              ? {
                  caption: row.link.caption,
                  order: row.link.order,
                  nodeId: row.link.nodeId,
                  paramName: row.link.paramName,
                  slotIndex: row.link.slotIndex
                }
              : undefined
          };
        });
      return { workflowId: input.workflowId, total: rowList.length, returned: assets.length, assets };
    }) as FlowLensToolDefinition['handler']
  },
  {
    name: 'extract_workflow_bom',
    title: '提取 ComfyUI 依赖清单',
    description:
      '从工作流图提取模型文件与自定义节点包依赖（BOM），不连接 ComfyUI、不写数据库。',
    schema: extractWorkflowBomSchema,
    handler: (async (input: z.infer<typeof extractWorkflowBomSchema>, options) => {
      const record = await getWorkflowRecord(input.workflowId, options);
      const raw = parseUiWorkflow(record.rawJson);
      const report = buildComfyBomReport({
        raw,
        workflowName: record.name,
        modelInfo: record.modelInfo
      });
      return report;
    }) as FlowLensToolDefinition['handler']
  }
];

export async function executeFlowLensTool(
  name: string,
  input: unknown,
  options: FlowLensToolOptions = resolveFlowLensToolOptions()
): Promise<unknown> {
  const definition = flowLensToolDefinitions.find(tool => tool.name === name);
  if (!definition) {
    throw new FlowLensToolError(`未知工具：${name}`);
  }
  const resolvedOptions = resolveFlowLensToolOptions(options);
  const parsed = definition.schema.safeParse(input ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map(issue => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new FlowLensToolError(`工具参数无效：${detail}`);
  }
  return definition.handler(parsed.data as never, resolvedOptions);
}
