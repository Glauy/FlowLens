/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Copy, Check, CheckCircle2, AlertCircle, Loader2, MinusCircle } from 'lucide-react';
import type { AgentTraceSpan } from '../../lib/backend/traceProtocol';
import {
  formatClockTime,
  formatDuration,
  getSpanKindMeta,
  getSpanReadableLabel,
  safePrettyJson
} from './traceDisplayUtils';

export type SpanInspectorTab = 'io' | 'prompt' | 'attributes';

interface TraceSpanInspectorProps {
  span: AgentTraceSpan | null;
}

const CopyCodeButton: React.FC<{ text: string; label?: string }> = ({
  text,
  label = '复制'
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[11px] text-text-muted hover:text-text-strong cursor-pointer transition-colors whitespace-nowrap shrink-0"
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 text-status-success-text" />
          <span className="text-status-success-text">已复制</span>
        </>
      ) : (
        <>
          <Copy className="w-3 h-3" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
};

export const TraceSpanInspector: React.FC<TraceSpanInspectorProps> = ({ span }) => {
  const [activeTab, setActiveTab] = useState<SpanInspectorTab>('io');

  useEffect(() => {
    if (!span) return;
    if (span.kind === 'prompt') {
      setActiveTab('prompt');
    } else {
      setActiveTab('io');
    }
  }, [span?.spanId, span?.kind]);

  if (!span) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-xs text-text-subtle">
        点击左侧轨迹图或瀑布图中的任意阶段节点，在此查看该节点的黑盒参数与响应细节。
      </div>
    );
  }

  const kindMeta = getSpanKindMeta(span.kind);
  const promptPayload =
    span.kind === 'prompt' && span.input && typeof span.input === 'object'
      ? (span.input as {
          systemInstruction?: string;
          userContext?: unknown;
          responseSchema?: unknown;
        })
      : null;

  const llmOutputPayload =
    span.kind === 'llm' && span.output && typeof span.output === 'object'
      ? (span.output as {
          rawText?: string;
          parsedJson?: unknown;
        })
      : null;

  const hasPromptDetails = Boolean(promptPayload);

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-card">
      {/* Inspector Header */}
      <div className="px-4 py-3 border-b border-border-base bg-surface-canvas space-y-2 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {span.status === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 text-primary-text animate-spin shrink-0" />
              ) : span.status === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0" />
              ) : span.status === 'skipped' ? (
                <MinusCircle className="w-3.5 h-3.5 text-text-subtle shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0" />
              )}
              <h3 className="text-xs font-semibold text-text-strong truncate">
                {getSpanReadableLabel(span)}
              </h3>
            </div>
            <div className="font-mono text-[11px] text-text-subtle truncate mt-0.5">
              {span.name} · {kindMeta.label} · {formatDuration(span.durationMs)}
              {span.usage && (span.usage.totalTokens ?? 0) > 0
                ? ` · ${span.usage.totalTokens} tok (↑${
                    span.usage.promptTokens ?? span.usage.input ?? 0
                  } ↓${span.usage.completionTokens ?? span.usage.output ?? 0})`
                : ''}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-text-muted leading-relaxed">{span.summary}</p>

        {/* Tabs */}
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-subtle">
          {hasPromptDetails && (
            <button
              type="button"
              onClick={() => setActiveTab('prompt')}
              className={`flex-1 py-1 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'prompt'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              提示词黑盒拆解
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('io')}
            className={`flex-1 py-1 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'io'
                ? 'bg-surface-card text-text-strong shadow-card'
                : 'text-text-muted hover:text-text-strong'
            }`}
          >
            输入与输出 (I/O)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('attributes')}
            className={`flex-1 py-1 rounded-xs text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'attributes'
                ? 'bg-surface-card text-text-strong shadow-card'
                : 'text-text-muted hover:text-text-strong'
            }`}
          >
            元数据属性
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {span.error && (
          <div className="px-3 py-2 rounded-md bg-status-danger-soft border border-status-danger-border text-xs text-status-danger-text font-mono">
            Error: {span.error}
          </div>
        )}

        {activeTab === 'prompt' && promptPayload && (
          <div className="space-y-4">
            {promptPayload.systemInstruction && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text-strong">
                    1. System Prompt（系统角色与约束）
                  </span>
                  <CopyCodeButton text={promptPayload.systemInstruction} label="复制" />
                </div>
                <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-base whitespace-pre-wrap break-words leading-relaxed">
                  {promptPayload.systemInstruction}
                </pre>
              </div>
            )}

            {promptPayload.userContext !== undefined && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text-strong">
                    2. User Context（工具摘要 + 目录快照 + 用户指令）
                  </span>
                  <CopyCodeButton text={safePrettyJson(promptPayload.userContext)} label="复制" />
                </div>
                <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-base whitespace-pre-wrap break-words leading-relaxed">
                  {safePrettyJson(promptPayload.userContext)}
                </pre>
              </div>
            )}

            {promptPayload.responseSchema !== undefined && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-text-strong block">
                  3. Structured Response Schema（输出结构契约）
                </span>
                <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-muted whitespace-pre-wrap break-words leading-relaxed">
                  {safePrettyJson(promptPayload.responseSchema)}
                </pre>
              </div>
            )}
          </div>
        )}

        {activeTab === 'io' && (
          <div className="space-y-4">
            {llmOutputPayload ? (
              <>
                {llmOutputPayload.parsedJson !== undefined && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-strong">
                        结构化解析结果 (Parsed Output)
                      </span>
                      <CopyCodeButton text={safePrettyJson(llmOutputPayload.parsedJson)} />
                    </div>
                    <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-base whitespace-pre-wrap break-words leading-relaxed">
                      {safePrettyJson(llmOutputPayload.parsedJson)}
                    </pre>
                  </div>
                )}

                {llmOutputPayload.rawText && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-strong">
                        模型原始响应文本 (Raw Model Response)
                      </span>
                      <CopyCodeButton text={llmOutputPayload.rawText} label="复制原文" />
                    </div>
                    <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-muted whitespace-pre-wrap break-words leading-relaxed">
                      {llmOutputPayload.rawText}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <>
                {span.output !== undefined && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-strong">
                        输出结果 (Output)
                      </span>
                      <CopyCodeButton text={safePrettyJson(span.output)} />
                    </div>
                    <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-base whitespace-pre-wrap break-words leading-relaxed">
                      {safePrettyJson(span.output)}
                    </pre>
                  </div>
                )}

                {span.input !== undefined && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-strong">
                        输入参数 (Input)
                      </span>
                      <CopyCodeButton text={safePrettyJson(span.input)} />
                    </div>
                    <pre className="p-3 rounded-md bg-surface-sunken border border-border-subtle font-mono text-[11px] text-text-muted whitespace-pre-wrap break-words leading-relaxed">
                      {safePrettyJson(span.input)}
                    </pre>
                  </div>
                )}

                {span.input === undefined && span.output === undefined && (
                  <p className="text-xs text-text-subtle">
                    {span.status === 'running'
                      ? '该阶段正在运行，数据就绪后将实时更新...'
                      : '该阶段没有记录额外的输入或输出载荷。'}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === 'attributes' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-border-subtle text-xs">
              <div>
                <div className="text-[11px] text-text-subtle">Span ID</div>
                <div className="font-mono text-text-strong truncate">{span.spanId}</div>
              </div>
              <div>
                <div className="text-[11px] text-text-subtle">执行状态</div>
                <div className="font-mono text-text-strong">{span.status}</div>
              </div>
              <div>
                <div className="text-[11px] text-text-subtle">开始时刻</div>
                <div className="font-mono tabular-nums text-text-strong">
                  {formatClockTime(span.startedAt)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-subtle">实际耗时</div>
                <div className="font-mono tabular-nums text-text-strong">
                  {formatDuration(span.durationMs)}
                </div>
              </div>
            </div>

            {span.attributes && Object.keys(span.attributes).length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-text-muted">
                  属性表 (Attributes)
                </div>
                <div className="border border-border-subtle rounded-md divide-y divide-border-subtle bg-surface-sunken">
                  {Object.entries(span.attributes).map(([k, v]) => (
                    <div
                      key={k}
                      className="px-3 py-1.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <span className="font-mono text-text-muted">{k}</span>
                      <span className="font-mono tabular-nums text-text-strong break-all text-right">
                        {v === null ? 'null' : String(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-text-subtle">无自定义属性。</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
