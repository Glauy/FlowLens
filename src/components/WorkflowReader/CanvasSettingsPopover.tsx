/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect } from 'react';
import {
  SlidersHorizontal,
  EyeOff,
  Eye,
  GitFork,
  Sparkles,
  Spline,
  Grid3X3,
  RotateCcw,
  X,
  Zap,
  Check,
  Map as MapIcon,
  Filter,
  Play,
  PanelBottom,
  PanelTop,
  PanelLeft,
  Paintbrush
} from 'lucide-react';
import {
  CanvasSettings,
  ExecutionBarPosition,
  FlowAnimationMode,
  FlowSpeed,
  NodeColorStyle,
  WireStyle,
  DEFAULT_CANVAS_SETTINGS
} from '../../types/canvasSettings';
import { openWorkspaceSettings } from '../../lib/preferences';

interface CanvasSettingsPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  settings: CanvasSettings;
  onUpdateSettings: (updated: Partial<CanvasSettings>) => void;
  onResetDefaults: () => void;
}

export const CanvasSettingsPopover: React.FC<CanvasSettingsPopoverProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onResetDefaults
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close when clicking outside (excluding the settings toggle trigger button to prevent reopen bounce)
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-settings-trigger="true"]')) return;
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={popoverRef}
      data-canvas-overlay="true"
      onMouseDown={e => e.stopPropagation()}
      className="absolute bottom-16 left-5 z-40 w-80 max-h-[calc(100vh-140px)] overflow-y-auto bg-surface-popover border border-border-strong rounded-lg shadow-popover p-4 text-text-base select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-border-base mb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-primary-text" />
          <h4 className="text-xs font-bold text-text-strong tracking-wide">画布显示偏好设置</h4>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onResetDefaults}
            className="p-1 text-text-subtle hover:text-text-strong hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
            title="恢复默认设置"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="p-1 text-text-subtle hover:text-text-strong hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-3.5 text-xs">
        {/* 0. 隐藏未连接节点端口 */}
        <div className="flex items-center justify-between gap-2 p-2.5 bg-surface-card rounded-md border border-border-subtle">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-primary-text shrink-0" />
            <div>
              <div className="font-semibold text-text-strong">隐藏未连接节点端口</div>
              <div className="text-[10px] text-text-muted leading-tight">
                仅显示已连线属性，收敛长节点空白
              </div>
            </div>
          </div>
          <button
            onClick={() => onUpdateSettings({ hideUnconnectedPorts: !settings.hideUnconnectedPorts })}
            className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
              settings.hideUnconnectedPorts ? 'bg-primary-base' : 'bg-surface-sunken border border-border-base'
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full shadow-card transform transition-transform ${
                settings.hideUnconnectedPorts
                  ? 'translate-x-4 bg-text-on-primary'
                  : 'translate-x-0 bg-text-muted'
              }`}
            />
          </button>
        </div>

        {/* 1. 全局隐藏连线 */}
        <div className="flex items-center justify-between gap-2 p-2.5 bg-surface-card rounded-md border border-border-subtle">
          <div className="flex items-center gap-2">
            {settings.hideAllEdges ? (
              <EyeOff className="w-4 h-4 text-status-warning-text shrink-0" />
            ) : (
              <Eye className="w-4 h-4 text-text-muted shrink-0" />
            )}
            <div>
              <div className="font-semibold text-text-strong">隐藏所有连线</div>
              <div className="text-[10px] text-text-muted leading-tight">
                不绘制边，仅高亮上下游节点
              </div>
            </div>
          </div>
          <button
            onClick={() => onUpdateSettings({ hideAllEdges: !settings.hideAllEdges })}
            className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
              settings.hideAllEdges ? 'bg-status-warning-base' : 'bg-surface-sunken border border-border-base'
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full shadow-card transform transition-transform ${
                settings.hideAllEdges
                  ? 'translate-x-4 bg-status-warning-on'
                  : 'translate-x-0 bg-text-muted'
              }`}
            />
          </button>
        </div>

        {/* 2. 点击节点展示上下游模式 */}
        <div className="flex items-center justify-between gap-2 p-2.5 bg-surface-card rounded-md border border-border-subtle">
          <div className="flex items-center gap-2">
            <GitFork className="w-4 h-4 text-primary-text shrink-0" />
            <div>
              <div className="font-semibold text-text-strong">上下游拓扑聚焦</div>
              <div className="text-[10px] text-text-muted leading-tight">
                点击节点高亮上下游，淡化无关节点
              </div>
            </div>
          </div>
          <button
            onClick={() => onUpdateSettings({ focusMode: !settings.focusMode })}
            className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
              settings.focusMode ? 'bg-primary-base' : 'bg-surface-sunken border border-border-base'
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full shadow-card transform transition-transform ${
                settings.focusMode
                  ? 'translate-x-4 bg-text-on-primary'
                  : 'translate-x-0 bg-text-muted'
              }`}
            />
          </button>
        </div>

        {/* 3. 聚焦时仅展示关联边 */}
        {!settings.hideAllEdges && settings.focusMode && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-surface-card/70 rounded-md border border-border-subtle">
            <div>
              <div className="font-medium text-text-base text-[11px]">聚焦时仅保留关联边</div>
              <div className="text-[10px] text-text-muted">隐藏非当前链路的其他连线</div>
            </div>
            <button
              onClick={() => onUpdateSettings({ focusOnlyActiveEdges: !settings.focusOnlyActiveEdges })}
              className={`w-7 h-4 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                settings.focusOnlyActiveEdges ? 'bg-primary-base' : 'bg-surface-sunken border border-border-base'
              }`}
            >
              <div
                className={`w-3 h-3 rounded-full shadow-card transform transition-transform ${
                  settings.focusOnlyActiveEdges
                    ? 'translate-x-3 bg-text-on-primary'
                    : 'translate-x-0 bg-text-muted'
                }`}
              />
            </button>
          </div>
        )}

        {/* 4. 流光动效模式 */}
        {!settings.hideAllEdges && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-text-base">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-primary-text" />
                <span>连线流光动效</span>
              </span>
              <span className="text-[10px] text-text-subtle font-mono">Stream Flow</span>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-surface-sunken p-1 rounded-md border border-border-base text-[10px]">
              {(
                [
                  { id: 'active_only', label: '仅上下游' },
                  { id: 'always', label: '全图常开' },
                  { id: 'off', label: '关闭' }
                ] as { id: FlowAnimationMode; label: string }[]
              ).map(opt => (
                <button
                  key={opt.id}
                  onClick={() => onUpdateSettings({ flowAnimation: opt.id })}
                  className={`py-1 rounded-sm font-medium transition-colors cursor-pointer text-center border ${
                    settings.flowAnimation === opt.id
                      ? 'bg-primary-soft text-primary-text border-primary-border'
                      : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* 流光速度调节 */}
            {settings.flowAnimation !== 'off' && (
              <div className="flex items-center justify-between px-1 pt-1 text-[10px] text-text-muted">
                <span className="flex items-center gap-1">
                  <Zap className="w-3 h-3 text-primary-text" />
                  <span>流光速率:</span>
                </span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'slow', label: '舒缓' },
                      { id: 'normal', label: '标准' },
                      { id: 'fast', label: '极速' }
                    ] as { id: FlowSpeed; label: string }[]
                  ).map(spd => (
                    <button
                      key={spd.id}
                      onClick={() => onUpdateSettings({ flowSpeed: spd.id })}
                      className={`px-1.5 py-0.5 rounded-sm transition-colors cursor-pointer ${
                        settings.flowSpeed === spd.id
                          ? 'bg-surface-card text-text-strong font-bold border border-border-base'
                          : 'text-text-subtle hover:text-text-base'
                      }`}
                    >
                      {spd.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. 连线风格选择 */}
        {!settings.hideAllEdges && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-text-base">
              <span className="flex items-center gap-1.5">
                <Spline className="w-3.5 h-3.5 text-primary-text" />
                <span>连线风格</span>
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-surface-sunken p-1 rounded-md border border-border-base text-[10px]">
              {(
                [
                  { id: 'bezier', label: '平滑曲线' },
                  { id: 'step', label: '直角折线' },
                  { id: 'straight', label: '直线' }
                ] as { id: WireStyle; label: string }[]
              ).map(st => (
                <button
                  key={st.id}
                  onClick={() => onUpdateSettings({ wireStyle: st.id })}
                  className={`py-1 rounded-sm font-medium transition-colors cursor-pointer text-center border ${
                    settings.wireStyle === st.id
                      ? 'bg-primary-soft text-primary-text border-primary-border'
                      : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 5.5 节点着色形态 & 全局配色入口 */}
        <div className="space-y-1.5 pt-2 border-t border-border-base">
          <div className="flex items-center justify-between text-[11px] font-semibold text-text-base">
            <span className="flex items-center gap-1.5">
              <Paintbrush className="w-3.5 h-3.5 text-primary-text" />
              <span>节点着色形态</span>
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                openWorkspaceSettings('node_colors');
              }}
              className="text-[10px] font-medium text-primary-text hover:underline cursor-pointer"
            >
              配置分类规则 →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 bg-surface-sunken p-1 rounded-md border border-border-base text-[10px]">
            {(
              [
                { id: 'header', label: '顶部色条' },
                { id: 'full', label: '整卡着色' }
              ] as { id: NodeColorStyle; label: string }[]
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateSettings({ nodeColorStyle: opt.id })}
                className={`py-1 rounded-sm font-medium transition-colors cursor-pointer text-center border ${
                  settings.nodeColorStyle === opt.id
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 6. 背景点阵 */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-base text-[11px]">
          <span className="flex items-center gap-1.5 text-text-muted">
            <Grid3X3 className="w-3.5 h-3.5 text-text-subtle" />
            <span>背景点阵网格</span>
          </span>
          <button
            onClick={() => onUpdateSettings({ showGrid: !settings.showGrid })}
            className={`w-7 h-4 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
              settings.showGrid ? 'bg-primary-base' : 'bg-surface-sunken border border-border-base'
            }`}
          >
            <div
              className={`w-3 h-3 rounded-full shadow-card transform transition-transform ${
                settings.showGrid
                  ? 'translate-x-3 bg-text-on-primary'
                  : 'translate-x-0 bg-text-muted'
              }`}
            />
          </button>
        </div>

        {/* 7. 右下角鹰眼小地图 */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-base text-[11px]">
          <span className="flex items-center gap-1.5 text-text-muted">
            <MapIcon className="w-3.5 h-3.5 text-primary-text" />
            <span>全图鹰眼小地图</span>
          </span>
          <button
            onClick={() => onUpdateSettings({ showMinimap: !settings.showMinimap })}
            className={`w-7 h-4 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
              settings.showMinimap ? 'bg-primary-base' : 'bg-surface-sunken border border-border-base'
            }`}
          >
            <div
              className={`w-3 h-3 rounded-full shadow-card transform transition-transform ${
                settings.showMinimap
                  ? 'translate-x-3 bg-text-on-primary'
                  : 'translate-x-0 bg-text-muted'
              }`}
            />
          </button>
        </div>

        {/* 8. 画布运行控制台与停靠位置 */}
        <div className="space-y-2 pt-2 border-t border-border-base text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Play className="w-3.5 h-3.5 text-status-success-text shrink-0" />
              <div>
                <div className="text-text-base font-medium">显示画布运行控制台</div>
                <div className="text-[10px] text-text-subtle leading-tight">
                  支持模拟 / 真实 ComfyUI 运行控制
                </div>
              </div>
            </div>
            <button
              onClick={() => onUpdateSettings({ showSimulationEntry: !settings.showSimulationEntry })}
              className={`w-7 h-4 flex items-center rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                settings.showSimulationEntry ? 'bg-status-success-base' : 'bg-surface-sunken border border-border-base'
              }`}
            >
              <div
                className={`w-3 h-3 rounded-full shadow-card transform transition-transform ${
                  settings.showSimulationEntry
                    ? 'translate-x-3 bg-text-on-status'
                    : 'translate-x-0 bg-text-muted'
                }`}
              />
            </button>
          </div>

          {settings.showSimulationEntry && (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[10px] text-text-muted shrink-0">停靠位置</span>
              <div className="grid grid-cols-3 gap-1 bg-surface-sunken p-0.5 rounded-md border border-border-base text-[10px] flex-1 max-w-[180px]">
                {(
                  [
                    { id: 'bottom', label: '底部', icon: PanelBottom },
                    { id: 'top', label: '顶部', icon: PanelTop },
                    { id: 'left', label: '左侧', icon: PanelLeft }
                  ] as Array<{ id: ExecutionBarPosition; label: string; icon: React.ComponentType<{ className?: string }> }>
                ).map(opt => {
                  const Icon = opt.icon;
                  const active = settings.executionBarPosition === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ executionBarPosition: opt.id })}
                      className={`py-1 px-1.5 rounded-sm font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer border whitespace-nowrap ${
                        active
                          ? 'bg-primary-soft text-primary-text border-primary-border'
                          : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
                      }`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
