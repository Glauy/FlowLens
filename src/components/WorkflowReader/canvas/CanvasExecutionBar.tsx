/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Activity,
  BookmarkPlus,
  Crosshair,
  PanelBottom,
  PanelLeft,
  PanelTop,
  Play,
  Radio,
  Settings,
  Square,
  X
} from 'lucide-react';
import type { AssetRecord } from '../../../types/workflow';
import type { ExecutionBarPosition } from '../../../types/canvasSettings';
import type { ComfyRunnerController } from '../verify/useLocalComfyRunner';

interface CanvasExecutionBarProps {
  runner: ComfyRunnerController;
  nodeCount: number;
  comfyUiUrl?: string;
  position?: ExecutionBarPosition;
  onChangePosition?: (pos: ExecutionBarPosition) => void;
  onOpenSettings?: () => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
}

const POSITION_CYCLE: ExecutionBarPosition[] = ['bottom', 'top', 'left'];
const POSITION_LABELS: Record<ExecutionBarPosition, string> = {
  bottom: '底部',
  top: '顶部',
  left: '左侧'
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

  const cyclePosition = () => {
    if (!onChangePosition) return;
    const idx = POSITION_CYCLE.indexOf(position);
    const next = POSITION_CYCLE[(idx + 1) % POSITION_CYCLE.length];
    onChangePosition(next);
  };

  const DockPosIcon =
    position === 'top' ? PanelTop : position === 'left' ? PanelLeft : PanelBottom;
  const nextPosition =
    POSITION_CYCLE[(POSITION_CYCLE.indexOf(position) + 1) % POSITION_CYCLE.length];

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
          <button
            key={`${out.filename}_${idx}`}
            type="button"
            onClick={() =>
              onPreviewAsset?.({
                id: `run_preview_${idx}`,
                name: out.filename,
                type: 'output',
                mimeType: out.mimeType,
                dataUrl: out.dataUrl,
                size: out.size,
                createdAt: Date.now()
              })
            }
            className="group relative w-11 h-8 rounded overflow-hidden border border-border-base hover:border-primary-border bg-surface-sunken cursor-pointer transition-colors"
            title={`点击大图预览 ${out.filename}`}
          >
            <img
              src={out.dataUrl}
              alt={out.filename}
              className="w-full h-full object-cover"
            />
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-text-muted pl-1.5 border-l border-border-subtle">
        <span className="whitespace-nowrap">
          {runner.executionMode === 'sim' ? '模拟效果预览' : '真实出图已归档'}
        </span>
        {runner.executionMode === 'sim' && (
          <button
            type="button"
            onClick={() => void runner.handleArchiveCapturedOutputs()}
            className="h-6 px-2 rounded bg-primary-soft hover:opacity-90 border border-primary-border text-primary-text text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-opacity whitespace-nowrap"
            title="将此模拟输出保存到工作流「素材关联」"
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
              title="提交至后端模拟 ComfyUI 引擎运行，走完整 DAG 校验与 WS 事件推送链路"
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
                ? '推送工作流至后端模拟引擎执行并实时预览'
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
        <button
          type="button"
          onClick={cyclePosition}
          className="w-full h-5 flex items-center justify-center rounded text-text-subtle hover:text-text-strong hover:bg-state-hover border-t border-border-subtle pt-0.5 transition-colors cursor-pointer"
          title={`停靠位置：${POSITION_LABELS[position]}（点击切换至${POSITION_LABELS[nextPosition]}）`}
        >
          <DockPosIcon className="w-3 h-3" />
        </button>
      )}
    </div>
  ) : (
    /* Top / Bottom Horizontal Dock */
    <div className={dockShellClass}>
      {onChangePosition && (
        <button
          type="button"
          onClick={cyclePosition}
          className="h-6 w-6 flex items-center justify-center rounded text-text-subtle hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer shrink-0"
          title={`停靠位置：${POSITION_LABELS[position]}（点击切换至${POSITION_LABELS[nextPosition]}）`}
        >
          <DockPosIcon className="w-3.5 h-3.5" />
        </button>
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
              title="提交至后端模拟 ComfyUI 引擎运行，走完整 DAG 校验与 WS 事件推送链路"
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
                ? '推送工作流至后端模拟引擎执行并实时预览'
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
