/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Boxes,
  CheckCircle2,
  Clock,
  GitBranch,
  ListChecks,
  Loader2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import type {
  AgentTaskCheck,
  AgentTaskProposalOutcomeStatus,
  AgentTaskRecord,
  AgentTaskStageRecord,
  AgentTaskStatus
} from '../../../lib/backend/agentTaskProtocol';
import { fetchAgentTasks } from '../../../lib/backend/agentTaskClient';

const TASK_STATUS_LABEL: Record<AgentTaskStatus, string> = {
  pending: '待执行',
  running: '运行中',
  awaiting_input: '待输入',
  awaiting_approval: '待确认',
  completed: '已完成',
  applied: '已应用',
  verified: '已验证',
  failed: '失败',
  cancelled: '已取消'
};

const TASK_STATUS_CLASS: Record<AgentTaskStatus, string> = {
  pending: 'text-text-muted bg-surface-sunken border-border-base',
  running: 'text-status-info-text bg-status-info-soft border-status-info-border',
  awaiting_input: 'text-status-warning-text bg-status-warning-soft border-status-warning-border',
  awaiting_approval: 'text-status-warning-text bg-status-warning-soft border-status-warning-border',
  completed: 'text-status-success-text bg-status-success-soft border-status-success-border',
  applied: 'text-status-success-text bg-status-success-soft border-status-success-border',
  verified: 'text-status-success-text bg-status-success-soft border-status-success-border',
  failed: 'text-status-danger-text bg-status-danger-soft border-status-danger-border',
  cancelled: 'text-text-muted bg-surface-sunken border-border-base'
};

const STAGE_STATUS_LABEL: Record<AgentTaskStageRecord['status'], string> = {
  pending: '待执行',
  running: '运行中',
  completed: '已完成',
  failed: '失败',
  skipped: '跳过'
};

const STAGE_STATUS_CLASS: Record<AgentTaskStageRecord['status'], string> = {
  pending: 'text-text-subtle',
  running: 'text-status-info-text',
  completed: 'text-status-success-text',
  failed: 'text-status-danger-text',
  skipped: 'text-text-subtle'
};

const PROPOSAL_OUTCOME_LABEL: Record<AgentTaskProposalOutcomeStatus, string> = {
  applied: '已应用',
  undone: '已撤销',
  error: '失败'
};

const PROPOSAL_OUTCOME_CLASS: Record<AgentTaskProposalOutcomeStatus, string> = {
  applied: 'text-status-success-text bg-status-success-soft border-status-success-border',
  undone: 'text-text-muted bg-surface-sunken border-border-base',
  error: 'text-status-danger-text bg-status-danger-soft border-status-danger-border'
};

const CHECK_STATUS_LABEL: Record<AgentTaskCheck['status'], string> = {
  pass: '通过',
  fail: '失败',
  skip: '跳过'
};

const CHECK_STATUS_CLASS: Record<AgentTaskCheck['status'], string> = {
  pass: 'text-status-success-text bg-status-success-soft border-status-success-border',
  fail: 'text-status-danger-text bg-status-danger-soft border-status-danger-border',
  skip: 'text-text-muted bg-surface-sunken border-border-base'
};

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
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

function formatDurationMs(ms?: number): string {
  if (ms === undefined || ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function taskDuration(task: AgentTaskRecord): string {
  const start = Date.parse(task.createdAt);
  const end = task.endedAt ? Date.parse(task.endedAt) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—';
  return formatDurationMs(Math.max(0, end - start));
}

export const RegistryTasksTab: React.FC = () => {
  const [tasks, setTasks] = useState<AgentTaskRecord[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTasks = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchAgentTasks(50);
      setTasks(list);
      setSelectedTaskId(prev => {
        if (prev && list.some(task => task.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (error) {
      if (!silent) {
        setErrorMsg(error instanceof Error ? error.message : '读取 Agent 任务失败');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const shouldPollTasks = useMemo(
    () =>
      tasks.some(
        task =>
          task.status === 'running' ||
          task.status === 'pending' ||
          task.status === 'awaiting_approval' ||
          task.status === 'applied'
      ),
    [tasks]
  );

  useEffect(() => {
    if (!shouldPollTasks) return;
    const timer = window.setInterval(() => {
      void loadTasks(true);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [shouldPollTasks, loadTasks]);

  const activeTask = useMemo(() => {
    if (tasks.length === 0) return null;
    return tasks.find(task => task.id === selectedTaskId) || tasks[0];
  }, [tasks, selectedTaskId]);

  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-[300px] shrink-0 border-r border-border-base bg-surface-sidebar flex flex-col min-h-0">
        <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-text-muted">Agent 运行任务</div>
            <p className="text-[11px] text-text-subtle mt-0.5 leading-relaxed">
              每次请求的 Workflow、阶段、产物、提案与错误状态；持久化于工作区，独立于聊天消息。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTasks()}
            disabled={loading}
            className="w-7 h-7 shrink-0 flex items-center justify-center rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong transition-colors cursor-pointer disabled:opacity-50"
            title="刷新任务状态"
            aria-label="刷新任务状态"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {errorMsg && (
          <div className="mx-2 mt-2 px-2.5 py-2 rounded-md border border-status-danger-border bg-status-danger-soft text-[11px] text-status-danger-text flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {tasks.length === 0 ? (
            <div className="px-3 py-6 text-center space-y-1.5">
              <ListChecks className="w-5 h-5 text-text-subtle mx-auto" />
              <p className="text-xs text-text-muted">暂无 Agent 任务记录</p>
              <p className="text-[11px] text-text-subtle leading-relaxed">
                在 AI 副驾发送任务后，这里会出现工作流执行状态与阶段进度。
              </p>
            </div>
          ) : (
            tasks.map(task => {
              const selected = activeTask?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedTaskId(task.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-primary-soft/70 border-primary-border'
                      : 'bg-transparent border-transparent hover:bg-state-hover'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold truncate ${
                        selected ? 'text-primary-text' : 'text-text-strong'
                      }`}
                    >
                      {task.workflowName}
                    </span>
                    <span
                      className={`text-[9px] font-medium px-1.5 py-0.5 rounded-sm border shrink-0 ${TASK_STATUS_CLASS[task.status]}`}
                    >
                      {TASK_STATUS_LABEL[task.status]}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted truncate">
                    <GitBranch className="w-3 h-3 shrink-0" />
                    <span className="font-mono truncate">{task.workflowId}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-text-subtle">
                    <span className="font-mono">{task.taskType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{task.runtimeId}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-text-subtle">
                    <Clock className="w-2.5 h-2.5" />
                    <span>{formatDateTime(task.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{taskDuration(task)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {activeTask ? (
        <main className="flex-1 min-w-0 overflow-y-auto bg-surface-canvas">
          <div className="px-6 py-5 border-b border-border-base bg-surface-card">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-semibold text-text-strong">
                    {activeTask.workflowName}
                  </h3>
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm border ${TASK_STATUS_CLASS[activeTask.status]}`}
                  >
                    {TASK_STATUS_LABEL[activeTask.status]}
                  </span>
                  <span className="text-xs font-mono text-text-muted">
                    {activeTask.workflowId} v{activeTask.workflowVersion}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-muted font-mono">
                  <span>task {activeTask.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>taskType {activeTask.taskType}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeTask.runtimeId}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeTask.profileId}</span>
                  {activeTask.traceId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>trace {activeTask.traceId}</span>
                    </>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-subtle">
                  <span>开始 {formatDateTime(activeTask.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>结束 {formatDateTime(activeTask.endedAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>耗时 {taskDuration(activeTask)}</span>
                </div>
              </div>
              <Activity className="w-4 h-4 text-primary-text shrink-0 mt-1" />
            </div>

            {activeTask.error && (
              <div className="mt-4 rounded-lg border border-status-danger-border bg-status-danger-soft px-3.5 py-3 text-xs text-status-danger-text flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold">{activeTask.error.code}</div>
                  <div className="mt-0.5 break-words">{activeTask.error.message}</div>
                </div>
              </div>
            )}
          </div>

          <div className="p-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                <ListChecks className="w-3.5 h-3.5 text-primary-text" />
                <h4 className="text-xs font-semibold text-text-strong">阶段状态</h4>
                <span className="text-[10px] text-text-subtle">
                  {activeTask.stages.filter(stage => stage.status === 'completed').length}/
                  {activeTask.stages.length} completed
                </span>
              </div>
              {activeTask.stages.length === 0 ? (
                <div className="px-4 py-5 text-xs text-text-muted">该工作流尚未定义或上报阶段。</div>
              ) : (
                <ol className="divide-y divide-border-subtle">
                  {activeTask.stages.map((stage, index) => (
                    <li key={stage.stageId} className="px-4 py-3 flex items-start gap-3">
                      <span
                        className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-mono shrink-0 ${
                          stage.status === 'completed'
                            ? 'bg-status-success-soft border-status-success-border text-status-success-text'
                            : stage.status === 'failed'
                              ? 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
                              : stage.status === 'running'
                                ? 'bg-status-info-soft border-status-info-border text-status-info-text'
                                : 'bg-surface-sunken border-border-subtle text-text-subtle'
                        }`}
                      >
                        {stage.status === 'completed' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : stage.status === 'running' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-text-strong">
                            {stage.title || stage.stageId}
                          </span>
                          <span
                            className={`text-[10px] font-medium shrink-0 ${STAGE_STATUS_CLASS[stage.status]}`}
                          >
                            {STAGE_STATUS_LABEL[stage.status]}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-text-subtle font-mono">
                          <span>{stage.stageId}</span>
                          {stage.durationMs !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatDurationMs(stage.durationMs)}</span>
                            </>
                          )}
                          {stage.attempts !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">尝试 {stage.attempts}</span>
                            </>
                          )}
                        </div>
                        {stage.error && (
                          <div className="mt-1 text-[10px] text-status-danger-text break-words">
                            {stage.error}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <div className="space-y-4">
              <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                  <Boxes className="w-3.5 h-3.5 text-primary-text" />
                  <h4 className="text-xs font-semibold text-text-strong">输出摘要</h4>
                </div>
                <div className="p-3 space-y-2 text-[10px]">
                  <SummaryRow
                    label="Artifacts"
                    values={activeTask.artifacts.map(artifact =>
                      artifact.title ? `${artifact.kind} · ${artifact.title}` : artifact.kind
                    )}
                  />
                  <SummaryRow
                    label="Proposals"
                    values={activeTask.proposals.map(proposal =>
                      proposal.count && proposal.count > 1
                        ? `${proposal.type} ×${proposal.count}`
                        : proposal.type
                    )}
                  />
                  <SummaryRow
                    label="Skills"
                    values={activeTask.skillIds}
                  />
                  <SummaryRow
                    label="Prompts"
                    values={activeTask.promptIds}
                  />
                </div>
              </section>

              {(activeTask.proposalResults?.length ?? 0) > 0 && (
                <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary-text" />
                    <h4 className="text-xs font-semibold text-text-strong">提案执行结果</h4>
                    <span className="text-[10px] text-text-subtle">
                      {activeTask.proposalResults?.length ?? 0} 条
                    </span>
                  </div>
                  <ul className="divide-y divide-border-subtle">
                    {activeTask.proposalResults?.map(item => (
                      <li key={item.actionIndex} className="px-4 py-2.5 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-text-muted truncate">
                            #{item.actionIndex} · {item.type}
                          </span>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded-sm border font-medium ${PROPOSAL_OUTCOME_CLASS[item.status]}`}
                          >
                            {PROPOSAL_OUTCOME_LABEL[item.status]}
                          </span>
                        </div>
                        {item.message && (
                          <div className="mt-1 text-text-muted break-words">
                            {item.message}
                          </div>
                        )}
                        <div className="mt-1 text-text-subtle font-mono">
                          {formatDateTime(item.at)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {activeTask.engine && (
                <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-primary-text" />
                    <h4 className="text-xs font-semibold text-text-strong">工作流引擎</h4>
                    <span
                      className={`ml-auto text-[9px] font-medium px-1.5 py-0.5 rounded-sm border ${TASK_STATUS_CLASS[activeTask.engine.status]}`}
                    >
                      {TASK_STATUS_LABEL[activeTask.engine.status]}
                    </span>
                  </div>
                  <div className="p-3 space-y-1.5 text-[10px] text-text-muted">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-subtle">引擎</span>
                      <span>Governance Workflow Engine</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-subtle">引擎任务</span>
                      <span className="font-mono truncate">{activeTask.engine.taskId}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-subtle">工作流</span>
                      <span className="font-mono truncate">
                        {activeTask.engine.workflowId} v{activeTask.engine.workflowVersion}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-subtle">更新时间</span>
                      <span className="font-mono">{formatDateTime(activeTask.engine.updatedAt)}</span>
                    </div>
                  </div>
                </section>
              )}

              {activeTask.checks.length > 0 && (
                <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary-text" />
                    <h4 className="text-xs font-semibold text-text-strong">检查项</h4>
                    <span className="text-[10px] text-text-subtle">
                      {activeTask.checks.filter(check => check.status === 'pass').length}/
                      {activeTask.checks.length} 通过
                    </span>
                  </div>
                  <ul className="divide-y divide-border-subtle">
                    {activeTask.checks.map(check => (
                      <li key={check.id} className="px-4 py-2.5 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-text-muted truncate">
                            {check.id}
                          </span>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded-sm border font-medium ${CHECK_STATUS_CLASS[check.status]}`}
                          >
                            {CHECK_STATUS_LABEL[check.status]}
                          </span>
                        </div>
                        {check.detail && (
                          <div className="mt-1 text-text-muted break-words">
                            {check.detail}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {activeTask.inputSummary && (
                <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border-subtle">
                    <h4 className="text-xs font-semibold text-text-strong">输入摘要</h4>
                  </div>
                  <div className="p-3 space-y-1.5 text-[10px] text-text-muted">
                    {activeTask.inputSummary.workflowId && (
                      <div>
                        <span className="text-text-subtle">workflowId：</span>
                        <span className="font-mono">{activeTask.inputSummary.workflowId}</span>
                      </div>
                    )}
                    {activeTask.inputSummary.userIntent && (
                      <div className="break-words">
                        <span className="text-text-subtle">意图：</span>
                        {activeTask.inputSummary.userIntent}
                      </div>
                    )}
                    <div className="flex gap-3">
                      <span>选中节点 {activeTask.inputSummary.selectedNodeCount ?? 0}</span>
                      <span>附图 {activeTask.inputSummary.attachedImageCount ?? 0}</span>
                    </div>
                  </div>
                </section>
              )}

              <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border-subtle">
                  <h4 className="text-xs font-semibold text-text-strong">版本</h4>
                </div>
                <div className="p-3 space-y-1 text-[10px] font-mono text-text-muted">
                  {Object.entries(activeTask.versions).map(([key, value]) => (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span className="text-text-subtle">{key}</span>
                      <span className="truncate">{value}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </main>
      ) : (
        <div className="flex-1 flex items-center justify-center text-xs text-text-muted bg-surface-canvas">
          选择一个 Agent 任务查看状态
        </div>
      )}
    </div>
  );
};

const SummaryRow: React.FC<{ label: string; values: string[] }> = ({ label, values }) => (
  <div className="flex items-start gap-2">
    <span className="text-text-subtle w-16 shrink-0 pt-0.5">{label}</span>
    <div className="min-w-0 flex flex-wrap gap-1">
      {values.length > 0 ? (
        values.map((value, index) => (
          <span
            key={`${value}_${index}`}
            className="font-mono px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle text-text-muted break-all"
          >
            {value}
          </span>
        ))
      ) : (
        <span className="text-text-subtle">—</span>
      )}
    </div>
  </div>
);
