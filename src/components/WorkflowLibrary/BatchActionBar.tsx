/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { Tag as TagIcon, Download, Trash2, X, GitCompareArrows } from 'lucide-react';

interface BatchActionBarProps {
  selectedCount: number;
  onOpenBatchTag: () => void;
  onCompareWithAi?: () => void;
  onBatchExport: () => void;
  onBatchDelete: () => void;
  onClearSelection: () => void;
}

export const BatchActionBar: React.FC<BatchActionBarProps> = ({
  selectedCount,
  onOpenBatchTag,
  onCompareWithAi,
  onBatchExport,
  onBatchDelete,
  onClearSelection
}) => {
  useEffect(() => {
    if (selectedCount === 0) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClearSelection();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedCount, onClearSelection]);

  if (selectedCount === 0) return null;

  return (
    <div
      role="toolbar"
      aria-label="批量操作"
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-surface-popover/95 backdrop-blur-md border border-border-strong rounded-xl px-3.5 py-2 shadow-popover flex items-center gap-2.5 text-text-base"
    >
      <span className="text-xs font-semibold text-text-strong tabular-nums pr-2.5 border-r border-border-base whitespace-nowrap">
        已选 {selectedCount} 项
      </span>

      <div className="flex items-center gap-1.5">
        {selectedCount === 2 && onCompareWithAi && (
          <button
            type="button"
            onClick={onCompareWithAi}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-primary-soft hover:bg-primary-base border border-primary-border text-primary-text hover:text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            title="由 AI 副驾深度比对这两个工作流的底模、节点增删与策略取舍"
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            <span>AI 深度对比</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenBatchTag}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-surface-card hover:bg-state-hover border border-border-base rounded-md text-xs font-medium text-text-strong transition-colors cursor-pointer whitespace-nowrap"
        >
          <TagIcon className="w-3.5 h-3.5 text-primary-text" />
          <span>批量标签</span>
        </button>

        <button
          type="button"
          onClick={onBatchExport}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-surface-card hover:bg-state-hover border border-border-base rounded-md text-xs font-medium text-text-strong transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-text-muted" />
          <span>导出 JSON</span>
        </button>

        <button
          type="button"
          onClick={onBatchDelete}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 hover:bg-status-danger-base border border-status-danger-border bg-status-danger-soft rounded-md text-xs font-medium text-status-danger-text hover:text-status-danger-on transition-colors cursor-pointer whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>删除</span>
        </button>
      </div>

      <button
        type="button"
        onClick={onClearSelection}
        className="w-7 h-7 flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
        title="取消选择 (ESC)"
        aria-label="取消选择"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
