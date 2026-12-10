/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  MinusCircle
} from 'lucide-react';
import type { AgentTraceRecord, AgentTraceSpan } from '../../lib/backend/traceProtocol';
import {
  formatDuration,
  getSpanKindMeta,
  getSpanReadableLabel
} from './traceDisplayUtils';

interface TraceWaterfallViewProps {
  trace: AgentTraceRecord;
  selectedSpanId: string | null;
  onSelectSpan: (span: AgentTraceSpan) => void;
}

export const TraceWaterfallView: React.FC<TraceWaterfallViewProps> = ({
  trace,
  selectedSpanId,
  onSelectSpan
}) => {
  const traceDuration = Math.max(
    1,
    trace.durationMs ??
      Math.max(...trace.spans.map(s => (s.endedAt || Date.now()) - trace.startedAt), 1)
  );
  const rootId = trace.spans[0]?.spanId;

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-card">
      {/* Fixed Time Ruler Header */}
      <div className="px-4 py-2 border-b border-border-base bg-surface-sunken flex items-center gap-3 text-[10px] font-mono tabular-nums text-text-subtle shrink-0">
        <div className="w-[240px] sm:w-[270px] shrink-0 font-sans font-medium text-text-muted">
          执行阶段 / Span ({trace.spans.length})
        </div>
        <div className="flex-1 flex items-center justify-between min-w-[120px]">
          <span>0ms</span>
          <span>{formatDuration(traceDuration * 0.25)}</span>
          <span>{formatDuration(traceDuration * 0.5)}</span>
          <span>{formatDuration(traceDuration * 0.75)}</span>
          <span>{formatDuration(traceDuration)}</span>
        </div>
        <div className="w-24 text-right shrink-0">耗时 / 占比</div>
      </div>

      {/* Scrollable Waterfall Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
        {trace.spans.map(span => {
          const isSelected = selectedSpanId === span.spanId;
          const kindMeta = getSpanKindMeta(span.kind);
          const isChild = span.parentSpanId && span.parentSpanId !== rootId;
          const offsetMs = Math.max(0, span.startedAt - trace.startedAt);
          const durMs =
            span.durationMs ??
            Math.max(1, (span.endedAt || Date.now()) - span.startedAt);
          const leftPct = Math.min(98, (offsetMs / traceDuration) * 100);
          const widthPct = Math.max(
            1.8,
            Math.min(100 - leftPct, (durMs / traceDuration) * 100)
          );
          const sharePct =
            span.durationMs !== undefined
              ? Math.round((span.durationMs / traceDuration) * 1000) / 10
              : null;

          return (
            <button
              key={span.spanId}
              type="button"
              onClick={() => onSelectSpan(span)}
              className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                isSelected ? 'bg-primary-soft/55' : 'hover:bg-state-hover/70'
              }`}
            >
              <div
                className={`w-[240px] sm:w-[270px] shrink-0 flex items-center gap-2 min-w-0 ${
                  isChild ? 'pl-5' : ''
                }`}
              >
                {isChild && (
                  <span className="text-border-strong font-mono text-xs shrink-0">└</span>
                )}
                {span.status === 'running' ? (
                  <Loader2 className="w-3.5 h-3.5 text-primary-text animate-spin shrink-0" />
                ) : span.status === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0" />
                ) : span.status === 'skipped' ? (
                  <MinusCircle className="w-3.5 h-3.5 text-text-subtle shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-xs truncate leading-tight ${
                      span.status === 'skipped'
                        ? 'text-text-muted'
                        : 'text-text-strong font-medium'
                    }`}
                  >
                    {getSpanReadableLabel(span)}
                  </div>
                  <div className="font-mono text-[10px] text-text-subtle truncate">
                    {span.name}
                  </div>
                </div>
              </div>

              <div className="flex-1 min-w-[120px]">
                <div className="h-3 bg-surface-sunken rounded-xs relative overflow-hidden">
                  <div
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`
                    }}
                    className={`absolute top-0 bottom-0 rounded-xs ${
                      span.status === 'error'
                        ? 'bg-status-danger-base'
                        : span.status === 'skipped'
                          ? 'bg-border-strong opacity-60'
                          : kindMeta.barClass
                    }`}
                  />
                </div>
              </div>

              <div className="w-24 text-right font-mono tabular-nums text-[11px] shrink-0">
                <div className="text-text-strong">
                  {span.status === 'running'
                    ? '运行中'
                    : span.status === 'skipped'
                      ? '跳过'
                      : formatDuration(span.durationMs)}
                </div>
                {sharePct !== null && span.status !== 'skipped' && (
                  <div className="text-[10px] text-text-subtle">{sharePct}%</div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
