/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Check,
  ArrowUpRight,
  FolderKanban,
  FileText,
  Tag as TagIcon,
  Link2,
  PlusSquare,
  Crosshair,
  Loader2,
  Wrench
} from 'lucide-react';
import type { AgentPlanStep, WorkflowProposalAction } from '../../../lib/backend';

export interface ControlParamEdit {
  nodeId: string;
  widgetIndex: number;
  value: string | number;
}

function renderInlineTokens(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-text-strong">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 bg-surface-sunken border border-border-subtle rounded-sm font-mono text-[11px] text-primary-text"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function renderReadableText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-text-base">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-text-subtle select-none">•</span>
              <span className="flex-1">{renderInlineTokens(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineTokens(trimmed)}</p>;
      })}
    </div>
  );
}

export function getActionMeta(action: WorkflowProposalAction): {
  title: string;
  detail: string;
  buttonLabel: string;
  previewText?: string;
  icon: React.ReactNode;
} {
  switch (action.type) {
    case 'CREATE_WORKFLOW': {
      const chainPreview = action.rawWorkflow.nodes
        .slice(0, 6)
        .map(n => n.type)
        .join(' → ');
      const extraCount =
        action.rawWorkflow.nodes.length > 6
          ? ` (+${action.rawWorkflow.nodes.length - 6})`
          : '';
      return {
        title: `新建骨架工作流：${action.name}`,
        detail: `${action.modelInfo} · ${action.rawWorkflow.nodes.length} 节点 · 含备忘与 ${action.tags.length} 项标签`,
        previewText: `节点拓扑：${chainPreview}${extraCount}`,
        buttonLabel: '创建并入库',
        icon: <PlusSquare className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    }
    case 'DRAFT_NOTE':
      return {
        title: `归档工程解析到「资料与备忘」`,
        detail: `《${action.workflowName || '当前工作流'}》 · ${action.markdown.length} 字结构文档`,
        previewText: action.markdown,
        buttonLabel: '写入备忘',
        icon: <FileText className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'SUGGEST_TAGS':
      return {
        title: `补充检索标签 (${action.tags.length})`,
        detail: `《${action.workflowName || '目标工作流'}》 · ${action.tags.map(t => t.name).join(' / ')}`,
        buttonLabel: '保存标签',
        icon: <TagIcon className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'LINK_ASSET': {
      const targetWfLabel =
        action.workflowId === '$LAST_CREATED_WORKFLOW'
          ? `新建工作流《${action.workflowName}》`
          : `《${action.workflowName}》`;
      return {
        title: `挂载素材：${action.assetName}`,
        detail: action.nodeId
          ? `绑定至${targetWfLabel}节点 #${action.nodeId} (${action.nodeTitle || '输入槽'})`
          : `关联到${targetWfLabel} (${action.assetType})`,
        buttonLabel: '确认挂载',
        icon: <Link2 className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    }
    case 'ASSIGN_GROUPS':
      return {
        title: `固化阶段分组排版 (${action.assignments.length} 组)`,
        detail: action.assignments.map(g => g.title).join(' / '),
        buttonLabel: '应用分组',
        icon: <FolderKanban className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'FOCUS_NODES':
      return {
        title: `画布聚焦节点 (${action.nodeIds.length})`,
        detail: `${action.reason ? `${action.reason} · ` : ''}#${action.nodeIds.join(', #')}`,
        buttonLabel: '定位聚焦',
        icon: <Crosshair className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'OPEN_WORKFLOW':
      return {
        title: `打开工作流：${action.workflowName}`,
        detail: action.reason || '切换至该工作流画布',
        buttonLabel: '打开画布',
        icon: <ArrowUpRight className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'MODIFY_WORKFLOW_GRAPH':
      return {
        title: `画布结构改写：${action.summaryTitle}`,
        detail: `《${action.workflowName}》 · 改写后共 ${action.patchedRaw.nodes.length} 个节点（支持一键撤回）`,
        previewText: action.operationsSummary.map((op, i) => `${i + 1}. ${op}`).join('\n'),
        buttonLabel: '应用画布改写',
        icon: <Wrench className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
  }
}

export const PlanStepRow: React.FC<{ step: AgentPlanStep; index: number }> = ({ step, index }) => (
  <div className="flex items-start gap-2 text-[11px] leading-snug">
    <div className="mt-0.5 shrink-0">
      {step.status === 'running' ? (
        <Loader2 className="w-3 h-3 animate-spin text-primary-text" />
      ) : step.status === 'completed' ? (
        <Check className="w-3 h-3 text-status-success-text" />
      ) : (
        <span className="inline-block w-3 text-center font-mono tabular-nums text-[10px] text-text-subtle">
          {index + 1}
        </span>
      )}
    </div>
    <span
      className={
        step.status === 'completed'
          ? 'text-text-muted'
          : step.status === 'running'
            ? 'text-text-strong font-medium'
            : 'text-text-subtle'
      }
    >
      {step.title}
    </span>
  </div>
);
