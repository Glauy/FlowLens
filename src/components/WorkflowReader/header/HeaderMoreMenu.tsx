/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Check, Link2, Moon, MoreHorizontal, Settings, Sun } from 'lucide-react';
import { THEME_OPTIONS, useAppearance } from '../../../lib/appearance';
import { openWorkspaceSettings } from '../../../lib/preferences';

interface HeaderMoreMenuProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onOpenBindModal?: () => void;
}

export const HeaderMoreMenu: React.FC<HeaderMoreMenuProps> = ({
  isOpen,
  onToggle,
  onClose,
  onOpenBindModal
}) => {
  const { theme, mode, setTheme, setMode } = useAppearance();

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-label="更多操作与外观设置"
        title="更多操作、主题外观与工作区设置"
        className={`h-8 w-8 flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
          isOpen
            ? 'bg-primary-soft text-primary-text border-primary-border'
            : 'bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border-border-base hover:border-border-strong'
        }`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-1.5 w-72 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2.5 z-50 text-xs text-text-base select-none">
          {onOpenBindModal && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBindModal();
                }}
                className="w-full flex items-center justify-between h-8 px-2 rounded-md text-xs font-medium text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Link2 className="w-3.5 h-3.5 text-primary-text" />
                  <span>绑定节点素材</span>
                </span>
                <span className="text-[11px] text-text-subtle">选择输入节点</span>
              </button>
              <div className="border-t border-border-subtle my-2" />
            </>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-medium text-text-muted">明暗模式</span>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-subtle w-32">
                <button
                  type="button"
                  onClick={() => setMode('light')}
                  className={`flex items-center justify-center gap-1 h-6 rounded-sm text-[11px] font-medium transition-colors cursor-pointer ${
                    mode === 'light'
                      ? 'bg-surface-card text-text-strong shadow-card'
                      : 'text-text-muted hover:text-text-strong'
                  }`}
                >
                  <Sun className="w-3 h-3" />
                  <span>浅色</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('dark')}
                  className={`flex items-center justify-center gap-1 h-6 rounded-sm text-[11px] font-medium transition-colors cursor-pointer ${
                    mode === 'dark'
                      ? 'bg-surface-card text-text-strong shadow-card'
                      : 'text-text-muted hover:text-text-strong'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  <span>深色</span>
                </button>
              </div>
            </div>

            <div className="px-1">
              <div className="text-[11px] font-medium text-text-muted mb-1.5">视觉主题</div>
              <div className="space-y-1">
                {THEME_OPTIONS.map(opt => {
                  const isSelected = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer border ${
                        isSelected
                          ? 'bg-primary-soft border-primary-border text-text-strong'
                          : 'border-transparent hover:bg-state-hover text-text-base'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.swatchClass}`}
                          aria-hidden="true"
                        />
                        <span className="font-medium truncate">{opt.name}</span>
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-primary-text shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="border-t border-border-subtle my-2" />

          <button
            type="button"
            onClick={() => {
              onClose();
              openWorkspaceSettings('canvas');
            }}
            className="w-full flex items-center justify-between h-8 px-2 rounded-md text-xs font-medium text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Settings className="w-3.5 h-3.5" />
              <span>画布与工作区设置</span>
            </span>
            <span className="text-[10px] font-mono text-text-subtle">⌘,</span>
          </button>
        </div>
      )}
    </div>
  );
};
