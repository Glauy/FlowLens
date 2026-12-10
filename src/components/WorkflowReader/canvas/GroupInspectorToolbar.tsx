/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Minimize2, Pencil, Trash2 } from 'lucide-react';
import type { ComfyGroup } from '../../../types/workflow';
import { GROUP_ACCENT_PALETTE } from '../../../hooks/organizer/useGroupActions';
import { resolveGroupAccentColor } from '../../../utils/theme';

interface GroupInspectorToolbarProps {
  group: ComfyGroup;
  groupId: string;
  hasTopExecutionBar?: boolean;
  onStartRename: (groupId: string, currentTitle: string) => void;
  onChangeColor: (groupId: string, color: string) => void;
  onFitToMembers: (groupId: string) => void;
  onDissolveGroup: (groupId: string) => void;
}

export const GroupInspectorToolbar: React.FC<GroupInspectorToolbarProps> = ({
  group,
  groupId,
  hasTopExecutionBar = false,
  onStartRename,
  onChangeColor,
  onFitToMembers,
  onDissolveGroup
}) => {
  const accent = resolveGroupAccentColor(group);

  return (
    <div
      data-canvas-overlay="true"
      onMouseDown={e => e.stopPropagation()}
      className={`absolute ${hasTopExecutionBar ? 'top-[68px]' : 'top-16'} left-1/2 -translate-x-1/2 z-30 bg-surface-popover border border-border-strong rounded-lg px-3 py-1.5 shadow-popover flex items-center gap-2 text-text-base select-none`}
    >
      <div className="flex items-center gap-1.5 pr-2 border-r border-border-base max-w-[180px]">
        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
        <span className="text-[11px] font-semibold text-text-strong truncate" title={group.title}>
          {group.title}
        </span>
        <button
          type="button"
          onClick={() => onStartRename(groupId, group.title)}
          className="p-1 hover:bg-state-hover rounded-sm text-text-subtle hover:text-text-strong transition-colors cursor-pointer shrink-0"
          title="重命名分组（也可双击分组标题）"
        >
          <Pencil className="w-3 h-3" />
        </button>
      </div>

      <div className="flex items-center gap-1 pr-2 border-r border-border-base">
        {GROUP_ACCENT_PALETTE.map(c => {
          const isCurrent = (group.color || '').toLowerCase() === c.toLowerCase();
          return (
            <button
              key={c}
              type="button"
              onClick={() => onChangeColor(groupId, c)}
              className={`w-3.5 h-3.5 rounded-full transition-transform cursor-pointer ${
                isCurrent ? 'ring-2 ring-offset-1 ring-text-strong scale-110' : 'hover:scale-110'
              }`}
              style={{ backgroundColor: c }}
              title={`切换分组标识色`}
            />
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => onFitToMembers(groupId)}
        className="flex items-center gap-1 px-2 py-1 rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-[11px] font-medium text-text-base hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
        title="自动收缩并紧贴包裹框内成员节点"
      >
        <Minimize2 className="w-3 h-3 text-primary-text" />
        <span>贴合节点</span>
      </button>

      <button
        type="button"
        onClick={() => onDissolveGroup(groupId)}
        className="flex items-center gap-1 px-2 py-1 rounded-md bg-surface-card hover:bg-status-danger-soft border border-border-base hover:border-status-danger-border text-[11px] font-medium text-text-muted hover:text-status-danger-text transition-colors cursor-pointer whitespace-nowrap"
        title="解散此分组框（保留内部所有节点与连线）"
      >
        <Trash2 className="w-3 h-3" />
        <span>解散分组</span>
      </button>

      <span className="hidden md:inline text-[10px] text-text-subtle font-mono pl-1 border-l border-border-base whitespace-nowrap">
        Alt+拖拽仅移框
      </span>
    </div>
  );
};
