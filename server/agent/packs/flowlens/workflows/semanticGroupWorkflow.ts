/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens semantic grouping workflows (`semantic_group` /
 * `compound_full_organize`) executed by the Governance Workflow Engine.
 */

import {
  classifyAndGroupWorkflow,
  type SemanticGroupAssignment
} from '../../../../../src/lib/workflowOrganizer/index.ts';
import type {
  BackendStreamEvent,
  WorkflowAssistRequest,
  WorkflowProposalAction
} from '../../../../../src/lib/backend/protocol.ts';
import type {
  AgentWorkflowDefinition,
  WorkflowStageHandler
} from '../../../../../packages/agent-governance/src/index.ts';
import type { WorkflowTraceHooks } from '../workflowTrace.ts';
import { buildWorkflowAnalysisReport } from '../tools/domain/sharedHelpers.ts';
import type { ResolvedWorkflowGraphContext } from '../tools/domain/workflowTaskHandlers.ts';
import { runFlowLensWorkflow } from './workflowRunner.ts';

interface SemanticWorkflowDefinitionInput {
  id: 'semantic_group' | 'compound_full_organize';
  title: string;
  description: string;
  stageTitles: {
    classify: string;
    group: string;
    proposal: string;
  };
  proposalTypes: string[];
}

function createSemanticWorkflowDefinition(
  input: SemanticWorkflowDefinitionInput
): AgentWorkflowDefinition {
  return {
    schemaVersion: '1.0',
    id: input.id,
    version: '1.0.0',
    title: input.title,
    description: input.description,
    stages: [
      {
        id: 'classify',
        title: input.stageTitles.classify,
        kind: 'deterministic',
        handler: 'semantic.classify'
      },
      {
        id: 'group',
        title: input.stageTitles.group,
        kind: 'deterministic',
        handler: 'semantic.group',
        dependsOn: ['classify']
      },
      {
        id: 'proposal',
        title: input.stageTitles.proposal,
        kind: 'deterministic',
        handler: 'semantic.proposal',
        dependsOn: ['group']
      }
    ],
    completion: {
      requiredStages: ['classify', 'group', 'proposal'],
      requiredArtifacts: [],
      requiredChecks: ['group_plan_emitted']
    },
    output: {
      artifacts: [],
      proposals: input.proposalTypes,
      text: true
    }
  };
}

export const SEMANTIC_GROUP_WORKFLOW = createSemanticWorkflowDefinition({
  id: 'semantic_group',
  title: '阶段分组与防重叠排版',
  description: '按 ComfyUI 执行阶段做确定性分组，输出 ASSIGN_GROUPS 提案。',
  stageTitles: {
    classify: '按阶段分类节点',
    group: '生成排他分组与报告',
    proposal: '生成分组提案'
  },
  proposalTypes: ['ASSIGN_GROUPS']
});

export const COMPOUND_FULL_ORGANIZE_WORKFLOW = createSemanticWorkflowDefinition({
  id: 'compound_full_organize',
  title: '分组、报告与标签一条龙',
  description: '阶段分组、工程分析报告与标签建议组合输出。',
  stageTitles: {
    classify: '按阶段分类节点',
    group: '生成排他分组与报告',
    proposal: '生成分组、报告与标签提案'
  },
  proposalTypes: ['ASSIGN_GROUPS', 'DRAFT_NOTE', 'SUGGEST_TAGS']
});

interface SemanticClassifyOutput {
  assignments: SemanticGroupAssignment[];
}

type SemanticReport = ReturnType<typeof buildWorkflowAnalysisReport>;

interface SemanticReportOutput {
  report: SemanticReport;
}

interface SemanticProposalOutput {
  assignmentCount: number;
  proposalActionCount: number;
}

function readClassifyOutput(outputs: Record<string, unknown>): SemanticClassifyOutput {
  const output = outputs.classify as Partial<SemanticClassifyOutput> | undefined;
  if (!output || !Array.isArray(output.assignments)) {
    throw new Error('语义分组分类阶段未产出合法分组结果');
  }
  return { assignments: output.assignments };
}

function readReportOutput(outputs: Record<string, unknown>): SemanticReportOutput {
  const output = outputs.group as Partial<SemanticReportOutput> | undefined;
  if (!output?.report) {
    throw new Error('语义分组阶段未产出工程分析报告');
  }
  return { report: output.report };
}

export async function handleSemanticGroup(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  includeFullReport: boolean,
  trace?: WorkflowTraceHooks
): Promise<BackendStreamEvent[]> {
  const { targetWfId, targetWfName, targetModelInfo, targetRaw, targetSnapshot } = ctx;
  const workflow = includeFullReport
    ? COMPOUND_FULL_ORGANIZE_WORKFLOW
    : SEMANTIC_GROUP_WORKFLOW;
  const events: BackendStreamEvent[] = [];

  const handlers: Record<string, WorkflowStageHandler> = {
    'semantic.classify': () => {
      const semantics = classifyAndGroupWorkflow(targetRaw);
      const output: SemanticClassifyOutput = { assignments: semantics.assignments };
      return { output };
    },
    'semantic.group': () => {
      const report = buildWorkflowAnalysisReport(
        targetRaw,
        targetSnapshot,
        targetWfName,
        targetModelInfo
      );
      const output: SemanticReportOutput = { report };
      return { output };
    },
    'semantic.proposal': context => {
      const { assignments } = readClassifyOutput(context.outputs);
      const { report } = readReportOutput(context.outputs);
      events.push({
        event: 'tool_call',
        toolName: 'submit_group_plan',
        detail: `划分 ${assignments.length} 个防重叠语义阶段`
      });
      events.push({
        event: 'delta_text',
        text: `已规划 **${assignments.length}** 个防重叠语义阶段分组（${assignments.map(group => group.title).join(' → ')}），应用后可随时撤销。`
      });

      const actions: WorkflowProposalAction[] = [
        {
          type: 'ASSIGN_GROUPS',
          workflowId: targetWfId,
          assignments,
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

      const output: SemanticProposalOutput = {
        assignmentCount: assignments.length,
        proposalActionCount: actions.length
      };
      return {
        proposals: actions.map(action => ({
          schemaVersion: '1.0',
          type: action.type,
          risk: 'low' as const,
          requiresConfirmation: true,
          payload: action
        })),
        checks: [
          {
            id: 'group_plan_emitted',
            status: actions.length > 0 ? 'pass' : 'fail',
            detail: `生成 ${actions.length} 项分组/整理提案`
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
      workflowId: targetWfId,
      nodeCount: targetRaw.nodes.length,
      includeFullReport
    },
    stageTrace: {
      classify: {
        input: () => ({ nodeCount: targetRaw.nodes.length }),
        finish: (_context, result) => ({
          output: {
            assignmentCount:
              (result.output as Partial<SemanticClassifyOutput> | undefined)?.assignments
                ?.length ?? 0
          }
        })
      },
      group: {
        input: context => ({
          assignmentCount: readClassifyOutput(context.outputs).assignments.length
        }),
        finish: (_context, result) => {
          const report = (result.output as Partial<SemanticReportOutput> | undefined)
            ?.report;
          if (!report) return {};
          return {
            output: {
              suggestedTagCount: report.suggestedTags.length,
              markdownLength: report.markdownNote.length
            }
          };
        }
      },
      proposal: {
        input: context => ({
          assignmentCount: readClassifyOutput(context.outputs).assignments.length
        }),
        finish: (_context, result) => {
          const output = result.output as Partial<SemanticProposalOutput> | undefined;
          if (!output) return {};
          return {
            summary: `生成 ${output.assignmentCount ?? 0} 组、${output.proposalActionCount ?? 0} 项提案`,
            output: {
              assignmentCount: output.assignmentCount,
              proposalActionCount: output.proposalActionCount
            }
          };
        }
      }
    }
  });

  if (run.task.status !== 'verified') {
    throw new Error(
      run.task.error?.message ||
        `工作流 ${workflow.id} 未通过完成校验（状态 ${run.task.status}）`
    );
  }

  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
