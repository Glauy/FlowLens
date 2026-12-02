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
import { serializeWorkflowSnapshot } from './contextSerializer';
import {
  BackendAgentProfile,
  BackendStreamEvent,
  CompactAssetRef,
  CompactWorkflowRef,
  WorkflowAssistRequest,
  WorkflowGraphSnapshot,
  WorkflowProposalAction
} from './protocol';

export const SIMULATED_AGENT_PROFILES: BackendAgentProfile[] = [
  {
    id: 'opencode-product-copilot',
    displayName: 'OpenCode 产品协同助手 (模拟)',
    description: '多轮拓扑分析、工作流构建、备忘沉淀与素材绑定提案',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'product_command',
        'explain_workflow',
        'diagnose_graph',
        'semantic_group',
        'create_workflow',
        'link_asset',
        'suggest_metadata'
      ]
    },
    isDefault: true
  },
  {
    id: 'fast-structured-agent',
    displayName: '轻量快速结构化助手 (模拟)',
    description: '低延迟结构提取、快捷建图与标签/笔记生成',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'product_command',
        'explain_workflow',
        'create_workflow',
        'link_asset',
        'suggest_metadata'
      ]
    }
  },
  {
    id: 'rule-engine-fallback',
    displayName: '本地规则兜底引擎',
    description: '零大模型依赖，确定性规则拓扑分组与节点诊断',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: ['semantic_group', 'diagnose_graph', 'explain_workflow']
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

function findMatchingWorkflow(
  intent: string,
  workflows: CompactWorkflowRef[],
  activeWorkflowId?: string
): CompactWorkflowRef | undefined {
  if (workflows.length === 0) return undefined;
  const lower = intent.toLowerCase();

  // Score each workflow by name/model/tag overlap
  let best: { wf: CompactWorkflowRef; score: number } | null = null;
  for (const wf of workflows) {
    let score = 0;
    const nameTokens = wf.name.toLowerCase().split(/[\s\-_()（）/·]+/).filter(t => t.length >= 2);
    for (const tok of nameTokens) {
      if (lower.includes(tok)) score += 3;
    }
    if (wf.modelInfo && lower.includes(wf.modelInfo.toLowerCase())) {
      score += 4;
    }
    for (const tag of wf.tags || []) {
      if (lower.includes(tag.toLowerCase())) score += 2;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { wf, score };
    }
  }

  if (best) return best.wf;
  if (activeWorkflowId) {
    return workflows.find(w => w.id === activeWorkflowId);
  }
  if (/当前|这个|此工作流|本工作流/.test(lower) && activeWorkflowId) {
    return workflows.find(w => w.id === activeWorkflowId);
  }
  return undefined;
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
  // Fallback smart recommendation: prefer reusable input/reference/video over covers
  return (
    assets.find(a => a.type === 'reference' || a.type === 'input' || a.type === 'video') ||
    assets[0]
  );
}

function detectIntentKind(request: WorkflowAssistRequest): WorkflowAssistRequest['taskType'] {
  if (request.taskType !== 'product_command') {
    return request.taskType;
  }

  const intent = (request.userIntent || '').toLowerCase();

  if (
    /(创建|新建|生成|搭建|帮我做|写一个).*(工作流|流|pipeline|workflow)/.test(intent) ||
    /^(create|build|new)\s+.*workflow/.test(intent)
  ) {
    return 'create_workflow';
  }

  if (/(关联|绑定|挂载|连接|绑定到|放到).*(素材|图片|视频|音频|参考图|线稿|封面)/.test(intent)) {
    return 'link_asset';
  }

  if (/(分组|重排|整理画布|排版|整理节点)/.test(intent)) {
    return 'semantic_group';
  }

  if (/(诊断|排查|报错|断路|孤立|问题|检查|巡检|未连接)/.test(intent)) {
    return 'diagnose_graph';
  }

  if (/(标签|tag|分类)/.test(intent) && !/(分析|总结|解读|笔记|备忘)/.test(intent)) {
    return 'suggest_metadata';
  }

  return 'explain_workflow';
}

function buildWorkflowAnalysisReport(
  raw: ComfyWorkflowRaw,
  snapshot: WorkflowGraphSnapshot,
  workflowName: string,
  modelInfo: string
): {
  prose: string;
  markdownNote: string;
  suggestedTags: { category: string; name: string }[];
  orphanNodeIds: string[];
  keyNodeIds: string[];
} {
  const { meta, suggestedTags } = extractMetadata(raw);

  // Detect isolated / disconnected nodes and key samplers / inputs / outputs
  const connectedIds = new Set<string>();
  for (const link of snapshot.links) {
    connectedIds.add(link.originId);
    connectedIds.add(link.targetId);
  }
  const orphanNodes = snapshot.nodes.filter(n => !connectedIds.has(n.id));
  const samplerNodes = snapshot.nodes.filter(n =>
    n.type.toLowerCase().includes('sampler')
  );
  const loaderNodes = snapshot.nodes.filter(n =>
    /loader|checkpoint|unet|clip|vae|lora/.test(n.type.toLowerCase())
  );
  const inputNodes = snapshot.nodes.filter(n =>
    /loadimage|loadaudio|loadvideo|vhs_load/.test(n.type.toLowerCase())
  );
  const outputNodes = snapshot.nodes.filter(n =>
    /save|preview|videocombine/.test(n.type.toLowerCase())
  );

  const samplerSummary =
    samplerNodes.length > 0
      ? samplerNodes
          .map(s => `#${s.id} ${s.title || s.type}（参数：${s.summaryParams.slice(0, 5).join(', ') || '默认'}）`)
          .join('；')
      : '未检测到标准 KSampler 节点（可能使用自定义调度或语音合成节点）';

  const orphanLine =
    orphanNodes.length > 0
      ? `发现 **${orphanNodes.length} 个未连线节点**（${orphanNodes.map(n => `#${n.id} ${n.title || n.type}`).join('、')}），建议排查是否为冗余备注或待接通分支。`
      : '所有节点均已接入信号链路，无悬空断路节点。';

  const prose = [
    `已完成工作流 **《${workflowName}》** 的拓扑与语义分析（基于 ${modelInfo} 架构，共 ${snapshot.nodeCount} 个节点、${snapshot.linkCount} 条连线）：`,
    '',
    `1. **核心模型与依赖**：识别为主干架构 \`${modelInfo}\`${meta.quantization ? `（${meta.quantization} 精度）` : ''}，包含 ${loaderNodes.length} 个权重加载节点${meta.loras.length > 0 ? `，挂载 LoRA：${meta.loras.join(', ')}` : ''}。`,
    `2. **输入与输出端点**：共 ${inputNodes.length} 个素材输入口、${outputNodes.length} 个成果输出节点。`,
    `3. **采样与执行策略**：${samplerSummary}。`,
    `4. **结构健康度**：${orphanLine}`,
    '',
    '已为你生成可直接保存到「资料与备忘」的结构化笔记与推荐标签提案，点击下方 **「确认执行」** 即可持久化写入。'
  ].join('\n');

  const markdownNote = [
    `## AI 结构解析报告：${workflowName}`,
    '',
    `- **模型架构**：${modelInfo}${meta.quantization ? ` · ${meta.quantization}` : ''}`,
    `- **拓扑规模**：${snapshot.nodeCount} 节点 / ${snapshot.linkCount} 连线`,
    meta.checkpoints.length > 0 ? `- **主权重文件**：\`${meta.checkpoints.join('`, `')}\`` : null,
    meta.loras.length > 0 ? `- **LoRA 权重**：\`${meta.loras.join('`, `')}\`` : null,
    `- **采样核心**：${samplerSummary}`,
    `- **结构诊断**：${orphanLine}`,
    '',
    '### 关键节点清单',
    inputNodes.length > 0
      ? `- **输入节点**：${inputNodes.map(n => `\`#${n.id} ${n.title || n.type}\``).join('、')}`
      : '- **输入节点**：纯文生/空潜空间起步',
    `- **输出节点**：${outputNodes.length > 0 ? outputNodes.map(n => `\`#${n.id} ${n.title || n.type}\``).join('、') : '未显式声明保存节点'}`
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
    prose,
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
    const stepDelay = isFast ? 120 : isRuleOnly ? 60 : 220;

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
    // TASK 1: CREATE NEW WORKFLOW FROM NATURAL LANGUAGE DESCRIPTION
    // ------------------------------------------------------------------
    if (resolvedTask === 'create_workflow') {
      if (isRuleOnly) {
        yield {
          event: 'delta_text',
          text: '当前切换为「本地规则兜底引擎」，仅支持已有画布的结构诊断与语义分组。请切换回 **OpenCode 产品协同助手** 以使用自然语言构建工作流。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      yield {
        event: 'stage',
        stage: 'analyzing_graph',
        message: '正在解析模型架构、任务类型与拓扑连线规格...'
      };
      yield {
        event: 'tool_call',
        toolName: 'parse_workflow_intent',
        detail: `识别意图：“${intent || '创建标准图像生成工作流'}”`
      };
      await sleep(stepDelay, signal);

      const spec = parseSynthesisSpecFromIntent(intent || '创建 Flux.1 Dev 文生图工作流');
      yield {
        event: 'stage',
        stage: 'planning',
        message: `正在合成 ${spec.modelFamily} 节点图与端口连线...`
      };
      yield {
        event: 'tool_call',
        toolName: 'synthesize_comfy_graph',
        detail: `构建 ${spec.workflowName}（模型=${spec.modelFamily}, 任务=${spec.taskKind}）`
      };
      await sleep(stepDelay, signal);

      const synthesized = synthesizeComfyWorkflow(spec);

      const explanation = [
        `已为你设计好新工作流 **《${spec.workflowName}》**（共 **${synthesized.raw.nodes.length}** 个节点，**${synthesized.raw.links.length}** 条合规连线）：`,
        '',
        `- **主干架构**：${spec.modelFamily}${spec.includeLora ? ' + LoRA 加速' : ''}${spec.includeUpscale ? ' + 超分放大' : ''}`,
        `- **附带沉淀**：已自动生成结构备忘录与 ${synthesized.tags.length} 项分类标签`,
        '',
        '点击下方 **「确认执行」**，工作流将立即写入本地知识库并支持一键进入画布查看连线！'
      ].join('\n');

      yield* streamTextChunks(explanation, isFast ? 24 : 14, isFast ? 15 : 22, signal);

      yield {
        event: 'stage',
        stage: 'validating',
        message: 'Pydantic 拓扑端口校验通过，准备推送创建提案...'
      };
      await sleep(100, signal);

      yield {
        event: 'proposal',
        summary: `创建工作流《${spec.workflowName}》并初始化标签与备忘`,
        actions: [
          {
            type: 'CREATE_WORKFLOW',
            name: spec.workflowName,
            description: synthesized.description,
            modelInfo: spec.modelFamily,
            rawWorkflow: synthesized.raw,
            noteMarkdown: synthesized.noteMarkdown,
            tags: synthesized.tags
          }
        ]
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // TASK 2: LINK MEDIA ASSET TO WORKFLOW (AND SPECIFIC INPUT NODE)
    // ------------------------------------------------------------------
    if (resolvedTask === 'link_asset') {
      const workflows = catalog?.workflows || [];
      const assets = catalog?.assets || [];

      yield {
        event: 'stage',
        stage: 'analyzing_graph',
        message: '正在检索素材资产库与目标工作流输入节点...'
      };
      yield {
        event: 'tool_call',
        toolName: 'inspect_asset_and_workflow_pool',
        detail: `扫描 ${assets.length} 项素材与 ${workflows.length} 个工作流`
      };
      await sleep(stepDelay, signal);

      if (workflows.length === 0 || assets.length === 0) {
        yield {
          event: 'delta_text',
          text:
            workflows.length === 0
              ? '当前工作流库为空，请先导入或创建一个工作流后再关联素材。'
              : '当前素材库暂无可用素材，请先在「素材资产中心」上传素材后再执行绑定。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      const targetWf =
        findMatchingWorkflow(intent, workflows, request.workflowId || catalog?.activeWorkflowId) ||
        workflows[0];
      const matchedAsset = findMatchingAsset(intent, assets, targetWf.modelInfo);

      if (!matchedAsset) {
        yield {
          event: 'delta_text',
          text: '未在素材库找到可匹配的素材文件，请确认素材名称后重试。'
        };
        yield { event: 'done', requestId: request.requestId };
        return;
      }

      // Inspect target workflow's input nodes
      let candidateInputNodes = targetWf.inputNodes || [];
      if (candidateInputNodes.length === 0) {
        const wfRecord = await StorageService.getWorkflowById(targetWf.id);
        if (wfRecord?.rawJson) {
          try {
            const parsed = JSON.parse(wfRecord.rawJson) as ComfyWorkflowRaw;
            candidateInputNodes = (parsed.nodes || [])
              .filter(n =>
                /loadimage|loadaudio|loadvideo|vhs_load|previewimage|saveimage/.test(
                  (n.type || '').toLowerCase()
                )
              )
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

      let desiredRole: AssetType = matchedAsset.type;
      if (/封面|cover/.test(intent.toLowerCase())) desiredRole = 'cover';
      else if (/参考|reference/.test(intent.toLowerCase())) desiredRole = 'reference';
      else if (/输入|input|原图|遮罩/.test(intent.toLowerCase())) desiredRole = 'input';
      else if (/效果|示例|showcase|输出/.test(intent.toLowerCase())) desiredRole = 'showcase';

      const setAsCover = desiredRole === 'cover' || /封面/.test(intent.toLowerCase());

      yield {
        event: 'tool_call',
        toolName: 'match_asset_slots',
        detail: `匹配素材「${matchedAsset.name}」 → 工作流《${targetWf.name}》${bestInputNode ? ` 节点 #${bestInputNode.id} (${bestInputNode.title || bestInputNode.type})` : ''}`
      };
      await sleep(stepDelay, signal);

      const explain = [
        `已为你的关联需求匹配到以下真实资产与目标工作流：`,
        '',
        `- **选中素材**：\`${matchedAsset.name}\`（类型：${matchedAsset.type}）`,
        `- **目标工作流**：《${targetWf.name}》（${targetWf.modelInfo}）`,
        bestInputNode
          ? `- **节点级精准绑定**：自动匹配到输入节点 \`#${bestInputNode.id} ${bestInputNode.title || bestInputNode.type}\``
          : `- **关联方式**：挂载为工作流${setAsCover ? '封面与展示素材' : `关联素材（${desiredRole}）`}`,
        '',
        '确认执行后将立即写入工作流资产关联表，并同步更新画布节点预览与资产引用计数。'
      ].join('\n');

      yield* streamTextChunks(explain, isFast ? 24 : 14, isFast ? 15 : 22, signal);

      yield {
        event: 'proposal',
        summary: `将素材「${matchedAsset.name}」关联至《${targetWf.name}》`,
        actions: [
          {
            type: 'LINK_ASSET',
            workflowId: targetWf.id,
            workflowName: targetWf.name,
            assetId: matchedAsset.id,
            assetName: matchedAsset.name,
            assetType: desiredRole === 'cover' ? matchedAsset.type : desiredRole,
            nodeId: bestInputNode?.id,
            nodeTitle: bestInputNode?.title || bestInputNode?.type,
            paramName: bestInputNode ? (isAudioAsset ? 'audio' : isVideoAsset ? 'video' : 'image') : undefined,
            setAsCover,
            caption: `由智能助手关联至 ${targetWf.name}`
          }
        ]
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // ------------------------------------------------------------------
    // TASK 3: ANALYZE / DIAGNOSE / GROUP WORKFLOW & SAVE RESULTS
    // ------------------------------------------------------------------
    // Resolve target workflow either from current canvas snapshot OR from library by name
    let targetWfId = request.workflowId || catalog?.activeWorkflowId;
    let targetWfName = request.snapshot?.workflowName || '当前工作流';
    let targetModelInfo = request.snapshot?.modelInfo || 'Universal';
    let targetSnapshot = request.snapshot;
    let targetRaw: ComfyWorkflowRaw | null = null;

    const matchedFromLib =
      catalog?.workflows && intent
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
              workflowName: wfRecord.name,
              modelInfo: wfRecord.modelInfo
            });
          }
        } catch {
          targetRaw = null;
        }
      }
    }

    // If user asked a library discovery question (e.g. "库里有哪些视频工作流？") without targeting one workflow
    if (
      (!targetSnapshot || /库里|所有|有哪些|哪些工作流|查找|搜索/.test(intent)) &&
      catalog?.workflows &&
      /哪些|列出|查找|搜索|全部/.test(intent)
    ) {
      yield {
        event: 'stage',
        stage: 'analyzing_graph',
        message: `正在检索知识库中的 ${catalog.workflows.length} 个工作流...`
      };
      yield {
        event: 'tool_call',
        toolName: 'query_workflow_library',
        detail: `按意图过滤 ${catalog.workflows.length} 份工作流索引`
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
        if (/lora/.test(q)) {
          return /lora/i.test(`${wf.name} ${wf.description || ''} ${wf.tags.join(' ')}`);
        }
        if (/星标|收藏/.test(q)) return wf.isFavorite;
        return true;
      });

      const listText =
        matchedList.length > 0
          ? [
              `在知识库中找到 **${matchedList.length}** 个匹配工作流：`,
              '',
              ...matchedList.map(
                (w, idx) =>
                  `${idx + 1}. **${w.name}**（${w.modelInfo} · ${w.nodeCount} 节点 · 标签：${w.tags.slice(0, 3).join(' / ') || '暂无'}）`
              ),
              '',
              '你可以点击下方卡片直接打开对应工作流画布，或继续让我分析其中某一个。'
            ].join('\n')
          : '未找到完全匹配该条件的工作流，你可以直接描述需求让我为你**新建一个工作流**。';

      yield* streamTextChunks(listText, 20, 18, signal);

      if (matchedList.length > 0) {
        yield {
          event: 'proposal',
          summary: `匹配到 ${matchedList.length} 个工作流，支持一键直达画布`,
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
        text: '请指定要分析的工作流名称（例如“分析 Qwen Image 2.0 去水印工作流并保存结果”），或者先打开某个工作流画布。'
      };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    yield {
      event: 'stage',
      stage: 'analyzing_graph',
      message: `正在读取《${targetWfName}》的 ${targetSnapshot.nodeCount} 个节点与 ${targetSnapshot.linkCount} 条连线...`
    };
    yield {
      event: 'tool_call',
      toolName: 'trace_workflow_topology',
      detail: `提取 ${targetWfName} (${targetModelInfo}) 拓扑快照`
    };
    await sleep(stepDelay, signal);

    if (resolvedTask === 'semantic_group') {
      yield {
        event: 'stage',
        stage: 'planning',
        message: '正在按模型加载 / 输入预处理 / 条件编码 / 采样 / 解码输出规划语义分组...'
      };
      const semantics = classifyAndGroupWorkflow(targetRaw);
      yield {
        event: 'tool_call',
        toolName: 'submit_group_plan',
        detail: `划分 ${semantics.assignments.length} 个语义阶段分组`
      };
      await sleep(stepDelay, signal);

      const groupProse = [
        `已为 **《${targetWfName}》** 完成语义链路拆分，共规划 **${semantics.assignments.length}** 个防重叠阶段分组：`,
        '',
        ...semantics.assignments.map(
          g => `- **${g.title}**：包含 ${g.nodeIds.length} 个节点`
        ),
        '',
        '点击 **「确认执行」** 将在画布中应用该分组方案并自动防重叠排布（支持 `Ctrl+Z` 撤销）。'
      ].join('\n');

      yield* streamTextChunks(groupProse, 18, 18, signal);

      yield {
        event: 'proposal',
        summary: `为《${targetWfName}》应用 ${semantics.assignments.length} 个语义阶段分组`,
        actions: [
          {
            type: 'ASSIGN_GROUPS',
            workflowId: targetWfId,
            assignments: semantics.assignments,
            rationale: '按 ComfyUI 执行阶段与信号流向进行功能归组，避免群组嵌套重叠。'
          }
        ]
      };
      yield { event: 'stage', stage: 'completed', message: '完成' };
      yield { event: 'done', requestId: request.requestId };
      return;
    }

    // Default / Explain / Diagnose / Suggest Metadata: produce deep report + save note + tags + focus nodes
    yield {
      event: 'stage',
      stage: 'planning',
      message: '正在分析节点依赖、采样参数与异常孤立节点...'
    };
    const report = buildWorkflowAnalysisReport(
      targetRaw,
      targetSnapshot,
      targetWfName,
      targetModelInfo
    );

    if (!isRuleOnly) {
      yield {
        event: 'tool_call',
        toolName: 'submit_workflow_note',
        detail: `生成结构解析笔记 (${report.markdownNote.length} 字) 与 ${report.suggestedTags.length} 个标签`
      };
      await sleep(stepDelay, signal);
    }

    yield* streamTextChunks(report.prose, isFast ? 24 : 15, isFast ? 14 : 20, signal);

    const actions: WorkflowProposalAction[] = [
      {
        type: 'DRAFT_NOTE',
        workflowId: targetWfId,
        workflowName: targetWfName,
        mode: 'append',
        markdown: report.markdownNote
      }
    ];

    if (report.suggestedTags.length > 0) {
      actions.push({
        type: 'SUGGEST_TAGS',
        workflowId: targetWfId,
        workflowName: targetWfName,
        tags: report.suggestedTags
      });
    }

    if (report.keyNodeIds.length > 0 && request.snapshot?.workflowId === targetWfId) {
      actions.push({
        type: 'FOCUS_NODES',
        workflowId: targetWfId,
        nodeIds: report.keyNodeIds,
        reason:
          report.orphanNodeIds.length > 0
            ? `定位 ${report.orphanNodeIds.length} 个未连线节点以供排查`
            : '定位核心采样/输出关键节点'
      });
    } else if (request.snapshot?.workflowId !== targetWfId) {
      actions.push({
        type: 'OPEN_WORKFLOW',
        workflowId: targetWfId,
        workflowName: targetWfName,
        reason: '在画布中查看该工作流与已保存的分析笔记'
      });
    }

    yield {
      event: 'stage',
      stage: 'validating',
      message: '已通过 Schema 与节点真实性校验'
    };
    await sleep(90, signal);

    yield {
      event: 'proposal',
      summary: `保存《${targetWfName}》分析报告至备忘录并更新标签`,
      actions
    };
    yield { event: 'stage', stage: 'completed', message: '完成' };
    yield { event: 'done', requestId: request.requestId };
  }
}

export const tsPythonAgentSimulator = new TsPythonAgentSimulator();
