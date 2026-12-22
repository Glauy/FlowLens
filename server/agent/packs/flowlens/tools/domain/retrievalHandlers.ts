/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { extractControlSurfaceAndDependencies } from '../../../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
import type {
  BackendStreamEvent,
  WorkflowAssistRequest,
  WorkflowProposalAction,
  WorkflowTaskMatchCandidate
} from '../../../../../../src/lib/backend/protocol.ts';
import {
  findMatchingAsset,
  findMatchingWorkflow,
  scoreWorkflowMatch
} from '../comfyIntentHelpers.ts';
import type { WorkflowTraceHooks } from '../../workflowTrace.ts';
import { withTracedStage } from '../../workflowTrace.ts';
import { findPeerPayload } from './sharedHelpers.ts';

export function handleLinkAsset(
  request: WorkflowAssistRequest,
  intent: string,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const catalog = request.workspaceCatalog!;
  const events: BackendStreamEvent[] = [];
  const workflows = catalog.workflows || [];
  const assets = catalog.assets || [];
  if (workflows.length === 0 || assets.length === 0) {
    return [
      {
        event: 'delta_text',
        text: workflows.length === 0 ? '工作流库为空，请先导入工作流。' : '素材资产中心暂无素材，请先上传素材。'
      },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const selected = withTracedStage(
    trace,
    {
      stageId: 'asset',
      title: '选择素材',
      input: { workflowCount: workflows.length, assetCount: assets.length }
    },
    () => {
      const targetWf =
        findMatchingWorkflow(intent, workflows, request.workflowId || catalog.activeWorkflowId) ||
        workflows.find(w => (w.inputNodes?.length || 0) > 0 && w.linkedAssetIds.length === 0) ||
        workflows[0];
      const matchedAsset = findMatchingAsset(intent, assets, targetWf.modelInfo);
      return { targetWf, matchedAsset };
    },
    result => ({
      workflowId: result.targetWf.id,
      assetId: result.matchedAsset?.id ?? null
    })
  );
  const { targetWf, matchedAsset } = selected;
  if (!matchedAsset) {
    return [
      { event: 'delta_text', text: '未能从素材库匹配到兼容素材。' },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const peer = findPeerPayload(request, targetWf.id);
  const candidateInputNodes =
    targetWf.inputNodes && targetWf.inputNodes.length > 0
      ? targetWf.inputNodes
      : (peer?.raw?.nodes || [])
          .filter(n => /loadimage|loadaudio|loadvideo|vhs_load/.test((n.type || '').toLowerCase()))
          .map(n => ({ id: String(n.id), type: n.type, title: n.title }));

  const isVideoAsset = matchedAsset.type === 'video';
  const isAudioAsset = matchedAsset.type === 'audio';
  const bestInputNode = withTracedStage(
    trace,
    {
      stageId: 'slot',
      title: '定位输入槽位',
      input: { targetWorkflowId: targetWf.id, candidateCount: candidateInputNodes.length }
    },
    () =>
      candidateInputNodes.find(n => {
        const t = n.type.toLowerCase();
        if (isVideoAsset) return t.includes('video') || t.includes('vhs_load');
        if (isAudioAsset) return t.includes('audio');
        return t.includes('loadimage');
      }) || candidateInputNodes[0],
    node => ({ nodeId: node?.id ?? null, nodeType: node?.type ?? null })
  );
  const proposalSpanId = trace?.startStage({
    stageId: 'proposal',
    title: '生成绑定提案',
    input: { assetId: matchedAsset.id, targetWorkflowId: targetWf.id }
  });

  events.push({
    event: 'tool_call',
    toolName: 'match_asset_slots',
    detail: `匹配「${matchedAsset.name}」→《${targetWf.name}》${bestInputNode ? ` 节点 #${bestInputNode.id}` : ''}`
  });
  events.push({
    event: 'delta_text',
    text: bestInputNode
      ? `已检测到《${targetWf.name}》的输入槽 \`#${bestInputNode.id} ${bestInputNode.title || bestInputNode.type}\`，推荐绑定素材 **「${matchedAsset.name}」**（类型：${matchedAsset.type}）。`
      : `推荐将素材 **「${matchedAsset.name}」** 关联至《${targetWf.name}》的展示资产池。`
  });
  events.push({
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
  });
  trace?.finishStage(proposalSpanId, {
    status: 'completed',
    summary: '生成素材绑定提案',
    output: { actionCount: 1 }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleMatchWorkflow(
  request: WorkflowAssistRequest,
  intent: string,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const catalog = request.workspaceCatalog!;
  const events: BackendStreamEvent[] = [];
  const workflows = catalog.workflows || [];
  const assets = catalog.assets || [];
  if (workflows.length === 0) {
    return [
      { event: 'delta_text', text: '资产库尚无可用工作流，请先收录工作流。' },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const lower = intent.toLowerCase();
  const intentInfo = withTracedStage(
    trace,
    {
      stageId: 'intent',
      title: '解析素材与任务',
      input: { intentLength: intent.length, assetCount: assets.length }
    },
    () => {
      const matchedAsset = findMatchingAsset(intent, assets);
      const wantsVideo = /视频|动起来|图生视频|video|i2v/.test(lower) || matchedAsset?.type === 'video';
      const wantsAudio = /语音|配音|克隆|音频|tts|audio/.test(lower) || matchedAsset?.type === 'audio';
      const wantsWatermark = /去水印|消除|擦除|遮罩|mask|重绘|inpaint/.test(lower);
      const wantsPortrait = /人像|换装|写真|lookbook|参考/.test(lower);
      return { matchedAsset, wantsVideo, wantsAudio, wantsWatermark, wantsPortrait };
    },
    result => ({
      matchedAssetId: result.matchedAsset?.id ?? null,
      wantsVideo: result.wantsVideo,
      wantsAudio: result.wantsAudio
    })
  );
  const { matchedAsset, wantsVideo, wantsAudio, wantsWatermark, wantsPortrait } = intentInfo;

  const scoredCandidates = withTracedStage(
    trace,
    {
      stageId: 'score',
      title: '召回与评分',
      input: { workflowCount: workflows.length }
    },
    () =>
      workflows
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
          const matchedSlot =
            slots.find(s => {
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
        .slice(0, 3),
    result => ({
      candidateCount: result.length,
      topScore: result[0]?.score ?? 0,
      topWorkflowId: result[0]?.wf.id ?? null
    })
  );
  const slotSpanId = trace?.startStage({
    stageId: 'slot',
    title: '匹配输入槽位',
    input: { candidateCount: scoredCandidates.length }
  });
  const bestSlot = scoredCandidates[0]?.matchedSlot;
  trace?.finishStage(slotSpanId, {
    status: 'completed',
    summary: bestSlot ? `匹配槽位 #${bestSlot.id}` : '未匹配到输入槽位',
    output: { slotId: bestSlot?.id ?? null, slotType: bestSlot?.type ?? null }
  });

  const candidates: WorkflowTaskMatchCandidate[] = scoredCandidates.map(item => {
    const peer = findPeerPayload(request, item.wf.id);
    let controlIds: string[] = [];
    if (peer?.raw) {
      try {
        const surf = extractControlSurfaceAndDependencies(peer.raw, item.wf.modelInfo);
        controlIds = Array.from(new Set(surf.knobs.slice(0, 4).map(k => k.nodeId)));
      } catch {
        controlIds = [];
      }
    }
    return {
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
    };
  });

  const best = candidates[0];
  const proposalSpanId = trace?.startStage({
    stageId: 'proposal',
    title: '生成装配提案',
    input: { topWorkflowId: best.workflowId, candidateCount: candidates.length }
  });
  events.push({
    event: 'plan',
    steps: [
      { id: 'mw1', title: '理解创作目标与目标输入素材类型', status: 'completed' },
      { id: 'mw2', title: `检索 ${workflows.length} 个工作流槽位与权重匹配度`, status: 'completed' },
      { id: 'mw3', title: '编排最佳装配提案（挂载素材 + 直达画布关键节点）', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'recall_workflow_for_task',
    detail: `召回最佳匹配《${best.workflowName}》${matchedAsset ? ` + 素材「${matchedAsset.name}」` : ''}`
  });
  events.push({
    event: 'artifact',
    artifact: {
      kind: 'task_match',
      intentSummary: intent || '按素材与创作任务召回工作流',
      candidates
    }
  });
  events.push({
    event: 'delta_text',
    text: `已根据任务为你召回最匹配的现成工作流 **《${best.workflowName}》**（${best.scoreReason}）${
      best.recommendedAsset
        ? `，并准备好将素材 **「${best.recommendedAsset.name}」** 挂载至输入节点 \`#${best.targetNodeId || '输入槽'}\` 后直达画布高亮关键调参节点。`
        : '。'
    }`
  });

  const actions: WorkflowProposalAction[] = [];
  if (best.recommendedAsset) {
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

  events.push({
    event: 'proposal',
    summary: `装配《${best.workflowName}》并挂载素材直达画布`,
    actions
  });
  trace?.finishStage(proposalSpanId, {
    status: 'completed',
    summary: `生成 ${actions.length} 项装配提案`,
    output: { actionCount: actions.length }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleLibraryQuery(
  request: WorkflowAssistRequest,
  intent: string,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const catalog = request.workspaceCatalog!;
  const events: BackendStreamEvent[] = [];
  const q = intent.toLowerCase();
  const matchedList = withTracedStage(
    trace,
    {
      stageId: 'filter',
      title: '解析检索条件',
      input: { workflowCount: catalog.workflows.length, queryLength: intent.length }
    },
    () =>
      catalog.workflows.filter(wf => {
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
      }),
    result => ({ matchedCount: result.length })
  );
  const answerSpanId = trace?.startStage({
    stageId: 'answer',
    title: '返回候选与理由',
    input: { matchedCount: matchedList.length }
  });

  events.push({
    event: 'tool_call',
    toolName: 'query_workflow_library',
    detail: `检索 ${catalog.workflows.length} 份工作流索引`
  });
  events.push({
    event: 'delta_text',
    text:
      matchedList.length > 0
        ? `共筛选出 **${matchedList.length}** 个匹配工作流：\n\n` +
          matchedList
            .map(
              (w, idx) =>
                `${idx + 1}. **${w.name}**（${w.modelInfo} · ${w.nodeCount} 节点${w.tags.length > 0 ? ` · ${w.tags.slice(0, 3).join(' / ')}` : ''}）`
            )
            .join('\n')
        : '未找到符合该条件的工作流。'
  });
  if (matchedList.length > 0) {
    events.push({
      event: 'proposal',
      summary: `匹配到 ${matchedList.length} 个工作流，支持直达画布`,
      actions: matchedList.slice(0, 4).map(w => ({
        type: 'OPEN_WORKFLOW',
        workflowId: w.id,
        workflowName: w.name,
        reason: `${w.modelInfo} · ${w.nodeCount} 节点`
      }))
    });
  }
  trace?.finishStage(answerSpanId, {
    status: 'completed',
    summary: `返回 ${matchedList.length} 个候选工作流`,
    output: { matchedCount: matchedList.length }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
