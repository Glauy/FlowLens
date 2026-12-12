/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Search, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import type { AgentTraceRecord } from '../../../lib/backend/traceProtocol';
import { formatClockTime, formatDuration } from '../traceDisplayUtils';

export type TraceFilterStatus = 'all' | 'running' | 'error';

interface TraceRunsSidebarProps {
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  statusFilter: TraceFilterStatus;
  onChangeStatusFilter: (s: TraceFilterStatus) => void;
  workflowFilter: string;
  onChangeWorkflowFilter: (workflowId: string) => void;
  workflowOptions: Array<[string, string]>;
  filteredTraces: AgentTraceRecord[];
  activeTraceId: string | null;
  onSelectTrace: (traceId: string) => void;
}

export const TraceRunsSidebar: React.FC<TraceRunsSidebarProps> = ({
  searchQuery,
  onChangeSearchQuery,
  statusFilter,
  onChangeStatusFilter,
  workflowFilter,
  onChangeWorkflowFilter,
  workflowOptions,
  filteredTraces,
  activeTraceId,
  onSelectTrace
}) => {
  return (
    <aside className="w-[248px] xl:w-[272px] shrink-0 border-r border-border-base bg-surface-sidebar flex flex-col min-h-0">
      <div className="p-2.5 border-b border-border-subtle space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => onChangeSearchQuery(e.target.value)}
            placeholder="筛选指令、Agent 工作流、Skill..."
            className="w-full h-7 pl-8 pr-2.5 rounded-md bg-surface-card border border-border-base focus:border-primary-border text-xs text-text-strong placeholder:text-text-subtle outline-none"
          />
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-subtle">
          {(
            [
              { id: 'all', label: '全部' },
              { id: 'running', label: '运行中' },
              { id: 'error', label: '异常' }
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeStatusFilter(tab.id)}
              className={`flex-1 py-1 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={workflowFilter}
          onChange={e => onChangeWorkflowFilter(e.target.value)}
          className="w-full h-7 px-2 rounded-md bg-surface-card border border-border-base focus:border-primary-border text-[11px] text-text-base outline-none cursor-pointer"
          title="按 Agent 工作流筛选"
          aria-label="按 Agent 工作流筛选"
        >
          <option value="all">全部 Agent 工作流</option>
          {workflowOptions.map(([id, name]) => (
            <option key={id} value={id}>
              {name} · {id}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
        {filteredTraces.length === 0 ? (
          <div className="p-5 text-center space-y-1.5">
            <p className="text-xs font-medium text-text-muted">暂无匹配的运行轨迹</p>
            <p className="text-[11px] text-text-subtle leading-relaxed">
              在 AI 副驾发送消息后，服务端全链路追踪将实时异步呈现于此。
            </p>
          </div>
        ) : (
          filteredTraces.map(trace => {
            const isSelected = activeTraceId === trace.traceId;
            return (
              <button
                key={trace.traceId}
                type="button"
                onClick={() => onSelectTrace(trace.traceId)}
                className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer space-y-1 ${
                  isSelected ? 'bg-primary-soft/55' : 'hover:bg-state-hover'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {trace.status === 'running' ? (
                      <Loader2 className="w-3.5 h-3.5 text-primary-text animate-spin shrink-0" />
                    ) : trace.status === 'error' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0" />
                    )}
                    <span
                      className={`text-xs font-medium truncate ${
                        isSelected ? 'text-text-strong' : 'text-text-base'
                      }`}
                    >
                      {trace.userIntent || trace.taskType}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-text-muted shrink-0">
                    {trace.status === 'running' ? '运行中' : formatDuration(trace.durationMs)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[10px] text-text-subtle truncate pl-5 font-mono">
                  {trace.replayedFromTraceId && (
                    <>
                      <span className="text-primary-text font-sans font-medium shrink-0">重放</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="text-text-muted">{trace.runtimeId}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate text-primary-text">
                    {trace.agentWorkflowName || trace.taskType}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{trace.model || trace.providerId || trace.taskType}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums shrink-0">{formatClockTime(trace.startedAt)}</span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
