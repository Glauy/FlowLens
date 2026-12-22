/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../../../../src/types/workflow.ts';
import { compareTwoWorkflows } from '../../../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
import { serializeWorkflowSnapshot } from '../../../../../../src/lib/backend/contextSerializer.ts';
import type {
  AgentPlanStep,
  BackendStreamEvent,
  CompactAssetRef,
  CompactWorkflowRef,
  LibraryHealthEntry,
  ServerPeerWorkflowPayload,
  WorkflowAssistRequest,
  WorkflowProposalAction
} from '../../../../../../src/lib/backend/protocol.ts';
import type { FlowLensPackServices } from '../../packServices.ts';
import type { WorkspaceReadPort } from '../../workspace/workspaceReadPort.ts';
import type { WorkflowTraceHooks } from '../../workflowTrace.ts';
import { withTracedStage, withTracedStageAsync } from '../../workflowTrace.ts';
import { findComparisonPair } from '../comfyIntentHelpers.ts';
import { buildPeerRecord, buildWorkflowAnalysisReport, findPeerPayload } from './sharedHelpers.ts';

/**
 * Server SQLite is the source of truth, so comparisons no longer depend on the
 * frontend uploading every peer's full graph (which was capped at ~12 workflows).
 */
async function resolveComparePeer(
  request: WorkflowAssistRequest,
  workflowId: string,
  workspace?: WorkspaceReadPort
): Promise<ServerPeerWorkflowPayload | undefined> {
  const existing = findPeerPayload(request, workflowId);
  if (existing) return existing;

  if (!workspace) return undefined;
  try {
    const workflow = await workspace.getWorkflowById(workflowId);
    if (!workflow) return undefined;
    const raw = JSON.parse(workflow.rawJson) as ComfyWorkflowRaw;
    if (!raw || !Array.isArray(raw.nodes)) return undefined;
    return {
      id: workflow.id,
      name: workflow.name,
      modelInfo: workflow.modelInfo,
      nodeCount: workflow.nodeCount,
      linkCount: workflow.linkCount,
      raw
    };
  } catch {
    return undefined;
  }
}

export function handleInspectSelection(
  request: WorkflowAssistRequest,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const snap = request.snapshot!;
  const targetIds = request.selectedNodeIds || [];
  const selectedNodes = withTracedStage(
    trace,
    {
      stageId: 'resolve',
      title: '解析选区',
      input: { selectedCount: targetIds.length }
    },
    () => snap.nodes.filter(n => targetIds.includes(n.id)),
    nodes => ({ selectedNodeCount: nodes.length })
  );
  const events: BackendStreamEvent[] = [];

  if (selectedNodes.length === 0) {
    return [
      { event: 'delta_text', text: '当前画布尚未选中任何节点。请在画布上单击节点后再发起溯源提问。' },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const steps: AgentPlanStep[] = [
    { id: 's1', title: `读取选区 ${selectedNodes.length} 个节点上下文`, status: 'completed' },
    { id: 's2', title: '追踪直接上游输入与下游消费链路', status: 'completed' },
    { id: 's3', title: '生成局部聚光灯高亮与笔记归档提案', status: 'completed' }
  ];
  events.push({ event: 'plan', steps });

  const explainSpanId = trace?.startStage({
    stageId: 'explain',
    title: '解释节点与链路',
    input: { selectedCount: targetIds.length }
  });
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

  events.push({
    event: 'tool_call',
    toolName: 'trace_selected_subgraph',
    detail: `选中 #${primary.id} (${primary.title || primary.type})：上游 ${upLinks.length} 路，下游 ${downLinks.length} 路`
  });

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

  events.push({
    event: 'delta_text',
    text: [
      `节点 **#${primary.id} ${primary.title || primary.type}**（\`${primary.type}\`）链路追踪结果：`,
      '',
      `- **核心参数**：${primary.summaryParams.length > 0 ? primary.summaryParams.map(v => `\`${String(v)}\``).join(' · ') : '无显式参数'}`,
      `- **上游输入 (${upLinks.length})**：${upLines.join('；')}`,
      `- **下游去向 (${downLinks.length})**：${downLines.join('；')}`
    ].join('\n')
  });

  trace?.finishStage(explainSpanId, {
    status: 'completed',
    summary: `节点 #${primary.id}：上游 ${upLinks.length} 路 / 下游 ${downLinks.length} 路`,
    output: { upstreamCount: upLinks.length, downstreamCount: downLinks.length }
  });
  const focusSpanId = trace?.startStage({
    stageId: 'focus',
    title: '生成聚焦与笔记提案'
  });
  events.push({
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
  });
  trace?.finishStage(focusSpanId, {
    status: 'completed',
    summary: '生成 2 项选区提案',
    output: { actionCount: 2 }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export async function handleCompareWorkflows(
  request: WorkflowAssistRequest,
  intent: string,
  services?: FlowLensPackServices,
  trace?: WorkflowTraceHooks
): Promise<BackendStreamEvent[]> {
  const catalog = request.workspaceCatalog!;
  const events: BackendStreamEvent[] = [];
  const selected = await withTracedStageAsync(
    trace,
    {
      stageId: 'pair',
      title: '选择对比工作流',
      input: { workflowCount: catalog.workflows.length }
    },
    async () => {
      const pair = findComparisonPair(
        intent,
        catalog.workflows,
        request.workflowId || catalog.activeWorkflowId
      );
      if (!pair) {
        return {
          pair: null as [CompactWorkflowRef, CompactWorkflowRef] | null,
          leftPeer: undefined,
          rightPeer: undefined
        };
      }
      const [leftRef, rightRef] = pair;
      const [leftPeer, rightPeer] = await Promise.all([
        resolveComparePeer(request, leftRef.id, services?.workspace),
        resolveComparePeer(request, rightRef.id, services?.workspace)
      ]);
      return { pair, leftPeer, rightPeer };
    },
    result => ({
      workflowIds: result.pair ? [result.pair[0].id, result.pair[1].id] : [],
      resolved: Boolean(result.leftPeer && result.rightPeer)
    })
  );
  const pair = selected.pair;
  if (!pair) {
    return [
      { event: 'delta_text', text: '当前工作流库不足 2 个工作流，请先导入更多工作流后再使用版本差异对比。' },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const [leftRef, rightRef] = pair;
  const leftPeer = selected.leftPeer;
  const rightPeer = selected.rightPeer;

  if (!leftPeer || !rightPeer) {
    return [
      { event: 'delta_text', text: '未能获取对比目标工作流的完整节点结构，请重试。' },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const leftRec = buildPeerRecord(leftPeer);
  const rightRec = buildPeerRecord(rightPeer);

  events.push({
    event: 'plan',
    steps: [
      { id: 'cmp1', title: `读取《${leftRef.name}》与《${rightRef.name}》完整 JSON`, status: 'completed' },
      { id: 'cmp2', title: '比对模型权重、精度、LoRA 与采样调度差异', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'diff_workflow_graphs',
    detail: `对比《${leftRec.name}》(${leftRec.nodeCount} 节点) vs 《${rightRec.name}》(${rightRec.nodeCount} 节点)`
  });

  const diff = withTracedStage(
    trace,
    {
      stageId: 'diff',
      title: '计算结构差异',
      input: { leftWorkflowId: leftRec.id, rightWorkflowId: rightRec.id }
    },
    () => compareTwoWorkflows(leftRec, leftPeer.raw, rightRec, rightPeer.raw),
    result => ({
      rows: result.rows.length,
      addedNodeTypes: result.addedNodeTypes.length,
      removedNodeTypes: result.removedNodeTypes.length
    })
  );
  const summarySpanId = trace?.startStage({
    stageId: 'summary',
    title: '生成对比卡',
    input: { leftWorkflowId: leftRec.id, rightWorkflowId: rightRec.id, rowCount: diff.rows.length }
  });
  events.push({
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
  });
  events.push({ event: 'delta_text', text: diff.verdict });

  if (rightRec.id !== request.workflowId) {
    events.push({
      event: 'proposal',
      summary: '快捷切换到对比目标工作流',
      actions: [
        {
          type: 'OPEN_WORKFLOW',
          workflowId: rightRec.id,
          workflowName: rightRec.name,
          reason: `查看《${rightRec.name}》画布细节（${rightRec.modelInfo} · ${rightRec.nodeCount} 节点）`
        }
      ]
    });
  }

  trace?.finishStage(summarySpanId, {
    status: 'completed',
    summary: `生成 ${diff.rows.length} 项差异对比卡`,
    output: { rowCount: diff.rows.length }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleAuditLibrary(
  request: WorkflowAssistRequest,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const catalog = request.workspaceCatalog!;
  const events: BackendStreamEvent[] = [];
  const entries: LibraryHealthEntry[] = [];
  const needNotes: { id: string; name: string; modelInfo: string; raw: ComfyWorkflowRaw }[] = [];
  const linkCandidates: {
    wf: CompactWorkflowRef;
    asset: CompactAssetRef;
    nodeId: string;
    nodeTitle: string;
  }[] = [];
  const scanSpanId = trace?.startStage({
    stageId: 'scan',
    title: '扫描工作流与素材',
    input: {
      workflowCount: catalog.workflows.length,
      assetCount: catalog.assets.length
    }
  });

  for (const wf of catalog.workflows) {
    const peer = findPeerPayload(request, wf.id);
    const hasNote = Boolean(wf.hasCustomNote ?? peer?.hasNote);
    const inputSlots = wf.inputNodes || [];
    let recommendedAsset: CompactAssetRef | undefined;

    if (!hasNote && peer?.raw) {
      needNotes.push({
        id: wf.id,
        name: wf.name,
        modelInfo: wf.modelInfo,
        raw: peer.raw
      });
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
  trace?.finishStage(scanSpanId, {
    status: 'completed',
    summary: `扫描 ${catalog.workflows.length} 个工作流 / ${catalog.assets.length} 项素材`,
    output: {
      workflowCount: catalog.workflows.length,
      needNoteCount: needNotes.length,
      linkCandidateCount: linkCandidates.length
    }
  });
  const healthSpanId = trace?.startStage({
    stageId: 'health',
    title: '计算健康度',
    input: { entryCount: entries.length }
  });

  events.push({
    event: 'plan',
    steps: [
      { id: 'a1', title: `扫描全库 ${catalog.workflows.length} 个工作流与 ${catalog.assets.length} 项素材`, status: 'completed' },
      { id: 'a2', title: '诊断备忘缺失、未绑定输入槽与兼容素材', status: 'completed' },
      { id: 'a3', title: '生成文档补齐与槽位匹配可执行提案', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'audit_workspace_health',
    detail: `扫描 ${catalog.workflows.length} 个工作流：${needNotes.length} 份待补齐文档，${linkCandidates.length} 个输入槽待关联素材`
  });
  events.push({
    event: 'artifact',
    artifact: {
      kind: 'library_health',
      totalWorkflows: catalog.workflows.length,
      totalAssets: catalog.assets.length,
      missingNoteCount: needNotes.length,
      unlinkedWorkflowCount: entries.filter(e => e.linkedAssetCount === 0).length,
      entries
    }
  });
  trace?.finishStage(healthSpanId, {
    status: 'completed',
    summary: `发现 ${needNotes.length} 份待补文档 / ${linkCandidates.length} 个待关联槽位`,
    output: {
      missingNoteCount: needNotes.length,
      unlinkedWorkflowCount: entries.filter(e => e.linkedAssetCount === 0).length
    }
  });
  const reportSpanId = trace?.startStage({
    stageId: 'report',
    title: '生成巡检报告与提案',
    input: { needNoteCount: needNotes.length, linkCandidateCount: linkCandidates.length }
  });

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

  events.push({
    event: 'delta_text',
    text:
      batchActions.length > 0
        ? `巡检完毕：发现 ${needNotes.length} 个工作流缺少工程文档、${linkCandidates.length} 个输入槽尚无绑定素材，已生成一键补全与绑定提案。`
        : '全库文档与素材绑定完整度良好，可点击列表任意条目进入画布深入拆解。'
  });
  if (batchActions.length > 0) {
    events.push({
      event: 'proposal',
      summary: `批量补齐工程文档与空置输入槽 (${batchActions.length} 项)`,
      actions: batchActions
    });
  }
  trace?.finishStage(reportSpanId, {
    status: 'completed',
    summary: `生成 ${batchActions.length} 项批量提案`,
    output: { proposalActionCount: batchActions.length }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
