/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Check,
  Crosshair,
  File,
  FileText,
  PanelBottom,
  PanelLeft,
  PanelTop,
  Play,
  Radio,
  Settings,
  Square,
  Video,
  Volume2,
  X
} from 'lucide-react';
import type { AssetRecord } from '../../../types/workflow';
import type { ExecutionBarPosition } from '../../../types/canvasSettings';
import type {
  CapturedComfyOutputAsset,
  ComfyRunnerController
} from '../verify/useLocalComfyRunner';

interface CanvasExecutionBarProps {
  runner: ComfyRunnerController;
  nodeCount: number;
  comfyUiUrl?: string;
  position?: ExecutionBarPosition;
  onChangePosition?: (pos: ExecutionBarPosition) => void;
  onOpenSettings?: () => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
}

const POSITION_LABELS: Record<ExecutionBarPosition, string> = {
  bottom: '底部',
  top: '顶部',
  left: '左侧'
};

const POSITION_OPTIONS: Array<{
  id: ExecutionBarPosition;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'bottom', label: '底部', icon: PanelBottom },
  { id: 'top', label: '顶部', icon: PanelTop },
  { id: 'left', label: '左侧', icon: PanelLeft }
];

function outputToAsset(output: CapturedComfyOutputAsset): AssetRecord {
  const type: AssetRecord['type'] =
    output.kind === 'audio'
      ? 'audio'
      : output.kind === 'video'
        ? output.mimeType.startsWith('image/')
          ? 'output'
          : 'video'
        : output.kind === 'text'
          ? 'text'
          : output.kind === 'image'
            ? 'output'
            : 'attachment';
  return {
    id: `run_preview_${output.filename}`,
    name: output.filename,
    type,
    mimeType: output.mimeType,
    dataUrl: output.dataUrl,
    size: output.size,
    createdAt: Date.now()
  };
}

const OutputArtifactThumb: React.FC<{
  output: CapturedComfyOutputAsset;
  onPreviewAsset?: (asset: AssetRecord) => void;
}> = ({ output, onPreviewAsset }) => {
  const mime = output.mimeType || '';
  const kind = output.kind ?? (mime.startsWith('image/') ? 'image' : 'file');
  const isImage = kind === 'image' || mime === 'image/gif';
  const isVideo = kind === 'video' && mime.startsWith('video/');
  const title =
    kind === 'text'
      ? output.text?.slice(0, 120) || output.filename
      : `${output.filename}${output.mode === 'sim' ? '（模拟占位）' : ''}`;

  return (
    <button
      type="button"
      onClick={() => onPreviewAsset?.(outputToAsset(output))}
      className="group relative w-11 h-8 rounded overflow-hidden border border-border-base hover:border-primary-border bg-surface-sunken cursor-pointer transition-colors flex items-center justify-center"
      title={title}
    >
      {isImage && (
        <img src={output.dataUrl} alt={output.filename} className="w-full h-full object-cover" />
      )}
      {isVideo && (
        <video
          src={output.dataUrl}
          muted
          loop
          playsInline
          className="w-full h-full object-cover"
        />
      )}
      {kind === 'audio' && <Volume2 className="w-3.5 h-3.5 text-primary-text" />}
      {kind === 'text' && <FileText className="w-3.5 h-3.5 text-primary-text" />}
      {(kind === 'file' || kind === 'latent') && (
        <File className="w-3.5 h-3.5 text-text-muted" />
      )}
      {kind === 'video' && (
        <span className="absolute bottom-0 right-0 p-0.5 rounded-tl-sm bg-media-scrim text-text-on-media">
          <Video className="w-2.5 h-2.5" />
        </span>
      )}
    </button>
  );
};

/**
 * Dock control: opening a menu is intentional. A one-click cycle hides the
 * three possible states and moves a large overlay on every accidental click,
 * so the floating button acts as a compact shortcut for the same explicit
 * 底部 / 顶部 / 左侧 choice exposed in Canvas Settings.
 */
const PositionDockControl: React.FC<{
  position: ExecutionBarPosition;
  onChangePosition: (pos: ExecutionBarPosition) => void;
  vertical: boolean;
}> = ({ position, onChangePosition, vertical }) => {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const CurrentIcon =
    position === 'top' ? PanelTop : position === 'left' ? PanelLeft : PanelBottom;

  useEffect(() => {
    if (!isOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const selectPosition = (next: ExecutionBarPosition) => {
    onChangePosition(next);
    setIsOpen(false);
    window.setTimeout(() => {
      document
        .querySelector<HTMLButtonElement>('[data-position-dock-trigger]')
        ?.focus();
    }, 0);
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(
      rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const startIndex = currentIndex >= 0 ? currentIndex : delta === 1 ? -1 : 0;
    const nextIndex = (startIndex + delta + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  const menuPositionClass = vertical
    ? 'left-full top-1/2 -translate-y-1/2 ml-2'
    : position === 'top'
      ? 'top-full left-0 mt-2'
      : 'bottom-full left-0 mb-2';

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-position-dock-trigger
        onClick={() => setIsOpen(open => !open)}
        aria-label={`切换运行栏停靠位置，当前${POSITION_LABELS[position]}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className={
          vertical
            ? `w-full h-5 flex items-center justify-center rounded border-t border-border-subtle pt-0.5 transition-colors cursor-pointer ${
                isOpen
                  ? 'bg-state-hover text-text-strong'
                  : 'text-text-subtle hover:text-text-strong hover:bg-state-hover'
              }`
            : `h-6 w-6 flex items-center justify-center rounded transition-colors cursor-pointer ${
                isOpen
                  ? 'bg-state-hover text-text-strong'
                  : 'text-text-subtle hover:text-text-strong hover:bg-state-hover'
              }`
        }
        title={`停靠位置：${POSITION_LABELS[position]}（点击选择）`}
      >
        <CurrentIcon className={vertical ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="运行栏停靠位置"
          onKeyDown={handleMenuKeyDown}
          className={`absolute z-50 w-32 p-1 rounded-md border border-border-base bg-surface-popover shadow-popover ${menuPositionClass}`}
        >
          <div className="px-2 py-1 mb-1 text-[10px] text-text-subtle border-b border-border-subtle">
            停靠位置
          </div>
          <div className="flex flex-col gap-0.5">
            {POSITION_OPTIONS.map(option => {
              const Icon = option.icon;
              const active = position === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  autoFocus={active}
                  onClick={() => selectPosition(option.id)}
                  className={`w-full inline-flex items-center gap-1.5 px-2 py-1.5 rounded-sm text-[11px] text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary-soft text-primary-text'
                      : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{option.label}</span>
                  {active && <Check className="w-3 h-3 ml-auto shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const CanvasExecutionBar: React.FC<CanvasExecutionBarProps> = ({
  runner,
  nodeCount,
  comfyUiUrl,
  position = 'bottom',
  onChangePosition,
  onOpenSettings,
  onPreviewAsset
}) => {
  const isDisabled = runner.loading || nodeCount === 0;
  const hasOutputs = runner.capturedOutputs.length > 0;
  const showOutcomeBar = runner.runPhase === 'done' || runner.runPhase === 'error';
  const isVertical = position === 'left';

  const containerPositionClass =
    position === 'top'
      ? 'top-3 left-1/2 -translate-x-1/2 flex-col items-center max-w-[calc(100%-17rem)]'
      : position === 'left'
      ? 'left-4 top-1/2 -translate-y-1/2 flex-row items-center max-h-[calc(100%-8rem)]'
      : 'bottom-5 left-1/2 -translate-x-1/2 flex-col items-center max-w-[calc(100%-2rem)]';

  const outcomeStrip = showOutcomeBar && hasOutputs && (
    <div
      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface-popover/95 backdrop-blur-md border border-border-base shadow-popover ${
        isVertical ? 'max-w-[280px] flex-wrap' : ''
      }`}
    >
      <div className="flex items-center gap-1.5">
        {runner.capturedOutputs.map((out, idx) => (
          <OutputArtifactThumb
            key={`${out.nodeId ?? 'node'}_${out.filename}_${idx}`}
            output={out}
            onPreviewAsset={onPreviewAsset}
          />
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-text-muted pl-1.5 border-l border-border-subtle">
        <span className="whitespace-nowrap">
          {runner.executionMode === 'sim' ? '模拟占位预览' : '真实输出已归档'}
        </span>
        {runner.executionMode === 'sim' && (
          <button
            type="button"
            onClick={() => void runner.handleArchiveCapturedOutputs()}
            className="h-6 px-2 rounded bg-primary-soft hover:opacity-90 border border-primary-border text-primary-text text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-opacity whitespace-nowrap"
            title="将此模拟占位输出保存到工作流「素材关联」"
          >
            <BookmarkPlus className="w-3 h-3" />
            <span>归档</span>
          </button>
        )}
      </div>
    </div>
  );

  const dockShellClass = `flex ${
    isVertical ? 'flex-col items-center gap-1.5 p-1.5 w-[56px]' : 'items-center gap-1.5 px-2 py-1'
  } rounded-lg bg-surface-popover/95 backdrop-blur-md border shadow-popover transition-colors ${
    runner.isRunning
      ? 'border-status-success-border'
      : runner.runPhase === 'error'
      ? 'border-status-danger-border'
      : 'border-border-base hover:border-border-strong'
  }`;

  const executionDock = isVertical ? (
    /* Left Vertical Dock */
    <div className={dockShellClass}>
      {runner.isRunning ? (
        <>
          <span
            className="inline-flex items-center justify-center gap-1 w-full py-0.5 rounded bg-status-success-soft border border-status-success-border text-[10px] font-mono font-semibold text-status-success-text"
            title={runner.runStatusText || '正在执行工作流'}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-status-success-text animate-pulse" />
            <span>{runner.runProgressPct > 0 ? `${runner.runProgressPct}%` : '运行'}</span>
          </span>

          {runner.runProgressPct > 0 && (
            <div className="w-full h-1 rounded-full bg-border-subtle overflow-hidden">
              <div
                className="h-full bg-status-success-base transition-all duration-150"
                style={{ width: `${runner.runProgressPct}%` }}
              />
            </div>
          )}

          {runner.executionMode === 'sim' && (
            <button
              type="button"
              onClick={runner.cycleSimSpeed}
              className="w-full h-6 rounded text-[10px] font-mono tabular-nums text-text-base hover:text-text-strong hover:bg-state-hover border border-border-base transition-colors cursor-pointer"
              title="调整后端模拟倍速"
            >
              {runner.simSpeed}x
            </button>
          )}

          <button
            type="button"
            onClick={runner.toggleAutoPan}
            className={`w-full h-6 flex items-center justify-center rounded transition-colors cursor-pointer border ${
              runner.autoPan
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
            }`}
            title={runner.autoPan ? '视口自动跟随活动节点：开启' : '视口自动跟随：关闭'}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={runner.handleStopRun}
            className="w-full py-1.5 rounded-md bg-status-danger-soft hover:opacity-90 border border-status-danger-border text-status-danger-text text-[10px] font-semibold flex flex-col items-center gap-0.5 transition-opacity cursor-pointer"
            title="发送中断指令并停止执行 (Esc)"
          >
            <Square className="w-2.5 h-2.5 fill-current" />
            <span>中断</span>
          </button>
        </>
      ) : (
        <>
          <div
            role="group"
            aria-label="运行环境模式"
            className="w-full flex flex-col gap-0.5 p-0.5 rounded-md bg-surface-sunken border border-border-subtle"
          >
            <button
              type="button"
              onClick={() => runner.setExecutionMode('sim')}
              className={`w-full py-1 rounded-sm text-[10px] font-medium flex flex-col items-center gap-0.5 transition-colors cursor-pointer ${
                runner.executionMode === 'sim'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="提交至后端模拟 ComfyUI 引擎运行，走完整 DAG 校验与 WS 事件推送链路；不执行真实扩散，输出为占位预览"
            >
              <Activity className="w-3 h-3 text-primary-text" />
              <span>模拟</span>
            </button>
            <button
              type="button"
              onClick={() => runner.setExecutionMode('live')}
              className={`w-full py-1 rounded-sm text-[10px] font-medium flex flex-col items-center gap-0.5 transition-colors cursor-pointer ${
                runner.executionMode === 'live'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title={
                comfyUiUrl
                  ? `提交至本机 ComfyUI (${comfyUiUrl}) 真实运行`
                  : '提交至已配置的 ComfyUI 服务真实运行'
              }
            >
              <Radio
                className={`w-3 h-3 ${
                  runner.executionMode === 'live'
                    ? comfyUiUrl
                      ? 'text-status-success-text'
                      : 'text-status-warning-text'
                    : 'text-text-subtle'
                }`}
              />
              <span>真实</span>
            </button>
          </div>

          {runner.executionMode === 'sim' ? (
            <button
              type="button"
              onClick={runner.cycleSimSpeed}
              className="w-full h-5 rounded text-[10px] font-mono tabular-nums text-text-muted hover:text-text-strong hover:bg-state-hover border border-transparent hover:border-border-base transition-colors cursor-pointer"
              title="设置模拟推演倍速 (0.5x / 1x / 1.5x / 2x)"
            >
              {runner.simSpeed}x
            </button>
          ) : (
            onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full h-6 flex items-center justify-center rounded text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title={comfyUiUrl ? `本机 ComfyUI: ${comfyUiUrl}` : '配置本机 ComfyUI 服务地址'}
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => void runner.handleQueueRun()}
            disabled={isDisabled}
            className={`w-full py-2 px-1 rounded-md text-[10px] font-semibold flex flex-col items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed border ${
              runner.executionMode === 'sim'
                ? 'bg-primary-soft hover:opacity-90 border-primary-border text-primary-text'
                : 'bg-status-success-soft hover:opacity-90 border-status-success-border text-status-success-text'
            }`}
            title={
              runner.executionMode === 'sim'
                ? '推送工作流至后端模拟引擎执行并实时预览（占位图，不执行真实扩散）'
                : '推送工作流至本机 ComfyUI 队列执行'
            }
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{runner.executionMode === 'sim' ? '模拟' : '运行'}</span>
          </button>

          {showOutcomeBar && (
            <button
              type="button"
              onClick={runner.handleDismissRun}
              className={`w-full h-5 flex items-center justify-center rounded border text-[10px] cursor-pointer transition-colors ${
                runner.runPhase === 'error'
                  ? 'border-status-danger-border text-status-danger-text bg-status-danger-soft'
                  : 'border-status-success-border text-status-success-text bg-status-success-soft'
              }`}
              title={`${runner.runPhase === 'error' ? runner.runError : runner.runStatusText}（点击收起结果提示）`}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </>
      )}

      {onChangePosition && (
        <PositionDockControl
          position={position}
          onChangePosition={onChangePosition}
          vertical
        />
      )}
    </div>
  ) : (
    /* Top / Bottom Horizontal Dock */
    <div className={dockShellClass}>
      {onChangePosition && (
        <>
          <PositionDockControl
            position={position}
            onChangePosition={onChangePosition}
            vertical={false}
          />
          <div className="w-px h-5 bg-border-subtle shrink-0" aria-hidden="true" />
        </>
      )}

      {runner.isRunning ? (
        <>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-status-success-soft border border-status-success-border text-[10px] font-mono font-semibold text-status-success-text shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success-text animate-pulse" />
            {runner.executionMode === 'sim' ? '模拟' : '真实'}
          </span>

          <div className="flex flex-col min-w-0 max-w-[210px] sm:max-w-[270px] px-1">
            <div className="flex items-center gap-2 text-[11px] font-medium text-text-strong">
              <span className="truncate" title={runner.runStatusText}>
                {runner.runStatusText || '正在执行工作流...'}
              </span>
              {runner.runProgressPct > 0 && (
                <span className="font-mono tabular-nums text-[10px] font-bold text-primary-text shrink-0">
                  {runner.runProgressPct}%
                </span>
              )}
            </div>
            {runner.runProgressPct > 0 && (
              <div className="w-full h-1 mt-1 rounded-full bg-border-subtle overflow-hidden">
                <div
                  className="h-full bg-status-success-base transition-all duration-150"
                  style={{ width: `${runner.runProgressPct}%` }}
                />
              </div>
            )}
          </div>

          {runner.executionMode === 'sim' && (
            <button
              type="button"
              onClick={runner.cycleSimSpeed}
              className="h-6 px-1.5 rounded text-[10px] font-mono tabular-nums text-text-base hover:text-text-strong hover:bg-state-hover border border-border-base transition-colors cursor-pointer shrink-0"
              title="调整后端模拟倍速"
            >
              {runner.simSpeed}x
            </button>
          )}

          <button
            type="button"
            onClick={runner.toggleAutoPan}
            className={`h-6 w-6 flex items-center justify-center rounded transition-colors cursor-pointer border shrink-0 ${
              runner.autoPan
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
            }`}
            title={runner.autoPan ? '视口自动跟随活动节点：开启' : '视口自动跟随：关闭'}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={runner.handleStopRun}
            className="h-7 px-2.5 rounded-md bg-status-danger-soft hover:opacity-90 border border-status-danger-border text-status-danger-text text-xs font-semibold inline-flex items-center gap-1 transition-opacity cursor-pointer shrink-0 whitespace-nowrap"
            title="发送中断指令并停止执行 (Esc)"
          >
            <Square className="w-2.5 h-2.5 fill-current" />
            <span>中断</span>
          </button>
        </>
      ) : (
        <>
          {/* Unified Dimension Switch: Simulated Backend vs Live ComfyUI */}
          <div
            role="group"
            aria-label="运行环境模式"
            className="flex items-center p-0.5 rounded-md bg-surface-sunken border border-border-subtle shrink-0"
          >
            <button
              type="button"
              onClick={() => runner.setExecutionMode('sim')}
              className={`h-6 px-2 rounded-sm text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                runner.executionMode === 'sim'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="提交至后端模拟 ComfyUI 引擎运行，走完整 DAG 校验与 WS 事件推送链路；不执行真实扩散，输出为占位预览"
            >
              <Activity className="w-3 h-3 text-primary-text" />
              <span>模拟</span>
            </button>
            <button
              type="button"
              onClick={() => runner.setExecutionMode('live')}
              className={`h-6 px-2 rounded-sm text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                runner.executionMode === 'live'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title={
                comfyUiUrl
                  ? `提交至本机 ComfyUI (${comfyUiUrl}) 真实运行`
                  : '提交至已配置的 ComfyUI 服务真实运行'
              }
            >
              <Radio
                className={`w-3 h-3 ${
                  runner.executionMode === 'live'
                    ? comfyUiUrl
                      ? 'text-status-success-text'
                      : 'text-status-warning-text'
                    : 'text-text-subtle'
                }`}
              />
              <span>真实</span>
            </button>
          </div>

          {runner.executionMode === 'sim' ? (
            <button
              type="button"
              onClick={runner.cycleSimSpeed}
              className="h-6 px-1.5 rounded text-[10px] font-mono tabular-nums text-text-muted hover:text-text-strong hover:bg-state-hover border border-transparent hover:border-border-base transition-colors cursor-pointer shrink-0"
              title="设置模拟推演倍速 (0.5x / 1x / 1.5x / 2x)"
            >
              {runner.simSpeed}x
            </button>
          ) : (
            onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="h-6 w-6 flex items-center justify-center rounded text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer shrink-0"
                title={comfyUiUrl ? `本机 ComfyUI: ${comfyUiUrl}` : '配置本机 ComfyUI 服务地址'}
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            )
          )}

          {showOutcomeBar && (
            <div className="flex items-center gap-1.5 pl-1 pr-0.5 max-w-[190px] sm:max-w-[230px]">
              <span
                className={`text-[11px] truncate ${
                  runner.runPhase === 'error'
                    ? 'text-status-danger-text font-medium'
                    : 'text-status-success-text font-medium'
                }`}
                title={runner.runPhase === 'error' ? runner.runError : runner.runStatusText}
              >
                {runner.runPhase === 'error' ? runner.runError : runner.runStatusText}
              </span>
              <button
                type="button"
                onClick={runner.handleDismissRun}
                className="p-0.5 rounded text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer shrink-0"
                title="收起状态"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void runner.handleQueueRun()}
            disabled={isDisabled}
            className={`h-7 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap border ${
              runner.executionMode === 'sim'
                ? 'bg-primary-soft hover:opacity-90 border-primary-border text-primary-text'
                : 'bg-status-success-soft hover:opacity-90 border-status-success-border text-status-success-text'
            }`}
            title={
              runner.executionMode === 'sim'
                ? '推送工作流至后端模拟引擎执行并实时预览（占位图，不执行真实扩散）'
                : '推送工作流至本机 ComfyUI 队列执行'
            }
          >
            <Play className="w-3 h-3 fill-current" />
            <span>{runner.executionMode === 'sim' ? '模拟运行' : '运行队列'}</span>
          </button>
        </>
      )}
    </div>
  );

  return (
    <div
      data-canvas-overlay="true"
      onMouseDown={e => e.stopPropagation()}
      className={`absolute z-30 flex gap-2 select-none ${containerPositionClass}`}
    >
      {position === 'bottom' ? (
        <>
          {outcomeStrip}
          {executionDock}
        </>
      ) : (
        <>
          {executionDock}
          {outcomeStrip}
        </>
      )}
    </div>
  );
};
