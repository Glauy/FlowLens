/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Activity,
  BotMessageSquare,
  GripVertical,
  LocateFixed,
  Minus,
  RotateCcw,
  Settings,
  X
} from 'lucide-react';
import type { BackendAgentProfile } from '../../../lib/backend';
import type { LlmProviderPreference } from '../../../lib/llm/workflowLlmClient';
import type { AgentExecutionMode } from '../../../hooks/useProductAgent';

interface CollapsedFloatingPillProps {
  panelRef: React.RefObject<HTMLElement | null>;
  floatingPos: { x: number; y: number } | null;
  fallbackCornerStyle: React.CSSProperties;
  isDraggingPanel: boolean;
  startFloatingDrag: (e: React.PointerEvent<HTMLElement>, onClickWithoutDrag?: () => void) => void;
  onToggleOrClose: () => void;
  traceEnabled: boolean;
  runningTraceCount: number;
  traceCount: number;
  onOpenTraceInspector: () => void;
  hasCustomPos: boolean;
  onResetFloatingPos: () => void;
}

export const CopilotCollapsedFloatingPill: React.FC<CollapsedFloatingPillProps> = ({
  panelRef,
  floatingPos,
  fallbackCornerStyle,
  isDraggingPanel,
  startFloatingDrag,
  onToggleOrClose,
  traceEnabled,
  runningTraceCount,
  traceCount,
  onOpenTraceInspector,
  hasCustomPos,
  onResetFloatingPos
}) => (
  <aside
    ref={panelRef}
    data-canvas-overlay="true"
    aria-label="展开工作流 AI 副驾"
    onWheel={e => e.stopPropagation()}
    onMouseDown={e => e.stopPropagation()}
    style={floatingPos ? { left: `${floatingPos.x}px`, top: `${floatingPos.y}px` } : fallbackCornerStyle}
    className={`absolute z-30 flex items-center rounded-lg bg-surface-popover border shadow-popover select-none transition-[border-color,box-shadow] duration-150 ${
      isDraggingPanel
        ? 'border-primary-border ring-2 ring-focus-ring shadow-dialog'
        : 'border-border-strong hover:border-primary-border hover:shadow-dialog'
    }`}
  >
    <div
      role="button"
      tabIndex={0}
      onPointerDown={e => startFloatingDrag(e, onToggleOrClose)}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggleOrClose();
        }
      }}
      title="点击展开 AI 副驾 (⌘J)，按住可拖拽自由定位"
      className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-text-strong cursor-grab active:cursor-grabbing whitespace-nowrap"
    >
      <GripVertical className="w-3.5 h-3.5 text-text-subtle shrink-0" aria-hidden="true" />
      <BotMessageSquare className="w-4 h-4 text-primary-text shrink-0" aria-hidden="true" />
      <span>AI 副驾</span>
      <kbd className="px-1 py-0.5 text-[10px] font-mono text-text-muted bg-surface-sunken border border-border-subtle rounded-sm ml-0.5">
        ⌘J
      </kbd>
    </div>

    {traceEnabled && (
      <button
        type="button"
        onPointerDown={e => e.stopPropagation()}
        onClick={onOpenTraceInspector}
        className="px-2.5 py-2 border-l border-border-subtle flex items-center gap-1 text-[11px] font-mono text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer transition-colors whitespace-nowrap"
        title="打开 Agent Trace 可观测性面板 (仅开发环境)"
        aria-label="打开 Agent Trace 可观测性面板"
      >
        <Activity className={`w-3.5 h-3.5 ${runningTraceCount > 0 ? 'text-primary-text animate-pulse' : ''}`} />
        {traceCount > 0 && <span className="tabular-nums">{traceCount}</span>}
      </button>
    )}

    {hasCustomPos && (
      <button
        type="button"
        onPointerDown={e => e.stopPropagation()}
        onClick={onResetFloatingPos}
        className="pr-2.5 pl-2 py-2 border-l border-border-subtle text-text-muted hover:text-text-strong cursor-pointer transition-colors"
        title="归位默认角落"
        aria-label="归位默认角落"
      >
        <LocateFixed className="w-3.5 h-3.5" />
      </button>
    )}
  </aside>
);

interface CopilotDrawerHeaderAndBarProps {
  isFloating: boolean;
  hasCustomPos: boolean;
  scopeLabel: string;
  scopeMode: 'library' | 'canvas';
  selectedNodesSummary?: string | null;
  messagesCount: number;
  traceEnabled: boolean;
  runningTraceCount: number;
  traceCount: number;
  profiles: BackendAgentProfile[];
  activeProfileId: string;
  executionMode: AgentExecutionMode;
  isStreaming: boolean;
  llmPref: LlmProviderPreference;
  startFloatingDrag: (e: React.PointerEvent<HTMLElement>) => void;
  onResetFloatingPos: () => void;
  onClear: () => void;
  onOpenTraceInspector: () => void;
  onOpenRegistry: () => void;
  onOpenSettings?: () => void;
  onClose: () => void;
  onSelectProfile: (id: string) => void;
  onChangeExecutionMode: (mode: AgentExecutionMode) => void;
  onTraceSelectedNodes: () => void;
}

export const CopilotDrawerHeaderAndBar: React.FC<CopilotDrawerHeaderAndBarProps> = ({
  isFloating,
  hasCustomPos,
  scopeLabel,
  scopeMode,
  selectedNodesSummary,
  messagesCount,
  traceEnabled,
  runningTraceCount,
  traceCount,
  profiles,
  activeProfileId,
  executionMode,
  isStreaming,
  llmPref,
  startFloatingDrag,
  onResetFloatingPos,
  onClear,
  onOpenTraceInspector,
  onOpenRegistry,
  onOpenSettings,
  onClose,
  onSelectProfile,
  onChangeExecutionMode,
  onTraceSelectedNodes
}) => (
  <>
    <div
      onPointerDown={e => startFloatingDrag(e)}
      title={isFloating ? '按住标题栏可拖拽移动位置' : undefined}
      className={`px-3.5 border-b border-border-base flex items-center justify-between gap-2 shrink-0 ${
        isFloating ? 'h-11 bg-surface-sidebar cursor-grab active:cursor-grabbing select-none' : 'h-13 bg-surface-sidebar'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {isFloating && (
          <>
            <GripVertical className="w-3.5 h-3.5 text-text-subtle shrink-0" />
            <BotMessageSquare className="w-4 h-4 text-primary-text shrink-0" />
          </>
        )}
        <h2 className="text-[13px] font-semibold text-text-strong whitespace-nowrap shrink-0">
          AI 副驾
        </h2>
        <span className="text-[11px] text-text-subtle truncate hidden sm:inline min-w-0" title={scopeLabel}>
          · {scopeLabel.replace(/^当前范围：/, '')}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0" onPointerDown={e => e.stopPropagation()}>
        {isFloating && hasCustomPos && (
          <button
            type="button"
            onClick={onResetFloatingPos}
            className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            title="归位默认角落"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
        )}
        {messagesCount > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            title="清空对话并重置聚焦"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        {traceEnabled && (
          <button
            type="button"
            onClick={onOpenTraceInspector}
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              runningTraceCount > 0
                ? 'bg-primary-soft border-primary-border text-primary-text'
                : 'bg-surface-card border-border-base hover:border-border-strong text-text-muted hover:text-text-strong hover:bg-state-hover'
            }`}
            title="打开 Agent Trace 可观测性追踪台（仅开发环境）"
            aria-label="打开 Agent Trace 可观测性追踪台"
          >
            <Activity className={`w-3.5 h-3.5 ${runningTraceCount > 0 ? 'animate-pulse' : ''}`} />
            <span>Trace</span>
            {traceCount > 0 && <span className="tabular-nums text-[10px] opacity-80">{traceCount}</span>}
          </button>
        )}
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            title="配置大模型提供商与助手默认策略"
            aria-label="配置大模型提供商与助手默认策略"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        )}
        {isFloating ? (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            title="收起为悬浮按钮 (⌘J)"
          >
            <Minus className="w-3.5 h-3.5" />
            <span>收起</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            title="隐藏副驾面板 (⌘J)"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>

    <div className="px-3.5 py-2.5 border-b border-border-subtle bg-surface-canvas space-y-2 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <select
          id="agent-profile-select"
          aria-label="选择助手角色"
          value={
            profiles.length > 0
              ? profiles.some(p => p.id === activeProfileId)
                ? activeProfileId
                : profiles[0].id
              : activeProfileId || 'pi-comfy-copilot'
          }
          onChange={e => onSelectProfile(e.target.value)}
          disabled={isStreaming}
          className="flex-1 min-w-0 h-7 bg-surface-card border border-border-base hover:border-border-strong rounded-md px-2 text-[11px] text-text-strong outline-none focus:border-primary-border cursor-pointer"
        >
          {profiles.length > 0 ? (
            profiles.map(p => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))
          ) : (
            <option value={activeProfileId || 'pi-comfy-copilot'}>Pi 工作流工程副驾 (服务端默认)</option>
          )}
        </select>

        <div
          className="flex items-center h-7 bg-surface-sunken border border-border-subtle rounded-md p-0.5 shrink-0"
          title="选择收到操作提案后的执行策略"
        >
          <button
            type="button"
            onClick={() => onChangeExecutionMode('confirm')}
            className={`h-6 px-2 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              executionMode === 'confirm' ? 'bg-surface-card text-text-strong shadow-card' : 'text-text-muted hover:text-text-strong'
            }`}
          >
            预览确认
          </button>
          <button
            type="button"
            onClick={() => onChangeExecutionMode('auto')}
            className={`h-6 px-2 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              executionMode === 'auto' ? 'bg-surface-card text-text-strong shadow-card' : 'text-text-muted hover:text-text-strong'
            }`}
          >
            自动应用
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-text-subtle">
        <span className="truncate">
          服务端模型：
          <span className="font-mono text-text-muted">
            {llmPref.providerId ? `${llmPref.providerId}${llmPref.model ? ` / ${llmPref.model}` : ''}` : '服务端自动路由'}
          </span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenRegistry}
            className="text-text-muted hover:text-text-strong hover:underline cursor-pointer font-medium whitespace-nowrap"
            title="查看 Agent 工作流、系统提示词、领域 Skill 与原子工具"
          >
            Agent 治理
          </button>
          {onOpenSettings && (
            <>
              <span aria-hidden="true" className="opacity-50">·</span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-primary-text hover:underline cursor-pointer font-medium whitespace-nowrap"
              >
                模型配置
              </button>
            </>
          )}
        </div>
      </div>

      {scopeMode === 'canvas' && selectedNodesSummary && (
        <div className="pt-1.5 border-t border-border-subtle flex items-center justify-between gap-2">
          <span className="text-[11px] text-primary-text font-medium truncate">{selectedNodesSummary}</span>
          <button
            type="button"
            disabled={isStreaming}
            onClick={onTraceSelectedNodes}
            className="h-6 px-2 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base hover:border-primary-border text-[11px] font-medium text-text-strong whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            溯源上下游
          </button>
        </div>
      )}
    </div>
  </>
);
