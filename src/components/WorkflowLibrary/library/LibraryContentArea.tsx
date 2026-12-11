/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, Compass, RefreshCw, Trash2 } from 'lucide-react';
import type {
  AssetRecord,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  WorkflowSummaryRecord
} from '../../../types/workflow';
import { WorkflowCard } from '../WorkflowCard';
import { WorkflowListItem } from '../WorkflowListItem';

interface LibraryContentAreaProps {
  isLoading: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  viewMode: 'grid' | 'list';
  filteredWorkflows: WorkflowSummaryRecord[];
  hasActiveFilters: boolean;
  selectedWorkflowIds: Set<string>;
  workflowTagsMap: Map<string, { tag: Tag; category: TagCategory }[]>;
  workflowAssetsMap: Map<string, { link: WorkflowAssetRecord; asset: AssetRecord }[]>;
  workflowCoversMap: Map<string, AssetRecord>;
  workflowNotesMap: Map<string, string>;
  onClearFilters: () => void;
  onOpenImport: () => void;
  onSelectAllVisible: () => void;
  onToggleSelect: (id: string, e: React.MouseEvent) => void;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
  onOpenWorkflow: (id: string) => void;
  onChangeCover: (wf: WorkflowSummaryRecord) => void;
}

export const LibraryContentArea: React.FC<LibraryContentAreaProps> = ({
  isLoading,
  loadError,
  onRetry,
  viewMode,
  filteredWorkflows,
  hasActiveFilters,
  selectedWorkflowIds,
  workflowTagsMap,
  workflowAssetsMap,
  workflowCoversMap,
  workflowNotesMap,
  onClearFilters,
  onOpenImport,
  onSelectAllVisible,
  onToggleSelect,
  onToggleFavorite,
  onOpenWorkflow,
  onChangeCover
}) => {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="max-w-[1480px] mx-auto">
        {isLoading ? (
          viewMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="bg-surface-card border border-border-subtle rounded-lg overflow-hidden animate-pulse"
                >
                  <div className="h-40 bg-surface-sunken" />
                  <div className="p-3.5 space-y-2.5">
                    <div className="h-4 w-3/5 rounded-sm bg-surface-sunken" />
                    <div className="h-3 w-4/5 rounded-sm bg-surface-sunken" />
                    <div className="pt-2.5 border-t border-border-subtle flex justify-between">
                      <div className="h-3 w-20 rounded-sm bg-surface-sunken" />
                      <div className="h-3 w-24 rounded-sm bg-surface-sunken" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-surface-card border border-border-base rounded-lg overflow-hidden divide-y divide-border-subtle">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="px-4 py-3 flex items-center gap-4 animate-pulse">
                  <div className="w-11 h-7 rounded-sm bg-surface-sunken" />
                  <div className="h-3.5 w-48 rounded-sm bg-surface-sunken" />
                  <div className="h-3 w-24 rounded-sm bg-surface-sunken ml-auto" />
                </div>
              ))}
            </div>
          )
        ) : loadError ? (
          <div className="h-80 flex flex-col items-center justify-center text-center p-8 border border-status-danger-border rounded-lg max-w-md mx-auto my-12 bg-status-danger-soft/40">
            <AlertTriangle className="w-8 h-8 text-status-danger-text mb-3" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-text-strong">工作流库读取失败</h3>
            <p className="text-xs text-text-muted mt-1.5 max-w-xs leading-relaxed break-words">
              {loadError}
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-5 h-8 px-3.5 bg-primary-base hover:bg-primary-hover text-xs text-text-on-primary rounded-md transition-colors cursor-pointer font-medium inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重新加载
              </button>
            )}
          </div>
        ) : filteredWorkflows.length === 0 ? (
          <div className="h-80 flex flex-col items-center justify-center text-center p-8 border border-dashed border-border-base rounded-lg max-w-md mx-auto my-12 bg-surface-sunken/40">
            <Compass className="w-8 h-8 text-text-subtle mb-3" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-text-strong">未找到匹配的工作流</h3>
            <p className="text-xs text-text-muted mt-1.5 max-w-xs leading-relaxed">
              清空搜索条件、调整标签筛选，或直接导入新的 ComfyUI 工作流 JSON。
            </p>
            <div className="flex items-center gap-2 mt-5">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="h-8 px-3 bg-surface-card hover:bg-state-hover border border-border-base text-xs text-text-base rounded-md transition-colors cursor-pointer"
                >
                  清除筛选
                </button>
              )}
              <button
                type="button"
                onClick={onOpenImport}
                className="h-8 px-3.5 bg-primary-base hover:bg-primary-hover text-xs text-text-on-primary rounded-md transition-colors cursor-pointer font-medium"
              >
                收录工作流
              </button>
            </div>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">
            {filteredWorkflows.map(wf => (
              <WorkflowCard
                key={wf.id}
                workflow={wf}
                tags={workflowTagsMap.get(wf.id) || []}
                assets={workflowAssetsMap.get(wf.id) || []}
                coverAsset={workflowCoversMap.get(wf.id) || null}
                noteSnippet={workflowNotesMap.get(wf.id) || ''}
                isSelected={selectedWorkflowIds.has(wf.id)}
                onToggleSelect={onToggleSelect}
                onToggleFavorite={onToggleFavorite}
                onOpen={onOpenWorkflow}
                onChangeCover={onChangeCover}
              />
            ))}
          </div>
        ) : (
          <div
            className="bg-surface-card border border-border-base rounded-lg overflow-hidden"
            role="table"
            aria-label="工作流列表"
          >
            <div
              className="px-4 py-2 bg-surface-sunken/70 border-b border-border-subtle grid grid-cols-[auto_auto_minmax(0,1fr)_auto] md:grid-cols-[auto_auto_minmax(0,1.6fr)_136px_minmax(0,1fr)_84px_76px] items-center gap-3 text-[11px] font-medium text-text-subtle"
              role="row"
            >
              <input
                type="checkbox"
                checked={
                  selectedWorkflowIds.size > 0 &&
                  selectedWorkflowIds.size === filteredWorkflows.length
                }
                onChange={onSelectAllVisible}
                aria-label="全选当前列表"
                className="w-3.5 h-3.5 rounded-sm border-border-strong bg-surface-card accent-[var(--color-primary-base)] cursor-pointer"
              />
              <span className="w-6" aria-hidden="true" />
              <span>工作流</span>
              <span className="hidden md:block">模型架构</span>
              <span className="hidden md:block">标签</span>
              <span className="text-right">规模</span>
              <span className="hidden md:block text-right">更新时间</span>
            </div>

            <div className="divide-y divide-border-subtle">
              {filteredWorkflows.map(wf => (
                <WorkflowListItem
                  key={wf.id}
                  workflow={wf}
                  tags={workflowTagsMap.get(wf.id) || []}
                  assets={workflowAssetsMap.get(wf.id) || []}
                  noteSnippet={workflowNotesMap.get(wf.id) || ''}
                  coverAsset={workflowCoversMap.get(wf.id) || null}
                  isSelected={selectedWorkflowIds.has(wf.id)}
                  onToggleSelect={onToggleSelect}
                  onToggleFavorite={onToggleFavorite}
                  onOpen={onOpenWorkflow}
                  onChangeCover={onChangeCover}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface BatchDeleteConfirmModalProps {
  selectedCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export const BatchDeleteConfirmModal: React.FC<BatchDeleteConfirmModalProps> = ({
  selectedCount,
  onCancel,
  onConfirm
}) => (
  <div className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4">
    <div className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg p-5 shadow-dialog space-y-4">
      <div className="flex items-start gap-3.5">
        <div className="w-9 h-9 rounded-md bg-status-danger-soft border border-status-danger-border flex items-center justify-center text-status-danger-text shrink-0">
          <Trash2 className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-text-strong">批量彻底删除工作流</h3>
          <p className="text-xs text-text-muted mt-1 leading-relaxed">
            确定要彻底删除选中的{' '}
            <span className="font-semibold text-status-danger-text tabular-nums">
              {selectedCount}
            </span>{' '}
            个工作流吗？此操作无法撤销，相关节点布局与备忘将同步移除。
          </p>
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 px-3 rounded-md text-xs font-medium bg-surface-card hover:bg-state-hover border border-border-base text-text-base transition-colors cursor-pointer"
        >
          取消
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="h-8 px-3.5 rounded-md text-xs font-medium bg-status-danger-base hover:bg-status-danger-hover text-status-danger-on transition-colors cursor-pointer"
        >
          彻底删除
        </button>
      </div>
    </div>
  </div>
);
