/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  History,
  Plus,
  RotateCcw,
  Trash2,
  GitCompareArrows,
  ChevronDown,
  ChevronUp,
  Check,
  AlertTriangle,
  Crosshair
} from 'lucide-react';
import {
  ComfyWorkflowRaw,
  WorkflowVersionRecord,
  WorkflowVersionSource
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import {
  computeWorkflowParamDiff,
  createWorkflowVersionSnapshot,
  formatDiffParamValue,
  WorkflowDiffResult
} from '../../lib/workflowVersioning';

interface WorkflowVersionsPanelProps {
  workflowId: string;
  currentRaw: ComfyWorkflowRaw | null;
  currentRawJson: string;
  refreshKey?: number;
  onRollbackToVersion: (version: WorkflowVersionRecord) => Promise<void>;
  onFocusNodeId?: (nodeId: string) => void;
}

const SOURCE_LABELS: Record<WorkflowVersionSource, string> = {
  manual: '手动快照',
  control_edit: '调参前自动备份',
  ai_patch: 'AI 改图前备份',
  rollback: '回滚前备份',
  import: '归档导入'
};

function formatVersionTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const WorkflowVersionsPanel: React.FC<WorkflowVersionsPanelProps> = ({
  workflowId,
  currentRaw,
  currentRawJson,
  refreshKey = 0,
  onRollbackToVersion,
  onFocusNodeId
}) => {
  const [versions, setVersions] = useState<WorkflowVersionRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [labelInput, setLabelInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadVersions = useCallback(async () => {
    setIsLoading(true);
    try {
      await StorageService.initialize();
      const list = await StorageService.getWorkflowVersions(workflowId);
      setVersions(list);
    } catch (err: unknown) {
      setStatusNotice({
        type: 'error',
        text: `读取版本历史失败：${err instanceof Error ? err.message : '服务端不可用'}`
      });
    } finally {
      setIsLoading(false);
    }
  }, [workflowId]);

  useEffect(() => {
    void loadVersions();
  }, [loadVersions, refreshKey]);

  const diffMap = useMemo(() => {
    const map = new Map<string, WorkflowDiffResult>();
    if (!currentRaw) return map;
    for (const ver of versions) {
      try {
        const baseRaw = JSON.parse(ver.rawJson) as ComfyWorkflowRaw;
        map.set(ver.id, computeWorkflowParamDiff(baseRaw, currentRaw));
      } catch {
        // skip unparseable snapshot
      }
    }
    return map;
  }, [versions, currentRaw]);

  const handleSaveManualSnapshot = async () => {
    if (isSaving || !currentRawJson) return;
    setIsSaving(true);
    setStatusNotice(null);
    try {
      const label = labelInput.trim() || `手动快照 · ${formatVersionTime(Date.now())}`;
      await createWorkflowVersionSnapshot(workflowId, currentRawJson, label, 'manual');
      setLabelInput('');
      await loadVersions();
      setStatusNotice({ type: 'success', text: `已保存版本快照「${label}」` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '保存失败';
      setStatusNotice({ type: 'error', text: `保存快照失败：${msg}` });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecuteRollback = async (ver: WorkflowVersionRecord) => {
    if (isRollingBack) return;
    setIsRollingBack(true);
    setStatusNotice(null);
    try {
      await onRollbackToVersion(ver);
      setConfirmRollbackId(null);
      await loadVersions();
      setStatusNotice({
        type: 'success',
        text: `已回滚到「${ver.label}」（回滚前状态已自动备份）`
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '回滚失败';
      setStatusNotice({ type: 'error', text: `回滚失败：${msg}` });
    } finally {
      setIsRollingBack(false);
    }
  };

  const handleDeleteVersion = async (versionId: string) => {
    setStatusNotice(null);
    try {
      await StorageService.deleteWorkflowVersion(workflowId, versionId);
      if (expandedId === versionId) setExpandedId(null);
      if (confirmRollbackId === versionId) setConfirmRollbackId(null);
      await loadVersions();
    } catch (err: unknown) {
      setStatusNotice({
        type: 'error',
        text: `删除版本失败：${err instanceof Error ? err.message : '服务端不可用'}`
      });
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* Manual Snapshot Creation Bar */}
      <div className="space-y-2 pb-3 border-b border-border-subtle">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-text-strong">版本快照与参数 A/B 对比</span>
          <span className="text-[11px] font-mono tabular-nums text-text-subtle">
            最多保留 25 份
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={labelInput}
            onChange={e => setLabelInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSaveManualSnapshot();
              }
            }}
            placeholder="快照说明，如：CFG 7.0 稳定基线..."
            className="flex-1 h-8 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-2.5 text-xs text-text-strong placeholder:text-text-subtle outline-none"
          />
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSaveManualSnapshot()}
            className="h-8 px-3 bg-primary-base hover:bg-primary-hover disabled:opacity-50 text-text-on-primary rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isSaving ? '保存中' : '存快照'}</span>
          </button>
        </div>

        <p className="text-[11px] text-text-muted leading-relaxed">
          调参应用与 AI 改图前会自动沉淀备份，也可随时手动存盘、展开节点级差异对比并一键回滚。
        </p>

        {statusNotice && (
          <div
            className={`px-2.5 py-1.5 rounded-md text-[11px] border flex items-center gap-1.5 ${
              statusNotice.type === 'success'
                ? 'bg-status-success-soft border-status-success-border text-status-success-text'
                : 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
            }`}
          >
            {statusNotice.type === 'success' ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="leading-snug">{statusNotice.text}</span>
          </div>
        )}
      </div>

      {/* Snapshot Timeline */}
      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map(idx => (
            <div
              key={idx}
              className="h-16 rounded-lg bg-surface-sunken border border-border-subtle animate-pulse"
            />
          ))}
        </div>
      ) : versions.length === 0 ? (
        <div className="py-10 px-4 text-center rounded-lg border border-dashed border-border-base bg-surface-sunken/40">
          <div className="w-9 h-9 rounded-md bg-surface-card border border-border-base flex items-center justify-center mx-auto mb-2.5">
            <History className="w-4 h-4 text-text-subtle" />
          </div>
          <div className="text-xs font-medium text-text-strong">暂无历史快照</div>
          <p className="text-[11px] text-text-muted mt-1 leading-relaxed">
            点击上方「存快照」记录当前版本基线；后续修改参数或应用 AI 方案时系统也会自动备份。
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {versions.map(ver => {
            const diff = diffMap.get(ver.id);
            const isExpanded = expandedId === ver.id;
            const isConfirmingRollback = confirmRollbackId === ver.id;

            return (
              <div
                key={ver.id}
                className="rounded-lg border border-border-base bg-surface-card overflow-hidden"
              >
                <div className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-text-strong truncate max-w-[200px]" title={ver.label}>
                          {ver.label}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle text-text-muted shrink-0">
                          {SOURCE_LABELS[ver.source] || ver.source}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-text-subtle mt-0.5 flex items-center gap-2">
                        <span>{formatVersionTime(ver.createdAt)}</span>
                        <span>·</span>
                        <span>
                          {ver.nodeCount} 节点 / {ver.linkCount} 连线
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDeleteVersion(ver.id)}
                      className="w-6 h-6 flex items-center justify-center rounded-sm text-text-subtle hover:text-status-danger-text hover:bg-status-danger-soft transition-colors cursor-pointer shrink-0"
                      title="删除此版本快照"
                      aria-label="删除此版本快照"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Diff Summary + Action Buttons */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-border-subtle">
                    <span
                      className={`text-[11px] truncate ${
                        diff?.hasChanges ? 'text-primary-text font-medium' : 'text-text-subtle'
                      }`}
                      title={diff?.summary}
                    >
                      {diff ? diff.summary : '无法解析差异'}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {diff && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : ver.id)}
                          className={`h-6 px-2 rounded-sm text-[11px] font-medium border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            isExpanded
                              ? 'bg-primary-soft border-primary-border text-primary-text'
                              : 'bg-surface-sunken hover:bg-state-hover border-border-base text-text-base'
                          }`}
                        >
                          <GitCompareArrows className="w-3 h-3" />
                          <span>对比</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}

                      {diff?.hasChanges && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmRollbackId(isConfirmingRollback ? null : ver.id)
                          }
                          className="h-6 px-2 rounded-sm text-[11px] font-medium bg-surface-sunken hover:bg-status-warning-soft border border-border-base hover:border-status-warning-border text-text-base hover:text-status-warning-text inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>回滚</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Rollback Confirmation */}
                  {isConfirmingRollback && (
                    <div className="p-2.5 rounded-md bg-status-warning-soft border border-status-warning-border space-y-2">
                      <div className="text-[11px] text-status-warning-text leading-relaxed">
                        确认将当前画布恢复为快照「{ver.label}」？系统会自动先备份当前版本，随时可再次切回。
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmRollbackId(null)}
                          className="h-6 px-2.5 rounded-sm bg-surface-card border border-border-base text-[11px] text-text-muted hover:text-text-strong cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={isRollingBack}
                          onClick={() => void handleExecuteRollback(ver)}
                          className="h-6 px-2.5 rounded-sm bg-primary-base hover:bg-primary-hover disabled:opacity-50 text-text-on-primary text-[11px] font-medium cursor-pointer"
                        >
                          {isRollingBack ? '恢复中...' : '确认回滚'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Expanded A/B Diff Details */}
                {isExpanded && diff && (
                  <div className="px-3 py-2.5 bg-surface-sunken/70 border-t border-border-subtle space-y-2.5 text-[11px]">
                    {!diff.hasChanges ? (
                      <div className="text-text-muted">该快照与当前画布的节点、连线和参数完全一致。</div>
                    ) : (
                      <>
                        {diff.addedNodes.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-medium text-status-success-text">
                              当前画布相对此快照新增节点 ({diff.addedNodes.length})
                            </div>
                            <div className="space-y-1">
                              {diff.addedNodes.slice(0, 12).map(n => (
                                <div
                                  key={`add-${n.id}`}
                                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-sm bg-status-success-soft/60 border border-status-success-border/60"
                                >
                                  <span className="truncate font-mono text-text-strong">
                                    +#{n.id} {n.title}
                                  </span>
                                  {onFocusNodeId && (
                                    <button
                                      type="button"
                                      onClick={() => onFocusNodeId(n.id)}
                                      className="text-primary-text hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                                    >
                                      <Crosshair className="w-3 h-3" />
                                      <span>定位</span>
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {diff.removedNodes.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-medium text-status-danger-text">
                              当前画布相对此快照移除节点 ({diff.removedNodes.length})
                            </div>
                            <div className="space-y-1">
                              {diff.removedNodes.slice(0, 12).map(n => (
                                <div
                                  key={`rem-${n.id}`}
                                  className="px-2 py-1 rounded-sm bg-status-danger-soft/60 border border-status-danger-border/60 font-mono text-text-base truncate"
                                >
                                  -#{n.id} {n.title}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {diff.modifiedParams.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="font-medium text-text-strong">
                              参数变更明细 ({diff.modifiedParams.length})
                            </div>
                            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                              {diff.modifiedParams.slice(0, 20).map((item, idx) => (
                                <div
                                  key={`${item.nodeId}-${item.widgetIndex}-${idx}`}
                                  className="p-2 rounded-sm bg-surface-card border border-border-subtle space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-text-strong truncate">
                                      #{item.nodeId} {item.nodeTitle} ·{' '}
                                      {item.widgetKey ? item.widgetKey : `参数[${item.widgetIndex}]`}
                                    </span>
                                    {onFocusNodeId && (
                                      <button
                                        type="button"
                                        onClick={() => onFocusNodeId(item.nodeId)}
                                        className="text-[10px] text-primary-text hover:underline shrink-0 cursor-pointer"
                                      >
                                        定位
                                      </button>
                                    )}
                                  </div>
                                  <div className="font-mono text-[10px] space-y-0.5 break-all select-text">
                                    <div className="text-status-danger-text/90">
                                      快照: {formatDiffParamValue(item.beforeValue)}
                                    </div>
                                    <div className="text-status-success-text">
                                      当前: {formatDiffParamValue(item.afterValue)}
                                    </div>
                                  </div>
                                </div>
                              ))}
                              {diff.modifiedParams.length > 20 && (
                                <div className="text-[10px] text-text-subtle text-center">
                                  还有 {diff.modifiedParams.length - 20} 处参数变更未展开
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
