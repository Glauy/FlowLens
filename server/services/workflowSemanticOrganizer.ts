/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { resolveLlmAdapter } from '../llm/providerRegistry.ts';
import { LlmApiError } from '../llm/types.ts';
import type {
  LlmClientAdapter,
  LlmProviderId
} from '../llm/types.ts';
import { renderRegisteredPrompt } from '../agent/packs/flowlens/registry/promptRegistry.ts';
import type { WorkflowTraceHooks } from '../agent/packs/flowlens/workflowTrace.ts';

export type SemanticStageId =
  | 'loaders'
  | 'inputs'
  | 'conditioning'
  | 'sampling'
  | 'decode_upscale'
  | 'output'
  | 'utility';

export interface CompactGraphNodeInput {
  id: string;
  type: string;
  title?: string;
  inputs?: string[];
  outputs?: string[];
  widgetHints?: string[];
}

export interface CompactGraphLinkInput {
  from: string;
  to: string;
  type?: string;
}

export interface OrganizeWorkflowLlmInput {
  workflowId?: string;
  workflowName?: string;
  modelInfo?: string;
  nodes: CompactGraphNodeInput[];
  links: CompactGraphLinkInput[];
}

export interface ServerSemanticGroupAssignment {
  groupId: string;
  title: string;
  stage: SemanticStageId;
  order: number;
  color: string;
  nodeIds: string[];
  rationale?: string;
}

interface LlmRawGroupOutput {
  title: string;
  stage: string;
  rationale?: string;
  nodeIds: Array<string | number>;
}

interface LlmRawOrganizeOutput {
  workflowSummary?: string;
  groups: LlmRawGroupOutput[];
}

const VALID_STAGES = new Set<SemanticStageId>([
  'loaders',
  'inputs',
  'conditioning',
  'sampling',
  'decode_upscale',
  'output',
  'utility'
]);

const STAGE_COLOR_MAP: Record<SemanticStageId, string> = {
  loaders: 'var(--color-primary-text)',
  inputs: 'var(--color-status-info-text)',
  conditioning: 'var(--color-status-warning-text)',
  sampling: 'var(--color-primary-text)',
  decode_upscale: 'var(--color-status-success-text)',
  output: 'var(--color-status-success-text)',
  utility: 'var(--color-text-muted)'
};

const ORGANIZE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    workflowSummary: {
      type: Type.STRING,
      description: '一句话概括该 ComfyUI 工作流的核心业务目标。'
    },
    groups: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: '简洁准确的功能模块名称，例如 "模型加载与素材准备"、"去水印与重绘生成"、"高清超分放大"。'
          },
          stage: {
            type: Type.STRING,
            description:
              '最匹配的技术阶段标识，必须是 loaders | inputs | conditioning | sampling | decode_upscale | output | utility 之一。'
          },
          rationale: {
            type: Type.STRING,
            description: '该模块承担的功能职责简述。'
          },
          nodeIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '归属该功能模块的真实节点 ID 字符串数组，严禁遗漏或重复。'
          }
        },
        required: ['title', 'stage', 'nodeIds']
      }
    }
  },
  required: ['workflowSummary', 'groups']
};

function isPureNoteNode(node: CompactGraphNodeInput): boolean {
  const t = (node.type || '').toLowerCase();
  return t === 'note' || t === 'markdownnote' || t.includes('note');
}

function buildCompactPrompt(input: OrganizeWorkflowLlmInput): {
  systemInstruction: string;
  userPrompt: string;
} {
  const { systemInstruction } = renderRegisteredPrompt('workflow_semantic_organizer');

  const nodeLines = input.nodes.map(n => {
    const titlePart = n.title && n.title !== n.type ? ` | title="${n.title}"` : '';
    const ioPart =
      n.inputs?.length || n.outputs?.length
        ? ` | in=[${(n.inputs || []).join(',')}] out=[${(n.outputs || []).join(',')}]`
        : '';
    const hintPart = n.widgetHints?.length
      ? ` | params=${JSON.stringify(n.widgetHints).slice(0, 180)}`
      : '';
    return `- #${n.id} [${n.type}]${titlePart}${ioPart}${hintPart}`;
  });

  const linkLines = input.links.map(
    l => `  #${l.from} -> #${l.to}${l.type ? ` (${l.type})` : ''}`
  );

  const userPrompt = [
    `工作流名称: ${input.workflowName || '未命名工作流'}`,
    `模型线索: ${input.modelInfo || '未知'}`,
    `总计: ${input.nodes.length} 个节点, ${input.links.length} 条连线`,
    '',
    '### 节点清单:',
    ...nodeLines,
    '',
    '### 连线关系 (含 Set/Get 无线信号链路):',
    ...linkLines,
    '',
    '请分析节点语义、提示词意图与信号流向，返回严格 JSON：',
    '{ "workflowSummary": "...", "groups": [{ "title": "...", "stage": "loaders|inputs|conditioning|sampling|decode_upscale|output|utility", "rationale": "...", "nodeIds": ["1", "2"] }] }'
  ].join('\n');

  return { systemInstruction, userPrompt };
}

function sanitizeAndRepairGroups(
  input: OrganizeWorkflowLlmInput,
  rawGroups: LlmRawGroupOutput[]
): ServerSemanticGroupAssignment[] {
  const nodeMap = new Map<string, CompactGraphNodeInput>();
  const adjIn = new Map<string, Set<string>>();
  const adjOut = new Map<string, Set<string>>();

  input.nodes.forEach(n => {
    const id = String(n.id);
    nodeMap.set(id, n);
    adjIn.set(id, new Set());
    adjOut.set(id, new Set());
  });

  input.links.forEach(l => {
    const from = String(l.from);
    const to = String(l.to);
    if (from !== to && nodeMap.has(from) && nodeMap.has(to)) {
      adjOut.get(from)!.add(to);
      adjIn.get(to)!.add(from);
    }
  });

  const claimed = new Set<string>();
  const normalizedBuckets: Array<{
    baseTitle: string;
    stage: SemanticStageId;
    rationale?: string;
    nodeIds: string[];
  }> = [];

  for (const g of rawGroups || []) {
    if (!g || !Array.isArray(g.nodeIds)) continue;
    const rawStage = String(g.stage || 'sampling').trim().toLowerCase() as SemanticStageId;
    const stage: SemanticStageId = VALID_STAGES.has(rawStage) ? rawStage : 'sampling';
    const cleanTitle = String(g.title || '功能模块')
      .replace(/^\d+\s*[·.\-]\s*/, '')
      .trim()
      .slice(0, 36);

    const ids: string[] = [];
    for (const rawId of g.nodeIds) {
      const id = String(rawId).replace(/^#/, '').trim();
      if (!nodeMap.has(id) || claimed.has(id)) continue;
      claimed.add(id);
      ids.push(id);
    }
    if (ids.length === 0) continue;

    // Move pure unconnected notes out of non-utility groups cleanly
    if (stage !== 'utility') {
      const filtered: string[] = [];
      for (const id of ids) {
        const node = nodeMap.get(id)!;
        const deg = (adjIn.get(id)?.size || 0) + (adjOut.get(id)?.size || 0);
        if (deg === 0 && isPureNoteNode(node)) {
          claimed.delete(id);
        } else {
          filtered.push(id);
        }
      }
      if (filtered.length > 0) {
        normalizedBuckets.push({
          baseTitle: cleanTitle || '功能模块',
          stage,
          rationale: g.rationale ? String(g.rationale).slice(0, 140) : undefined,
          nodeIds: filtered
        });
      }
    } else {
      // Never allow WIRED nodes inside utility if they can attach to a functional group!
      const trulyDisconnected: string[] = [];
      for (const id of ids) {
        const deg = (adjIn.get(id)?.size || 0) + (adjOut.get(id)?.size || 0);
        if (deg === 0) {
          trulyDisconnected.push(id);
        } else {
          claimed.delete(id); // Free for neighbor repair below!
        }
      }
      if (trulyDisconnected.length > 0) {
        normalizedBuckets.push({
          baseTitle: '独立注释与孤立节点',
          stage: 'utility',
          rationale: g.rationale,
          nodeIds: trulyDisconnected
        });
      }
    }
  }

  // Repair any unclaimed wired nodes via fixed-point neighbor propagation
  const nodeToBucket = new Map<string, number>();
  normalizedBuckets.forEach((b, idx) => {
    if (b.stage !== 'utility') {
      b.nodeIds.forEach(id => nodeToBucket.set(id, idx));
    }
  });

  for (let pass = 0; pass < 12; pass++) {
    let changed = false;
    for (const n of input.nodes) {
      const id = String(n.id);
      if (claimed.has(id)) continue;

      // Prefer downstream consumer group first, then upstream producer
      let targetIdx: number | undefined;
      for (const nxt of adjOut.get(id) || []) {
        const bIdx = nodeToBucket.get(nxt);
        if (bIdx !== undefined) {
          targetIdx = bIdx;
          break;
        }
      }
      if (targetIdx === undefined) {
        for (const prev of adjIn.get(id) || []) {
          const bIdx = nodeToBucket.get(prev);
          if (bIdx !== undefined) {
            targetIdx = bIdx;
            break;
          }
        }
      }

      if (targetIdx !== undefined) {
        normalizedBuckets[targetIdx].nodeIds.push(id);
        nodeToBucket.set(id, targetIdx);
        claimed.add(id);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Any leftover disconnected / fallback nodes
  const leftoverUtility: string[] = [];
  const leftoverActive: string[] = [];
  for (const n of input.nodes) {
    const id = String(n.id);
    if (claimed.has(id)) continue;
    const deg = (adjIn.get(id)?.size || 0) + (adjOut.get(id)?.size || 0);
    if (deg === 0 || isPureNoteNode(n)) {
      leftoverUtility.push(id);
    } else {
      leftoverActive.push(id);
    }
    claimed.add(id);
  }

  if (leftoverActive.length > 0) {
    const nonUtilityIdx = normalizedBuckets.findIndex(b => b.stage !== 'utility');
    if (nonUtilityIdx !== -1 && normalizedBuckets.length > 0) {
      normalizedBuckets[nonUtilityIdx].nodeIds.push(...leftoverActive);
    } else {
      normalizedBuckets.push({
        baseTitle: '核心工作流模块',
        stage: 'sampling',
        nodeIds: leftoverActive
      });
    }
  }

  if (leftoverUtility.length > 0) {
    const existingUtility = normalizedBuckets.find(b => b.stage === 'utility');
    if (existingUtility) {
      existingUtility.nodeIds.push(...leftoverUtility);
    } else {
      normalizedBuckets.push({
        baseTitle: '独立注释与孤立节点',
        stage: 'utility',
        nodeIds: leftoverUtility
      });
    }
  }

  // Build final ordered SemanticGroupAssignments (functional groups numbered 01..N, utility at order 0)
  const functionalBuckets = normalizedBuckets.filter(b => b.stage !== 'utility');
  const utilityBuckets = normalizedBuckets.filter(b => b.stage === 'utility');

  const result: ServerSemanticGroupAssignment[] = functionalBuckets.map((b, idx) => {
    const order = idx + 1;
    const prefix = String(order).padStart(2, '0');
    return {
      groupId: `func_llm_${order}_${b.stage}`,
      title: `${prefix} · ${b.baseTitle}`,
      stage: b.stage,
      order,
      color: STAGE_COLOR_MAP[b.stage] || 'var(--color-primary-text)',
      nodeIds: b.nodeIds,
      rationale: b.rationale
    };
  });

  if (utilityBuckets.length > 0) {
    result.push({
      groupId: 'func_utility',
      title: '独立注释与孤立节点',
      stage: 'utility',
      order: 0,
      color: STAGE_COLOR_MAP.utility,
      nodeIds: utilityBuckets.flatMap(u => u.nodeIds)
    });
  }

  return result;
}

async function traceStage<T>(
  trace: WorkflowTraceHooks | undefined,
  input: { stageId: string; title: string; input?: unknown },
  fn: () => Promise<T> | T,
  finish: (result: T) => { summary?: string; output?: unknown }
): Promise<T> {
  const spanId = trace?.startStage(input);
  try {
    const result = await fn();
    const details = finish(result);
    trace?.finishStage(spanId, {
      status: 'completed',
      ...(details.summary ? { summary: details.summary } : {}),
      ...(details.output !== undefined ? { output: details.output } : {})
    });
    return result;
  } catch (error) {
    trace?.finishStage(spanId, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
}

export async function organizeWorkflowWithLlm(
  input: OrganizeWorkflowLlmInput,
  options?: {
    providerId?: string;
    model?: string;
    signal?: AbortSignal;
    trace?: WorkflowTraceHooks;
    adapter?: LlmClientAdapter;
  }
): Promise<{
  workflowSummary: string;
  groups: ServerSemanticGroupAssignment[];
  providerId: LlmProviderId;
  model: string;
  durationMs: number;
}> {
  const trace = options?.trace;
  const startedAt = Date.now();

  const { systemInstruction, userPrompt } = await traceStage(
    trace,
    {
      stageId: 'compact',
      title: '压缩节点上下文',
      input: {
        nodeCount: input.nodes?.length ?? 0,
        linkCount: input.links?.length ?? 0
      }
    },
    () => {
      if (!Array.isArray(input.nodes) || input.nodes.length === 0) {
        throw new LlmApiError('工作流节点为空，无法进行 AI 语义分析。', {
          statusCode: 400,
          code: 'INVALID_REQUEST',
          providerId: 'gemini'
        });
      }
      if (input.nodes.length > 500 || (input.links?.length || 0) > 2500) {
        throw new LlmApiError(
          '工作流规模超出单次分析上限（最多 500 节点 / 2500 连线）。',
          {
            statusCode: 400,
            code: 'INVALID_REQUEST',
            providerId: 'gemini'
          }
        );
      }
      return buildCompactPrompt(input);
    },
    prompt => ({
      summary: `生成语义整理提示词（用户提示 ${prompt.userPrompt.length} 字符）`,
      output: {
        nodeCount: input.nodes.length,
        linkCount: input.links?.length ?? 0,
        systemPromptChars: prompt.systemInstruction.length,
        userPromptChars: prompt.userPrompt.length
      }
    })
  );

  const { llmResult, rawGroups } = await traceStage(
    trace,
    {
      stageId: 'organize',
      title: 'LLM 语义分组',
      input: {
        providerId: options?.providerId ?? null,
        model: options?.model ?? null,
        userPromptChars: userPrompt.length
      }
    },
    async () => {
      const adapter =
        options?.adapter ?? resolveLlmAdapter(options?.providerId);
      const result = await adapter.generateJson<LlmRawOrganizeOutput>({
        systemInstruction,
        userPrompt,
        model: options?.model,
        sessionId: `flowlens_org_${startedAt.toString(36)}`,
        responseSchema: ORGANIZE_RESPONSE_SCHEMA,
        signal: options?.signal
      });
      const groups = Array.isArray(result.data?.groups) ? result.data.groups : [];
      if (groups.length === 0) {
        throw new LlmApiError('模型未返回有效的功能分组结果，请重试或切换模型。', {
          statusCode: 502,
          code: 'INVALID_JSON_OUTPUT',
          providerId: result.providerId
        });
      }
      return { llmResult: result, rawGroups: groups };
    },
    ({ llmResult: result, rawGroups: groups }) => ({
      summary: `LLM 返回 ${groups.length} 个原始分组（${result.providerId}/${result.model}）`,
      output: {
        providerId: result.providerId,
        model: result.model,
        rawGroupCount: groups.length,
        workflowSummary:
          typeof result.data?.workflowSummary === 'string'
            ? result.data.workflowSummary.slice(0, 160)
            : '',
        ...(result.usage ? { usage: result.usage } : {})
      }
    })
  );

  const groups = await traceStage(
    trace,
    {
      stageId: 'repair',
      title: '确定性修复与排他校验',
      input: { rawGroupCount: rawGroups.length }
    },
    () => sanitizeAndRepairGroups(input, rawGroups),
    repaired => ({
      summary: `修复并校验为 ${repaired.length} 个功能分组`,
      output: {
        groupCount: repaired.length,
        assignedNodeCount: repaired.reduce(
          (sum, group) => sum + group.nodeIds.length,
          0
        )
      }
    })
  );

  const workflowSummary =
    typeof llmResult.data?.workflowSummary === 'string' &&
    llmResult.data.workflowSummary.trim()
      ? llmResult.data.workflowSummary.trim()
      : `已完成 ${groups.length} 个功能模块的语义划分`;

  const providerId = llmResult.providerId;
  const model = llmResult.model;

  return traceStage(
    trace,
    {
      stageId: 'proposal',
      title: '生成分组提案',
      input: { groupCount: groups.length }
    },
    () => ({
      workflowSummary,
      groups,
      providerId,
      model,
      durationMs: Date.now() - startedAt
    }),
    result => ({
      summary: `生成 ${result.groups.length} 个功能模块分组供画布应用`,
      output: {
        groupCount: result.groups.length,
        providerId: result.providerId,
        model: result.model
      }
    })
  );
}
