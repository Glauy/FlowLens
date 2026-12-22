/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens `preflight_audit` workflow definition and stage handlers.
 *
 * The workflow is declarative data executed by the generic Governance Workflow
 * Engine; product-specific audit rules and report construction stay in pack
 * handlers. Engine completion verifies the required stages and artifact.
 */

import { runPreflightAudit } from '../../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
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

export const PREFLIGHT_AUDIT_WORKFLOW: AgentWorkflowDefinition = {
  schemaVersion: '1.0',
  id: 'preflight_audit',
  version: '1.0.0',
  title: '运行前体检',
  description: '扫描工作流图与输入槽位，执行确定性体检规则，并生成体检卡与聚焦提案。',
  stages: [
    {
      id: 'scan',
      title: '扫描图与输入槽位',
      kind: 'deterministic',
      handler: 'preflight.scan'
    },
    {
      id: 'rules',
      title: '执行确定性体检规则',
      kind: 'deterministic',
      handler: 'preflight.rules',
      dependsOn: ['scan']
    },
    {
      id: 'report',
      title: '生成体检卡与聚焦提案',
      kind: 'deterministic',
      handler: 'preflight.report',
      dependsOn: ['rules']
    }
  ],
  completion: {
    requiredStages: ['scan', 'rules', 'report'],
    requiredArtifacts: ['preflight_audit'],
    requiredChecks: []
  },
  output: {
    artifacts: ['preflight_audit'],
    proposals: ['FOCUS_NODES', 'DRAFT_NOTE'],
    text: true
  }
};

type PreflightAuditResult = ReturnType<typeof runPreflightAudit>;

interface PreflightRulesOutput {
  audit: PreflightAuditResult;
}

interface PreflightReportOutput {
  artifactKind: 'preflight_audit';
  issueCount: number;
  proposalActions: string[];
}

function readRulesAudit(
  outputs: Record<string, unknown>
): PreflightAuditResult | undefined {
  const output = outputs.rules as Partial<PreflightRulesOutput> | undefined;
  return output?.audit;
}

export async function handlePreflightAudit(
  request: WorkflowAssistRequest,
  ctx: ResolvedWorkflowGraphContext,
  trace?: WorkflowTraceHooks
): Promise<BackendStreamEvent[]> {
  const {
    targetWfId,
    targetWfName,
    targetModelInfo,
    targetRaw,
    targetSnapshot,
    linkedAssetCount
  } = ctx;
  const events: BackendStreamEvent[] = [];

  const handlers: Record<string, WorkflowStageHandler> = {
    'preflight.scan': () => ({
      output: {
        nodeCount: targetRaw.nodes.length,
        linkCount: targetRaw.links.length
      }
    }),
    'preflight.rules': () => {
      const audit = runPreflightAudit(targetRaw, targetModelInfo, linkedAssetCount);
      const output: PreflightRulesOutput = { audit };
      return { output };
    },
    'preflight.report': context => {
      const audit = readRulesAudit(context.outputs);
      if (!audit) {
        throw new Error('体检规则阶段未产出审计结果');
      }

      const issueCount = audit.diagnostics.filter(
        diagnostic => diagnostic.severity !== 'ok'
      ).length;
      const artifact = {
        kind: 'preflight_audit' as const,
        workflowId: targetWfId,
        workflowName: targetWfName,
        modelFamily: audit.modelFamily,
        quantization: audit.quantization,
        estimatedVramTier: audit.estimatedVramTier,
        diagnostics: audit.diagnostics,
        dependencies: audit.dependencies
      };

      events.push({
        event: 'plan',
        steps: [
          {
            id: 'pf1',
            title: `检查《${targetWfName}》必须端口连线与孤立分支`,
            status: 'completed'
          },
          {
            id: 'pf2',
            title: '核对加速 LoRA / CFG / 采样步数与显存策略',
            status: 'completed'
          }
        ]
      });
      events.push({
        event: 'tool_call',
        toolName: 'run_preflight_audit',
        detail: `完成 ${audit.diagnostics.length} 项工程规则校验：发现 ${issueCount} 项风险或待优化提示`
      });
      events.push({ event: 'artifact', artifact });
      events.push({
        event: 'delta_text',
        text:
          issueCount > 0
            ? `体检完成：在 **《${targetWfName}》** 中发现 **${issueCount} 项配置提醒/风险**（详情见下方诊断卡片，点击即可定位至画布对应节点）。`
            : `体检通过：**《${targetWfName}》** 核心连线完整且采样/显存策略匹配良好。`
      });

      const issueNodeIds = Array.from(
        new Set(
          audit.diagnostics
            .filter(diagnostic => diagnostic.severity !== 'ok')
            .flatMap(diagnostic => diagnostic.nodeIds)
        )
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
          .map(
            diagnostic =>
              `- **[${diagnostic.severity === 'critical' ? '高风险' : diagnostic.severity === 'warning' ? '建议优化' : '通过'}] ${diagnostic.title}**：${diagnostic.detail}`
          )
          .join('\n')}`
      });
      events.push({
        event: 'proposal',
        summary: '定位风险节点或沉淀体检档案到备忘',
        actions
      });

      const output: PreflightReportOutput = {
        artifactKind: 'preflight_audit',
        issueCount,
        proposalActions: actions.map(action => action.type)
      };
      return {
        artifacts: [
          {
            schemaVersion: '1.0',
            kind: 'preflight_audit',
            title: targetWfName,
            payload: artifact,
            metadata: { workflowId: targetWfId }
          }
        ],
        proposals: actions.map(action => ({
          schemaVersion: '1.0',
          type: action.type,
          risk: 'low' as const,
          requiresConfirmation: true,
          payload: action
        })),
        output
      };
    }
  };

  const run = await runFlowLensWorkflow({
    workflow: PREFLIGHT_AUDIT_WORKFLOW,
    handlers,
    trace,
    taskId: request.requestId,
    input: {
      workflowId: targetWfId,
      nodeCount: targetRaw.nodes.length,
      linkCount: targetRaw.links.length
    },
    stageTrace: {
      scan: {
        input: () => ({
          workflowId: targetWfId,
          nodeCount: targetRaw.nodes.length,
          linkCount: targetRaw.links.length
        }),
        finish: () => ({
          summary: `${targetRaw.nodes.length} 节点 / ${targetRaw.links.length} 连线`
        })
      },
      rules: {
        input: () => ({
          modelInfo: targetModelInfo,
          linkedAssetCount
        }),
        finish: (_context, result) => {
          const audit = (result.output as Partial<PreflightRulesOutput> | undefined)
            ?.audit;
          if (!audit) return {};
          return {
            summary: `执行 ${audit.diagnostics.length} 项规则校验`,
            output: {
              diagnosticCount: audit.diagnostics.length,
              modelFamily: audit.modelFamily,
              quantization: audit.quantization,
              estimatedVramTier: audit.estimatedVramTier
            }
          };
        }
      },
      report: {
        input: context => {
          const audit = readRulesAudit(context.outputs);
          return { ruleDiagnosticCount: audit?.diagnostics.length ?? 0 };
        },
        finish: (_context, result) => {
          const output = result.output as Partial<PreflightReportOutput> | undefined;
          if (!output) return {};
          return {
            summary: `生成 1 项体检卡与 ${output.proposalActions?.length ?? 0} 项提案`,
            output: {
              artifactKind: output.artifactKind,
              issueCount: output.issueCount,
              proposalActions: output.proposalActions
            }
          };
        }
      }
    }
  });

  if (run.task.status !== 'verified') {
    throw new Error(
      run.task.error?.message ||
        `工作流 ${PREFLIGHT_AUDIT_WORKFLOW.id} 未通过完成校验（状态 ${run.task.status}）`
    );
  }

  events.push({ event: 'stage', stage: 'completed' });
  events.push({ event: 'done', requestId: request.requestId });
  return events;
}
