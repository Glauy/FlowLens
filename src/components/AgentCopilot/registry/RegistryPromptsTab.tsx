/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { RotateCcw, Save, Lock, Copy, Check, GitBranch } from 'lucide-react';
import type {
  AgentWorkflowCatalogRecord,
  PromptTemplateId,
  PromptTemplateRecord
} from '../../../lib/backend/agentRegistryProtocol';

interface RegistryPromptsTabProps {
  prompts: PromptTemplateRecord[];
  activePrompt: PromptTemplateRecord | null;
  onSelectPrompt: (id: PromptTemplateId) => void;
  promptDraft: string;
  onChangePromptDraft: (val: string) => void;
  isPromptDirty: boolean;
  saving: boolean;
  onSavePrompt: () => void;
  onResetPrompt: () => void;
  onInsertVariable: (varKey: string) => void;
  copiedContract: boolean;
  onCopyContract: () => void;
  showContract: boolean;
  onToggleShowContract: () => void;
  promptTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  relatedWorkflows?: AgentWorkflowCatalogRecord[];
  onJumpToWorkflow?: (workflowId: string) => void;
  formatUpdatedTime: (ts?: number) => string;
}

export const RegistryPromptsTab: React.FC<RegistryPromptsTabProps> = ({
  prompts,
  activePrompt,
  onSelectPrompt,
  promptDraft,
  onChangePromptDraft,
  isPromptDirty,
  saving,
  onSavePrompt,
  onResetPrompt,
  onInsertVariable,
  copiedContract,
  onCopyContract,
  showContract,
  onToggleShowContract,
  promptTextareaRef,
  relatedWorkflows = [],
  onJumpToWorkflow,
  formatUpdatedTime
}) => {
  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-[264px] shrink-0 border-r border-border-base bg-surface-sidebar flex flex-col min-h-0">
        <div className="px-3.5 py-2.5 border-b border-border-subtle">
          <div className="text-[11px] font-medium text-text-muted">系统提示词模板（分层治理）</div>
          <p className="text-[11px] text-text-subtle mt-0.5 leading-relaxed">
            底层协议契约由代码锁定，上方业务策略支持在线编辑与热生效。
          </p>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {prompts.map(item => {
            const selected = activePrompt?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectPrompt(item.id)}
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
                    {item.name}
                  </span>
                  {item.isCustomized && (
                    <span className="text-[10px] font-medium text-status-warning-text shrink-0">
                      已自定义
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted font-mono truncate">
                  <span>{item.id}</span>
                </div>
                <div className="mt-1 text-[11px] text-text-subtle truncate">
                  {item.scope === 'copilot' ? 'AI 副驾主推理链路' : 'AI 语义分组整理链路'}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {activePrompt && (
        <main className="flex-1 min-w-0 flex flex-col bg-surface-canvas min-h-0">
          <div className="px-5 py-3.5 border-b border-border-base bg-surface-card flex items-start justify-between gap-4 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-text-strong">{activePrompt.name}</h3>
                <span className="text-xs font-mono text-text-muted">{activePrompt.id}</span>
                <span className="text-xs text-text-subtle" aria-hidden="true">·</span>
                <span className="text-xs text-text-muted">
                  {formatUpdatedTime(activePrompt.updatedAt)}
                </span>
              </div>
              <p className="text-xs text-text-muted mt-1 leading-relaxed">{activePrompt.description}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activePrompt.isCustomized && (
                <button
                  type="button"
                  onClick={onResetPrompt}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-xs font-medium text-text-muted hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>恢复默认</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSavePrompt}
                disabled={!isPromptDirty || saving}
                className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  isPromptDirty && !saving
                    ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
                    : 'bg-surface-sunken text-text-subtle border border-border-subtle cursor-not-allowed'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? '保存中...' : isPromptDirty ? '保存策略' : '已同步'}</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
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

            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h4 className="text-xs font-semibold text-text-strong">
                    业务策略层（Policy · 可在线维护）
                  </h4>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    定义助手语气、回答组织风格、领域分析侧重点；修改后持久化至服务端覆盖文件并立即作用于后续请求。
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-text-subtle">
                  {promptDraft.length} 字符
                </span>
              </div>

              {activePrompt.variables.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-text-muted">
                  <span className="shrink-0">运行时注入变量（点击插入）：</span>
                  {activePrompt.variables.map(v => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => onInsertVariable(v.key)}
                      className="px-2 py-0.5 rounded-sm border border-border-base bg-surface-card hover:border-primary-border hover:text-primary-text font-mono text-[11px] transition-colors cursor-pointer"
                      title={`${v.description}（示例：${v.sample}）`}
                    >
                      {`{{${v.key}}}`}
                    </button>
                  ))}
                </div>
              )}

              <textarea
                ref={promptTextareaRef}
                value={promptDraft}
                onChange={e => onChangePromptDraft(e.target.value)}
                spellCheck={false}
                rows={11}
                className="w-full rounded-lg border border-border-base focus:border-primary-border bg-surface-card p-3.5 text-xs font-mono leading-relaxed text-text-strong outline-none resize-y min-h-[220px]"
                placeholder="输入业务策略提示词..."
              />
            </section>

            <section className="space-y-2 pt-2 border-t border-border-subtle">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 text-text-subtle shrink-0" />
                  <h4 className="text-xs font-semibold text-text-strong">
                    系统底层契约层（Core Contract · 代码锁定只读）
                  </h4>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onCopyContract}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-[11px] text-text-muted hover:text-text-strong transition-colors cursor-pointer"
                  >
                    {copiedContract ? (
                      <>
                        <Check className="w-3 h-3 text-status-success-text" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>复制契约</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleShowContract}
                    className="h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-[11px] text-text-muted hover:text-text-strong transition-colors cursor-pointer"
                  >
                    {showContract ? '折叠' : '展开查看'}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-text-muted leading-relaxed">
                约束 ReAct 工具调用 JSON 格式、操作提案 Schema 与防幻觉护栏，仅随代码版本演进，防止运行时误改导致协议解析失败。
              </p>

              {showContract && (
                <pre className="w-full rounded-lg border border-border-subtle bg-surface-sunken p-3.5 text-[11px] font-mono leading-relaxed text-text-muted whitespace-pre-wrap break-words overflow-x-auto max-h-[300px] overflow-y-auto">
                  {activePrompt.coreContract}
                </pre>
              )}
            </section>
          </div>
        </main>
      )}
    </div>
  );
};
