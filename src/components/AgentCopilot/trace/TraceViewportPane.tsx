/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { GitBranch, BarChart3, ListOrdered } from 'lucide-react';
import type { AgentTraceRecord, AgentTraceSpan } from '../../../lib/backend/traceProtocol';
import { formatDuration } from '../traceDisplayUtils';
import { TraceGraphView } from '../TraceGraphView';
import { TraceWaterfallView } from '../TraceWaterfallView';
import { TraceNarrativeView } from '../TraceNarrativeView';
import { TraceSpanInspector } from '../TraceSpanInspector';

export type TraceVisualMode = 'graph' | 'waterfall' | 'narrative';

interface TraceViewportPaneProps {
  activeTrace: AgentTraceRecord;
  activeSpan: AgentTraceSpan | null;
  visualMode: TraceVisualMode;
  onChangeVisualMode: (mode: TraceVisualMode) => void;
  onSelectSpan: (span: AgentTraceSpan) => void;
}

export const TraceViewportPane: React.FC<TraceViewportPaneProps> = ({
  activeTrace,
  activeSpan,
  visualMode,
  onChangeVisualMode,
  onSelectSpan
}) => {
  return (
    <>
      <main className="flex-1 min-w-0 flex flex-col min-h-0 bg-surface-card">
        <div className="px-4 py-2.5 border-b border-border-base bg-surface-canvas flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-text-strong truncate">
                {activeTrace.userIntent || activeTrace.taskType}
              </span>
              <span className="font-mono tabular-nums text-[11px] text-text-muted shrink-0">
                · {formatDuration(activeTrace.durationMs)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-text-subtle font-mono">
              <span>{activeTrace.runtimeId}</span>
              <span aria-hidden="true">·</span>
              <span className="text-primary-text" title="Agent 工作流">
                {activeTrace.agentWorkflowName || activeTrace.taskType}
                {activeTrace.agentWorkflowVersion ? ` v${activeTrace.agentWorkflowVersion}` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span title="ComfyUI 工作流">{activeTrace.workflowName || '全局资产库'}</span>
              {activeTrace.skillIds && activeTrace.skillIds.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span title={`Skills: ${activeTrace.skillIds.join(', ')}`}>
                    Skills: {activeTrace.skillIds.join(', ')}
                  </span>
                </>
              )}
              {activeTrace.providerId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-primary-text">
                    {activeTrace.providerId}
                    {activeTrace.model ? ` / ${activeTrace.model}` : ''}
                  </span>
                </>
              )}
              {activeTrace.tokenUsage && (activeTrace.tokenUsage.totalTokens ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className="text-text-strong tabular-nums"
                    title={`输入 ${
                      activeTrace.tokenUsage.promptTokens ?? activeTrace.tokenUsage.input ?? 0
                    } / 输出 ${
                      activeTrace.tokenUsage.completionTokens ?? activeTrace.tokenUsage.output ?? 0
                    } tokens`}
                  >
                    {activeTrace.tokenUsage.totalTokens} tokens (↑
                    {activeTrace.tokenUsage.promptTokens ?? activeTrace.tokenUsage.input ?? 0} ↓
                    {activeTrace.tokenUsage.completionTokens ?? activeTrace.tokenUsage.output ?? 0})
                  </span>
                </>
              )}
              {activeTrace.sseEventsSummary && activeTrace.sseEventsSummary.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    SSE:{' '}
                    {activeTrace.sseEventsSummary
                      .map(item => `${item.event}×${item.count}`)
                      .join(' ')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div
            className="flex items-center gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-base shrink-0"
            role="tablist"
            aria-label="切换轨迹可视化模式"
          >
            <button
              type="button"
              role="tab"
              aria-selected={visualMode === 'graph'}
              onClick={() => onChangeVisualMode('graph')}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                visualMode === 'graph'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="以有向无环图 (DAG) 展示节点调用与路由分支"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>执行图谱</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={visualMode === 'waterfall'}
              onClick={() => onChangeVisualMode('waterfall')}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                visualMode === 'waterfall'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="以时间标尺与耗时占比展示并发/串行跨度"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>时序瀑布</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={visualMode === 'narrative'}
              onClick={() => onChangeVisualMode('narrative')}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                visualMode === 'narrative'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="按因果顺序从上到下阅读全链路摘要"
            >
              <ListOrdered className="w-3.5 h-3.5" />
              <span>链路概览</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0">
          {visualMode === 'graph' ? (
            <TraceGraphView
              trace={activeTrace}
              selectedSpanId={activeSpan?.spanId || null}
              onSelectSpan={onSelectSpan}
            />
          ) : visualMode === 'waterfall' ? (
            <TraceWaterfallView
              trace={activeTrace}
              selectedSpanId={activeSpan?.spanId || null}
              onSelectSpan={onSelectSpan}
            />
          ) : (
            <TraceNarrativeView
              trace={activeTrace}
              selectedSpanId={activeSpan?.spanId || null}
              onSelectSpan={onSelectSpan}
            />
          )}
        </div>
      </main>

      <aside className="w-[360px] lg:w-[430px] xl:w-[460px] shrink-0 border-l border-border-base flex flex-col min-h-0">
        <TraceSpanInspector span={activeSpan} />
      </aside>
    </>
  );
};
