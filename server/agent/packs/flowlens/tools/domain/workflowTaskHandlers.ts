/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../../../../src/types/workflow.ts';
import { classifyAndGroupWorkflow } from '../../../../../../src/lib/workflowOrganizer/index.ts';
import { planWorkflowMutationFromIntent } from '../../../../../../src/lib/backend/comfyGraphMutator.ts';
import {
  buildGuidedTourChapters,
  extractControlSurfaceAndDependencies
} from '../../../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
import type {
  BackendStreamEvent,
  WorkflowAssistRequest,
  WorkflowGraphSnapshot,
  WorkflowProposalAction
} from '../../../../../../src/lib/backend/protocol.ts';
import { compileWorkflow, findRecipeForModelTask } from '../../knowledge/compiler.ts';
import { buildWorkflowParamsFromIntent } from '../../knowledge/params.ts';
import { resolveWorkflowIntent } from '../../knowledge/resolver.ts';
import { toResolutionErrorEvents } from '../../knowledge/resolutionErrors.ts';
import type { FlowLensPackServices } from '../../packServices.ts';
import {
  withTracedStage,
  type WorkflowTraceHooks
} from '../../workflowTrace.ts';

export interface ResolvedWorkflowGraphContext {
  targetWfId: string;
  targetWfName: string;
  targetModelInfo: string;
  targetRaw: ComfyWorkflowRaw;
  targetSnapshot: WorkflowGraphSnapshot;
  linkedAssetCount: number;
}

export { handleCreateWorkflow } from '../../workflows/createWorkflow.ts';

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

export { handlePreflightAudit } from '../../workflows/preflightAuditWorkflow.ts';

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

export { handleSemanticGroup } from '../../workflows/semanticGroupWorkflow.ts';
