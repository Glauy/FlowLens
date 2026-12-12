/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { GitBranch, RotateCcw, Save, Wrench, Power } from 'lucide-react';
import type {
  AgentSkillRecord,
  AgentToolPublicMeta,
  AgentWorkflowCatalogRecord,
  SkillCategory
} from '../../../lib/backend/agentRegistryProtocol';

const SKILL_CATEGORY_LABEL: Record<SkillCategory, string> = {
  reading: '读图理解',
  diagnostics: '体检排错',
  deployment: '部署清单',
  curation: '资产治理',
  authoring: '搭流与修改'
};

interface RegistrySkillsTabProps {
  skills: AgentSkillRecord[];
  activeSkill: AgentSkillRecord | null;
  onSelectSkill: (id: string) => void;
  skillEnabledDraft: boolean;
  onToggleSkillEnabled: () => void;
  skillTriggersDraft: string;
  onChangeSkillTriggers: (val: string) => void;
  parsedDraftTriggersCount: number;
  skillInstructionsDraft: string;
  onChangeSkillInstructions: (val: string) => void;
  isSkillDirty: boolean;
  saving: boolean;
  onSaveSkill: () => void;
  onResetSkill: () => void;
  onJumpToTool: (toolName: string) => void;
  relatedWorkflows?: AgentWorkflowCatalogRecord[];
  onJumpToWorkflow?: (workflowId: string) => void;
  formatUpdatedTime: (ts?: number) => string;
}

export const RegistrySkillsTab: React.FC<RegistrySkillsTabProps> = ({
  skills,
  activeSkill,
  onSelectSkill,
  skillEnabledDraft,
  onToggleSkillEnabled,
  skillTriggersDraft,
  onChangeSkillTriggers,
  parsedDraftTriggersCount,
  skillInstructionsDraft,
  onChangeSkillInstructions,
  isSkillDirty,
  saving,
  onSaveSkill,
  onResetSkill,
  onJumpToTool,
  relatedWorkflows = [],
  onJumpToWorkflow,
  formatUpdatedTime
}) => {
  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-[264px] shrink-0 border-r border-border-base bg-surface-sidebar flex flex-col min-h-0">
        <div className="px-3.5 py-2.5 border-b border-border-subtle">
          <div className="text-[11px] font-medium text-text-muted">领域 Skill 技能包（渐进披露）</div>
          <p className="text-[11px] text-text-subtle mt-0.5 leading-relaxed">
            按用户意图自动检索最多 2 个相关 Skill 注入上下文；也可由模型在推理中调用 load_skill 按需加载。
          </p>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {skills.map(skill => {
            const selected = activeSkill?.id === skill.id;
            return (
              <button
                key={skill.id}
                type="button"
                onClick={() => onSelectSkill(skill.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-primary-soft/70 border-primary-border'
                    : 'bg-transparent border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold truncate ${
                      !skill.enabled
                        ? 'text-text-subtle line-through'
                        : selected
                          ? 'text-primary-text'
                          : 'text-text-strong'
                    }`}
                  >
                    {skill.name}
                  </span>
                  <span
                    className={`text-[10px] font-medium shrink-0 ${
                      !skill.enabled
                        ? 'text-text-subtle'
                        : skill.isCustomized
                          ? 'text-status-warning-text'
                          : 'text-status-success-text'
                    }`}
                  >
                    {!skill.enabled ? '已停用' : skill.isCustomized ? '已自定义' : '启用'}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted truncate">
                  <span>{SKILL_CATEGORY_LABEL[skill.category]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono truncate">{skill.id}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {activeSkill && (
        <main className="flex-1 min-w-0 flex flex-col bg-surface-canvas min-h-0">
          <div className="px-5 py-3.5 border-b border-border-base bg-surface-card flex items-start justify-between gap-4 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-text-strong">{activeSkill.name}</h3>
                <span className="text-xs font-mono text-text-muted">{activeSkill.id}</span>
                <span className="text-xs text-text-subtle" aria-hidden="true">·</span>
                <span className="text-xs text-text-muted">
                  {SKILL_CATEGORY_LABEL[activeSkill.category]}
                </span>
                <span className="text-xs text-text-subtle" aria-hidden="true">·</span>
                <span className="text-xs text-text-muted">
                  {formatUpdatedTime(activeSkill.updatedAt)}
                </span>
              </div>
              <p className="text-xs text-text-muted mt-1 leading-relaxed">{activeSkill.description}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onToggleSkillEnabled}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  skillEnabledDraft
                    ? 'bg-status-success-soft border-status-success-border text-status-success-text'
                    : 'bg-surface-sunken border-border-base text-text-muted hover:text-text-strong'
                }`}
                title="停用后，该 Skill 不会在自动路由或动态加载中被注入"
              >
                <Power className="w-3.5 h-3.5" />
                <span>{skillEnabledDraft ? '已启用' : '已停用'}</span>
              </button>

              {activeSkill.isCustomized && (
                <button
                  type="button"
                  onClick={onResetSkill}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-xs font-medium text-text-muted hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>恢复默认</span>
                </button>
              )}

              <button
                type="button"
                onClick={onSaveSkill}
                disabled={!isSkillDirty || saving}
                className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  isSkillDirty && !saving
                    ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
                    : 'bg-surface-sunken text-text-subtle border border-border-subtle cursor-not-allowed'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? '保存中...' : isSkillDirty ? '保存 Skill' : '已同步'}</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="skill-triggers-input" className="text-xs font-semibold text-text-strong">
                  渐进披露路由触发词（Triggers）
                </label>
                <span className="text-[11px] font-mono tabular-nums text-text-subtle">
                  {parsedDraftTriggersCount} 个关键词
                </span>
              </div>
              <input
                id="skill-triggers-input"
                type="text"
                value={skillTriggersDraft}
                onChange={e => onChangeSkillTriggers(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-border-base focus:border-primary-border bg-surface-card text-xs text-text-strong outline-none"
                placeholder="以中英文逗号分隔，例如：报错, 缺失, 冲突, 体检"
              />
              <p className="text-[11px] text-text-muted">
                当用户指令命中这些关键词（或对应任务类型）时，服务端会在首轮推理前预载该 Skill；未命中时仅暴露名称与简介，节省 Token。
              </p>
            </section>

            <section className="space-y-1.5">
              <div className="text-xs font-semibold text-text-strong">推荐配合调用的原子工具</div>
              <div className="flex items-center gap-2 flex-wrap">
                {activeSkill.toolNames.length > 0 ? (
                  activeSkill.toolNames.map(toolName => (
                    <button
                      key={toolName}
                      type="button"
                      onClick={() => onJumpToTool(toolName)}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:border-primary-border hover:text-primary-text text-xs font-mono text-text-base transition-colors cursor-pointer"
                      title="点击查看该原子工具的定义与入参说明"
                    >
                      <Wrench className="w-3 h-3 text-text-subtle" />
                      <span>{toolName}</span>
                    </button>
                  ))
                ) : (
                  <span className="text-xs text-text-subtle">纯领域方法论 Skill（无强制绑定工具）</span>
                )}
              </div>
            </section>

            {relatedWorkflows.length > 0 && (
              <section className="space-y-1.5">
                <div className="text-xs font-semibold text-text-strong">被哪些 Agent 工作流引用</div>
                <div className="flex items-center gap-2 flex-wrap">
                  {relatedWorkflows.map(workflow => (
                    <button
                      key={workflow.id}
                      type="button"
                      onClick={() => onJumpToWorkflow?.(workflow.id)}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:border-primary-border hover:text-primary-text text-[11px] text-text-base transition-colors cursor-pointer"
                      title={`查看 Agent 工作流 ${workflow.title}`}
                    >
                      <GitBranch className="w-3 h-3 text-text-subtle" />
                      <span>{workflow.title}</span>
                      <span className="font-mono text-[10px] text-text-subtle">{workflow.id}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-2 pt-2 border-t border-border-subtle">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-text-strong">
                    领域方法论与执行 SOP（Instructions · 可在线维护）
                  </h4>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    沉淀团队在 ComfyUI 读图、排障、部署或改图环节的最佳经验；Agent 会在推理循环中严格遵循此 SOP。
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-text-subtle">
                  {skillInstructionsDraft.length} 字符
                </span>
              </div>

              <textarea
                value={skillInstructionsDraft}
                onChange={e => onChangeSkillInstructions(e.target.value)}
                spellCheck={false}
                rows={13}
                className="w-full rounded-lg border border-border-base focus:border-primary-border bg-surface-card p-3.5 text-xs font-mono leading-relaxed text-text-strong outline-none resize-y min-h-[260px]"
                placeholder="编写该 Skill 的步骤化领域经验与输出规范..."
              />
            </section>
          </div>
        </main>
      )}
    </div>
  );
};

interface RegistryToolsTabProps {
  tools: AgentToolPublicMeta[];
  highlightedToolName: string | null;
  onClearHighlight: () => void;
}

export const RegistryToolsTab: React.FC<RegistryToolsTabProps> = ({
  tools,
  highlightedToolName,
  onClearHighlight
}) => {
  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas px-5 py-4 space-y-4">
      <div className="flex items-start justify-between gap-4 pb-3 border-b border-border-subtle">
        <div>
          <h3 className="text-sm font-semibold text-text-strong">
            服务端注册原子工具目录（Atomic Tool Registry）
          </h3>
          <p className="text-xs text-text-muted mt-1 leading-relaxed">
            以下工具由服务端 ReAct 循环在确定性沙箱内执行，供大模型按需多步调用并实时记录至 Trace DAG。所有直接修改画布或工作流库的操作仍受限于结构化提案与人工确认护栏。
          </p>
        </div>
        <span className="text-xs font-mono text-text-subtle whitespace-nowrap shrink-0">
          共 {tools.length} 个只读原子工具
        </span>
      </div>

      <div className="border border-border-base rounded-lg bg-surface-card overflow-hidden divide-y divide-border-subtle">
        {tools.map(tool => {
          const isHighlighted = highlightedToolName === tool.name;
          return (
            <div
              key={tool.name}
              onClick={onClearHighlight}
              className={`p-4 transition-colors ${isHighlighted ? 'bg-primary-soft/50' : 'bg-surface-card'}`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono font-semibold text-primary-text">{tool.name}</span>
                    <span className="text-xs font-medium text-text-strong">{tool.label}</span>
                    <span className="text-xs text-text-subtle" aria-hidden="true">·</span>
                    <span className="text-[11px] text-status-success-text">
                      {tool.readonly ? '只读确定性查询' : '受控写入'}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted leading-relaxed">{tool.description}</p>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2 text-[11px]">
                <span className="text-text-subtle shrink-0">参数契约：</span>
                <code className="px-2 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle font-mono text-text-base break-all">
                  {tool.inputHint}
                </code>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
};
