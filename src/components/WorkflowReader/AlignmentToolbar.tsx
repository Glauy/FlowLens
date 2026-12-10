/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  FolderPlus,
  Package
} from 'lucide-react';

interface AlignmentToolbarProps {
  selectedCount: number;
  onAlignLeft: () => void;
  onAlignRight: () => void;
  onAlignTop: () => void;
  onAlignBottom: () => void;
  onAlignCenterX: () => void;
  onAlignCenterY: () => void;
  onDistributeHorizontal: () => void;
  onDistributeVertical: () => void;
  onCreateGroup?: () => void;
  onPackSubgraph?: () => void;
  hasTopExecutionBar?: boolean;
}

export const AlignmentToolbar: React.FC<AlignmentToolbarProps> = ({
  selectedCount,
  onAlignLeft,
  onAlignRight,
  onAlignTop,
  onAlignBottom,
  onAlignCenterX,
  onAlignCenterY,
  onDistributeHorizontal,
  onDistributeVertical,
  onCreateGroup,
  onPackSubgraph,
  hasTopExecutionBar = false
}) => {
  if (selectedCount < 2) return null;

  return (
    <div className={`absolute ${hasTopExecutionBar ? 'top-[68px]' : 'top-16'} left-1/2 -translate-x-1/2 z-30 bg-surface-popover border border-border-strong rounded-lg px-3 py-1.5 shadow-popover flex items-center gap-1.5 text-text-base`}>
      <div className="text-[11px] font-semibold text-primary-text font-mono tabular-nums pr-2 border-r border-border-base whitespace-nowrap">
        已选 {selectedCount} 节点
      </div>

      <div className="flex items-center gap-1">
        <button
          onClick={onAlignLeft}
          title="左对齐 (Align Left)"
          className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
        >
          <AlignHorizontalJustifyStart className="w-4 h-4" />
        </button>
        <button
          onClick={onAlignCenterX}
          title="水平居中对齐 (Align Center Horizontal)"
          className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
        >
          <AlignHorizontalJustifyCenter className="w-4 h-4" />
        </button>
        <button
          onClick={onAlignRight}
          title="右对齐 (Align Right)"
          className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
        >
          <AlignHorizontalJustifyEnd className="w-4 h-4" />
        </button>
      </div>

      <div className="w-[1px] h-4 bg-border-base mx-0.5" />

      <div className="flex items-center gap-1">
        <button
          onClick={onAlignTop}
          title="顶部对齐 (Align Top)"
          className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
        >
          <AlignVerticalJustifyStart className="w-4 h-4" />
        </button>
        <button
          onClick={onAlignCenterY}
          title="垂直居中对齐 (Align Center Vertical)"
          className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
        >
          <AlignVerticalJustifyCenter className="w-4 h-4" />
        </button>
        <button
          onClick={onAlignBottom}
          title="底部对齐 (Align Bottom)"
          className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
        >
          <AlignVerticalJustifyEnd className="w-4 h-4" />
        </button>
      </div>

      {selectedCount >= 3 && (
        <>
          <div className="w-[1px] h-4 bg-border-base mx-0.5" />
          <div className="flex items-center gap-1">
            <button
              onClick={onDistributeHorizontal}
              title="水平等间距分布 (Distribute Horizontally)"
              className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
            >
              <AlignHorizontalDistributeCenter className="w-4 h-4" />
            </button>
            <button
              onClick={onDistributeVertical}
              title="垂直等间距分布 (Distribute Vertically)"
              className="p-1.5 hover:bg-state-hover hover:text-text-strong rounded-md transition-colors cursor-pointer"
            >
              <AlignVerticalDistributeCenter className="w-4 h-4" />
            </button>
          </div>
        </>
      )}

      {(onCreateGroup || onPackSubgraph) && (
        <>
          <div className="w-[1px] h-4 bg-border-base mx-0.5" />
          <div className="flex items-center gap-1">
            {onCreateGroup && (
              <button
                onClick={onCreateGroup}
                title="将选中的节点框选为一个可拖拽分组 (快捷键 G)"
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-card hover:bg-state-hover border border-border-base hover:border-primary-border text-text-strong text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 text-primary-text" />
                <span>设为分组</span>
                <kbd className="text-[9px] font-mono text-text-subtle bg-surface-sunken px-1 rounded-sm border border-border-subtle">
                  G
                </kbd>
              </button>
            )}
            {onPackSubgraph && (
              <button
                onClick={onPackSubgraph}
                title="将当前选中的节点封装为一个可折叠的子图模块"
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary-soft hover:bg-primary-hover/15 border border-primary-border text-primary-text text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Package className="w-3.5 h-3.5" />
                <span>打包为子图</span>
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
