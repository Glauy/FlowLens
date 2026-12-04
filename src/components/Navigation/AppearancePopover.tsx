/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { Sun, Moon, Check, Palette } from 'lucide-react';
import { THEME_OPTIONS, useAppearance } from '../../lib/appearance';

interface AppearancePopoverProps {
  placement?: 'sidebar-expanded' | 'sidebar-collapsed' | 'header';
}

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  placement = 'sidebar-expanded'
}) => {
  const { theme, mode, currentThemeMeta, setTheme, setMode, toggleMode } = useAppearance();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const popoverPositionClass =
    placement === 'header'
      ? 'top-full right-0 mt-1.5'
      : placement === 'sidebar-collapsed'
      ? 'bottom-0 left-full ml-2'
      : 'bottom-full left-0 mb-2';

  return (
    <div ref={containerRef} className="relative">
      {placement === 'sidebar-expanded' ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsOpen(prev => !prev)}
            className="flex-1 flex items-center justify-between px-2 py-1.5 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base hover:border-border-strong text-xs text-text-base transition-colors cursor-pointer min-w-0"
            title="切换材料主题"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span
                className={`w-3.5 h-3.5 rounded-sm border border-border-strong shrink-0 ${currentThemeMeta.swatchClass}`}
              />
              <span className="truncate font-medium">{currentThemeMeta.name}</span>
            </span>
            <span className="text-[10px] text-text-subtle font-mono shrink-0 ml-1">
              {currentThemeMeta.accentLabel}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleMode}
            className="p-1.5 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base hover:border-border-strong text-text-muted hover:text-text-strong transition-colors cursor-pointer shrink-0"
            title={mode === 'dark' ? '切换为日间浅色' : '切换为夜间深色'}
          >
            {mode === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
        </div>
      ) : placement === 'sidebar-collapsed' ? (
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className="w-9 h-9 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover border border-transparent hover:border-border-subtle transition-colors cursor-pointer"
          title={`主题与明暗：${currentThemeMeta.name} (${mode === 'dark' ? '夜间' : '日间'})`}
        >
          <span
            className={`w-4 h-4 rounded-sm border border-border-strong ${currentThemeMeta.swatchClass}`}
          />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className={`flex items-center gap-1.5 p-2 rounded-lg border transition-colors cursor-pointer ${
            isOpen
              ? 'bg-primary-soft text-primary-text border-primary-border'
              : 'bg-surface-card hover:bg-surface-popover text-text-muted hover:text-text-strong border-border-base'
          }`}
          title={`主题与明暗：${currentThemeMeta.name} · ${mode === 'dark' ? '夜间' : '日间'}`}
        >
          <Palette className="w-4 h-4" />
        </button>
      )}

      {isOpen && (
        <div
          className={`absolute ${popoverPositionClass} w-68 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-3 z-50 text-xs text-text-base select-none`}
        >
          {/* Orthogonal Axis 1: Color Mode (Light / Dark) */}
          <div className="mb-3">
            <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider mb-1.5">
              明暗模式
            </div>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-base">
              <button
                type="button"
                onClick={() => setMode('light')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-sm font-medium transition-colors cursor-pointer ${
                  mode === 'light'
                    ? 'bg-surface-card text-text-strong border border-border-base shadow-card'
                    : 'text-text-muted hover:text-text-strong border border-transparent'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>日间</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('dark')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-sm font-medium transition-colors cursor-pointer ${
                  mode === 'dark'
                    ? 'bg-surface-card text-text-strong border border-border-base shadow-card'
                    : 'text-text-muted hover:text-text-strong border border-transparent'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>夜间</span>
              </button>
            </div>
          </div>

          <div className="border-t border-border-subtle my-2.5" />

          {/* Orthogonal Axis 2: Brand Accent Color (Decoupled from Surface) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                品牌强调色
              </span>
              <span className="text-[10px] text-text-subtle">仅作用于主按钮与高亮</span>
            </div>
            <div className="space-y-1">
              {THEME_OPTIONS.map(opt => {
                const isSelected = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`w-full flex items-center gap-2.5 p-2 rounded-md text-left transition-colors cursor-pointer border ${
                      isSelected
                        ? 'bg-primary-soft border-primary-border text-text-strong'
                        : 'border-transparent hover:bg-state-hover text-text-base'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full border border-border-strong shrink-0 ${opt.swatchClass}`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-xs truncate">
                          {opt.name}
                        </span>
                        <span className="text-[10px] font-mono text-text-muted shrink-0">
                          {opt.accentLabel}
                        </span>
                      </div>
                      <div className="text-[10px] text-text-muted truncate mt-0.5">
                        {opt.contextLabel}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-primary-text shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
