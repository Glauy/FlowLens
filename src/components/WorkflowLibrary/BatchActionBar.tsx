/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Tag as TagIcon, Download, Trash2, X } from 'lucide-react';

interface BatchActionBarProps {
  selectedCount: number;
  onOpenBatchTag: () => void;
  onBatchExport: () => void;
  onBatchDelete: () => void;
  onClearSelection: () => void;
}

export const BatchActionBar: React.FC<BatchActionBarProps> = ({
  selectedCount,
  onOpenBatchTag,
  onBatchExport,
  onBatchDelete,
  onClearSelection
}) => {
  if (selectedCount === 0) return null;

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-surface-popover border border-border-strong rounded-lg px-4 py-2.5 shadow-popover flex items-center gap-3 text-text-base">
      <div className="flex items-center gap-2 pr-3 border-r border-border-base text-xs">
        <span className="font-semibold text-text-strong tabular-nums">
          已选择 {selectedCount} 个工作流
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={onOpenBatchTag}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-card hover:bg-state-hover border border-border-base rounded-md text-xs font-medium text-text-base transition-colors cursor-pointer"
        >
          <TagIcon className="w-3.5 h-3.5 text-primary-text" />
          <span>批量标签</span>
        </button>

        <button
          onClick={onBatchExport}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-card hover:bg-state-hover border border-border-base rounded-md text-xs font-medium text-text-base transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-text-muted" />
          <span>批量导出 JSON</span>
        </button>

        <button
          onClick={onBatchDelete}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-status-danger-soft hover:bg-status-danger-base border border-status-danger-border rounded-md text-xs font-medium text-status-danger-text hover:text-status-danger-on transition-colors cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>批量删除</span>
        </button>
      </div>

      <button
        onClick={onClearSelection}
        className="p-1 text-text-muted hover:text-text-strong rounded-sm transition-colors cursor-pointer ml-1"
        title="取消全选"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
