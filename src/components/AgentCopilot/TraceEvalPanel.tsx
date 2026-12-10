/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Play,
  Trash2,
  CheckCircle2,
  XCircle,
  Loader2,
  FlaskConical,
  ArrowUpRight,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import type {
  AgentEvalCase,
  AgentEvalCaseResult,
  AgentEvalRunSummary,
  AgentEvalSuiteResponse
} from '../../lib/backend/traceProtocol';
import { formatDuration } from './traceDisplayUtils';
import { apiFetch } from '../../lib/accessToken';

const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env || {};

function sanitizeApiBase(raw?: unknown): string {
  const trimmed = (typeof raw === 'string' ? raw : '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1';
}

const API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);

interface TraceEvalPanelProps {
  refreshNonce: number;
  onInspectTrace: (traceId: string) => void;
  onTracesUpdated: () => void;
}

export const TraceEvalPanel: React.FC<TraceEvalPanelProps> = ({
  refreshNonce,
  onInspectTrace,
  onTracesUpdated
}) => {
  const [cases, setCases] = useState<AgentEvalCase[]>([]);
  const [lastRun, setLastRun] = useState<AgentEvalRunSummary | null>(null);
  const [previousRun, setPreviousRun] = useState<AgentEvalRunSummary | null>(null);
  const [historyCount, setHistoryCount] = useState(0);
  const [storeLabel, setStoreLabel] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [runningCaseId, setRunningCaseId] = useState<string | 'ALL' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEvalSuite = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE}/assistant/evals`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) {
        throw new Error(`加载回归用例失败 (${res.status})`);
      }
      const data = (await res.json()) as AgentEvalSuiteResponse;
      setCases(data.cases || []);
      setLastRun(data.lastRun || null);
      setPreviousRun(data.previousRun || null);
      setHistoryCount(Array.isArray(data.history) ? data.history.length : 0);
      setStoreLabel(data.storeLabel || '');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '加载回归评测集失败');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEvalSuite();
  }, [loadEvalSuite, refreshNonce]);

  const handleRunEval = async (caseIds?: string[]) => {
    if (runningCaseId) return;
    setRunningCaseId(caseIds && caseIds.length === 1 ? caseIds[0] : 'ALL');
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE}/assistant/evals/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(caseIds ? { caseIds } : {})
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error((data as { error?: string })?.error || `执行失败 (${res.status})`);
      }
      const summary = data as AgentEvalRunSummary;
      if (!caseIds) {
        setPreviousRun(lastRun);
        setLastRun(summary);
        setHistoryCount(c => Math.min(20, c + 1));
      } else {
        setLastRun(prev => {
          if (!prev) return summary;
          const byId = new Map<string, AgentEvalCaseResult>(prev.results.map(r => [r.caseId, r]));
          for (const r of summary.results) {
            byId.set(r.caseId, r);
          }
          const mergedResults = Array.from(byId.values());
          return {
            ...summary,
            total: mergedResults.length,
            passed: mergedResults.filter(r => r.passed).length,
            failed: mergedResults.filter(r => !r.passed).length,
            totalDurationMs: mergedResults.reduce((s, r) => s + r.durationMs, 0),
            results: mergedResults
          };
        });
      }
      onTracesUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '回归评测执行失败');
    } finally {
      setRunningCaseId(null);
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE}/assistant/evals/${encodeURIComponent(caseId)}`, {
        method: 'DELETE'
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string })?.error || `删除失败 (${res.status})`);
      }
      setCases(prev => prev.filter(c => c.id !== caseId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '删除用例失败');
    }
  };

  const resultMap = new Map<string, AgentEvalCaseResult>(
    (lastRun?.results || []).map(r => [r.caseId, r])
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface-card">
      {/* Summary & Action Bar */}
      <div className="px-5 py-3 border-b border-border-base bg-surface-canvas flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-primary-text shrink-0" />
            <h3 className="text-xs font-semibold text-text-strong">
              Golden Cases 回归评测集 ({cases.length} 条用例)
            </h3>
            {lastRun && (
              <span
                className={`font-mono text-[11px] font-medium ${
                  lastRun.failed === 0 ? 'text-status-success-text' : 'text-status-danger-text'
                }`}
              >
                · 最近结果：{lastRun.passed}/{lastRun.total} 通过
                {typeof lastRun.totalDurationMs === 'number'
                  ? ` · ${formatDuration(lastRun.totalDurationMs)}`
                  : ''}
                {typeof lastRun.totalTokens === 'number' && lastRun.totalTokens > 0
                  ? ` · ${lastRun.totalTokens} tok`
                  : ''}
              </span>
            )}
            {lastRun && previousRun && (
              <span className="font-mono text-[10px] text-text-muted">
                {(() => {
                  const prevRate = previousRun.total > 0 ? previousRun.passed / previousRun.total : 0;
                  const currRate = lastRun.total > 0 ? lastRun.passed / lastRun.total : 0;
                  const rateDelta = Math.round((currRate - prevRate) * 100);
                  const durDelta =
                    typeof lastRun.totalDurationMs === 'number' &&
                    typeof previousRun.totalDurationMs === 'number'
                      ? lastRun.totalDurationMs - previousRun.totalDurationMs
                      : null;
                  const parts: string[] = [];
                  parts.push(
                    `较上次基线 通过率${rateDelta === 0 ? '持平' : `${rateDelta > 0 ? '+' : ''}${rateDelta}%`}`
                  );
                  if (durDelta !== null && durDelta !== 0) {
                    parts.push(`耗时${durDelta > 0 ? '+' : ''}${durDelta}ms`);
                  }
                  if (
                    typeof lastRun.totalTokens === 'number' &&
                    typeof previousRun.totalTokens === 'number'
                  ) {
                    const tokDelta = lastRun.totalTokens - previousRun.totalTokens;
                    if (tokDelta !== 0) {
                      parts.push(`Token ${tokDelta > 0 ? '+' : ''}${tokDelta}`);
                    }
                  }
                  return `(${parts.join(' · ')})`;
                })()}
              </span>
            )}
          </div>
          <p className="text-[11px] text-text-muted truncate">
            修改系统提示词或 Skill 后一键回放验证核心链路；可在「轨迹追踪」顶栏将任意真实对话固化为回归用例
            {historyCount > 0 ? ` · 已存档 ${historyCount} 次基线` : ''}
            {storeLabel ? ` · ${storeLabel}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isLoading || Boolean(runningCaseId)}
            onClick={() => void loadEvalSuite()}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong cursor-pointer disabled:opacity-50"
            title="刷新用例列表"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            disabled={cases.length === 0 || Boolean(runningCaseId)}
            onClick={() => void handleRunEval()}
            className="inline-flex items-center gap-1.5 h-7 px-3 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {runningCaseId === 'ALL' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{runningCaseId === 'ALL' ? '回归执行中...' : '一键全量回归'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-5 mt-3 px-3 py-2 rounded-md bg-status-danger-soft border border-status-danger-border text-xs text-status-danger-text flex items-center gap-2 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Cases List */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {isLoading && cases.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-text-muted">
            <Loader2 className="w-4 h-4 animate-spin text-primary-text" />
            <span>正在加载回归评测集...</span>
          </div>
        ) : cases.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <FlaskConical className="w-8 h-8 text-text-subtle mx-auto" />
            <p className="text-xs font-medium text-text-strong">暂无回归用例</p>
            <p className="text-[11px] text-text-muted">
              在「轨迹追踪」中选择任意一条历史 Trace 并点击「固化用例」即可加入。
            </p>
          </div>
        ) : (
          cases.map(evalCase => {
            const res = resultMap.get(evalCase.id);
            const isThisRunning = runningCaseId === evalCase.id || runningCaseId === 'ALL';

            return (
              <div
                key={evalCase.id}
                className="border border-border-base rounded-lg bg-surface-canvas overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      {res ? (
                        res.passed ? (
                          <CheckCircle2 className="w-4 h-4 text-status-success-text shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-status-danger-text shrink-0" />
                        )
                      ) : (
                        <FlaskConical className="w-3.5 h-3.5 text-text-subtle shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-text-strong truncate">
                        {evalCase.name}
                      </span>
                      <span className="text-[10px] font-mono text-text-subtle shrink-0">
                        · {evalCase.source === 'builtin' ? '内置基准' : '固化自 Trace'}
                      </span>
                      <span className="text-[10px] font-mono text-text-muted shrink-0">
                        · {evalCase.taskType}
                      </span>
                      {res && (
                        <span className="text-[10px] font-mono tabular-nums text-text-muted shrink-0">
                          · {formatDuration(res.durationMs)}
                        </span>
                      )}
                    </div>
                    {evalCase.description && (
                      <p className="text-[11px] text-text-muted pl-6 truncate">
                        {evalCase.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {res?.replayedTraceId && (
                      <button
                        type="button"
                        onClick={() => onInspectTrace(res.replayedTraceId)}
                        className="inline-flex items-center gap-1 h-6 px-2 rounded-sm border border-border-base bg-surface-card hover:bg-state-hover hover:border-primary-border text-[11px] text-primary-text cursor-pointer transition-colors"
                        title="在轨迹追踪图谱中查看本次回归的完整 Span 链路"
                      >
                        <span>查看轨迹</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(runningCaseId)}
                      onClick={() => void handleRunEval([evalCase.id])}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded-sm border border-border-base bg-surface-card hover:bg-state-hover text-[11px] font-medium text-text-strong cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {isThisRunning ? (
                        <Loader2 className="w-3 h-3 animate-spin text-primary-text" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      <span>运行</span>
                    </button>
                    {evalCase.source === 'trace' && (
                      <button
                        type="button"
                        disabled={Boolean(runningCaseId)}
                        onClick={() => void handleDeleteCase(evalCase.id)}
                        className="w-6 h-6 flex items-center justify-center rounded-sm border border-border-base bg-surface-card hover:bg-status-danger-soft text-text-muted hover:text-status-danger-text cursor-pointer transition-colors disabled:opacity-50"
                        title="删除该自定义用例"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Assertions Breakdown */}
                <div className="px-4 py-2.5 bg-surface-card space-y-1.5">
                  {evalCase.assertions.map((assertion, idx) => {
                    const aRes = res?.assertions[idx];
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-3 text-[11px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {aRes ? (
                            aRes.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0" />
                            )
                          ) : (
                            <span className="w-1.5 h-1.5 rounded-full bg-border-strong shrink-0 ml-1 mr-1" />
                          )}
                          <span
                            className={
                              aRes && !aRes.passed
                                ? 'text-status-danger-text font-medium truncate'
                                : 'text-text-base truncate'
                            }
                          >
                            {assertion.label}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-text-muted shrink-0">
                          {aRes ? aRes.actual : '待执行'}
                        </span>
                      </div>
                    );
                  })}

                  {res?.errorMessage && (
                    <div className="pt-1 text-[11px] text-status-danger-text font-mono">
                      错误：{res.errorMessage}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
