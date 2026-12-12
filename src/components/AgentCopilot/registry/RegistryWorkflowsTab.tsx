/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Boxes,
  ChevronRight,
  FileCode2,
  GitBranch,
  ListTree,
  Sparkles
} from 'lucide-react';
import type {
  AgentWorkflowCatalogRecord,
  AgentWorkflowExecution,
  AgentWorkflowStatus,
  PromptTemplateId
} from '../../../lib/backend/agentRegistryProtocol';

const STATUS_LABEL: Record<AgentWorkflowStatus, string> = {
  active: '启用',
  prototype: '原型',
  alias: '别名',
  entry: '入口'
};

const STATUS_CLASS: Record<AgentWorkflowStatus, string> = {
  active: 'text-status-success-text bg-status-success-soft border-status-success-border',
  prototype: 'text-status-warning-text bg-status-warning-soft border-status-warning-border',
  alias: 'text-text-muted bg-surface-sunken border-border-base',
  entry: 'text-primary-text bg-primary-soft border-primary-border'
};

const EXECUTION_LABEL: Record<AgentWorkflowExecution, string> = {
  deterministic: '确定性',
  hybrid: '混合',
  agent: 'Agent Loop'
};

interface RegistryWorkflowsTabProps {
  workflows: AgentWorkflowCatalogRecord[];
  activeWorkflow: AgentWorkflowCatalogRecord | null;
  onSelectWorkflow: (id: string) => void;
  onJumpToSkill?: (skillId: string) => void;
  onJumpToPrompt?: (promptId: PromptTemplateId) => void;
}

export const RegistryWorkflowsTab: React.FC<RegistryWorkflowsTabProps> = ({
  workflows,
  activeWorkflow,
  onSelectWorkflow,
  onJumpToSkill,
  onJumpToPrompt
}) => {
  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-[288px] shrink-0 border-r border-border-base bg-surface-sidebar flex flex-col min-h-0">
        <div className="px-3.5 py-2.5 border-b border-border-subtle">
          <div className="text-[11px] font-medium text-text-muted">Agent 工作流目录</div>
          <p className="text-[11px] text-text-subtle mt-0.5 leading-relaxed">
            当前产品的固定任务、混合任务与入口清单。用于查看路由、阶段、Skill、Prompt 与输出。
          </p>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {workflows.map(workflow => {
            const selected = activeWorkflow?.id === workflow.id;
            return (
              <button
                key={workflow.id}
                type="button"
                onClick={() => onSelectWorkflow(workflow.id)}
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
                    {workflow.title}
                  </span>
                  <span
                    className={`text-[9px] font-medium px-1.5 py-0.5 rounded-sm border shrink-0 ${STATUS_CLASS[workflow.status]}`}
                  >
                    {STATUS_LABEL[workflow.status]}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted truncate">
                  <GitBranch className="w-3 h-3 shrink-0" />
                  <span className="font-mono truncate">{workflow.id}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[10px] text-text-subtle">
                  <span>{workflow.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{EXECUTION_LABEL[workflow.execution]}</span>
                  {workflow.skills.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{workflow.skills.length} Skill</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {activeWorkflow ? (
        <main className="flex-1 min-w-0 overflow-y-auto bg-surface-canvas">
          <div className="px-6 py-5 border-b border-border-base bg-surface-card">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-semibold text-text-strong">{activeWorkflow.title}</h3>
                  <span className="text-xs font-mono text-text-muted">{activeWorkflow.id}</span>
                  <span className="text-xs text-text-subtle">v{activeWorkflow.version}</span>
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm border ${STATUS_CLASS[activeWorkflow.status]}`}
                  >
                    {STATUS_LABEL[activeWorkflow.status]}
                  </span>
                </div>
                <p className="mt-2 text-xs text-text-muted leading-relaxed max-w-3xl">
                  {activeWorkflow.description}
                </p>
                {activeWorkflow.aliasOf && (
                  <p className="mt-2 text-[11px] text-text-subtle">
                    别名指向：<span className="font-mono text-primary-text">{activeWorkflow.aliasOf}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span className="text-[10px] uppercase tracking-wide text-text-subtle">Execution</span>
                <span className="text-xs font-medium text-text-strong">
                  {EXECUTION_LABEL[activeWorkflow.execution]}
                </span>
                <span className="text-[10px] text-text-subtle">{activeWorkflow.category}</span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {activeWorkflow.routing.length > 0 ? (
                activeWorkflow.routing.map(route => (
                  <span
                    key={route}
                    className="text-[10px] font-mono px-2 py-1 rounded-sm border border-border-base bg-surface-sunken text-text-muted"
                  >
                    {route}
                  </span>
                ))
              ) : (
                <span className="text-[10px] text-text-subtle">无直接 taskType 路由（由 UI / 服务调用）</span>
              )}
            </div>

            {activeWorkflow.requiresContext.length > 0 && (
              <div className="mt-3 flex items-center gap-2 flex-wrap text-[10px] text-text-subtle">
                <span className="font-medium text-text-muted">需要上下文</span>
                {activeWorkflow.requiresContext.map(context => (
                  <span
                    key={context}
                    className="font-mono px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle"
                  >
                    {context}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                <ListTree className="w-3.5 h-3.5 text-primary-text" />
                <h4 className="text-xs font-semibold text-text-strong">执行阶段</h4>
                <span className="text-[10px] text-text-subtle">{activeWorkflow.stages.length} stages</span>
              </div>
              <ol className="divide-y divide-border-subtle">
                {activeWorkflow.stages.map((stage, index) => (
                  <li key={stage.id} className="px-4 py-3 flex items-start gap-3">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-primary-soft text-primary-text text-[10px] font-mono flex items-center justify-center shrink-0">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-text-strong">{stage.title}</div>
                      <div className="text-[10px] font-mono text-text-subtle mt-0.5">{stage.id}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <div className="space-y-4">
              <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-primary-text" />
                  <h4 className="text-xs font-semibold text-text-strong">关联 Skill</h4>
                </div>
                <div className="p-3 flex flex-wrap gap-1.5">
                  {activeWorkflow.skills.length > 0 ? (
                    activeWorkflow.skills.map(skillId => (
                      <button
                        key={skillId}
                        type="button"
                        onClick={() => onJumpToSkill?.(skillId)}
                        className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded-sm border border-border-base bg-surface-sunken text-text-muted hover:text-primary-text hover:border-primary-border transition-colors cursor-pointer"
                      >
                        {skillId}
                        <ChevronRight className="w-2.5 h-2.5" />
                      </button>
                    ))
                  ) : (
                    <span className="text-[10px] text-text-subtle">无绑定 Skill</span>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                  <FileCode2 className="w-3.5 h-3.5 text-primary-text" />
                  <h4 className="text-xs font-semibold text-text-strong">Prompt</h4>
                </div>
                <div className="p-3 flex flex-wrap gap-1.5">
                  {activeWorkflow.prompts.length > 0 ? (
                    activeWorkflow.prompts.map(promptId => (
                      <button
                        key={promptId}
                        type="button"
                        onClick={() => onJumpToPrompt?.(promptId as PromptTemplateId)}
                        className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded-sm border border-border-base bg-surface-sunken text-text-muted hover:text-primary-text hover:border-primary-border transition-colors cursor-pointer"
                      >
                        {promptId}
                        <ChevronRight className="w-2.5 h-2.5" />
                      </button>
                    ))
                  ) : (
                    <span className="text-[10px] text-text-subtle">无专用 Prompt</span>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border-subtle flex items-center gap-2">
                  <Boxes className="w-3.5 h-3.5 text-primary-text" />
                  <h4 className="text-xs font-semibold text-text-strong">输出</h4>
                </div>
                <div className="p-3 space-y-2 text-[10px]">
                  <OutputRow label="Artifact" values={activeWorkflow.outputs.artifacts} />
                  <OutputRow label="Proposal" values={activeWorkflow.outputs.proposals} />
                  {activeWorkflow.outputs.text && (
                    <div className="flex items-center gap-2">
                      <span className="text-text-subtle w-14 shrink-0">Text</span>
                      <span className="text-text-muted">流式 / Markdown 回答</span>
                    </div>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border-subtle">
                  <h4 className="text-xs font-semibold text-text-strong">源码</h4>
                </div>
                <div className="p-3">
                  <code className="text-[10px] font-mono text-text-muted break-all">
                    {activeWorkflow.source}
                  </code>
                </div>
              </section>
            </div>
          </div>
        </main>
      ) : (
        <div className="flex-1 flex items-center justify-center text-xs text-text-muted bg-surface-canvas">
          选择一个 Agent 工作流查看详情
        </div>
      )}
    </div>
  );
};

const OutputRow: React.FC<{ label: string; values: string[] }> = ({ label, values }) => (
  <div className="flex items-start gap-2">
    <span className="text-text-subtle w-14 shrink-0 pt-0.5">{label}</span>
    <div className="min-w-0 flex flex-wrap gap-1">
      {values.length > 0 ? (
        values.map(value => (
          <span
            key={value}
            className="font-mono px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle text-text-muted"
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
