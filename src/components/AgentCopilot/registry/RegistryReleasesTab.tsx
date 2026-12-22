/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  RefreshCw,
  Rocket,
  RotateCcw,
  SlidersHorizontal
} from 'lucide-react';
import type {
  AgentObservabilityAlert,
  AgentObservabilityConfig,
  AgentObservabilityState,
  AgentRegistryReleaseState
} from '../../../lib/backend/agentRegistryProtocol';
import {
  fetchAgentObservability,
  fetchAgentReleases,
  publishAgentRelease,
  rollbackAgentRelease,
  updateAgentObservability
} from '../../../lib/backend/agentRegistryClient';

const DEFAULT_CONFIG: AgentObservabilityConfig = {
  traceSamplingRate: 1,
  traceMaxTraces: 50,
  traceMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  auditMaxRecords: 1000,
  auditMaxAgeMs: 30 * 24 * 60 * 60 * 1000,
  redactedKeys: [],
  alertOnError: true,
  latencyAlertMs: 30_000
};

const ALERT_LABEL: Record<AgentObservabilityAlert['kind'], string> = {
  error: '错误告警',
  latency: '延迟告警'
};

function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Date(ms).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return iso;
  }
}

export const RegistryReleasesTab: React.FC<{
  onRegistryRestored?: () => void | Promise<void>;
}> = ({ onRegistryRestored }) => {
  const [releaseState, setReleaseState] = useState<AgentRegistryReleaseState | null>(null);
  const [observability, setObservability] = useState<AgentObservabilityState | null>(null);
  const [draft, setDraft] = useState<AgentObservabilityConfig>(DEFAULT_CONFIG);
  const [redactedKeysText, setRedactedKeysText] = useState('');
  const [releaseLabel, setReleaseLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyReleaseId, setBusyReleaseId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const applyObservability = useCallback((state: AgentObservabilityState) => {
    setObservability(state);
    setDraft({ ...state.config, redactedKeys: [...state.config.redactedKeys] });
    setRedactedKeysText(state.config.redactedKeys.join(', '));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const [releases, obs] = await Promise.all([
        fetchAgentReleases(),
        fetchAgentObservability()
      ]);
      setReleaseState(releases);
      applyObservability(obs);
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '加载发布与观测配置失败'
      });
    } finally {
      setLoading(false);
    }
  }, [applyObservability]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePublish = async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const next = await publishAgentRelease(releaseLabel);
      setReleaseState(next);
      setReleaseLabel('');
      setNotice({ kind: 'success', text: '已发布当前注册中心快照。' });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : '发布失败' });
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (releaseId: string) => {
    if (busyReleaseId) return;
    setBusyReleaseId(releaseId);
    setNotice(null);
    try {
      const next = await rollbackAgentRelease(releaseId);
      setReleaseState(next);
      await onRegistryRestored?.();
      setNotice({
        kind: 'success',
        text: `已回滚到发布版本 ${next.rolledBackTo ?? releaseId}，提示词与 Skill 覆盖已恢复。`
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : '回滚失败' });
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handleSaveObservability = async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const next = await updateAgentObservability({
        ...draft,
        redactedKeys: redactedKeysText
          .split(/[,，\n]+/)
          .map(item => item.trim())
          .filter(Boolean)
      });
      applyObservability(next);
      setNotice({ kind: 'success', text: '已保存观测采样、脱敏与保留配置。' });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : '保存观测配置失败' });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !releaseState && !observability) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-text-muted bg-surface-canvas">
        正在加载发布版本与观测配置...
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas p-4">
      <div className="mx-auto max-w-5xl space-y-4">
        {notice && (
          <div
            className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
              notice.kind === 'error'
                ? 'border-status-danger-border bg-status-danger-soft text-status-danger-text'
                : 'border-status-success-border bg-status-success-soft text-status-success-text'
            }`}
          >
            {notice.kind === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Rocket className="w-4 h-4 text-primary-text" />
              <div>
                <h3 className="text-sm font-semibold text-text-strong">发布版本与回滚</h3>
                <p className="text-[11px] text-text-muted mt-0.5">
                  快照包含 Agent 工作流目录、提示词、Skill 与工具元数据；回滚同步恢复提示词 / Skill 覆盖。
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={releaseLabel}
                onChange={e => setReleaseLabel(e.target.value)}
                placeholder="发布说明（可选）"
                className="h-8 w-48 px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong placeholder:text-text-subtle focus:outline-none focus:border-primary-border"
              />
              <button
                type="button"
                onClick={() => void handlePublish()}
                disabled={saving}
                className="h-8 px-3 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Rocket className="w-3.5 h-3.5" />
                发布当前版本
              </button>
            </div>
          </div>
          <div className="divide-y divide-border-subtle">
            {!releaseState || releaseState.releases.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-text-muted">
                暂无发布记录。点击「发布当前版本」保存一份可回滚快照。
              </div>
            ) : (
              releaseState.releases.map(release => (
                <div key={release.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-text-strong">{release.label}</span>
                      {release.active && (
                        <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-sm border border-status-success-border bg-status-success-soft text-status-success-text">
                          当前生效
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-text-subtle">{release.id}</span>
                    </div>
                    <div className="mt-1 text-[10px] text-text-muted font-mono flex flex-wrap gap-x-2 gap-y-1">
                      <span>v{release.productVersion}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(release.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {release.workflowCount} workflows / {release.promptCount} prompts /{' '}
                        {release.skillCount} skills / {release.toolCount} tools
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRollback(release.id)}
                    disabled={busyReleaseId !== null}
                    className="h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-[11px] text-text-muted hover:text-text-strong inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {busyReleaseId === release.id ? '回滚中...' : '回滚到此版本'}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-primary-text" />
              <div>
                <h3 className="text-sm font-semibold text-text-strong">观测配置</h3>
                <p className="text-[11px] text-text-muted mt-0.5">
                  Trace 采样 / 保留、审计保留、脱敏键与告警阈值；保存后即时应用到宿主观测桥接。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="h-7 w-7 flex items-center justify-center rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-muted cursor-pointer disabled:opacity-50"
              title="刷新"
              aria-label="刷新发布与观测"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="p-4 grid gap-3 sm:grid-cols-2">
            <Field label="Trace 采样率 (0-1)">
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={draft.traceSamplingRate}
                onChange={e =>
                  setDraft(prev => ({ ...prev, traceSamplingRate: Number(e.target.value) }))
                }
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong font-mono"
              />
            </Field>
            <Field label="Trace 最大保留条数">
              <input
                type="number"
                min={1}
                max={500}
                value={draft.traceMaxTraces}
                onChange={e =>
                  setDraft(prev => ({ ...prev, traceMaxTraces: Number(e.target.value) }))
                }
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong font-mono"
              />
            </Field>
            <Field label="Trace 保留时长 (ms)">
              <input
                type="number"
                min={0}
                value={draft.traceMaxAgeMs}
                onChange={e =>
                  setDraft(prev => ({ ...prev, traceMaxAgeMs: Number(e.target.value) }))
                }
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong font-mono"
              />
            </Field>
            <Field label="审计最大保留条数">
              <input
                type="number"
                min={1}
                max={10000}
                value={draft.auditMaxRecords}
                onChange={e =>
                  setDraft(prev => ({ ...prev, auditMaxRecords: Number(e.target.value) }))
                }
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong font-mono"
              />
            </Field>
            <Field label="审计保留时长 (ms)">
              <input
                type="number"
                min={0}
                value={draft.auditMaxAgeMs}
                onChange={e =>
                  setDraft(prev => ({ ...prev, auditMaxAgeMs: Number(e.target.value) }))
                }
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong font-mono"
              />
            </Field>
            <Field label="延迟告警阈值 (ms，0 关闭)">
              <input
                type="number"
                min={0}
                max={600000}
                value={draft.latencyAlertMs}
                onChange={e =>
                  setDraft(prev => ({ ...prev, latencyAlertMs: Number(e.target.value) }))
                }
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong font-mono"
              />
            </Field>
            <Field label="额外脱敏字段（逗号分隔）">
              <input
                type="text"
                value={redactedKeysText}
                onChange={e => setRedactedKeysText(e.target.value)}
                placeholder="例如: webhookSecret, billingAccount"
                className="h-8 w-full px-2.5 rounded-md border border-border-base bg-surface-input text-xs text-text-strong"
              />
            </Field>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs text-text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.alertOnError}
                  onChange={e =>
                    setDraft(prev => ({ ...prev, alertOnError: e.target.checked }))
                  }
                />
                失败 Trace 产生错误告警
              </label>
            </div>
            <div className="sm:col-span-2 flex items-center justify-between gap-3 pt-1">
              <div className="text-[10px] font-mono text-text-subtle">
                治理 Trace {observability?.governanceTraceCount ?? 0} 条 · 审计{' '}
                {observability?.auditRecordCount ?? 0} 条
              </div>
              <button
                type="button"
                onClick={() => void handleSaveObservability()}
                disabled={saving}
                className="h-8 px-3 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                保存观测配置
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex items-center gap-2">
            <History className="w-4 h-4 text-primary-text" />
            <h3 className="text-sm font-semibold text-text-strong">最近告警</h3>
            <span className="text-[10px] text-text-subtle">
              {observability?.alerts.length ?? 0} 条
            </span>
          </div>
          {!observability || observability.alerts.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-text-muted">暂无告警。</div>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {observability.alerts.map(alert => (
                <li key={alert.id} className="px-4 py-2.5 text-[11px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[9px] font-medium px-1.5 py-0.5 rounded-sm border ${
                        alert.kind === 'error'
                          ? 'text-status-danger-text bg-status-danger-soft border-status-danger-border'
                          : 'text-status-warning-text bg-status-warning-soft border-status-warning-border'
                      }`}
                    >
                      {ALERT_LABEL[alert.kind]}
                    </span>
                    <span className="text-text-muted break-words">{alert.message}</span>
                    <span className="ml-auto font-mono text-[10px] text-text-subtle">
                      {formatDate(alert.createdAt)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children
}) => (
  <label className="block">
    <span className="block text-[11px] font-medium text-text-muted mb-1">{label}</span>
    {children}
  </label>
);
