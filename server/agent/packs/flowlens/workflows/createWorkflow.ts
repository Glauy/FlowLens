/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens workflow creation (`create_workflow` /
 * `compound_create_and_link`) executed by the Governance Workflow Engine.
 */

import type {
  BackendStreamEvent,
  WorkflowAssistRequest,
  WorkflowProposalAction
} from '../../../../../src/lib/backend/protocol.ts';
import type {
  AgentWorkflowDefinition,
  WorkflowStageHandler
} from '../../../../../packages/agent-governance/src/index.ts';
import { findMatchingAsset } from '../tools/comfyIntentHelpers.ts';
import {
  compileWorkflow,
  findRecipeForModelTask,
  type CompileWorkflowParams
} from '../knowledge/compiler.ts';
import { buildWorkflowParamsFromIntent } from '../knowledge/params.ts';
import { resolveWorkflowIntent } from '../knowledge/resolver.ts';
import { toResolutionErrorEvents } from '../knowledge/resolutionErrors.ts';
import type {
  ComfyKnowledgeCatalog,
  WorkflowResolution
} from '../knowledge/types.ts';
import type { FlowLensPackServices } from '../packServices.ts';
import type { WorkflowTraceHooks } from '../workflowTrace.ts';
import { runFlowLensWorkflow } from './workflowRunner.ts';

interface CreateWorkflowDefinitionInput {
  id: 'create_workflow' | 'compound_create_and_link';
  title: string;
  description: string;
  proposalStageTitle: string;
  proposalTypes: string[];
}

function createWorkflowDefinition(
  input: CreateWorkflowDefinitionInput
): AgentWorkflowDefinition {
  const isCompound = input.id === 'compound_create_and_link';
  const stages: AgentWorkflowDefinition['stages'] = [
    {
      id: 'resolve',
      title: '解析模型与任务',
      kind: 'deterministic',
      handler: 'create.resolve'
    },
    {
      id: 'guard',
      title: '校验任务定义',
      kind: 'deterministic',
      handler: 'create.guard',
      dependsOn: ['resolve']
    },
    {
      id: 'compile',
      title: '编译节点拓扑',
      kind: 'deterministic',
      handler: 'create.compile',
      dependsOn: ['guard']
    }
  ];
  if (isCompound) {
    stages.push({
      id: 'match',
      title: '匹配素材与输入槽位',
      kind: 'deterministic',
      handler: 'create.match',
      dependsOn: ['compile']
    });
  }
  stages.push({
    id: 'proposal',
    title: input.proposalStageTitle,
    kind: 'deterministic',
    handler: 'create.proposal',
    dependsOn: [isCompound ? 'match' : 'compile']
  });

  return {
    schemaVersion: '1.0',
    id: input.id,
    version: '1.0.0',
    title: input.title,
    description: input.description,
    stages,
    completion: {
      requiredStages: stages.map(stage => stage.id),
      requiredArtifacts: [],
      requiredChecks: ['create_proposal_emitted']
    },
    output: {
      artifacts: [],
      proposals: input.proposalTypes,
      text: true
    }
  };
}

export const CREATE_WORKFLOW_DEFINITION = createWorkflowDefinition({
  id: 'create_workflow',
  title: '创建标准骨架工作流',
  description: '解析模型与任务，经过 ComfyUI 能力目录 resolver / compiler 生成骨架提案。',
  proposalStageTitle: '生成创建提案',
  proposalTypes: ['CREATE_WORKFLOW']
});

export const COMPOUND_CREATE_LINK_WORKFLOW = createWorkflowDefinition({
  id: 'compound_create_and_link',
  title: '创建并绑定素材',
  description: '创建标准骨架工作流后，自动匹配素材并生成绑定提案。',
  proposalStageTitle: '生成创建与绑定提案',
  proposalTypes: ['CREATE_WORKFLOW', 'LINK_ASSET', 'OPEN_WORKFLOW']
});

type ReadyResolution = Extract<WorkflowResolution, { status: 'ready' }>;
type CompiledWorkflowResult = ReturnType<typeof compileWorkflow>;

interface ResolveOutput {
  resolution: ReadyResolution;
}

interface GuardOutput {
  params: CompileWorkflowParams;
}

interface CompileOutput {
  compiled: CompiledWorkflowResult;
}

interface MatchOutput {
  matchedAssetId: string | null;
  matchActions: WorkflowProposalAction[];
}

interface ProposalOutput {
  actionCount: number;
  actionTypes: string[];
}

function readResolveOutput(outputs: Record<string, unknown>): ResolveOutput {
  const output = outputs.resolve as Partial<ResolveOutput> | undefined;
  if (!output?.resolution) {
    throw new Error('创建流程解析阶段未产出模型与任务结果');
  }
  return { resolution: output.resolution };
}

function readGuardOutput(outputs: Record<string, unknown>): GuardOutput {
  const output = outputs.guard as Partial<GuardOutput> | undefined;
  if (!output?.params) {
    throw new Error('创建流程校验阶段未产出编译参数');
  }
  return { params: output.params };
}

function readCompileOutput(outputs: Record<string, unknown>): CompileOutput {
  const output = outputs.compile as Partial<CompileOutput> | undefined;
  if (!output?.compiled) {
    throw new Error('创建流程编译阶段未产出节点拓扑');
  }
  return { compiled: output.compiled };
}

function readMatchOutput(outputs: Record<string, unknown>): MatchOutput {
  const output = outputs.match as Partial<MatchOutput> | undefined;
  if (!output) {
    throw new Error('创建流程素材匹配阶段未产出匹配结果');
  }
  return {
    matchedAssetId: output.matchedAssetId ?? null,
    matchActions: Array.isArray(output.matchActions) ? output.matchActions : []
  };
}

export async function handleCreateWorkflow(
  request: WorkflowAssistRequest,
  intent: string,
  isCompound: boolean,
  services?: FlowLensPackServices,
  trace?: WorkflowTraceHooks
): Promise<BackendStreamEvent[]> {
  const catalog = request.workspaceCatalog;
  const events: BackendStreamEvent[] = [];
  const rawIntent = intent.trim();
  const normalizedIntent =
    rawIntent &&
    isCompound &&
    !/(重绘|图生图|视频|i2i|inpaint|video|语音|tts)/.test(rawIntent.toLowerCase())
      ? `${rawIntent} 图生图参考`
      : rawIntent;
  const workflow = isCompound
    ? COMPOUND_CREATE_LINK_WORKFLOW
    : CREATE_WORKFLOW_DEFINITION;

  let knowledge: ComfyKnowledgeCatalog | undefined;
  let failureEvents: BackendStreamEvent[] | undefined;

  const fail = (streamEvents: BackendStreamEvent[], traceMessage: string): never => {
    failureEvents = streamEvents;
    throw new Error(traceMessage);
  };

  const requireKnowledge = (): ComfyKnowledgeCatalog => {
    const resolved = services?.knowledge;
    if (!resolved) {
      return fail(
        [
          {
            event: 'error',
            code: 'KNOWLEDGE_UNAVAILABLE',
            message: 'ComfyUI 能力目录未加载，已拒绝创建工作流。'
          },
          { event: 'done', requestId: request.requestId }
        ],
        'ComfyUI 能力目录未加载'
      );
    }
    return resolved;
  };

  const handlers: Record<string, WorkflowStageHandler> = {
    'create.resolve': () => {
      knowledge = requireKnowledge();
      const resolution = resolveWorkflowIntent(normalizedIntent, knowledge, {
        explicitModelId: request.workflowOverride?.modelId,
        explicitTask: request.workflowOverride?.task
      });
      if (resolution.status !== 'ready') {
        return fail(
          toResolutionErrorEvents(resolution, request.requestId),
          '工作流意图未能解析到支持的模型与任务'
        );
      }
      const output: ResolveOutput = { resolution };
      return { output };
    },
    'create.guard': context => {
      const { resolution } = readResolveOutput(context.outputs);
      const taskDefinition = requireKnowledge().taskById.get(resolution.task);
      if (!taskDefinition) {
        return fail(
          [
            {
              event: 'error',
              code: 'WORKFLOW_COMPILE_ERROR',
              message: `ComfyUI 能力目录缺少任务定义「${resolution.task}」，因此没有创建任何内容。`
            },
            { event: 'done', requestId: request.requestId }
          ],
          `缺少任务定义 ${resolution.task}`
        );
      }
      const params = buildWorkflowParamsFromIntent(normalizedIntent, taskDefinition);
      const output: GuardOutput = { params };
      return { output };
    },
    'create.compile': context => {
      const { resolution } = readResolveOutput(context.outputs);
      const { params } = readGuardOutput(context.outputs);
      const activeKnowledge = requireKnowledge();
      try {
        const recipe = findRecipeForModelTask(
          activeKnowledge,
          resolution.model.id,
          resolution.task
        );
        const compiled = compileWorkflow(
          recipe,
          resolution.model,
          params,
          activeKnowledge
        );
        const output: CompileOutput = { compiled };
        return { output };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return fail(
          [
            {
              event: 'error',
              code: 'WORKFLOW_COMPILE_ERROR',
              message: `ComfyUI 配方编译失败，因此没有创建任何内容：${message}`
            },
            { event: 'done', requestId: request.requestId }
          ],
          message
        );
      }
    },
    'create.match': context => {
      const { resolution } = readResolveOutput(context.outputs);
      const { compiled } = readCompileOutput(context.outputs);
      const assets = catalog?.assets;
      let matchedAssetId: string | null = null;
      const matchActions: WorkflowProposalAction[] = [];

      if (assets && assets.length > 0) {
        const matchedAsset = findMatchingAsset(
          rawIntent,
          assets,
          resolution.model.family
        );
        matchedAssetId = matchedAsset?.id ?? null;
        const inputCandidate = compiled.raw.nodes.find(node =>
          /loadimage|loadaudio|vhs_load|loadvideo/.test(
            (node.type || '').toLowerCase()
          )
        );
        if (matchedAsset) {
          matchActions.push({
            type: 'LINK_ASSET',
            workflowId: '$LAST_CREATED_WORKFLOW',
            workflowName: compiled.workflowName,
            assetId: matchedAsset.id,
            assetName: matchedAsset.name,
            assetType: matchedAsset.type,
            nodeId: inputCandidate ? String(inputCandidate.id) : undefined,
            nodeTitle: inputCandidate
              ? inputCandidate.title || inputCandidate.type
              : undefined,
            paramName:
              matchedAsset.type === 'audio'
                ? 'audio'
                : matchedAsset.type === 'video'
                  ? 'video'
                  : 'image',
            caption: `自动挂载至 ${compiled.workflowName}`
          });
        }
        matchActions.push({
          type: 'OPEN_WORKFLOW',
          workflowId: '$LAST_CREATED_WORKFLOW',
          workflowName: compiled.workflowName,
          reason: '进入新建画布查看拓扑与已绑定素材'
        });
      }

      const output: MatchOutput = { matchedAssetId, matchActions };
      return { output };
    },
    'create.proposal': context => {
      const { resolution } = readResolveOutput(context.outputs);
      const { compiled } = readCompileOutput(context.outputs);
      const matchOutput = isCompound ? readMatchOutput(context.outputs) : undefined;
      const actions: WorkflowProposalAction[] = [
        {
          type: 'CREATE_WORKFLOW',
          name: compiled.workflowName,
          description: compiled.description,
          modelInfo: resolution.model.family,
          rawWorkflow: compiled.raw,
          noteMarkdown: compiled.noteMarkdown,
          tags: compiled.tags
        },
        ...(matchOutput?.matchActions ?? [])
      ];

      events.push({
        event: 'plan',
        steps: [
          {
            id: 'c1',
            title: '解析架构规格并构建 ComfyUI 节点链',
            status: 'completed'
          },
          {
            id: 'c2',
            title: isCompound
              ? '匹配兼容素材并编排链式打开计划'
              : '校验端口连线与初始文档',
            status: 'completed'
          }
        ]
      });
      events.push({
        event: 'tool_call',
        toolName: 'synthesize_comfy_graph',
        detail: `构建《${compiled.workflowName}》（${compiled.raw.nodes.length} 节点 / ${compiled.raw.links.length} 连线）`
      });
      events.push({
        event: 'delta_text',
        text: `已构建 **《${compiled.workflowName}》** 骨架（${compiled.raw.nodes.length} 节点 · ${compiled.raw.links.length} 连线，架构：${resolution.model.family}），确认下方提案即可落库。`
      });
      events.push({
        event: 'proposal',
        summary: `创建骨架工作流《${compiled.workflowName}》`,
        actions
      });

      const output: ProposalOutput = {
        actionCount: actions.length,
        actionTypes: actions.map(action => action.type)
      };
      return {
        proposals: actions.map(action => ({
          schemaVersion: '1.0',
          type: action.type,
          risk: action.type === 'CREATE_WORKFLOW' ? ('medium' as const) : ('low' as const),
          requiresConfirmation: true,
          payload: action
        })),
        checks: [
          {
            id: 'create_proposal_emitted',
            status: actions.length > 0 ? 'pass' : 'fail',
            detail: `生成 ${actions.length} 项创建提案`
          }
        ],
        output
      };
    }
  };

  const run = await runFlowLensWorkflow({
    workflow,
    handlers,
    trace,
    taskId: request.requestId,
    input: {
      intentLength: normalizedIntent.length,
      isCompound,
      workflowId: request.workflowId ?? null
    },
    ...(services?.knowledge
      ? { versions: { knowledge: services.knowledge.knowledgeVersion } }
      : {}),
    stageTrace: {
      resolve: {
        input: () => ({
          intentLength: normalizedIntent.length,
          isCompound
        }),
        finish: (_context, result) => {
          const resolution = (result.output as Partial<ResolveOutput> | undefined)
            ?.resolution;
          if (!resolution) return {};
          return {
            summary: `解析模型 ${resolution.model.family} / ${resolution.task}`,
            output: {
              modelId: resolution.model.id,
              task: resolution.task
            }
          };
        }
      },
      guard: {
        input: context => ({
          task: readResolveOutput(context.outputs).resolution.task
        }),
        finish: (context, result) => {
          const { resolution } = readResolveOutput(context.outputs);
          const params = (result.output as Partial<GuardOutput> | undefined)?.params;
          return {
            summary: '任务定义与参数校验通过',
            output: {
              task: resolution.task,
              paramKeys: Object.keys(params ?? {}).slice(0, 8)
            }
          };
        }
      },
      compile: {
        input: context => {
          const { resolution } = readResolveOutput(context.outputs);
          return {
            modelId: resolution.model.id,
            task: resolution.task
          };
        },
        finish: (_context, result) => {
          const compiled = (result.output as Partial<CompileOutput> | undefined)
            ?.compiled;
          if (!compiled) return {};
          return {
            summary: `编译 ${compiled.raw.nodes.length} 节点 / ${compiled.raw.links.length} 连线`,
            output: {
              nodeCount: compiled.raw.nodes.length,
              linkCount: compiled.raw.links.length,
              modelId: compiled.modelId,
              recipeId: compiled.recipeId,
              knowledgeVersion: compiled.knowledgeVersion
            }
          };
        }
      },
      match: {
        input: () => ({ assetCount: catalog?.assets?.length ?? 0 }),
        finish: (_context, result) => {
          const output = result.output as Partial<MatchOutput> | undefined;
          if (!output) return {};
          const matchedAssetId = output.matchedAssetId ?? null;
          return {
            summary: matchedAssetId ? `匹配素材 ${matchedAssetId}` : '未匹配到素材',
            output: {
              matchedAssetId,
              actionCount: 1 + (output.matchActions?.length ?? 0)
            }
          };
        }
      },
      proposal: {
        input: context => {
          const { compiled } = readCompileOutput(context.outputs);
          return {
            nodeCount: compiled.raw.nodes.length,
            isCompound
          };
        },
        finish: (_context, result) => {
          const output = result.output as Partial<ProposalOutput> | undefined;
          if (!output) return {};
          return {
            summary: `生成 ${output.actionCount ?? 0} 项创建提案`,
            output: {
              actionCount: output.actionCount,
              actionTypes: output.actionTypes
            }
          };
        }
      }
    }
  });

  if (run.task.status !== 'verified') {
    if (failureEvents) return failureEvents;
    throw new Error(
      run.task.error?.message ||
        `工作流 ${workflow.id} 未通过完成校验（状态 ${run.task.status}）`
    );
  }

  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
