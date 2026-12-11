/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CompactAssetRef,
  CompactWorkflowRef,
  WorkflowAssistRequest
} from '../../../../../src/lib/backend/protocol.ts';

export type ServerResolvedIntentKind =
  | WorkflowAssistRequest['taskType']
  | 'compound_create_and_link'
  | 'compound_full_organize'
  | 'library_query';

export function scoreWorkflowMatch(intent: string, wf: CompactWorkflowRef): number {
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

export function findMatchingWorkflow(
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

export function findComparisonPair(
  intent: string,
  workflows: CompactWorkflowRef[],
  activeWorkflowId?: string
): [CompactWorkflowRef, CompactWorkflowRef] | null {
  if (workflows.length < 2) return null;

  const scored = workflows
    .map(wf => ({ wf, score: scoreWorkflowMatch(intent, wf) }))
    .sort((a, b) => b.score - a.score);

  // If the user explicitly names two workflows, honor that pair even when a
  // different workflow is currently open on the canvas.
  const explicitPair = scored.filter(s => s.score >= 3);
  if (explicitPair.length >= 2) {
    return [explicitPair[0].wf, explicitPair[1].wf];
  }

  const primary =
    (activeWorkflowId ? workflows.find(w => w.id === activeWorkflowId) : undefined) ||
    scored[0].wf;

  const explicitOther = scored.find(s => s.wf.id !== primary.id && s.score >= 3)?.wf;
  if (explicitOther) return [primary, explicitOther];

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

export function findMatchingAsset(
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

export function detectServerIntentKind(request: WorkflowAssistRequest): ServerResolvedIntentKind {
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

  if (isBlankCanvas) {
    if (/(关联|绑定|挂载|连接).*(素材|图片|视频|音频|参考图)/.test(intent)) {
      return 'link_asset';
    }
    if (
      /(标签|tag|分类)/.test(intent) &&
      !/(创建|搭建|生成|构建|添加|节点|工作流|文生图|图生图|视频)/.test(intent)
    ) {
      return 'suggest_metadata';
    }
    if (
      /(搭建|创建|新建|生成|构建|添加|加个|增加|改|文生图|图生图|图生视频|超分|放大|重绘|inpaint|flux|qwen|wan|sdxl|lora|节点|工作流|pipeline|workflow|build|create)/.test(
        intent
      )
    ) {
      return 'modify_workflow';
    }
    return 'explain_workflow';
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

  if (
    !request.workflowId &&
    /(哪些|列出|查找|搜索|检索|全部|显存)/.test(intent)
  ) {
    return 'library_query';
  }

  // Open-ended explanations / custom questions go to the live configured server LLM
  return 'explain_workflow';
}
