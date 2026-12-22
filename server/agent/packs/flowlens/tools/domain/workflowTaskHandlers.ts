/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../../../../src/types/workflow.ts';
import { classifyAndGroupWorkflow } from '../../../../../../src/lib/workflowOrganizer/index.ts';
import { planWorkflowMutationFromIntent } from '../../../../../../src/lib/backend/comfyGraphMutator.ts';
import {
  buildGuidedTourChapters,
  extractControlSurfaceAndDependencies,
  runPreflightAudit
} from '../../../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
import type {
  BackendStreamEvent,
  WorkflowAssistRequest,
  WorkflowGraphSnapshot,
  WorkflowProposalAction
} from '../../../../../../src/lib/backend/protocol.ts';
import { findMatchingAsset } from '../comfyIntentHelpers.ts';
import { compileWorkflow, findRecipeForModelTask } from '../../knowledge/compiler.ts';
import { buildWorkflowParamsFromIntent } from '../../knowledge/params.ts';
import { resolveWorkflowIntent } from '../../knowledge/resolver.ts';
import type {
  ComfyModelSummary,
  ComfyTaskSummary,
  WorkflowResolution
} from '../../knowledge/types.ts';
import type { FlowLensPackServices } from '../../packServices.ts';
import {
  withTracedStage,
  type WorkflowTraceHooks
} from '../../workflowTrace.ts';
import { buildWorkflowAnalysisReport } from './sharedHelpers.ts';

function toErrorCandidates(candidates: ComfyModelSummary[]) {
  return candidates.map(candidate => ({
    id: candidate.id,
    name: candidate.displayName,
    tasks: [...candidate.tasks]
  }));
}

function toErrorTaskCandidates(candidates: ComfyTaskSummary[]) {
  return candidates.map(candidate => ({
    id: candidate.id,
    label: candidate.label
  }));
}

function toResolutionErrorEvents(
  resolution: Exclude<WorkflowResolution, { status: 'ready' }>,
  requestId: string
): BackendStreamEvent[] {
  if (resolution.status === 'needs_task') {
    return [
      {
        event: 'error',
        code: 'TASK_REQUIRED',
        message: resolution.message,
        taskCandidates: toErrorTaskCandidates(resolution.candidates),
        modelId: resolution.requestedModel?.id,
        modelName: resolution.requestedModel?.displayName
      },
      { event: 'done', requestId }
    ];
  }

  if (resolution.status === 'needs_model') {
    return [
      {
        event: 'error',
        code: 'MODEL_REQUIRED',
        message: resolution.message,
        candidates: toErrorCandidates(resolution.candidates),
        task: resolution.task
      },
      { event: 'done', requestId }
    ];
  }

  return [
    {
      event: 'error',
      code:
        resolution.code === 'UNKNOWN_MODEL'
          ? 'UNSUPPORTED_MODEL'
          : resolution.code,
      message: resolution.message,
      candidates: toErrorCandidates(resolution.candidates),
      task: resolution.task
    },
    { event: 'done', requestId }
  ];
}

export interface ResolvedWorkflowGraphContext {
  targetWfId: string;
  targetWfName: string;
  targetModelInfo: string;
  targetRaw: ComfyWorkflowRaw;
  targetSnapshot: WorkflowGraphSnapshot;
  linkedAssetCount: number;
}

export function handleCreateWorkflow(
  request: WorkflowAssistRequest,
  intent: string,
  isCompound: boolean,
  services?: FlowLensPackServices,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const catalog = request.workspaceCatalog;
  const events: BackendStreamEvent[] = [];
  const rawIntent = intent.trim();
  const normalizedIntent =
    rawIntent &&
    isCompound &&
    !/(重绘|图生图|视频|i2i|inpaint|video|语音|tts)/.test(rawIntent.toLowerCase())
      ? `${rawIntent} 图生图参考`
      : rawIntent;

  const resolveSpanId = trace?.startStage({
    stageId: 'resolve',
    title: '解析模型与任务',
    input: { intentLength: normalizedIntent.length, isCompound }
  });
  const knowledge = services?.knowledge;
  if (!knowledge) {
    trace?.finishStage(resolveSpanId, {
      status: 'error',
      error: 'ComfyUI 能力目录未加载'
    });
    return [
      {
        event: 'error',
        code: 'KNOWLEDGE_UNAVAILABLE',
        message: 'ComfyUI 能力目录未加载，已拒绝创建工作流。'
      },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const resolution = resolveWorkflowIntent(normalizedIntent, knowledge, {
    explicitModelId: request.workflowOverride?.modelId,
    explicitTask: request.workflowOverride?.task
  });
  if (resolution.status !== 'ready') {
    trace?.finishStage(resolveSpanId, {
      status: 'error',
      error: '工作流意图未能解析到支持的模型与任务'
    });
    return toResolutionErrorEvents(resolution, request.requestId);
  }
  trace?.finishStage(resolveSpanId, {
    status: 'completed',
    summary: `解析模型 ${resolution.model.family} / ${resolution.task}`,
    output: { modelId: resolution.model.id, task: resolution.task }
  });

  const guardSpanId = trace?.startStage({
    stageId: 'guard',
    title: '校验任务定义',
    input: { task: resolution.task }
  });
  const taskDefinition = knowledge.taskById.get(resolution.task);
  if (!taskDefinition) {
    trace?.finishStage(guardSpanId, {
      status: 'error',
      error: `缺少任务定义 ${resolution.task}`
    });
    return [
      {
        event: 'error',
        code: 'WORKFLOW_COMPILE_ERROR',
        message: `ComfyUI 能力目录缺少任务定义「${resolution.task}」，因此没有创建任何内容。`
      },
      { event: 'done', requestId: request.requestId }
    ];
  }
  const params = buildWorkflowParamsFromIntent(normalizedIntent, taskDefinition);
  trace?.finishStage(guardSpanId, {
    status: 'completed',
    summary: '任务定义与参数校验通过',
    output: { task: resolution.task, paramKeys: Object.keys(params).slice(0, 8) }
  });

  const compileSpanId = trace?.startStage({
    stageId: 'compile',
    title: '编译节点拓扑',
    input: { modelId: resolution.model.id, task: resolution.task }
  });
  let compiled: ReturnType<typeof compileWorkflow>;
  try {
    const recipe = findRecipeForModelTask(knowledge, resolution.model.id, resolution.task);
    compiled = compileWorkflow(recipe, resolution.model, params, knowledge);
  } catch (error) {
    trace?.finishStage(compileSpanId, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    });
    return [
      {
        event: 'error',
        code: 'WORKFLOW_COMPILE_ERROR',
        message: `ComfyUI 配方编译失败，因此没有创建任何内容：${
          error instanceof Error ? error.message : String(error)
        }`
      },
      { event: 'done', requestId: request.requestId }
    ];
  }
  trace?.finishStage(compileSpanId, {
    status: 'completed',
    summary: `编译 ${compiled.raw.nodes.length} 节点 / ${compiled.raw.links.length} 连线`,
    output: {
      nodeCount: compiled.raw.nodes.length,
      linkCount: compiled.raw.links.length,
      modelId: resolution.model.id,
      recipeId: compiled.recipeId
    }
  });

  const proposalSpanId = trace?.startStage({
    stageId: 'proposal',
    title: '生成创建提案',
    input: { nodeCount: compiled.raw.nodes.length, isCompound }
  });
  events.push({
    event: 'plan',
    steps: [
      { id: 'c1', title: '解析架构规格并构建 ComfyUI 节点链', status: 'completed' },
      {
        id: 'c2',
        title: isCompound ? '匹配兼容素材并编排链式打开计划' : '校验端口连线与初始文档',
        status: 'completed'
      }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'synthesize_comfy_graph',
    detail: `构建《${compiled.workflowName}》（${compiled.raw.nodes.length} 节点 / ${compiled.raw.links.length} 连线）`
  });

  const actions: WorkflowProposalAction[] = [
    {
      type: 'CREATE_WORKFLOW',
      name: compiled.workflowName,
      description: compiled.description,
      modelInfo: resolution.model.family,
      rawWorkflow: compiled.raw,
      noteMarkdown: compiled.noteMarkdown,
      tags: compiled.tags
    }
  ];

  const matchSpanId = isCompound
    ? trace?.startStage({
        stageId: 'match',
        title: '匹配素材与输入槽位',
        input: { assetCount: catalog?.assets?.length ?? 0 }
      })
    : undefined;
  let matchedAssetId: string | null = null;
  if (isCompound && catalog?.assets && catalog.assets.length > 0) {
    const matchedAsset = findMatchingAsset(rawIntent, catalog.assets, resolution.model.family);
    matchedAssetId = matchedAsset?.id ?? null;
    const inputCandidate = compiled.raw.nodes.find(n =>
      /loadimage|loadaudio|vhs_load|loadvideo/.test((n.type || '').toLowerCase())
    );
    if (matchedAsset) {
      actions.push({
        type: 'LINK_ASSET',
        workflowId: '$LAST_CREATED_WORKFLOW',
        workflowName: compiled.workflowName,
        assetId: matchedAsset.id,
        assetName: matchedAsset.name,
        assetType: matchedAsset.type,
        nodeId: inputCandidate ? String(inputCandidate.id) : undefined,
        nodeTitle: inputCandidate ? inputCandidate.title || inputCandidate.type : undefined,
        paramName: matchedAsset.type === 'audio' ? 'audio' : matchedAsset.type === 'video' ? 'video' : 'image',
        caption: `自动挂载至 ${compiled.workflowName}`
      });
    }
    actions.push({
      type: 'OPEN_WORKFLOW',
      workflowId: '$LAST_CREATED_WORKFLOW',
      workflowName: compiled.workflowName,
      reason: '进入新建画布查看拓扑与已绑定素材'
    });
  }
  if (isCompound) {
    trace?.finishStage(matchSpanId, {
      status: 'completed',
      summary: matchedAssetId ? `匹配素材 ${matchedAssetId}` : '未匹配到素材',
      output: { matchedAssetId, actionCount: actions.length }
    });
  }

  events.push({
    event: 'delta_text',
    text: `已构建 **《${compiled.workflowName}》** 骨架（${compiled.raw.nodes.length} 节点 · ${compiled.raw.links.length} 连线，架构：${resolution.model.family}），确认下方提案即可落库。`
  });
  events.push({
    event: 'proposal',
    summary: `创建骨架工作流《${compiled.workflowName}》`,
    actions
  });
  trace?.finishStage(proposalSpanId, {
    status: 'completed',
    summary: `生成 ${actions.length} 项创建提案`,
    output: { actionCount: actions.length, actionTypes: actions.map(action => action.type) }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleGuidedTour(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const { targetWfId, targetWfName, targetModelInfo, targetRaw, targetSnapshot } = ctx;
  withTracedStage(
    trace,
    {
      stageId: 'scan',
      title: '扫描节点与连线',
      input: { workflowId: targetWfId }
    },
    () => ({
      nodeCount: targetRaw.nodes.length,
      linkCount: targetRaw.links.length
    }),
    result => result
  );
  const chapters = withTracedStage(
    trace,
    {
      stageId: 'chapters',
      title: '生成章节与说明',
      input: { nodeCount: targetRaw.nodes.length }
    },
    () => buildGuidedTourChapters(targetRaw, targetModelInfo),
    result => ({ chapterCount: result.length })
  );
  const focusSpanId = trace?.startStage({
    stageId: 'focus',
    title: '生成导览卡与聚焦提案',
    input: { chapterCount: chapters.length }
  });
  const events: BackendStreamEvent[] = [];

  events.push({
    event: 'plan',
    steps: [
      { id: 'gt1', title: `解析《${targetWfName}》数据流向与执行阶段`, status: 'completed' },
      { id: 'gt2', title: '抽取各章节关键调节旋钮与信号链', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'build_canvas_walkthrough',
    detail: `拆解《${targetWfName}》为 ${chapters.length} 个阶段章节`
  });
  events.push({
    event: 'artifact',
    artifact: {
      kind: 'guided_tour',
      workflowId: targetWfId,
      workflowName: targetWfName,
      chapters
    }
  });
  events.push({
    event: 'delta_text',
    text: `已将 **《${targetWfName}》**（${targetSnapshot.nodeCount} 节点）拆解为 **${chapters.length} 个交互导览章节**。点击下方任意章节或「上一章 / 下一章」，画布将自动**平移框选并聚光高亮**对应子图，屏蔽其余节点干扰。`
  });
  if (chapters.length > 0 && request.snapshot?.workflowId === targetWfId) {
    events.push({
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
    });
  }
  trace?.finishStage(focusSpanId, {
    status: 'completed',
    summary: `生成 ${chapters.length} 章导览卡`,
    output: { chapterCount: chapters.length }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleExtractControls(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const { targetWfId, targetWfName, targetModelInfo, targetRaw, targetSnapshot } = ctx;
  withTracedStage(
    trace,
    {
      stageId: 'scan',
      title: '扫描参数节点',
      input: { workflowId: targetWfId }
    },
    () => ({ nodeCount: targetRaw.nodes.length }),
    result => result
  );
  const surface = withTracedStage(
    trace,
    {
      stageId: 'extract',
      title: '抽取控制面与依赖',
      input: { modelInfo: targetModelInfo, nodeCount: targetRaw.nodes.length }
    },
    () => extractControlSurfaceAndDependencies(targetRaw, targetModelInfo),
    result => ({
      knobCount: result.knobs.length,
      dependencyCount: result.dependencies.length
    })
  );
  const surfaceSpanId = trace?.startStage({
    stageId: 'surface',
    title: '生成控制面卡片',
    input: { knobCount: surface.knobs.length }
  });
  const events: BackendStreamEvent[] = [];

  events.push({
    event: 'plan',
    steps: [
      { id: 'cs1', title: `扫描《${targetWfName}》全部 ${targetSnapshot.nodeCount} 个节点参数`, status: 'completed' },
      { id: 'cs2', title: '提炼模型依赖、显存分级与核心调节面', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'extract_control_surface',
    detail: `识别 ${surface.dependencies.length} 项模型权重 · ${surface.knobs.length} 个高频调节参数`
  });
  events.push({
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
  });
  events.push({
    event: 'delta_text',
    text: `已从 ${targetSnapshot.nodeCount} 个节点中为你提炼出 **${surface.knobs.length} 个核心高频参数面** 与 **${surface.dependencies.length} 项权重依赖**。支持直接在卡片中调整参数并写回画布或导出可执行 JSON。`
  });
  trace?.finishStage(surfaceSpanId, {
    status: 'completed',
    summary: `生成 ${surface.knobs.length} 个参数控件`,
    output: {
      knobCount: surface.knobs.length,
      dependencyCount: surface.dependencies.length
    }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handlePreflightAudit(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const { targetWfId, targetWfName, targetModelInfo, targetRaw, targetSnapshot, linkedAssetCount } = ctx;
  const scanSpanId = trace?.startStage({
    stageId: 'scan',
    title: '扫描图与输入槽位',
    input: {
      workflowId: targetWfId,
      nodeCount: targetRaw.nodes.length,
      linkCount: targetRaw.links.length
    }
  });
  trace?.finishStage(scanSpanId, {
    status: 'completed',
    summary: `${targetRaw.nodes.length} 节点 / ${targetRaw.links.length} 连线`
  });

  const rulesSpanId = trace?.startStage({
    stageId: 'rules',
    title: '执行确定性体检规则',
    input: { modelInfo: targetModelInfo, linkedAssetCount }
  });
  let audit: ReturnType<typeof runPreflightAudit>;
  try {
    audit = runPreflightAudit(targetRaw, targetModelInfo, linkedAssetCount);
  } catch (error) {
    trace?.finishStage(rulesSpanId, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
  trace?.finishStage(rulesSpanId, {
    status: 'completed',
    summary: `执行 ${audit.diagnostics.length} 项规则校验`,
    output: {
      diagnosticCount: audit.diagnostics.length,
      modelFamily: audit.modelFamily,
      quantization: audit.quantization,
      estimatedVramTier: audit.estimatedVramTier
    }
  });

  const reportSpanId = trace?.startStage({
    stageId: 'report',
    title: '生成体检卡与聚焦提案',
    input: { ruleDiagnosticCount: audit.diagnostics.length }
  });
  const issueCount = audit.diagnostics.filter(d => d.severity !== 'ok').length;
  const events: BackendStreamEvent[] = [];

  events.push({
    event: 'plan',
    steps: [
      { id: 'pf1', title: `检查《${targetWfName}》必须端口连线与孤立分支`, status: 'completed' },
      { id: 'pf2', title: '核对加速 LoRA / CFG / 采样步数与显存策略', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'run_preflight_audit',
    detail: `完成 ${audit.diagnostics.length} 项工程规则校验：发现 ${issueCount} 项风险或待优化提示`
  });
  events.push({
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
  });
  events.push({
    event: 'delta_text',
    text:
      issueCount > 0
        ? `体检完成：在 **《${targetWfName}》** 中发现 **${issueCount} 项配置提醒/风险**（详情见下方诊断卡片，点击即可定位至画布对应节点）。`
        : `体检通过：**《${targetWfName}》** 核心连线完整且采样/显存策略匹配良好。`
  });

  const issueNodeIds = Array.from(
    new Set(audit.diagnostics.filter(d => d.severity !== 'ok').flatMap(d => d.nodeIds))
  ).slice(0, 8);
  const report = buildWorkflowAnalysisReport(targetRaw, targetSnapshot, targetWfName, targetModelInfo);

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

  trace?.finishStage(reportSpanId, {
    status: 'completed',
    summary: `生成 1 项体检卡与 ${actions.length} 项提案`,
    output: {
      artifactKind: 'preflight_audit',
      issueCount,
      proposalActions: actions.map(action => action.type)
    }
  });
  events.push({
    event: 'proposal',
    summary: '定位风险节点或沉淀体检档案到备忘',
    actions
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleModifyWorkflow(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  intent: string,
  services?: FlowLensPackServices,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const { targetWfId, targetWfName, targetModelInfo, targetRaw } = ctx;
  let mutation: ReturnType<typeof planWorkflowMutationFromIntent>;
  const trimmedIntent = intent.trim();

  if (!trimmedIntent) {
    return [
      {
        event: 'error',
        code: 'INTENT_REQUIRED',
        message: '请描述要修改或构建的内容，因此没有修改任何画布。'
      },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const intentSpanId = trace?.startStage({
    stageId: 'intent',
    title: '解析改写意图',
    input: { intentLength: trimmedIntent.length }
  });
  trace?.finishStage(intentSpanId, {
    status: 'completed',
    summary: '解析改写意图'
  });

  if (targetRaw.nodes.length === 0) {
    const locateSpanId = trace?.startStage({
      stageId: 'locate',
      title: '定位模型与任务',
      input: { blankCanvas: true }
    });
    const knowledge = services?.knowledge;
    if (!knowledge) {
      trace?.finishStage(locateSpanId, {
        status: 'error',
        error: 'ComfyUI 能力目录未加载'
      });
      return [
        {
          event: 'error',
          code: 'KNOWLEDGE_UNAVAILABLE',
          message: 'ComfyUI 能力目录未加载，已拒绝在空白画布构建工作流。'
        },
        { event: 'done', requestId: request.requestId }
      ];
    }

    const resolution = resolveWorkflowIntent(trimmedIntent, knowledge, {
      explicitModelId: request.workflowOverride?.modelId,
      explicitTask: request.workflowOverride?.task
    });
    if (resolution.status !== 'ready') {
      trace?.finishStage(locateSpanId, {
        status: 'error',
        error: '工作流意图未能解析到支持的模型与任务'
      });
      return toResolutionErrorEvents(resolution, request.requestId);
    }

    const taskDefinition = knowledge.taskById.get(resolution.task);
    if (!taskDefinition) {
      trace?.finishStage(locateSpanId, {
        status: 'error',
        error: `缺少任务定义 ${resolution.task}`
      });
      return [
        {
          event: 'error',
          code: 'WORKFLOW_COMPILE_ERROR',
          message: `ComfyUI 能力目录缺少任务定义「${resolution.task}」，因此没有创建任何内容。`
        },
        { event: 'done', requestId: request.requestId }
      ];
    }
    trace?.finishStage(locateSpanId, {
      status: 'completed',
      summary: `解析模型 ${resolution.model.family} / ${resolution.task}`,
      output: { modelId: resolution.model.id, task: resolution.task }
    });

    let compiled: ReturnType<typeof compileWorkflow>;
    const patchSpanId = trace?.startStage({
      stageId: 'patch',
      title: '编译节点拓扑与补丁',
      input: { modelId: resolution.model.id, task: resolution.task }
    });
    try {
      compiled = compileWorkflow(
        findRecipeForModelTask(knowledge, resolution.model.id, resolution.task),
        resolution.model,
        buildWorkflowParamsFromIntent(trimmedIntent, taskDefinition),
        knowledge
      );
    } catch (error) {
      trace?.finishStage(patchSpanId, {
        status: 'error',
        error: error instanceof Error ? error.message : String(error)
      });
      return [
        {
          event: 'error',
          code: 'WORKFLOW_COMPILE_ERROR',
          message: `ComfyUI 配方编译失败，因此没有创建任何内容：${
            error instanceof Error ? error.message : String(error)
          }`
        },
        { event: 'done', requestId: request.requestId }
      ];
    }
    trace?.finishStage(patchSpanId, {
      status: 'completed',
      summary: `编译 ${compiled.raw.nodes.length} 节点 / ${compiled.raw.links.length} 连线`,
      output: {
        nodeCount: compiled.raw.nodes.length,
        linkCount: compiled.raw.links.length
      }
    });
    const chainSummary = compiled.raw.nodes
      .map(node => `#${node.id} ${node.title || node.type}`)
      .join(' → ');

    mutation = {
      patchedRaw: compiled.raw,
      summaryTitle: `在空白画布构建「${compiled.workflowName}」`,
      operationsSummary: [
        `按能力目录配方装配 ${resolution.model.family} 核心链路（共 ${compiled.raw.nodes.length} 节点 / ${compiled.raw.links.length} 连线）`,
        `节点拓扑：${chainSummary}`
      ],
      highlightedNodeIds: compiled.raw.nodes.map(node => String(node.id))
    };
  } else {
    withTracedStage(
      trace,
      {
        stageId: 'locate',
        title: '定位节点与端口',
        input: { nodeCount: targetRaw.nodes.length }
      },
      () => targetRaw.nodes.length,
      nodeCount => ({ nodeCount })
    );
    mutation = withTracedStage(
      trace,
      {
        stageId: 'patch',
        title: '生成并校验补丁',
        input: { nodeCount: targetRaw.nodes.length, intentLength: trimmedIntent.length }
      },
      () => planWorkflowMutationFromIntent(targetRaw, targetModelInfo, trimmedIntent),
      result => ({
        summaryTitle: result.summaryTitle,
        nodeCount: result.patchedRaw.nodes.length,
        operationsSummary: result.operationsSummary.slice(0, 4)
      })
    );
  }
  const proposalSpanId = trace?.startStage({
    stageId: 'proposal',
    title: '生成改写提案',
    input: { nodeCount: targetRaw.nodes.length }
  });
  const events: BackendStreamEvent[] = [];

  events.push({
    event: 'plan',
    steps: [
      { id: 'mod1', title: `解析《${targetWfName}》当前拓扑与上下游端口`, status: 'completed' },
      { id: 'mod2', title: '生成无损节点增改补丁并校验连线合法性', status: 'completed' }
    ]
  });
  events.push({
    event: 'tool_call',
    toolName: 'patch_workflow_graph',
    detail: `${mutation.summaryTitle}（节点 ${targetRaw.nodes.length} → ${mutation.patchedRaw.nodes.length}）`
  });
  events.push({
    event: 'delta_text',
    text: [
      `已为 **《${targetWfName}》** 规划好局部画布改写方案（**${mutation.summaryTitle}**）：`,
      '',
      ...mutation.operationsSummary.map(op => `- ${op}`),
      '',
      '点击下方 **「应用画布改写」** 后节点与连线将实时生效并聚光定位，支持随时一键撤销回滚至原状。'
    ].join('\n')
  });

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

  events.push({
    event: 'proposal',
    summary: `${mutation.summaryTitle}（${targetRaw.nodes.length} → ${mutation.patchedRaw.nodes.length} 节点）`,
    actions
  });
  trace?.finishStage(proposalSpanId, {
    status: 'completed',
    summary: `生成 ${actions.length} 项改写提案`,
    output: { actionCount: actions.length }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}

export function handleSemanticGroup(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  includeFullReport: boolean,
  trace?: WorkflowTraceHooks
): BackendStreamEvent[] {
  const { targetWfId, targetWfName, targetModelInfo, targetRaw, targetSnapshot } = ctx;
  const semantics = withTracedStage(
    trace,
    {
      stageId: 'classify',
      title: '按阶段分类节点',
      input: { nodeCount: targetRaw.nodes.length }
    },
    () => classifyAndGroupWorkflow(targetRaw),
    result => ({ assignmentCount: result.assignments.length })
  );
  const report = withTracedStage(
    trace,
    {
      stageId: 'group',
      title: '生成排他分组与报告',
      input: { assignmentCount: semantics.assignments.length }
    },
    () => buildWorkflowAnalysisReport(targetRaw, targetSnapshot, targetWfName, targetModelInfo),
    result => ({
      suggestedTagCount: result.suggestedTags.length,
      markdownLength: result.markdownNote.length
    })
  );
  const proposalSpanId = trace?.startStage({
    stageId: 'proposal',
    title: '生成分组提案',
    input: { assignmentCount: semantics.assignments.length }
  });
  const events: BackendStreamEvent[] = [];

  events.push({
    event: 'tool_call',
    toolName: 'submit_group_plan',
    detail: `划分 ${semantics.assignments.length} 个防重叠语义阶段`
  });
  events.push({
    event: 'delta_text',
    text: `已规划 **${semantics.assignments.length}** 个防重叠语义阶段分组（${semantics.assignments.map(g => g.title).join(' → ')}），应用后可随时撤销。`
  });

  const actions: WorkflowProposalAction[] = [
    {
      type: 'ASSIGN_GROUPS',
      workflowId: targetWfId,
      assignments: semantics.assignments,
      rationale: '按 ComfyUI 执行阶段自动划分并防重叠重排'
    }
  ];
  if (includeFullReport) {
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

  events.push({
    event: 'proposal',
    summary: `语义分组重排《${targetWfName}》`,
    actions
  });
  trace?.finishStage(proposalSpanId, {
    status: 'completed',
    summary: `生成 ${semantics.assignments.length} 组、${actions.length} 项提案`,
    output: {
      assignmentCount: semantics.assignments.length,
      proposalActionCount: actions.length
    }
  });
  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
