/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  MinusCircle,
  ArrowRight
} from 'lucide-react';
import type { AgentTraceRecord, AgentTraceSpan } from '../../lib/backend/traceProtocol';
import {
  formatDuration,
  getSpanKindMeta,
  getSpanReadableLabel
} from './traceDisplayUtils';

interface TraceNarrativeViewProps {
  trace: AgentTraceRecord;
  selectedSpanId: string | null;
  onSelectSpan: (span: AgentTraceSpan) => void;
}

/**
 * Causal Step-by-Step Story View ("全链路概览").
 * Turns raw Agent execution spans into an immediately understandable sequence:
 * Request -> Routing -> Tools -> Prompt Assembly -> Model Response -> SSE Output.
 */
export const TraceNarrativeView: React.FC<TraceNarrativeViewProps> = ({
  trace,
  selectedSpanId,
  onSelectSpan
}) => {
  return (
    <div className="h-full overflow-y-auto p-4 sm:p-5 bg-surface-canvas space-y-3">
      {trace.spans.map((span, idx) => {
        const isSelected = span.spanId === selectedSpanId;
        const kindMeta = getSpanKindMeta(span.kind);
        const isSkipped = span.status === 'skipped';

        // Extract quick human-readable highlight if available
        let highlightText: string | undefined;
        if (span.kind === 'llm' && span.output && typeof span.output === 'object') {
          const out = span.output as { parsedJson?: { answer?: string } };
          if (out.parsedJson?.answer) {
            highlightText = out.parsedJson.answer;
          }
        } else if (span.kind === 'prompt' && span.input && typeof span.input === 'object') {
          const inp = span.input as { systemInstruction?: string };
          if (inp.systemInstruction) {
            highlightText = inp.systemInstruction.split('\n')[0];
          }
        }

        return (
          <button
            key={span.spanId}
            type="button"
            onClick={() => onSelectSpan(span)}
            className={`w-full text-left rounded-lg border px-4 py-3 transition-colors cursor-pointer space-y-1.5 ${
              isSelected
                ? 'bg-surface-card border-primary-border ring-1 ring-focus-ring shadow-card'
                : isSkipped
                  ? 'bg-surface-sunken/60 border-dashed border-border-base opacity-70 hover:opacity-100'
                  : 'bg-surface-card border-border-base hover:border-border-strong shadow-card'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono tabular-nums text-[11px] text-text-subtle w-5 shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                {span.status === 'running' ? (
                  <Loader2 className="w-3.5 h-3.5 text-primary-text animate-spin shrink-0" />
                ) : span.status === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0" />
                ) : isSkipped ? (
                  <MinusCircle className="w-3.5 h-3.5 text-text-subtle shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0" />
                )}
                <span className="text-xs font-semibold text-text-strong truncate">
                  {getSpanReadableLabel(span)}
                </span>
                <span className={`text-[11px] shrink-0 ${kindMeta.accentTextClass}`}>
                  {kindMeta.label}
                </span>
              </div>

              <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-text-muted shrink-0">
                <span>
                  {span.status === 'running'
                    ? '执行中'
                    : isSkipped
                      ? '未命中跳过'
                      : formatDuration(span.durationMs)}
                </span>
                <ArrowRight className="w-3 h-3 text-text-subtle" />
              </div>
            </div>

            <p className="text-xs text-text-base pl-7 leading-relaxed">
              {span.summary}
            </p>

            {highlightText && (
              <div className="ml-7 px-2.5 py-1.5 rounded-sm bg-surface-sunken border border-border-subtle text-[11px] text-text-muted line-clamp-2 leading-relaxed">
                {highlightText}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
};
