/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AssetType, ComfyWorkflowRaw } from '../../types/workflow';
import { extractMetadata } from '../parser';
import { StorageService } from '../storage';
import { classifyAndGroupWorkflow } from '../workflowOrganizer';
import {
  parseSynthesisSpecFromIntent,
  synthesizeComfyWorkflow
} from './comfyGraphSynthesizer';
import { planWorkflowMutationFromIntent } from './comfyGraphMutator';
import {
  buildGuidedTourChapters,
  compareTwoWorkflows,
  extractControlSurfaceAndDependencies,
  runPreflightAudit
} from './comfyWorkflowAnalyzer';
import { serializeWorkflowSnapshot } from './contextSerializer';
import {
  AgentPlanStep,
  BackendAgentProfile,
  BackendStreamEvent,
  CompactAssetRef,
  CompactWorkflowRef,
  LibraryHealthEntry,
  WorkflowAssistRequest,
  WorkflowGraphSnapshot,
  WorkflowProposalAction,
  WorkflowTaskMatchCandidate
} from './protocol';

export const SIMULATED_AGENT_PROFILES: BackendAgentProfile[] = [
  {
    id: 'opencode-product-copilot',
    displayName: 'OpenCode 工作流工程副驾 (模拟)',
    description: '支持画布分章导览、核心参数面提取、运行前风险体检、跨流对比与可撤销提案',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'product_command',
        'guided_tour',
        'extract_controls',
        'preflight_audit',
        'compare_workflows',
        'modify_workflow',
        'match_workflow',
        'inspect_selection',
        'audit_library',
        'semantic_group',
        'explain_workflow',
        'diagnose_graph',
        'link_asset',
        'create_workflow',
        'suggest_metadata'
      ]
    },
    isDefault: true
  },
  {
    id: 'fast-structured-agent',
    displayName: '轻量快速结构化助手 (模拟)',
    description: '低延迟参数提取、版本对比与标签备忘沉淀',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'product_command',
        'guided_tour',
        'extract_controls',
        'preflight_audit',
        'compare_workflows',
        'modify_workflow',
        'match_workflow',
        'inspect_selection',
        'explain_workflow',
        'link_asset',
        'create_workflow',
        'suggest_metadata'
      ]
    }
  },
  {
    id: 'rule-engine-fallback',
    displayName: '本地规则确定性引擎',
    description: '零大模型依赖，确定性拓扑分章导览、参数体检与防重叠分组',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'guided_tour',
        'extract_controls',
        'preflight_audit',
        'semantic_group',
        'diagnose_graph',
        'explain_workflow',
        'inspect_selection'
      ]
    }
  }
];

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function* streamTextChunks(
  fullText: string,
  chunkSize: number,
  delayMs: number,
  signal?: AbortSignal
): AsyncIterable<BackendStreamEvent> {
  for (let i = 0; i < fullText.length; i += chunkSize) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    yield {
      event: 'delta_text',
      text: fullText.slice(i, i + chunkSize)
    };
    await sleep(delayMs, signal);
  }
}

function scoreWorkflowMatch(intent: string, wf: CompactWorkflowRef): number {
  const lower = intent.toLowerCase();
  let score = 0;
  const nameTokens = wf.name
    .toLowerCase()
    .split(/[\s\-_()（）/·]+/)
    .filter(t => t.length >= 2);
  for (const tok of nameTokens) {
    if (lower.includes(tok)) score += 3;
  }
  if (wf.modelInfo && lower.includes(wf.modelInfo.toLowerCase())) {
    score += 4;
  }
  for (const tag of wf.tags || []) {
    if (lower.includes(tag.toLowerCase())) score += 2;
  }
  return score;
}

function findMatchingWorkflow(
  intent: string,
  workflows: CompactWorkflowRef[],
  activeWorkflowId?: string
): CompactWorkflowRef | undefined {
  if (workflows.length === 0) return undefined;
  let best: { wf: CompactWorkflowRef; score: number } | null = null;
  for (const wf of workflows) {
    const score = scoreWorkflowMatch(intent, wf);
    if (score > 0 && (!best || score > best.score)) {
      best = { wf, score };
    }
  }
  if (best) return best.wf;
  if (activeWorkflowId) {
    return workflows.find(w => w.id === activeWorkflowId);
  }
  return undefined;
}

function findComparisonPair(
  intent: string,
  workflows: CompactWorkflowRef[],
  activeWorkflowId?: string
): [CompactWorkflowRef, CompactWorkflowRef] | null {
  if (workflows.length < 2) return null;

  const scored = workflows
    .map(wf => ({ wf, score: scoreWorkflowMatch(intent, wf) }))
    .sort((a, b) => b.score - a.score);

  const primary =
    (activeWorkflowId ? workflows.find(w => w.id === activeWorkflowId) : undefined) ||
    scored[0].wf;

  // Prefer another explicitly mentioned workflow if present
  const explicitOther = scored.find(s => s.wf.id !== primary.id && s.score >= 3)?.wf;
  if (explicitOther) return [primary, explicitOther];

  // Otherwise pick the closest sibling sharing model family prefix, or closest nodeCount
  const primaryFamily = (primary.modelInfo || '').toLowerCase().split(/[\s.]+/)[0];
  const sameFamily = workflows.find(
    w =>
      w.id !== primary.id &&
      primaryFamily &&
      w.modelInfo.toLowerCase().includes(primaryFamily)
  );
  if (sameFamily) return [primary, sameFamily];

  const other = workflows.find(w => w.id !== primary.id);
  return other ? [primary, other] : null;
}

function findMatchingAsset(
  intent: string,
  assets: CompactAssetRef[],
  targetModel?: string
): CompactAssetRef | undefined {
  if (assets.length === 0) return undefined;
  const lower = intent.toLowerCase();

  let best: { asset: CompactAssetRef; score: number } | null = null;
  for (const asset of assets) {
    let score = 0;
    const tokens = asset.name
      .toLowerCase()
      .split(/[\s\-_()（）.·/]+/)
      .filter(t => t.length >= 2);
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 4;
    }
    if (/视频|video|mp4/.test(lower) && asset.type === 'video') score += 3;
    if (/音频|语音|声音|wav|mp3/.test(lower) && asset.type === 'audio') score += 3;
    if (/参考|真人|lookbook|人像/.test(lower) && asset.type === 'reference') score += 3;
    if (/线稿|姿势|pose|输入|原图/.test(lower) && asset.type === 'input') score += 3;
    if (/效果|结果|输出/.test(lower) && asset.type === 'output') score += 2;
    if (targetModel && asset.name.toLowerCase().includes(targetModel.toLowerCase().split(' ')[0])) {
      score += 2;
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { asset, score };
    }
  }

  if (best) return best.asset;
  return (
    assets.find(a => a.type === 'reference' || a.type === 'input' || a.type === 'video') ||
    assets[0]
  );
}

type ResolvedIntentKind =
  | WorkflowAssistRequest['taskType']
  | 'compound_create_and_link'
  | 'compound_full_organize';

function detectIntentKind(request: WorkflowAssistRequest): ResolvedIntentKind {
  const isBlankCanvas = Boolean(
    request.workflowId && request.snapshot && request.snapshot.nodeCount === 0
  );

  if (request.taskType && request.taskType !== 'product_command') {
    if (isBlankCanvas && request.taskType === 'create_workflow') {
      return 'modify_workflow';
    }
    return request.taskType;
  }

  const intent = (request.userIntent || '').toLowerCase();
  const hasSelection = (request.selectedNodeIds?.length || 0) > 0;

  if (
    hasSelection &&
    /(选中|当前节点|这个节点|该节点|所选|上下游|解释节点|节点作用|溯源)/.test(intent)
  ) {
    return 'inspect_selection';
  }

  if (/(对比|区别|差异|compare|diff|两个版本|哪个更好)/.test(intent)) {
    return 'compare_workflows';
  }

  if (/(巡检|审计|检查库|缺少备忘|缺少笔记|批量补全|未绑定|盲区)/.test(intent)) {
    return 'audit_library';
  }

  // On a blank canvas (0 nodes), creation/building intents assemble nodes directly onto the open canvas!
  if (isBlankCanvas) {
    if (/(关联|绑定|挂载|连接).*(素材|图片|视频|音频|参考图)/.test(intent)) {
      return 'link_asset';
    }
    if (/(标签|tag|分类)/.test(intent) && !/(创建|搭建|生成|构建|添加|节点|工作流|文生图|图生图|视频)/.test(intent)) {
      return 'suggest_metadata';
    }
    return 'modify_workflow';
  }

  if (/(导览|讲解|一步步|带我看|分步|聚光灯|拆解流程|讲解当前)/.test(intent)) {
    return 'guided_tour';
  }

  if (/(控制面|可调参数|核心参数|去哪改|改提示词|改步数|模型清单|依赖清单)/.test(intent)) {
    return 'extract_controls';
  }

  if (
    /(追加|插入|加上|改造|升级).*(超分|放大|高清|lora|加速|分块|tiled)/.test(intent) ||
    /(改成|换成|调成).*(8步|4步|分块|tiled|超分)/.test(intent) ||
    /(步数|steps?|cfg)\s*(改成|设为|调为|调到)/.test(intent)
  ) {
    return 'modify_workflow';
  }

  if (
    /(我有|拿着|用这张|用这个).*(图|视频|音频|素材)/.test(intent) ||
    /(找个|推荐|召回|匹配).*(适合|用来|做).*(工作流|流)/.test(intent)
  ) {
    return 'match_workflow';
  }

  if (/(体检|风险|诊断|排查|报错|断路|孤立|显存|步数|cfg|未连接|检查工作流)/.test(intent)) {
    return request.workflowId ? 'preflight_audit' : 'audit_library';
  }

  const wantsCreate =
    /(创建|新建|生成|搭建|帮我做|写一个).*(工作流|流|pipeline|workflow)/.test(intent) ||
    /^(create|build|new)\s+.*workflow/.test(intent);
  const wantsLink = /(关联|绑定|挂载|连接|顺便把|并把).*(素材|图片|视频|音频|参考图|线稿)/.test(intent);

  if (wantsCreate && wantsLink) {
    return 'compound_create_and_link';
  }
  if (wantsCreate) {
    return 'create_workflow';
  }

  if (
    /(全面|深度整理|彻底整理|一条龙|全套|整理并|分析并分组|整理当前)/.test(intent) ||
    (/(分析|诊断)/.test(intent) && /(分组|重排|排版)/.test(intent))
  ) {
    return 'compound_full_organize';
  }

  if (/(关联|绑定|挂载|连接|绑定到|放到).*(素材|图片|视频|音频|参考图|线稿|封面)/.test(intent)) {
    return 'link_asset';
  }

  if (/(分组|重排|整理画布|排版|整理节点)/.test(intent)) {
    return 'semantic_group';
  }

  if (/(标签|tag|分类)/.test(intent) && !/(分析|总结|解读|笔记|备忘)/.test(intent)) {
    return 'suggest_metadata';
  }

  return request.workflowId ? 'guided_tour' : 'audit_library';
}

function buildWorkflowAnalysisReport(
  raw: ComfyWorkflowRaw,
  snapshot: WorkflowGraphSnapshot,
  workflowName: string,
  modelInfo: string
): {
  markdownNote: string;
  suggestedTags: { category: string; name: string }[];
  orphanNodeIds: string[];
  keyNodeIds: string[];
} {
  const { meta, suggestedTags } = extractMetadata(raw);
  const surface = extractControlSurfaceAndDependencies(raw, modelInfo);

  const connectedIds = new Set<string>();
  for (const link of snapshot.links) {
    connectedIds.add(link.originId);
    connectedIds.add(link.targetId);
  }
  const orphanNodes = snapshot.nodes.filter(n => !connectedIds.has(n.id));
  const samplerNodes = snapshot.nodes.filter(n => n.type.toLowerCase().includes('sampler'));
  const outputNodes = snapshot.nodes.filter(n =>
    /save|preview|videocombine/.test(n.type.toLowerCase())
  );

  const samplerLine = surface.samplerMetrics.steps
    ? `${surface.samplerMetrics.steps} 步 · CFG ${surface.samplerMetrics.cfg ?? '-'} · ${surface.samplerMetrics.samplerName || '-'} / ${surface.samplerMetrics.scheduler || '-'}`
    : '自定义采样调度';

  const markdownNote = [
    `## 工作流工程档案：${workflowName}`,
    '',
    `- **模型架构**：${surface.modelFamily}${surface.quantization ? ` · ${surface.quantization}` : ''}`,
    `- **预估显存需求**：${surface.estimatedVramTier}`,
    `- **拓扑规模**：${snapshot.nodeCount} 节点 / ${snapshot.linkCount} 连线`,
    surface.dependencies.length > 0
      ? `- **依赖权重清单**：${surface.dependencies.map(d => `\`${d.fileName}\` (${d.role})`).join('、')}`
      : null,
    `- **默认采样策略**：${samplerLine}`,
    orphanNodes.length > 0
      ? `- **孤立节点提醒**：${orphanNodes.map(n => `\`#${n.id} ${n.title || n.type}\``).join('、')}`
      : '- **拓扑健康度**：全链路连线完整'
  ]
    .filter(Boolean)
    .join('\n');

  const tagProposals = suggestedTags.map(t => ({
    category: t.categoryKey,
    name: t.tagName
  }));

  const keyNodeIds = (orphanNodes.length > 0 ? orphanNodes : samplerNodes.length > 0 ? samplerNodes : outputNodes)
    .slice(0, 6)
    .map(n => n.id);

  return {
    markdownNote,
    suggestedTags: tagProposals,
    orphanNodeIds: orphanNodes.map(n => n.id),
    keyNodeIds
  };
}

export class TsPythonAgentSimulator {
  listProfiles(): BackendAgentProfile[] {
    return SIMULATED_AGENT_PROFILES;
  }

  async *streamSimulateTask(
    request: WorkflowAssistRequest,
    signal?: AbortSignal
  ): AsyncIterable<BackendStreamEvent> {
    const profileId = request.profileId || 'opencode-product-copilot';
    const isFast = profileId === 'fast-structured-agent';
    const isRuleOnly = profileId === 'rule-engine-fallback';
    const stepDelay = isFast ? 90 : isRuleOnly ? 50 : 160;

    const intent = (request.userIntent || '').trim();
    const resolvedTask = detectIntentKind(request);
    const catalog = request.workspaceCatalog;

    yield {
      event: 'stage',
      stage: 'queued',
      message: `Python 网关已路由至 [${SIMULATED_AGENT_PROFILES.find(p => p.id === profileId)?.displayName || profileId}]`
    };
    await sleep(stepDelay, signal);

    // ------------------------------------------------------------------
    // 1. CANVAS SELECTION TRACE (SPATIAL GROUNDING)
    // ------------------------------------------------------------------
    if (resolvedTask === 'inspect_selection' && request.snapshot) {
      const snap = request.snapshot;
      const targetIds = request.selectedNodeIds || [];
      const selectedNodes = snap.nodes.filter(n => targetIds.includes(n.id));

      if (selectedNodes.length === 0) {
        yield {
          event: 'delta_text',
          text: '当前画布尚未选中任何节点。请在画布上单击节点后再发起溯源提问。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const steps: AgentPlanStep[] = [
        { id: 's1', title: `读取选区 ${selectedNodes.length} 个节点上下文`, status: 'running' },
        { id: 's2', title: '追踪直接上游输入与下游消费链路', status: 'pending' },
        { id: 's3', title: '生成局部聚光灯高亮与笔记归档提案', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const primary = selectedNodes[0];
      const upLinks = snap.links.filter(l => targetIds.includes(l.targetId));
      const downLinks = snap.links.filter(l => targetIds.includes(l.originId));
      const neighborIds = Array.from(
        new Set([
          ...targetIds,
          ...upLinks.map(l => l.originId),
          ...downLinks.map(l => l.targetId)
        ])
      );

      yield {
        event: 'tool_call',
        toolName: 'trace_selected_subgraph',
        detail: `选中 #${primary.id} (${primary.title || primary.type})：上游 ${upLinks.length} 路，下游 ${downLinks.length} 路`
      };
      yield { event: 'plan_step_update', stepId: 's1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 's2', status: 'running' };
      await sleep(stepDelay, signal);

      const nodeMap = new Map(snap.nodes.map(n => [n.id, n]));
      const upLines =
        upLinks.length > 0
          ? upLinks.map(l => {
              const o = nodeMap.get(l.originId);
              return `\`#${l.originId} ${o?.title || o?.type || 'Node'}\` (${l.originSlot}) → \`${l.targetSlot}\``;
            })
          : ['无上游连线（属于入口或权重加载节点）'];
      const downLines =
        downLinks.length > 0
          ? downLinks.map(l => {
              const t = nodeMap.get(l.targetId);
              return `\`${l.originSlot}\` → \`#${l.targetId} ${t?.title || t?.type || 'Node'}\` (${l.targetSlot})`;
            })
          : ['无下游连线（属于末端保存或预览节点）'];

      yield { event: 'plan_step_update', stepId: 's2', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 's3', status: 'running' };

      const explain = [
        `节点 **#${primary.id} ${primary.title || primary.type}**（\`${primary.type}\`）链路追踪结果：`,
        '',
        `- **核心参数**：${primary.summaryParams.length > 0 ? primary.summaryParams.map(v => `\`${String(v)}\``).join(' · ') : '无显式参数'}`,
        `- **上游输入 (${upLinks.length})**：${upLines.join('；')}`,
        `- **下游去向 (${downLinks.length})**：${downLines.join('；')}`
      ].join('\n');

      yield* streamTextChunks(explain, isFast ? 28 : 16, isFast ? 12 : 16, signal);
      yield { event: 'plan_step_update', stepId: 's3', status: 'completed' };

      yield {
        event: 'proposal',
        summary: `选区节点 #${primary.id} 上下游聚光与笔记沉淀`,
        actions: [
          {
            type: 'FOCUS_NODES',
            workflowId: snap.workflowId,
            nodeIds: neighborIds,
            fitGroup: true,
            spotlight: true,
            reason: `聚光高亮 #${primary.id} 及其 ${neighborIds.length - targetIds.length} 个上下游关联节点`
          },
          {
            type: 'DRAFT_NOTE',
            workflowId: snap.workflowId,
            workflowName: snap.workflowName,
            mode: 'append',
            markdown: `### 节点链路备忘：#${primary.id} ${primary.title || primary.type}\n\n- **上游**：${upLines.join('；')}\n- **下游**：${downLines.join('；')}`
          }
        ]
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 2. SEMANTIC WORKFLOW COMPARISON (COMPARE TWO WORKFLOWS)
    // ------------------------------------------------------------------
    if (resolvedTask === 'compare_workflows' && catalog) {
      const pair = findComparisonPair(
        intent,
        catalog.workflows,
        request.workflowId || catalog.activeWorkflowId
      );

      if (!pair) {
        yield {
          event: 'delta_text',
          text: '当前工作流库不足 2 个工作流，请先导入更多工作流后再使用版本差异对比。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const [leftRef, rightRef] = pair;
      const steps: AgentPlanStep[] = [
        { id: 'cmp1', title: `读取《${leftRef.name}》与《${rightRef.name}》完整 JSON`, status: 'running' },
        { id: 'cmp2', title: '比对模型权重、精度、LoRA 与采样调度差异', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const [leftRec, rightRec] = await Promise.all([
        StorageService.getWorkflowById(leftRef.id),
        StorageService.getWorkflowById(rightRef.id)
      ]);

      if (!leftRec || !rightRec) {
        yield { event: 'delta_text', text: '未能读取目标工作流数据，请刷新后重试。' };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const leftRaw = JSON.parse(leftRec.rawJson) as ComfyWorkflowRaw;
      const rightRaw = JSON.parse(rightRec.rawJson) as ComfyWorkflowRaw;

      yield {
        event: 'tool_call',
        toolName: 'diff_workflow_graphs',
        detail: `对比《${leftRec.name}》(${leftRec.nodeCount} 节点) vs 《${rightRec.name}》(${rightRec.nodeCount} 节点)`
      };
      yield { event: 'plan_step_update', stepId: 'cmp1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'cmp2', status: 'running' };
      await sleep(stepDelay, signal);

      const diff = compareTwoWorkflows(leftRec, leftRaw, rightRec, rightRaw);

      yield {
        event: 'artifact',
        artifact: {
          kind: 'workflow_diff',
          leftWorkflow: {
            id: leftRec.id,
            name: leftRec.name,
            modelInfo: leftRec.modelInfo,
            nodeCount: leftRec.nodeCount,
            linkCount: leftRec.linkCount
          },
          rightWorkflow: {
            id: rightRec.id,
            name: rightRec.name,
            modelInfo: rightRec.modelInfo,
            nodeCount: rightRec.nodeCount,
            linkCount: rightRec.linkCount
          },
          rows: diff.rows,
          addedNodeTypes: diff.addedNodeTypes,
          removedNodeTypes: diff.removedNodeTypes,
          verdict: diff.verdict
        }
      };

      yield { event: 'plan_step_update', stepId: 'cmp2', status: 'completed' };
      yield* streamTextChunks(diff.verdict, isFast ? 28 : 18, 14, signal);

      if (rightRec.id !== request.workflowId) {
        yield {
          event: 'proposal',
          summary: `快捷切换到对比目标工作流`,
          actions: [
            {
              type: 'OPEN_WORKFLOW',
              workflowId: rightRec.id,
              workflowName: rightRec.name,
              reason: `查看《${rightRec.name}》画布细节（${rightRec.modelInfo} · ${rightRec.nodeCount} 节点）`
            }
          ]
        };
      }

      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 3. CROSS-LIBRARY HEALTH AUDIT & ASSET COMPATIBILITY
    // ------------------------------------------------------------------
    if (resolvedTask === 'audit_library' && catalog) {
      const steps: AgentPlanStep[] = [
        { id: 'a1', title: `扫描全库 ${catalog.workflows.length} 个工作流与 ${catalog.assets.length} 项素材`, status: 'running' },
        { id: 'a2', title: '诊断备忘缺失、未绑定输入槽与兼容素材', status: 'pending' },
        { id: 'a3', title: '生成文档补齐与槽位匹配可执行提案', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const entries: LibraryHealthEntry[] = [];
      const needNotes: { id: string; name: string; modelInfo: string; raw: ComfyWorkflowRaw }[] = [];
      const linkCandidates: {
        wf: CompactWorkflowRef;
        asset: CompactAssetRef;
        nodeId: string;
        nodeTitle: string;
      }[] = [];

      for (const wf of catalog.workflows) {
        const note = await StorageService.getWorkflowNote(wf.id);
        const hasNote = Boolean(note && note.trim().length >= 80 && !note.includes('在此记录您的第一印象'));
        const inputSlots = wf.inputNodes || [];
        let recommendedAsset: CompactAssetRef | undefined;

        if (!hasNote) {
          const rec = await StorageService.getWorkflowById(wf.id);
          if (rec?.rawJson) {
            try {
              needNotes.push({
                id: wf.id,
                name: wf.name,
                modelInfo: wf.modelInfo,
                raw: JSON.parse(rec.rawJson) as ComfyWorkflowRaw
              });
            } catch {
              // ignore
            }
          }
        }

        if (wf.linkedAssetIds.length === 0 && inputSlots.length > 0 && catalog.assets.length > 0) {
          const slot = inputSlots[0];
          const isVideo = /video|vhs_load/.test(slot.type.toLowerCase());
          const isAudio = /audio/.test(slot.type.toLowerCase());
          recommendedAsset =
            catalog.assets.find(a =>
              isVideo ? a.type === 'video' : isAudio ? a.type === 'audio' : a.type === 'reference' || a.type === 'input'
            ) || catalog.assets[0];

          if (recommendedAsset) {
            linkCandidates.push({
              wf,
              asset: recommendedAsset,
              nodeId: slot.id,
              nodeTitle: slot.title || slot.type
            });
          }
        }

        entries.push({
          workflowId: wf.id,
          workflowName: wf.name,
          modelInfo: wf.modelInfo,
          nodeCount: wf.nodeCount,
          hasNote,
          linkedAssetCount: wf.linkedAssetIds.length,
          inputSlotCount: inputSlots.length,
          recommendedAssetName: recommendedAsset?.name
        });
      }

      yield {
        event: 'tool_call',
        toolName: 'audit_workspace_health',
        detail: `扫描 ${catalog.workflows.length} 个工作流：${needNotes.length} 份待补齐文档，${linkCandidates.length} 个输入槽待关联素材`
      };
      yield { event: 'plan_step_update', stepId: 'a1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'a2', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'a3', status: 'running' };
      await sleep(stepDelay, signal);

      yield {
        event: 'artifact',
        artifact: {
          kind: 'library_health',
          totalWorkflows: catalog.workflows.length,
          totalAssets: catalog.assets.length,
          missingNoteCount: needNotes.length,
          unlinkedWorkflowCount: entries.filter(e => e.linkedAssetCount === 0).length,
          entries
        }
      };

      const batchActions: WorkflowProposalAction[] = [];
      for (const item of needNotes.slice(0, 3)) {
        const snap = serializeWorkflowSnapshot(item.raw, {
          workflowId: item.id,
          workflowName: item.name,
          modelInfo: item.modelInfo
        });
        const report = buildWorkflowAnalysisReport(item.raw, snap, item.name, item.modelInfo);
        batchActions.push({
          type: 'DRAFT_NOTE',
          workflowId: item.id,
          workflowName: item.name,
          mode: 'append',
          markdown: report.markdownNote
        });
        if (report.suggestedTags.length > 0) {
          batchActions.push({
            type: 'SUGGEST_TAGS',
            workflowId: item.id,
            workflowName: item.name,
            tags: report.suggestedTags
          });
        }
      }
      for (const cand of linkCandidates.slice(0, 2)) {
        batchActions.push({
          type: 'LINK_ASSET',
          workflowId: cand.wf.id,
          workflowName: cand.wf.name,
          assetId: cand.asset.id,
          assetName: cand.asset.name,
          assetType: cand.asset.type,
          nodeId: cand.nodeId,
          nodeTitle: cand.nodeTitle,
          paramName: cand.asset.type === 'audio' ? 'audio' : cand.asset.type === 'video' ? 'video' : 'image',
          caption: `智能巡检匹配并挂载至 #${cand.nodeId}`
        });
      }

      const summaryMsg =
        batchActions.length > 0
          ? `巡检完毕：发现 ${needNotes.length} 个工作流缺少工程文档、${linkCandidates.length} 个输入槽尚无绑定素材，已生成一键补全与绑定提案。`
          : '全库文档与素材绑定完整度良好，可点击列表任意条目进入画布深入拆解。';

      yield* streamTextChunks(summaryMsg, isFast ? 28 : 18, 14, signal);
      yield { event: 'plan_step_update', stepId: 'a3', status: 'completed' };

      if (batchActions.length > 0) {
        yield {
          event: 'proposal',
          summary: `批量补齐工程文档与空置输入槽 (${batchActions.length} 项)`,
          actions: batchActions
        };
      }
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 4. WORKFLOW SYNTHESIS (AUXILIARY WHEN EXPLICITLY REQUESTED)
    // ------------------------------------------------------------------
    if (resolvedTask === 'compound_create_and_link' || resolvedTask === 'create_workflow') {
      if (isRuleOnly) {
        yield {
          event: 'delta_text',
          text: '当前引擎为「本地规则确定性引擎」，不支持自由生成新拓扑。请切换至 OpenCode 工作流工程副驾。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const isCompound = resolvedTask === 'compound_create_and_link';
      const steps: AgentPlanStep[] = [
        { id: 'c1', title: '解析架构规格并构建 ComfyUI 节点链', status: 'running' },
        { id: 'c2', title: isCompound ? '匹配兼容素材并编排链式打开计划' : '校验端口连线与初始文档', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const rawIntent = intent || '创建 Flux.1 Dev 文生图工作流';
      const normalizedIntent =
        isCompound && !/(重绘|图生图|视频|i2i|inpaint|video|语音|tts)/.test(rawIntent.toLowerCase())
          ? `${rawIntent} 图生图参考`
          : rawIntent;

      const spec = parseSynthesisSpecFromIntent(normalizedIntent);
      const synthesized = synthesizeComfyWorkflow(spec);

      yield {
        event: 'tool_call',
        toolName: 'synthesize_comfy_graph',
        detail: `构建《${spec.workflowName}》（${synthesized.raw.nodes.length} 节点 / ${synthesized.raw.links.length} 连线）`
      };
      yield { event: 'plan_step_update', stepId: 'c1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'c2', status: 'running' };
      await sleep(stepDelay, signal);

      const actions: WorkflowProposalAction[] = [
        {
          type: 'CREATE_WORKFLOW',
          name: spec.workflowName,
          description: synthesized.description,
          modelInfo: spec.modelFamily,
          rawWorkflow: synthesized.raw,
          noteMarkdown: synthesized.noteMarkdown,
          tags: synthesized.tags
        }
      ];

      if (isCompound && catalog?.assets && catalog.assets.length > 0) {
        const matchedAsset = findMatchingAsset(rawIntent, catalog.assets, spec.modelFamily);
        const inputCandidate = synthesized.raw.nodes.find(n =>
          /loadimage|loadaudio|vhs_load|loadvideo/.test((n.type || '').toLowerCase())
        );
        if (matchedAsset) {
          actions.push({
            type: 'LINK_ASSET',
            workflowId: '$LAST_CREATED_WORKFLOW',
            workflowName: spec.workflowName,
            assetId: matchedAsset.id,
            assetName: matchedAsset.name,
            assetType: matchedAsset.type,
            nodeId: inputCandidate ? String(inputCandidate.id) : undefined,
            nodeTitle: inputCandidate ? inputCandidate.title || inputCandidate.type : undefined,
            paramName: matchedAsset.type === 'audio' ? 'audio' : matchedAsset.type === 'video' ? 'video' : 'image',
            caption: `自动挂载至 ${spec.workflowName}`
          });
        }
        actions.push({
          type: 'OPEN_WORKFLOW',
          workflowId: '$LAST_CREATED_WORKFLOW',
          workflowName: spec.workflowName,
          reason: '进入新建画布查看拓扑与已绑定素材'
        });
      }

      yield* streamTextChunks(
        `已构建 **《${spec.workflowName}》** 骨架（${synthesized.raw.nodes.length} 节点 · ${synthesized.raw.links.length} 连线，架构：${spec.modelFamily}），确认下方提案即可落库。`,
        22,
        14,
        signal
      );
      yield { event: 'plan_step_update', stepId: 'c2', status: 'completed' };
      yield {
        event: 'proposal',
        summary: `创建骨架工作流《${spec.workflowName}》`,
        actions
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 5. LINK ASSET TO EXISTING WORKFLOW NODE
    // ------------------------------------------------------------------
    if (resolvedTask === 'link_asset' && catalog) {
      const workflows = catalog.workflows || [];
      const assets = catalog.assets || [];

      if (workflows.length === 0 || assets.length === 0) {
        yield {
          event: 'delta_text',
          text: workflows.length === 0 ? '工作流库为空，请先导入工作流。' : '素材资产中心暂无素材，请先上传素材。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const targetWf =
        findMatchingWorkflow(intent, workflows, request.workflowId || catalog.activeWorkflowId) ||
        workflows.find(w => (w.inputNodes?.length || 0) > 0 && w.linkedAssetIds.length === 0) ||
        workflows[0];
      const matchedAsset = findMatchingAsset(intent, assets, targetWf.modelInfo);

      if (!matchedAsset) {
        yield { event: 'delta_text', text: '未能从素材库匹配到兼容素材。' };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      let candidateInputNodes = targetWf.inputNodes || [];
      if (candidateInputNodes.length === 0) {
        const wfRecord = await StorageService.getWorkflowById(targetWf.id);
        if (wfRecord?.rawJson) {
          try {
            const parsed = JSON.parse(wfRecord.rawJson) as ComfyWorkflowRaw;
            candidateInputNodes = (parsed.nodes || [])
              .filter(n => /loadimage|loadaudio|loadvideo|vhs_load/.test((n.type || '').toLowerCase()))
              .map(n => ({ id: String(n.id), type: n.type, title: n.title }));
          } catch {
            // ignore
          }
        }
      }

      const isVideoAsset = matchedAsset.type === 'video';
      const isAudioAsset = matchedAsset.type === 'audio';
      const bestInputNode =
        candidateInputNodes.find(n => {
          const t = n.type.toLowerCase();
          if (isVideoAsset) return t.includes('video') || t.includes('vhs_load');
          if (isAudioAsset) return t.includes('audio');
          return t.includes('loadimage');
        }) || candidateInputNodes[0];

      yield {
        event: 'tool_call',
        toolName: 'match_asset_slots',
        detail: `匹配「${matchedAsset.name}」→《${targetWf.name}》${bestInputNode ? ` 节点 #${bestInputNode.id}` : ''}`
      };

      const msgText = bestInputNode
        ? `已检测到《${targetWf.name}》的输入槽 \`#${bestInputNode.id} ${bestInputNode.title || bestInputNode.type}\`，推荐绑定素材 **「${matchedAsset.name}」**（类型：${matchedAsset.type}）。`
        : `推荐将素材 **「${matchedAsset.name}」** 关联至《${targetWf.name}》的展示资产池。`;

      yield* streamTextChunks(msgText, 22, 14, signal);
      yield {
        event: 'proposal',
        summary: `挂载素材「${matchedAsset.name}」到《${targetWf.name}》`,
        actions: [
          {
            type: 'LINK_ASSET',
            workflowId: targetWf.id,
            workflowName: targetWf.name,
            assetId: matchedAsset.id,
            assetName: matchedAsset.name,
            assetType: matchedAsset.type,
            nodeId: bestInputNode?.id,
            nodeTitle: bestInputNode?.title || bestInputNode?.type,
            paramName: bestInputNode ? (isAudioAsset ? 'audio' : isVideoAsset ? 'video' : 'image') : undefined,
            caption: `挂载至 ${targetWf.name}`
          }
        ]
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 5B. TASK + ASSET DRIVEN WORKFLOW RECALL & ASSEMBLY (MATCH_WORKFLOW)
    // ------------------------------------------------------------------
    if (resolvedTask === 'match_workflow' && catalog) {
      const workflows = catalog.workflows || [];
      const assets = catalog.assets || [];

      const steps: AgentPlanStep[] = [
        { id: 'mw1', title: '理解创作目标与目标输入素材类型', status: 'running' },
        { id: 'mw2', title: `检索 ${workflows.length} 个工作流槽位与权重匹配度`, status: 'pending' },
        { id: 'mw3', title: '编排最佳装配提案（挂载素材 + 直达画布关键节点）', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      if (workflows.length === 0) {
        yield { event: 'delta_text', text: '知识库尚无可用工作流，请先收录工作流。' };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const lower = intent.toLowerCase();
      const matchedAsset = findMatchingAsset(intent, assets);
      const wantsVideo = /视频|动起来|图生视频|video|i2v/.test(lower) || matchedAsset?.type === 'video';
      const wantsAudio = /语音|配音|克隆|音频|tts|audio/.test(lower) || matchedAsset?.type === 'audio';
      const wantsWatermark = /去水印|消除|擦除|遮罩|mask|重绘|inpaint/.test(lower);
      const wantsPortrait = /人像|换装|写真|lookbook|参考/.test(lower);

      const scoredCandidates = workflows
        .map(wf => {
          const text = `${wf.name} ${wf.modelInfo} ${wf.description || ''} ${wf.tags.join(' ')}`.toLowerCase();
          let score = scoreWorkflowMatch(intent, wf);
          const reasons: string[] = [];

          if (wantsVideo && /wan|ltx|hunyuan|minimax|视频/.test(text)) {
            score += 8;
            reasons.push('原生支持视频生成链路');
          }
          if (wantsAudio && /tts|cosy|index|moss|语音|音频/.test(text)) {
            score += 8;
            reasons.push('原生支持语音/音频合成');
          }
          if (wantsWatermark && /去水印|遮罩|mask|edit|重绘|fill|inpaint/.test(text)) {
            score += 8;
            reasons.push('内置遮罩/重绘编辑分支');
          }
          if (wantsPortrait && /qwen|flux|人像|换装|参考/.test(text)) {
            score += 5;
            reasons.push('适配人像参考编辑');
          }

          const slots = wf.inputNodes || [];
          const matchedSlot = slots.find(s => {
            const st = s.type.toLowerCase();
            if (wantsVideo) return st.includes('video') || st.includes('vhs_load');
            if (wantsAudio) return st.includes('audio');
            return st.includes('loadimage');
          }) || slots[0];

          if (matchedSlot) {
            score += 3;
            reasons.push(`含 #${matchedSlot.id} ${matchedSlot.title || matchedSlot.type} 输入槽`);
          }

          return { wf, score, matchedSlot, reasons };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      yield { event: 'plan_step_update', stepId: 'mw1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'mw2', status: 'running' };
      await sleep(stepDelay, signal);

      const candidates: WorkflowTaskMatchCandidate[] = [];
      for (const item of scoredCandidates) {
        let controlIds: string[] = [];
        const rec = await StorageService.getWorkflowById(item.wf.id);
        if (rec?.rawJson) {
          try {
            const parsed = JSON.parse(rec.rawJson) as ComfyWorkflowRaw;
            const surf = extractControlSurfaceAndDependencies(parsed, rec.modelInfo);
            controlIds = Array.from(new Set(surf.knobs.slice(0, 4).map(k => k.nodeId)));
          } catch {
            controlIds = [];
          }
        }
        candidates.push({
          workflowId: item.wf.id,
          workflowName: item.wf.name,
          modelInfo: item.wf.modelInfo,
          nodeCount: item.wf.nodeCount,
          scoreReason: item.reasons.join(' · ') || `${item.wf.modelInfo} 架构匹配`,
          recommendedAsset: matchedAsset
            ? { id: matchedAsset.id, name: matchedAsset.name, type: matchedAsset.type }
            : undefined,
          targetNodeId: item.matchedSlot?.id,
          targetNodeTitle: item.matchedSlot?.title || item.matchedSlot?.type,
          controlNodeIds: controlIds
        });
      }

      yield {
        event: 'tool_call',
        toolName: 'recall_workflow_for_task',
        detail: `召回最佳匹配《${candidates[0].workflowName}》${matchedAsset ? ` + 素材「${matchedAsset.name}」` : ''}`
      };
      yield { event: 'plan_step_update', stepId: 'mw2', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'mw3', status: 'running' };
      await sleep(stepDelay, signal);

      yield {
        event: 'artifact',
        artifact: {
          kind: 'task_match',
          intentSummary: intent || '按素材与创作任务召回工作流',
          candidates
        }
      };

      const best = candidates[0];
      const msg = best
        ? `已根据任务为你召回最匹配的现成工作流 **《${best.workflowName}》**（${best.scoreReason}）${
            best.recommendedAsset
              ? `，并准备好将素材 **「${best.recommendedAsset.name}」** 挂载至输入节点 \`#${best.targetNodeId || '输入槽'}\` 后直达画布高亮关键调参节点。`
              : '。'
          }`
        : '未找到合适匹配的工作流。';

      yield* streamTextChunks(msg, 24, 14, signal);
      yield { event: 'plan_step_update', stepId: 'mw3', status: 'completed' };

      const actions: WorkflowProposalAction[] = [];
      if (best?.recommendedAsset) {
        actions.push({
          type: 'LINK_ASSET',
          workflowId: best.workflowId,
          workflowName: best.workflowName,
          assetId: best.recommendedAsset.id,
          assetName: best.recommendedAsset.name,
          assetType: best.recommendedAsset.type,
          nodeId: best.targetNodeId,
          nodeTitle: best.targetNodeTitle,
          paramName:
            best.recommendedAsset.type === 'audio'
              ? 'audio'
              : best.recommendedAsset.type === 'video'
                ? 'video'
                : 'image',
          caption: `按任务召回装配至 ${best.workflowName}`
        });
      }
      if (best) {
        actions.push({
          type: 'OPEN_WORKFLOW',
          workflowId: best.workflowId,
          workflowName: best.workflowName,
          focusNodeIds: Array.from(
            new Set([
              ...(best.targetNodeId ? [best.targetNodeId] : []),
              ...best.controlNodeIds
            ])
          ),
          reason: '打开画布并自动聚光聚焦输入槽与核心参数节点'
        });
      }

      yield {
        event: 'proposal',
        summary: `装配《${best.workflowName}》并挂载素材直达画布`,
        actions
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 6. RESOLVE TARGET WORKFLOW (OR LIBRARY DISCOVERY QUERY)
    // ------------------------------------------------------------------
    let targetWfId = request.workflowId || catalog?.activeWorkflowId;
    let targetWfName = request.snapshot?.workflowName || '当前工作流';
    let targetModelInfo = request.snapshot?.modelInfo || 'Universal';
    let targetSnapshot = request.snapshot;
    let targetRaw: ComfyWorkflowRaw | null = null;

    const matchedFromLib =
      !request.workflowId && catalog?.workflows && intent
        ? findMatchingWorkflow(intent, catalog.workflows, targetWfId)
        : undefined;

    if (matchedFromLib && (!targetSnapshot || matchedFromLib.id !== targetWfId)) {
      targetWfId = matchedFromLib.id;
      targetWfName = matchedFromLib.name;
      targetModelInfo = matchedFromLib.modelInfo;
      targetSnapshot = undefined;
    }

    if (targetWfId) {
      const wfRecord = await StorageService.getWorkflowById(targetWfId);
      if (wfRecord) {
        targetWfName = wfRecord.name;
        targetModelInfo = wfRecord.modelInfo;
        try {
          targetRaw = JSON.parse(wfRecord.rawJson) as ComfyWorkflowRaw;
          if (!targetSnapshot) {
            targetSnapshot = serializeWorkflowSnapshot(targetRaw, {
              workflowId: wfRecord.id,
              workflowName: wfRecord.name,
              modelInfo: wfRecord.modelInfo
            });
          }
        } catch {
          targetRaw = null;
        }
      }
    }

    // Natural Language Library Search Query
    if (
      catalog?.workflows &&
      /哪些|列出|查找|搜索|检索|全部|显存/.test(intent) &&
      resolvedTask !== 'compound_full_organize' &&
      !request.workflowId
    ) {
      yield {
        event: 'tool_call',
        toolName: 'query_workflow_library',
        detail: `检索 ${catalog.workflows.length} 份工作流索引`
      };
      await sleep(stepDelay, signal);

      const q = intent.toLowerCase();
      const matchedList = catalog.workflows.filter(wf => {
        if (/视频|video/.test(q)) {
          return /wan|ltx|hunyuan|minimax|krea|cogvideo|视频/i.test(
            `${wf.name} ${wf.modelInfo} ${wf.tags.join(' ')}`
          );
        }
        if (/音频|语音|tts|声音/.test(q)) {
          return /tts|audio|语音|cosy|ace|moss/i.test(
            `${wf.name} ${wf.modelInfo} ${wf.tags.join(' ')}`
          );
        }
        if (/fp8|低显存|轻量|8g|12g/.test(q)) {
          return /fp8|gguf|turbo|schnell|2\.0|sdxl/i.test(
            `${wf.name} ${wf.modelInfo} ${wf.description || ''} ${wf.tags.join(' ')}`
          );
        }
        if (/qwen|flux|wan|ltx/.test(q)) {
          const kw = q.match(/qwen|flux|wan|ltx/)?.[0] || '';
          return `${wf.name} ${wf.modelInfo}`.toLowerCase().includes(kw);
        }
        if (/星标|收藏/.test(q)) return wf.isFavorite;
        return true;
      });

      const listText =
        matchedList.length > 0
          ? `共筛选出 **${matchedList.length}** 个匹配工作流：\n\n` +
            matchedList
              .map(
                (w, idx) =>
                  `${idx + 1}. **${w.name}**（${w.modelInfo} · ${w.nodeCount} 节点${w.tags.length > 0 ? ` · ${w.tags.slice(0, 3).join(' / ')}` : ''}）`
              )
              .join('\n')
          : '未找到符合该条件的工作流。';

      yield* streamTextChunks(listText, 24, 14, signal);

      if (matchedList.length > 0) {
        yield {
          event: 'proposal',
          summary: `匹配到 ${matchedList.length} 个工作流，支持直达画布`,
          actions: matchedList.slice(0, 4).map(w => ({
            type: 'OPEN_WORKFLOW',
            workflowId: w.id,
            workflowName: w.name,
            reason: `${w.modelInfo} · ${w.nodeCount} 节点`
          }))
        };
      }
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    if (!targetRaw || !targetSnapshot || !targetWfId) {
      yield {
        event: 'delta_text',
        text: '请先进入某个工作流画布，或在指令中指定工作流名称（如“对比两个 Qwen 工作流差异”或“巡检全库”）。'
      };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    if (
      targetRaw.nodes.length === 0 &&
      resolvedTask !== 'modify_workflow' &&
      resolvedTask !== 'suggest_metadata' &&
      resolvedTask !== 'link_asset'
    ) {
      const hint = `当前 **《${targetWfName}》** 为空白工作流画布（0 节点），尚无节点可供导览、提取参数或体检。\n\n你可以直接在下方描述想要生成的工作流（例如 **“在当前空白画布搭建 Flux.1 Dev 文生图加 2x 超分链路”** 或 **“搭建 Qwen Image 2.1 文生图工作流”**），我将直接在当前画布为你构建节点与连线。`;
      yield* streamTextChunks(hint, 24, 14, signal);
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 7. GUIDED CANVAS WALKTHROUGH (SPOTLIGHT CHAPTERS)
    // ------------------------------------------------------------------
    if (resolvedTask === 'guided_tour') {
      const steps: AgentPlanStep[] = [
        { id: 'gt1', title: `解析《${targetWfName}》数据流向与执行阶段`, status: 'running' },
        { id: 'gt2', title: '抽取各章节关键调节旋钮与信号链', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const chapters = buildGuidedTourChapters(targetRaw, targetModelInfo);
      yield {
        event: 'tool_call',
        toolName: 'build_canvas_walkthrough',
        detail: `拆解《${targetWfName}》为 ${chapters.length} 个阶段章节`
      };
      yield { event: 'plan_step_update', stepId: 'gt1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'gt2', status: 'running' };
      await sleep(stepDelay, signal);

      yield {
        event: 'artifact',
        artifact: {
          kind: 'guided_tour',
          workflowId: targetWfId,
          workflowName: targetWfName,
          chapters
        }
      };

      const intro = `已将 **《${targetWfName}》**（${targetSnapshot.nodeCount} 节点）拆解为 **${chapters.length} 个交互导览章节**。点击下方任意章节或「上一章 / 下一章」，画布将自动**平移框选并聚光高亮**对应子图，屏蔽其余节点干扰。`;
      yield* streamTextChunks(intro, 24, 14, signal);
      yield { event: 'plan_step_update', stepId: 'gt2', status: 'completed' };

      if (chapters.length > 0 && request.snapshot?.workflowId === targetWfId) {
        yield {
          event: 'proposal',
          summary: '可选画布整理或笔记归档',
          actions: [
            {
              type: 'FOCUS_NODES',
              workflowId: targetWfId,
              nodeIds: chapters[0].nodeIds,
              fitGroup: true,
              spotlight: true,
              reason: `聚光第 1 章：${chapters[0].title}`
            },
            {
              type: 'ASSIGN_GROUPS',
              workflowId: targetWfId,
              assignments: classifyAndGroupWorkflow(targetRaw).assignments,
              rationale: '将以上导览阶段固化为画布上的防重叠分组容器'
            }
          ]
        };
      }

      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 8. CORE PARAMETER CONTROL SURFACE EXTRACTION
    // ------------------------------------------------------------------
    if (resolvedTask === 'extract_controls') {
      const steps: AgentPlanStep[] = [
        { id: 'cs1', title: `扫描《${targetWfName}》全部 ${targetSnapshot.nodeCount} 个节点参数`, status: 'running' },
        { id: 'cs2', title: '提炼模型依赖、显存分级与核心调节面', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const surface = extractControlSurfaceAndDependencies(targetRaw, targetModelInfo);
      yield {
        event: 'tool_call',
        toolName: 'extract_control_surface',
        detail: `识别 ${surface.dependencies.length} 项模型权重 · ${surface.knobs.length} 个高频调节参数`
      };
      yield { event: 'plan_step_update', stepId: 'cs1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'cs2', status: 'running' };
      await sleep(stepDelay, signal);

      yield {
        event: 'artifact',
        artifact: {
          kind: 'control_surface',
          workflowId: targetWfId,
          workflowName: targetWfName,
          modelFamily: surface.modelFamily,
          estimatedVramTier: surface.estimatedVramTier,
          dependencies: surface.dependencies,
          knobs: surface.knobs
        }
      };

      const msg = `已从 ${targetSnapshot.nodeCount} 个节点中为你提炼出 **${surface.knobs.length} 个核心高频参数面** 与 **${surface.dependencies.length} 项权重依赖**。点击任意参数条目即可在画布上精准跳转至对应节点。`;
      yield* streamTextChunks(msg, 24, 14, signal);
      yield { event: 'plan_step_update', stepId: 'cs2', status: 'completed' };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 9. PREFLIGHT RISK AUDIT & DEPENDENCY CHECK
    // ------------------------------------------------------------------
    if (resolvedTask === 'preflight_audit' || resolvedTask === 'diagnose_graph') {
      const steps: AgentPlanStep[] = [
        { id: 'pf1', title: `检查《${targetWfName}》必须端口连线与孤立分支`, status: 'running' },
        { id: 'pf2', title: '核对加速 LoRA / CFG / 采样步数与显存策略', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const linkedAssets = await StorageService.getWorkflowAssets(targetWfId);
      const audit = runPreflightAudit(targetRaw, targetModelInfo, linkedAssets.length);
      const issueCount = audit.diagnostics.filter(d => d.severity !== 'ok').length;

      yield {
        event: 'tool_call',
        toolName: 'run_preflight_audit',
        detail: `完成 ${audit.diagnostics.length} 项工程规则校验：发现 ${issueCount} 项风险或待优化提示`
      };
      yield { event: 'plan_step_update', stepId: 'pf1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'pf2', status: 'running' };
      await sleep(stepDelay, signal);

      yield {
        event: 'artifact',
        artifact: {
          kind: 'preflight_audit',
          workflowId: targetWfId,
          workflowName: targetWfName,
          modelFamily: audit.modelFamily,
          quantization: audit.quantization,
          estimatedVramTier: audit.estimatedVramTier,
          diagnostics: audit.diagnostics,
          dependencies: audit.dependencies
        }
      };

      const msg =
        issueCount > 0
          ? `体检完成：在 **《${targetWfName}》** 中发现 **${issueCount} 项配置提醒/风险**（详情见下方诊断卡片，点击即可定位至画布对应节点）。`
          : `体检通过：**《${targetWfName}》** 核心连线完整且采样/显存策略匹配良好。`;

      yield* streamTextChunks(msg, 24, 14, signal);
      yield { event: 'plan_step_update', stepId: 'pf2', status: 'completed' };

      const issueNodeIds = Array.from(
        new Set(audit.diagnostics.filter(d => d.severity !== 'ok').flatMap(d => d.nodeIds))
      ).slice(0, 8);

      const report = buildWorkflowAnalysisReport(
        targetRaw,
        targetSnapshot,
        targetWfName,
        targetModelInfo
      );

      const actions: WorkflowProposalAction[] = [];
      if (issueNodeIds.length > 0 && request.snapshot?.workflowId === targetWfId) {
        actions.push({
          type: 'FOCUS_NODES',
          workflowId: targetWfId,
          nodeIds: issueNodeIds,
          fitGroup: true,
          spotlight: true,
          reason: `在画布聚光高亮全部 ${issueNodeIds.length} 个待排查节点`
        });
      }
      actions.push({
        type: 'DRAFT_NOTE',
        workflowId: targetWfId,
        workflowName: targetWfName,
        mode: 'append',
        markdown: `${report.markdownNote}\n\n### 运行前体检结论\n${audit.diagnostics
          .map(d => `- **[${d.severity === 'critical' ? '高风险' : d.severity === 'warning' ? '建议优化' : '通过'}] ${d.title}**：${d.detail}`)
          .join('\n')}`
      });

      yield {
        event: 'proposal',
        summary: '定位风险节点或沉淀体检档案到备忘',
        actions
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 9B. LOCAL SURGICAL WORKFLOW REWRITE (MODIFY_WORKFLOW_GRAPH)
    // ------------------------------------------------------------------
    if (resolvedTask === 'modify_workflow') {
      if (isRuleOnly) {
        yield {
          event: 'delta_text',
          text: '当前引擎为「本地规则确定性引擎」，请切换至 OpenCode 工作流工程副驾以执行图结构改写。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const steps: AgentPlanStep[] = [
        { id: 'mod1', title: `解析《${targetWfName}》当前拓扑与上下游端口`, status: 'running' },
        { id: 'mod2', title: '生成无损节点增改补丁并校验连线合法性', status: 'pending' }
      ];
      yield { event: 'plan', steps };
      await sleep(stepDelay, signal);

      const savedLayout = await StorageService.getWorkflowLayout(targetWfId);
      const mutation = planWorkflowMutationFromIntent(
        targetRaw,
        targetModelInfo,
        intent || '追加 2x 超分放大分支',
        savedLayout?.nodePositions
      );

      yield {
        event: 'tool_call',
        toolName: 'patch_workflow_graph',
        detail: `${mutation.summaryTitle}（节点 ${targetRaw.nodes.length} → ${mutation.patchedRaw.nodes.length}）`
      };
      yield { event: 'plan_step_update', stepId: 'mod1', status: 'completed' };
      yield { event: 'plan_step_update', stepId: 'mod2', status: 'running' };
      await sleep(stepDelay, signal);

      const summaryProse = [
        `已为 **《${targetWfName}》** 规划好局部画布改写方案（**${mutation.summaryTitle}**）：`,
        '',
        ...mutation.operationsSummary.map(op => `- ${op}`),
        '',
        '点击下方 **「应用画布改写」** 后节点与连线将实时生效并聚光定位，支持随时一键撤销回滚至原状。'
      ].join('\n');

      yield* streamTextChunks(summaryProse, isFast ? 28 : 18, 14, signal);
      yield { event: 'plan_step_update', stepId: 'mod2', status: 'completed' };

      const actions: WorkflowProposalAction[] = [
        {
          type: 'MODIFY_WORKFLOW_GRAPH',
          workflowId: targetWfId,
          workflowName: targetWfName,
          summaryTitle: mutation.summaryTitle,
          operationsSummary: mutation.operationsSummary,
          patchedRaw: mutation.patchedRaw,
          highlightedNodeIds: mutation.highlightedNodeIds
        }
      ];

      if (request.snapshot?.workflowId !== targetWfId) {
        actions.push({
          type: 'OPEN_WORKFLOW',
          workflowId: targetWfId,
          workflowName: targetWfName,
          focusNodeIds: mutation.highlightedNodeIds,
          reason: '打开画布查看新增与调整后的节点分支'
        });
      }

      yield {
        event: 'proposal',
        summary: `${mutation.summaryTitle}（${targetRaw.nodes.length} → ${mutation.patchedRaw.nodes.length} 节点）`,
        actions
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // 10. SEMANTIC GROUPING / COMPOUND FULL ORGANIZE / EXPLAIN FALLBACK
    // ------------------------------------------------------------------
    if (resolvedTask === 'semantic_group' || resolvedTask === 'compound_full_organize') {
      const semantics = classifyAndGroupWorkflow(targetRaw);
      const report = buildWorkflowAnalysisReport(
        targetRaw,
        targetSnapshot,
        targetWfName,
        targetModelInfo
      );

      yield {
        event: 'tool_call',
        toolName: 'submit_group_plan',
        detail: `划分 ${semantics.assignments.length} 个防重叠语义阶段`
      };

      yield* streamTextChunks(
        `已规划 **${semantics.assignments.length}** 个防重叠语义阶段分组（${semantics.assignments.map(g => g.title).join(' → ')}），应用后可随时撤销。`,
        24,
        14,
        signal
      );

      const actions: WorkflowProposalAction[] = [
        {
          type: 'ASSIGN_GROUPS',
          workflowId: targetWfId,
          assignments: semantics.assignments,
          rationale: '按 ComfyUI 执行阶段自动划分并防重叠重排'
        }
      ];

      if (resolvedTask === 'compound_full_organize') {
        actions.push({
          type: 'DRAFT_NOTE',
          workflowId: targetWfId,
          workflowName: targetWfName,
          mode: 'append',
          markdown: report.markdownNote
        });
        if (report.suggestedTags.length > 0) {
          actions.push({
            type: 'SUGGEST_TAGS',
            workflowId: targetWfId,
            workflowName: targetWfName,
            tags: report.suggestedTags
          });
        }
      }

      yield {
        event: 'proposal',
        summary: `语义分组重排《${targetWfName}》`,
        actions
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // Fallback: Explain + Save Engineering Note + Tags
    const report = buildWorkflowAnalysisReport(
      targetRaw,
      targetSnapshot,
      targetWfName,
      targetModelInfo
    );
    yield* streamTextChunks(
      `已解析 **《${targetWfName}》** 结构与权重依赖，并将工程档案与标签提案准备好。`,
      24,
      14,
      signal
    );
    yield {
      event: 'proposal',
      summary: `写入《${targetWfName}》工程档案与标签`,
      actions: [
        {
          type: 'DRAFT_NOTE',
          workflowId: targetWfId,
          workflowName: targetWfName,
          mode: 'append',
          markdown: report.markdownNote
        },
        ...(report.suggestedTags.length > 0
          ? [
              {
                type: 'SUGGEST_TAGS' as const,
                workflowId: targetWfId,
                workflowName: targetWfName,
                tags: report.suggestedTags
              }
            ]
          : [])
      ]
    };
    yield { event: 'stage', stage: 'completed', message: '完成' };
    yield { event: 'done', requestId: request.requestId };
  }
}

export const tsPythonAgentSimulator = new TsPythonAgentSimulator();
