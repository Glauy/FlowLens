/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowUpRight, AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { FocusNodesOptions } from '../../../hooks/useProductAgent';
import type { AgentRichArtifact } from '../../../lib/backend';

export const TaskMatchCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'task_match' }>;
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
}> = ({ artifact, onOpenWorkflow }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong truncate">
          任务与素材装配候选 ({artifact.candidates.length})
        </span>
        <span className="text-[10px] text-text-muted truncate max-w-[160px]" title={artifact.intentSummary}>
          {artifact.intentSummary}
        </span>
      </div>

      <div className="divide-y divide-border-subtle">
        {artifact.candidates.length === 0 ? (
          <div className="px-3 py-2.5 text-[11px] text-text-subtle">
            知识库中暂未匹配到兼容该任务的工作流。
          </div>
        ) : (
          artifact.candidates.map((cand, idx) => {
            const focusIds = [
              ...(cand.targetNodeId ? [cand.targetNodeId] : []),
              ...(cand.controlNodeIds || [])
            ];
            return (
              <div key={cand.workflowId} className="px-3 py-2.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-text-strong truncate">
                      <span className="font-mono text-primary-text mr-1">#{idx + 1}</span>
                      {cand.workflowName}
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5">
                      {cand.modelInfo} · {cand.nodeCount} 节点 · {cand.scoreReason}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenWorkflow(cand.workflowId, focusIds)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base hover:border-primary-border text-[10px] font-medium text-primary-text shrink-0 cursor-pointer transition-colors"
                  >
                    <span>打开聚焦</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>

                {cand.recommendedAsset && cand.targetNodeId && (
                  <div className="px-2 py-1 rounded-sm bg-surface-sunken border border-border-subtle text-[10px] text-text-base truncate">
                    可挂载素材「{cand.recommendedAsset.name}」→ 输入槽{' '}
                    <span className="font-mono text-primary-text">#{cand.targetNodeId}</span>{' '}
                    {cand.targetNodeTitle || ''}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const PreflightAuditCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'preflight_audit' }>;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
}> = ({ artifact, onFocusNodes }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong">
          运行前工程体检 ({artifact.diagnostics.length} 项校验)
        </span>
        <span className="font-mono text-[10px] text-text-muted truncate">
          {artifact.estimatedVramTier}
        </span>
      </div>

      <div className="divide-y divide-border-subtle">
        {artifact.diagnostics.map(diag => {
          const isCritical = diag.severity === 'critical';
          const isWarning = diag.severity === 'warning';
          return (
            <div key={diag.id} className="px-3 py-2.5 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {isCritical ? (
                    <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0 mt-0.5" />
                  ) : isWarning ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-status-warning-text shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0 mt-0.5" />
                  )}
                  <span
                    className={`text-xs font-semibold leading-snug ${
                      isCritical
                        ? 'text-status-danger-text'
                        : isWarning
                          ? 'text-text-strong'
                          : 'text-text-base'
                    }`}
                  >
                    {diag.title}
                  </span>
                </div>

                {diag.nodeIds.length > 0 && onFocusNodes && (
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNodes(diag.nodeIds, {
                        fitGroup: diag.nodeIds.length > 1,
                        spotlight: true
                      })
                    }
                    className="px-2 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base hover:border-primary-border text-[10px] font-mono text-primary-text shrink-0 cursor-pointer transition-colors"
                  >
                    定位 ({diag.nodeIds.length})
                  </button>
                )}
              </div>

              <p className="pl-5 text-[11px] text-text-muted leading-relaxed">{diag.detail}</p>
              {diag.suggestion && (
                <p className="pl-5 text-[11px] text-text-base leading-relaxed">
                  建议：{diag.suggestion}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const WorkflowDiffCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'workflow_diff' }>;
  onOpenWorkflow: (workflowId: string) => void;
}> = ({ artifact, onOpenWorkflow }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong">工作流语义差异矩阵</span>
        <button
          type="button"
          onClick={() => onOpenWorkflow(artifact.rightWorkflow.id)}
          className="inline-flex items-center gap-1 text-[10px] text-primary-text hover:underline cursor-pointer"
        >
          <span>打开对比目标</span>
          <ArrowUpRight className="w-3 h-3" />
        </button>
      </div>

      <div className="grid grid-cols-[76px_1fr_1fr] border-b border-border-subtle bg-surface-sunken/50 text-[10px] font-semibold text-text-muted">
        <div className="px-2.5 py-1.5">维度</div>
        <div className="px-2.5 py-1.5 truncate border-l border-border-subtle" title={artifact.leftWorkflow.name}>
          {artifact.leftWorkflow.name}
        </div>
        <div className="px-2.5 py-1.5 truncate border-l border-border-subtle" title={artifact.rightWorkflow.name}>
          {artifact.rightWorkflow.name}
        </div>
      </div>

      <div className="divide-y divide-border-subtle">
        {artifact.rows.map(row => (
          <div
            key={row.dimension}
            className={`grid grid-cols-[76px_1fr_1fr] text-[11px] ${
              row.changed ? 'bg-primary-soft/25' : ''
            }`}
          >
            <div className="px-2.5 py-1.5 text-text-muted font-medium">{row.dimension}</div>
            <div className="px-2.5 py-1.5 border-l border-border-subtle text-text-base break-words">
              {row.leftValue}
            </div>
            <div
              className={`px-2.5 py-1.5 border-l border-border-subtle break-words ${
                row.changed ? 'text-text-strong font-medium' : 'text-text-base'
              }`}
            >
              {row.rightValue}
            </div>
          </div>
        ))}
      </div>

      {(artifact.addedNodeTypes.length > 0 || artifact.removedNodeTypes.length > 0) && (
        <div className="px-3 py-2 border-t border-border-subtle space-y-1 bg-surface-sunken/40 text-[10px] font-mono">
          {artifact.addedNodeTypes.length > 0 && (
            <div className="text-status-success-text break-words">
              + 右侧新增节点：{artifact.addedNodeTypes.join(', ')}
            </div>
          )}
          {artifact.removedNodeTypes.length > 0 && (
            <div className="text-text-muted break-words">
              − 仅左侧包含：{artifact.removedNodeTypes.join(', ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const LibraryHealthCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'library_health' }>;
  onOpenWorkflow: (workflowId: string) => void;
}> = ({ artifact, onOpenWorkflow }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-text-strong">
          全库健康度明细 ({artifact.totalWorkflows} 份工作流)
        </span>
        <span className="font-mono tabular-nums text-text-muted">
          缺备忘 {artifact.missingNoteCount} · 未绑素材 {artifact.unlinkedWorkflowCount}
        </span>
      </div>

      <div className="divide-y divide-border-subtle max-h-56 overflow-y-auto">
        {artifact.entries.map(entry => {
          const needsAttention = !entry.hasNote || (entry.inputSlotCount > 0 && entry.linkedAssetCount === 0);
          return (
            <div
              key={entry.workflowId}
              className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-state-hover/60"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-text-strong truncate">
                  {entry.workflowName}
                </div>
                <div className="text-[10px] text-text-muted truncate">
                  {entry.modelInfo} · {entry.hasNote ? '已有文档' : '缺工程备忘'} ·{' '}
                  {entry.linkedAssetCount > 0
                    ? `已绑 ${entry.linkedAssetCount} 素材`
                    : entry.recommendedAssetName
                      ? `待绑（可匹配 ${entry.recommendedAssetName}）`
                      : '未关联素材'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenWorkflow(entry.workflowId)}
                className={`px-2 py-0.5 rounded-sm border text-[10px] shrink-0 cursor-pointer transition-colors ${
                  needsAttention
                    ? 'border-primary-border text-primary-text hover:bg-primary-soft'
                    : 'border-border-base text-text-muted hover:text-text-strong'
                }`}
              >
                打开
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
