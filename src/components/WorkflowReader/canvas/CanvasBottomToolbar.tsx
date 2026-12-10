/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  HelpCircle,
  Redo2,
  Search,
  SlidersHorizontal,
  Undo2
} from 'lucide-react';
import type { CanvasSettings } from '../../../types/canvasSettings';

interface CanvasBottomToolbarProps {
  viewportZoom: number;
  canvasSettings: CanvasSettings;
  isSettingsOpen: boolean;
  isFinderOpen: boolean;
  isShortcutsOpen: boolean;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsFinderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  zoomAroundCenter: (factor: number) => void;
  handleFitToView: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export const CanvasBottomToolbar: React.FC<CanvasBottomToolbarProps> = ({
  viewportZoom,
  canvasSettings,
  isSettingsOpen,
  isFinderOpen,
  isShortcutsOpen,
  setIsSettingsOpen,
  setIsFinderOpen,
  setIsShortcutsOpen,
  zoomAroundCenter,
  handleFitToView,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false
}) => {
  const [isBottomToolbarHovered, setIsBottomToolbarHovered] = useState(false);
  const bottomToolbarCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (bottomToolbarCloseTimerRef.current !== null) {
        window.clearTimeout(bottomToolbarCloseTimerRef.current);
      }
    };
  }, []);

  const handleBottomToolbarEnter = () => {
    if (bottomToolbarCloseTimerRef.current !== null) {
      window.clearTimeout(bottomToolbarCloseTimerRef.current);
      bottomToolbarCloseTimerRef.current = null;
    }
    setIsBottomToolbarHovered(true);
  };

  const handleBottomToolbarLeave = () => {
    if (bottomToolbarCloseTimerRef.current !== null) {
      window.clearTimeout(bottomToolbarCloseTimerRef.current);
    }
    bottomToolbarCloseTimerRef.current = window.setTimeout(() => {
      setIsBottomToolbarHovered(false);
      bottomToolbarCloseTimerRef.current = null;
    }, 180);
  };

  const isExpanded = isBottomToolbarHovered || isSettingsOpen || isFinderOpen || isShortcutsOpen;

  return (
    <>
      <div
        data-canvas-overlay="true"
        onMouseEnter={handleBottomToolbarEnter}
        onMouseLeave={handleBottomToolbarLeave}
        onClick={() => {
          if (!isExpanded) handleBottomToolbarEnter();
        }}
        title={!isExpanded ? '悬停展开画布缩放、定位与偏好设置工具条' : undefined}
        className={`absolute bottom-5 left-5 z-20 flex items-center bg-surface-popover/95 backdrop-blur-md border rounded-lg py-1 text-xs font-mono text-text-muted shadow-popover transition-[border-color,padding] duration-200 ${
          isExpanded
            ? 'px-2 border-border-strong'
            : 'px-1.5 border-border-base hover:border-border-strong cursor-pointer'
        }`}
      >
        {(onUndo || onRedo) && (
          <div className="flex items-center gap-0.5 pr-1 mr-1 border-r border-border-subtle shrink-0">
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onUndo?.();
              }}
              disabled={!canUndo}
              className={`h-6 w-6 flex items-center justify-center rounded-sm transition-colors ${
                canUndo
                  ? 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
                  : 'text-text-subtle opacity-40 cursor-not-allowed'
              }`}
              title="撤销画布与子图调整 (Ctrl+Z)"
              aria-label="撤销"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onRedo?.();
              }}
              disabled={!canRedo}
              className={`h-6 w-6 flex items-center justify-center rounded-sm transition-colors ${
                canRedo
                  ? 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
                  : 'text-text-subtle opacity-40 cursor-not-allowed'
              }`}
              title="重做画布与子图调整 (Ctrl+Y)"
              aria-label="重做"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <span className="text-text-strong font-bold tabular-nums px-1 min-w-[40px] text-center select-none">
          {Math.round(viewportZoom * 100)}%
        </span>

        {!isExpanded && (
          <div className="flex items-center gap-1 pr-0.5 text-text-muted">
            {canvasSettings.hideAllEdges && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-warning-text" title="已开启隐藏所有连线" />
            )}
            {!canvasSettings.hideAllEdges && canvasSettings.showSimulationEntry && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-success-text" title="已开启画布运行控制条" />
            )}
            <ChevronRight className="w-3.5 h-3.5 text-text-subtle" />
          </div>
        )}

        <div
          className={`flex items-center gap-1.5 overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-200 ease-out ${
            isExpanded ? 'max-w-[620px] opacity-100 ml-1 pointer-events-auto' : 'max-w-0 opacity-0 ml-0 pointer-events-none'
          }`}
        >
          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />
          <button
            onClick={() => zoomAroundCenter(1.2)}
            className="hover:text-text-strong px-1.5 py-0.5 hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
            title="以画布中心放大 (Zoom In)"
          >
            +
          </button>
          <button
            onClick={() => zoomAroundCenter(1 / 1.2)}
            className="hover:text-text-strong px-1.5 py-0.5 hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
            title="以画布中心缩小 (Zoom Out)"
          >
            -
          </button>
          <button
            onClick={handleFitToView}
            className="hover:text-text-strong px-2 py-0.5 hover:bg-state-hover rounded-sm transition-colors cursor-pointer text-primary-text font-sans"
            title="适应画布 (Fit to Canvas, Key: F)"
          >
            适应画布 (F)
          </button>

          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />

          <button
            onClick={() => setIsFinderOpen(prev => !prev)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer font-sans text-xs border ${
              isFinderOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'border-transparent hover:text-text-strong hover:bg-state-hover text-text-base'
            }`}
            title="在画布中秒级搜索定位节点 (快捷键: ⌘F / Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5 text-primary-text" />
            <span>定位 (⌘F)</span>
          </button>

          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />

          <button
            data-settings-trigger="true"
            onClick={() => setIsSettingsOpen(prev => !prev)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer font-sans text-xs border ${
              isSettingsOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : canvasSettings.hideAllEdges
                ? 'bg-status-warning-soft text-status-warning-text border-status-warning-border'
                : 'border-transparent hover:text-text-strong hover:bg-state-hover text-text-base'
            }`}
            title="画布偏好、连线与运行设置"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>设置</span>
            {canvasSettings.hideAllEdges && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-warning-text" title="已开启隐藏所有连线" />
            )}
            {!canvasSettings.hideAllEdges && canvasSettings.showSimulationEntry && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-success-text" title="已启用画布运行控制条" />
            )}
            {!canvasSettings.hideAllEdges && !canvasSettings.showSimulationEntry && canvasSettings.flowAnimation !== 'off' && (
              <span className="w-1.5 h-1.5 rounded-full bg-primary-text" title="流光动效已开启" />
            )}
          </button>

          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />

          <button
            onClick={() => setIsShortcutsOpen(true)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer font-sans text-xs border ${
              isShortcutsOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'border-transparent hover:text-text-strong hover:bg-state-hover text-text-base'
            }`}
            title="查看键盘快捷键速查指南 (快捷键: ?)"
          >
            <HelpCircle className="w-3.5 h-3.5 text-text-muted" />
            <span>快捷键 (?)</span>
          </button>
        </div>
      </div>

    </>
  );
};
