/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { Sun, Moon, Check, Palette, Settings } from 'lucide-react';
import { THEME_OPTIONS, useAppearance, ThemeMeta, ColorMode } from '../../lib/appearance';

interface AppearancePopoverProps {
  placement?: 'header' | 'sidebar-expanded' | 'sidebar-collapsed';
  onOpenSettings?: () => void;
}

const ThemeMiniPreview: React.FC<{ meta: ThemeMeta; mode: ColorMode }> = ({ meta, mode }) => {
  const palette = meta.preview[mode];
  return (
    <div
      className={`w-10 h-7 shrink-0 overflow-hidden border flex ${meta.previewRadius}`}
      style={{
        backgroundColor: palette.canvas,
        borderColor: palette.border
      }}
      aria-hidden="true"
    >
      {/* Mini sidebar */}
      <div
        className="w-2.5 h-full border-r flex flex-col items-center justify-start pt-1 gap-0.5"
        style={{
          backgroundColor: palette.sidebar,
          borderColor: palette.border
        }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: palette.accent }}
        />
        <span
          className="w-1.5 h-0.5 rounded-full opacity-35"
          style={{ backgroundColor: palette.border }}
        />
      </div>
      {/* Mini content area */}
      <div className="flex-1 p-1 flex flex-col justify-between">
        <div
          className="w-3.5 h-1 rounded-full"
          style={{ backgroundColor: palette.accent }}
        />
        <div className="flex gap-0.5">
          <div
            className="flex-1 h-2.5 rounded-[2px] border"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border
            }}
          />
          <div
            className="flex-1 h-2.5 rounded-[2px] border"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border
            }}
          />
        </div>
      </div>
    </div>
  );
};

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  placement = 'header',
  onOpenSettings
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
    <div ref={containerRef} className="relative flex items-center gap-1 shrink-0">
      {placement === 'header' ? (
        <>
          {/* Direct 1-Click Light / Dark Mode Switch */}
          <button
            type="button"
            onClick={toggleMode}
            className="h-8 w-8 flex items-center justify-center rounded-md bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border border-border-base hover:border-border-strong transition-colors cursor-pointer"
            title={mode === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
            aria-label={mode === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
          >
            {mode === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>

          {/* 3-Theme Visual Direction Popover Trigger */}
          <button
            type="button"
            onClick={() => setIsOpen(prev => !prev)}
            className={`h-8 px-2 flex items-center gap-1.5 rounded-md border text-xs transition-colors cursor-pointer whitespace-nowrap ${
              isOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border-border-base hover:border-border-strong'
            }`}
            title={`切换视觉主题（当前：${currentThemeMeta.name}）`}
            aria-label="切换视觉主题"
            aria-expanded={isOpen}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${currentThemeMeta.swatchClass}`}
              aria-hidden="true"
            />
            <Palette className="w-3.5 h-3.5 shrink-0" />
          </button>
        </>
      ) : placement === 'sidebar-collapsed' ? (
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className="w-8 h-8 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
          title={`视觉主题：${currentThemeMeta.name}（${mode === 'dark' ? '深色' : '浅色'}）`}
          aria-label="外观设置"
        >
          <span
            className={`w-3.5 h-3.5 rounded-full ring-1 ring-border-strong ${currentThemeMeta.swatchClass}`}
            aria-hidden="true"
          />
        </button>
      ) : (
        <div className="flex items-center justify-between gap-1 w-full">
          <button
            type="button"
            onClick={() => setIsOpen(prev => !prev)}
            className={`flex-1 flex items-center gap-2 h-8 px-2 rounded-md text-xs transition-colors cursor-pointer min-w-0 ${
              isOpen
                ? 'bg-state-hover text-text-strong'
                : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
            }`}
            title={`视觉主题：${currentThemeMeta.name}`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${currentThemeMeta.swatchClass}`}
              aria-hidden="true"
            />
            <span className="truncate font-medium">{currentThemeMeta.name}</span>
          </button>

          <button
            type="button"
            onClick={toggleMode}
            className="w-8 h-8 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer shrink-0"
            title={mode === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
            aria-label={mode === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
          >
            {mode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      )}

      {isOpen && (
        <div
          className={`absolute ${popoverPositionClass} w-72 bg-surface-popover border border-border-base rounded-lg shadow-popover p-3 z-50 text-xs text-text-base select-none`}
        >
          {/* Visual Theme Selector (3 Complete Design Directions) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-text-strong">视觉主题</span>
              <span className="text-[11px] text-text-subtle">底色 · 强调色 · 圆角 · 字体</span>
            </div>

            <div className="space-y-1">
              {THEME_OPTIONS.map(opt => {
                const isSelected = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTheme(opt.id);
                    }}
                    className={`w-full flex items-center gap-2.5 p-2 rounded-md text-left transition-colors cursor-pointer border ${
                      isSelected
                        ? 'bg-primary-soft border-primary-border text-text-strong'
                        : 'border-transparent hover:bg-state-hover text-text-base'
                    }`}
                  >
                    <ThemeMiniPreview meta={opt} mode={mode} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-xs text-text-strong truncate">
                          {opt.name}
                        </span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-primary-text shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-text-muted truncate mt-0.5">
                        {opt.accentLabel}
                      </div>
                      <div className="text-[10px] text-text-subtle truncate">
                        {opt.geometryLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-border-subtle my-2.5" />

          {/* Orthogonal Light / Dark Mode Switch */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-text-muted">明暗模式</span>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-subtle w-36">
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

          {onOpenSettings && (
            <>
              <div className="border-t border-border-subtle my-2.5" />
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenSettings();
                }}
                className="w-full flex items-center justify-between h-7 px-2 rounded-md text-[11px] font-medium text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Settings className="w-3.5 h-3.5" />
                  <span>打开系统设置与偏好</span>
                </span>
                <span className="text-[10px] text-text-subtle">⌘,</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
