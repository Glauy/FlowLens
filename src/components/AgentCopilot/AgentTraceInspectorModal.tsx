/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  X,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  FileCode2,
  Play,
  FlaskConical,
  BookmarkPlus
} from 'lucide-react';
import { apiFetch } from '../../lib/accessToken';
import type { AgentTraceRecord, AgentTraceSpan } from '../../lib/backend/traceProtocol';
import { TraceEvalPanel } from './TraceEvalPanel';
import { TraceRunsSidebar, TraceFilterStatus } from './trace/TraceRunsSidebar';
import { TraceViewportPane, TraceVisualMode } from './trace/TraceViewportPane';

const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env || {};
const EVAL_API_BASE = (() => {
  const raw = typeof ENV.VITE_PYTHON_API_BASE === 'string' ? ENV.VITE_PYTHON_API_BASE.trim().replace(/\/+$/, '') : '';
  return raw && (raw.startsWith('/') || /^https?:\/\/[^/\s]+/i.test(raw)) ? raw : '/api/v1';
})();

interface AgentTraceInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  traces: AgentTraceRecord[];
  isStreamConnected: boolean;
  onRefresh: () => void;
  onClear: () => void;
  onOpenRegistry?: () => void;
  onReplayTrace?: (traceId: string) => Promise<string | null>;
}

type WorkbenchTab = 'traces' | 'evals';

function pickBestDefaultSpan(trace: AgentTraceRecord): AgentTraceSpan | null {
  if (!trace.spans || trace.spans.length === 0) return null;
  return (
    trace.spans.find(s => s.kind === 'llm') ||
    trace.spans.find(s => s.kind === 'prompt') ||
    trace.spans.find(s => s.kind === 'tool' && s.status !== 'skipped') ||
    trace.spans.find(s => s.kind === 'router') ||
    trace.spans[0]
  );
}

export const AgentTraceInspectorModal: React.FC<AgentTraceInspectorModalProps> = ({
  isOpen,
  onClose,
  traces,
  isStreamConnected,
  onRefresh,
  onClear,
  onOpenRegistry,
  onReplayTrace
}) => {
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [pinnedSpanId, setPinnedSpanId] = useState<string | null>(null);
  const [autoFollowLatest, setAutoFollowLatest] = useState(true);
  const [statusFilter, setStatusFilter] = useState<TraceFilterStatus>('all');
  const [workflowFilter, setWorkflowFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visualMode, setVisualMode] = useState<TraceVisualMode>('graph');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('traces');
  const [evalRefreshNonce, setEvalRefreshNonce] = useState(0);
  const [isRunsSidebarOpen, setIsRunsSidebarOpen] = useState(true);
  const [isReplaying, setIsReplaying] = useState(false);
  const [pinState, setPinState] = useState<'idle' | 'pinning' | 'pinned'>('idle');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const workflowOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const trace of traces) {
      if (!trace.agentWorkflowId) continue;
      map.set(trace.agentWorkflowId, trace.agentWorkflowName || trace.agentWorkflowId);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
  }, [traces]);

  const filteredTraces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return traces.filter(t => {
      if (statusFilter === 'running' && t.status !== 'running') return false;
      if (statusFilter === 'error' && t.status !== 'error') return false;
      if (workflowFilter !== 'all' && t.agentWorkflowId !== workflowFilter) return false;
      if (!q) return true;
      return (
        (t.userIntent || '').toLowerCase().includes(q) ||
        t.taskType.toLowerCase().includes(q) ||
        t.runtimeId.toLowerCase().includes(q) ||
        (t.providerId || '').toLowerCase().includes(q) ||
        (t.model || '').toLowerCase().includes(q) ||
        (t.workflowName || '').toLowerCase().includes(q) ||
        (t.agentWorkflowId || '').toLowerCase().includes(q) ||
        (t.agentWorkflowName || '').toLowerCase().includes(q) ||
        (t.skillIds || []).some(skillId => skillId.toLowerCase().includes(q)) ||
        (t.promptIds || []).some(promptId => promptId.toLowerCase().includes(q))
      );
    });
  }, [traces, statusFilter, workflowFilter, searchQuery]);

  useEffect(() => {
    if (!isOpen || traces.length === 0) return;
    if (autoFollowLatest) {
      const latestId = traces[0].traceId;
      if (selectedTraceId !== latestId) {
        setSelectedTraceId(latestId);
        setPinnedSpanId(null);
      }
      return;
    }
    if (!selectedTraceId || !traces.some(t => t.traceId === selectedTraceId)) {
      setSelectedTraceId(traces[0].traceId);
      setPinnedSpanId(null);
    }
  }, [isOpen, traces, autoFollowLatest, selectedTraceId]);

  const activeTrace = useMemo(() => {
    if (filteredTraces.length === 0) return null;
    return filteredTraces.find(t => t.traceId === selectedTraceId) || filteredTraces[0];
  }, [filteredTraces, selectedTraceId]);

  const activeSpan: AgentTraceSpan | null = useMemo(() => {
    if (!activeTrace) return null;
    if (pinnedSpanId) {
      const found = activeTrace.spans.find(s => s.spanId === pinnedSpanId);
      if (found) return found;
    }
    return pickBestDefaultSpan(activeTrace);
  }, [activeTrace, pinnedSpanId]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Agent 可观测性与 Trace 追踪台"
      onWheel={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-scrim flex items-center justify-center p-2 sm:p-4 select-text"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-[min(96vw,1400px)] h-[min(90vh,860px)] bg-surface-dialog border border-border-strong rounded-xl shadow-dialog flex flex-col overflow-hidden"
      >
        <header className="px-4 h-13 border-b border-border-base bg-surface-sidebar flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsRunsSidebarOpen(prev => !prev)}
              className="w-7 h-7 flex items-center justify-center rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong transition-colors cursor-pointer shrink-0"
              title={isRunsSidebarOpen ? '收起左侧运行列表' : '展开左侧运行列表'}
              aria-label="切换运行列表侧栏"
            >
              {isRunsSidebarOpen ? (
                <PanelLeftClose className="w-3.5 h-3.5" />
              ) : (
                <PanelLeftOpen className="w-3.5 h-3.5" />
              )}
            </button>

            <Activity className="w-4 h-4 text-primary-text shrink-0" />
            <h2 className="text-sm font-semibold text-text-strong whitespace-nowrap shrink-0">
              Agent 可观测性工作台
            </h2>
            <span className="hidden lg:inline-flex items-center gap-1.5 text-xs text-text-muted truncate">
              <span aria-hidden="true">·</span>
              <span className="font-mono">development</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                {isStreamConnected && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-status-success-base animate-pulse"
                    aria-hidden="true"
                  />
                )}
                <span>{isStreamConnected ? '实时异步流' : '重连中'}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{traces.length} 条轨迹</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-surface-sunken border border-border-base shrink-0">
              <button
                type="button"
                onClick={() => setWorkbenchTab('traces')}
                className={`inline-flex items-center gap-1 h-6 px-2 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  workbenchTab === 'traces'
                    ? 'bg-surface-card text-text-strong shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                <Activity className="w-3 h-3" />
                <span>轨迹追踪</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkbenchTab('evals')}
                className={`inline-flex items-center gap-1 h-6 px-2 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  workbenchTab === 'evals'
                    ? 'bg-surface-card text-text-strong shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                <FlaskConical className="w-3 h-3" />
                <span>回归评测</span>
              </button>
            </div>

            {workbenchTab === 'traces' && activeTrace?.canReplay && (
              <button
                type="button"
                disabled={pinState === 'pinning'}
                onClick={async () => {
                  if (!activeTrace || pinState === 'pinning') return;
                  setPinState('pinning');
                  try {
                    const res = await apiFetch(
                      `${EVAL_API_BASE}/assistant/evals/from-trace/${encodeURIComponent(activeTrace.traceId)}`,
                      {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({})
                      }
                    );
                    if (res.ok) {
                      setPinState('pinned');
                      setEvalRefreshNonce(n => n + 1);
                      window.setTimeout(() => setPinState('idle'), 2000);
                    } else {
                      setPinState('idle');
                    }
                  } catch {
                    setPinState('idle');
                  }
                }}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-primary-border text-[11px] font-medium text-text-base hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                title="将本条 Trace 固化为 Golden Case 回归评测用例"
              >
                {pinState === 'pinning' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : pinState === 'pinned' ? (
                  <CheckCircle2 className="w-3 h-3 text-status-success-text" />
                ) : (
                  <BookmarkPlus className="w-3 h-3 text-primary-text" />
                )}
                <span>{pinState === 'pinned' ? '已固化用例' : '固化用例'}</span>
              </button>
            )}

            {workbenchTab === 'traces' && onReplayTrace && activeTrace?.canReplay && (
              <button
                type="button"
                disabled={isReplaying}
                onClick={async () => {
                  if (!activeTrace || isReplaying) return;
                  setIsReplaying(true);
                  setAutoFollowLatest(true);
                  try {
                    const nextId = await onReplayTrace(activeTrace.traceId);
                    if (nextId) {
                      setSelectedTraceId(nextId);
                      setPinnedSpanId(null);
                    }
                  } finally {
                    setIsReplaying(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-primary-border bg-primary-soft hover:bg-primary-base text-[11px] font-medium text-primary-text hover:text-text-on-primary transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                title="使用当前最新 Prompt / Skill 配置重新执行本条历史请求并实时对比轨迹"
              >
                {isReplaying ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                <span>重放验证</span>
              </button>
            )}
            {onOpenRegistry && (
              <button
                type="button"
                onClick={onOpenRegistry}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-[11px] font-medium text-text-base hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
                title="查看 Agent 工作流、系统提示词、领域 Skill 与原子工具"
              >
                <FileCode2 className="w-3.5 h-3.5 text-primary-text" />
                <span>Agent 治理</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoFollowLatest(prev => !prev)}
              className={`h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                autoFollowLatest
                  ? 'bg-primary-soft border-primary-border text-primary-text'
                  : 'bg-surface-card border-border-base text-text-muted hover:text-text-strong'
              }`}
              title="收到新请求时自动选中最新 Trace"
            >
              自动跟随最新
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="w-7 h-7 flex items-center justify-center rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong transition-colors cursor-pointer"
              title="手动刷新 Trace 列表"
              aria-label="手动刷新 Trace 列表"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={traces.length === 0}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                traces.length > 0
                  ? 'border-border-base bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong cursor-pointer'
                  : 'border-border-subtle bg-surface-sunken text-text-subtle cursor-not-allowed'
              }`}
              title="清空服务端内存中的 Trace 缓存"
            >
              <Trash2 className="w-3 h-3" />
              <span>清空</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="关闭 (Esc)"
              aria-label="关闭可观测面板"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {workbenchTab === 'evals' ? (
          <div className="flex-1 min-h-0 flex">
            <TraceEvalPanel
              refreshNonce={evalRefreshNonce}
              onInspectTrace={traceId => {
                setAutoFollowLatest(false);
                setSelectedTraceId(traceId);
                setPinnedSpanId(null);
                setWorkbenchTab('traces');
                onRefresh();
              }}
              onTracesUpdated={onRefresh}
            />
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex">
            {isRunsSidebarOpen && (
              <TraceRunsSidebar
                searchQuery={searchQuery}
                onChangeSearchQuery={setSearchQuery}
                statusFilter={statusFilter}
                onChangeStatusFilter={setStatusFilter}
                workflowFilter={workflowFilter}
                onChangeWorkflowFilter={setWorkflowFilter}
                workflowOptions={workflowOptions}
                filteredTraces={filteredTraces}
                activeTraceId={activeTrace?.traceId || null}
                onSelectTrace={traceId => {
                  setAutoFollowLatest(false);
                  setSelectedTraceId(traceId);
                  setPinnedSpanId(null);
                }}
              />
            )}

            {!activeTrace ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-surface-card space-y-2.5">
                <Activity className="w-9 h-9 text-text-subtle" />
                <h3 className="text-sm font-semibold text-text-strong">等待捕获 Agent 执行轨迹</h3>
                <p className="text-xs text-text-muted max-w-md leading-relaxed">
                  这里独立于 AI 副驾会话界面，支持以「执行图谱 DAG」「时序瀑布」「链路概览」三种专业视角实时观察路由分支、领域工具、System Prompt 注入与大模型输出。
                </p>
              </div>
            ) : (
              <TraceViewportPane
                activeTrace={activeTrace}
                activeSpan={activeSpan}
                visualMode={visualMode}
                onChangeVisualMode={setVisualMode}
                onSelectSpan={span => setPinnedSpanId(span.spanId)}
              />
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
