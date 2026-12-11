/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, Check, Star, Link2, Search } from 'lucide-react';
import { AssetRecord, WorkflowSummaryRecord } from '../../types/workflow';
import { StorageService } from '../../lib/storage';

interface AssignToWorkflowModalProps {
  asset: AssetRecord;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onOpenWorkflow?: (workflowId: string) => void;
}

export const AssignToWorkflowModal: React.FC<AssignToWorkflowModalProps> = ({
  asset,
  isOpen,
  onClose,
  onSuccess
}) => {
  const [workflows, setWorkflows] = useState<WorkflowSummaryRecord[]>([]);
  const [linkedWorkflowIds, setLinkedWorkflowIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        await StorageService.initialize();
        const [allWfs, usages] = await Promise.all([
          StorageService.getAllWorkflowSummaries(),
          StorageService.getAssetUsage(asset.id)
        ]);
        if (cancelled) return;
        setWorkflows(allWfs);
        setLinkedWorkflowIds(new Set(usages.map(u => u.workflowId)));
      } catch (err: unknown) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '工作流列表读取失败，请重试。');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, asset.id, loadKey]);

  if (!isOpen) return null;

  const handleSetCover = async (wf: WorkflowSummaryRecord) => {
    setActionError(null);
    try {
      await StorageService.setWorkflowCover(wf.id, asset.id);
      setWorkflows(prev => prev.map(w => (w.id === wf.id ? { ...w, coverAssetId: asset.id } : w)));
      onSuccess();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '设置封面失败，请重试。');
    }
  };

  const handleToggleLink = async (wf: WorkflowSummaryRecord) => {
    setActionError(null);
    try {
      if (linkedWorkflowIds.has(wf.id)) {
        await StorageService.unlinkAssetFromWorkflow(wf.id, asset.id);
        setLinkedWorkflowIds(prev => {
          const next = new Set(prev);
          next.delete(wf.id);
          return next;
        });
      } else {
        await StorageService.linkAssetToWorkflow({
          workflowId: wf.id,
          assetId: asset.id,
          assetType: asset.type,
          caption: asset.name,
          order: Date.now()
        });
        setLinkedWorkflowIds(prev => new Set(prev).add(wf.id));
      }
      onSuccess();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '素材关联操作失败，请重试。');
    }
  };

  const filteredWorkflows = workflows.filter(
    w =>
      w.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      w.modelInfo.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const isImage =
    asset.mimeType.startsWith('image/') ||
    ['cover', 'showcase', 'input', 'reference', 'output', 'comparison'].includes(asset.type);

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text-strong">关联素材至工作流</h3>
              <p className="text-[11px] text-text-muted truncate max-w-md">
                当前素材：<span className="text-text-strong font-medium">{asset.name}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="p-3 border-b border-border-subtle bg-surface-card">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="搜索工作流名称或模型类型..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md pl-8 pr-3 py-1.5 text-xs text-text-strong outline-none"
            />
          </div>
        </div>

        {/* Workflows List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {isLoading ? (
            <div className="h-40 flex items-center justify-center text-xs text-text-muted font-mono">
              加载工作流列表中...
            </div>
          ) : loadError ? (
            <div className="h-40 flex flex-col items-center justify-center text-center text-xs text-status-danger-text gap-3 px-6">
              <span className="break-words">{loadError}</span>
              <button
                type="button"
                onClick={() => setLoadKey(k => k + 1)}
                className="h-8 px-3.5 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium cursor-pointer"
              >
                重新加载
              </button>
            </div>
          ) : filteredWorkflows.length === 0 ? (
            <div className="h-40 flex items-center justify-center text-xs text-text-muted">
              暂无匹配工作流
            </div>
          ) : (
            filteredWorkflows.map(wf => {
              const isCover = wf.coverAssetId === asset.id;
              const isLinked = linkedWorkflowIds.has(wf.id);

              return (
                <div
                  key={wf.id}
                  className="p-3 bg-surface-card hover:bg-surface-popover border border-border-base rounded-md flex items-center justify-between gap-3.5 transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-text-strong truncate" title={wf.name}>
                        {wf.name}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-base shrink-0">
                        {wf.modelInfo}
                      </span>
                    </div>
                    <div className="text-[11px] text-text-muted truncate mt-1">
                      <span className="font-mono tabular-nums">{wf.nodeCount} 节点</span>
                      <span className="mx-1.5 text-text-subtle">·</span>
                      <span>{wf.description || 'ComfyUI 流程'}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isImage &&
                      (isCover ? (
                        <div
                          className="px-2 py-1 rounded-md text-[11px] font-medium bg-primary-soft text-primary-text border border-primary-border flex items-center gap-1 select-none"
                          title="当前素材已被设为此工作流的代表封面"
                        >
                          <Star className="w-3 h-3 fill-current" />
                          <span>当前封面</span>
                        </div>
                      ) : (
                        <button
                          onClick={() => handleSetCover(wf)}
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-surface-sunken hover:bg-state-hover text-text-base hover:text-text-strong border border-border-base transition-colors flex items-center gap-1 cursor-pointer"
                          title="将此图片设为此工作流的展示封面"
                        >
                          <Star className="w-3 h-3 text-text-muted" />
                          <span>设为封面</span>
                        </button>
                      ))}

                    <button
                      onClick={() => handleToggleLink(wf)}
                      className={`group px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer border ${
                        isLinked
                          ? 'bg-primary-soft text-primary-text border-primary-border hover:bg-status-danger-soft hover:text-status-danger-text hover:border-status-danger-border'
                          : 'bg-surface-sunken hover:bg-state-hover text-text-base border-border-base'
                      }`}
                      title={isLinked ? '点击解除素材与此工作流的关联' : '关联此素材至该工作流'}
                    >
                      {isLinked ? (
                        <>
                          <Check className="w-3 h-3 group-hover:hidden" />
                          <X className="w-3 h-3 hidden group-hover:inline" />
                          <span className="group-hover:hidden">已关联</span>
                          <span className="hidden group-hover:inline">取消关联</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3 h-3 text-text-muted" />
                          <span>关联入库</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {actionError && (
          <div className="mx-3 mb-2 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-[11px] text-status-danger-text break-words">
            {actionError}
          </div>
        )}

        {/* Footer */}
        <div className="p-3 border-t border-border-subtle bg-surface-sidebar flex items-center justify-between text-[11px] text-text-muted">
          <span>封面仅为代表图引用；点击「关联入库」将素材绑定至工作流节点参数</span>
          <button
            onClick={onClose}
            className="px-3.5 py-1 bg-surface-card hover:bg-surface-popover border border-border-base text-text-strong rounded-md text-xs cursor-pointer"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
