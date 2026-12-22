/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  RefreshCw,
  FileCode2,
  GitBranch,
  ListChecks,
  Sparkles,
  Wrench,
  AlertCircle,
  CheckCircle2,
  ShieldCheck
} from 'lucide-react';
import type {
  AgentRegistrySnapshot,
  AgentSkillRecord,
  PromptTemplateId,
  PromptTemplateRecord
} from '../../lib/backend/agentRegistryProtocol';
import {
  fetchAgentRegistry,
  resetAgentSkill,
  resetPromptTemplate,
  saveAgentSkill,
  savePromptPolicy
} from '../../lib/backend/agentRegistryClient';
import { RegistryPromptsTab } from './registry/RegistryPromptsTab';
import {
  RegistrySkillsTab,
  RegistryToolsTab
} from './registry/RegistrySkillsAndToolsTabs';
import { RegistryWorkflowsTab } from './registry/RegistryWorkflowsTab';
import { RegistryTasksTab } from './registry/RegistryTasksTab';
import { RegistryReleasesTab } from './registry/RegistryReleasesTab';

export type RegistryTabId = 'workflows' | 'prompts' | 'skills' | 'tools' | 'tasks' | 'releases';

interface AgentRegistryModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: RegistryTabId;
}

function parseTriggersInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，\n]+/)
        .map(item => item.trim())
        .filter(Boolean)
    )
  );
}

function sameStringList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function formatUpdatedTime(ts?: number): string {
  if (!ts) return '系统默认';
  try {
    return `更新于 ${new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })}`;
  } catch {
    return '已自定义';
  }
}

export const AgentRegistryModal: React.FC<AgentRegistryModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'workflows'
}) => {
  const [activeTab, setActiveTab] = useState<RegistryTabId>(initialTab);
  const [snapshot, setSnapshot] = useState<AgentRegistrySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('preflight_audit');
  const [selectedPromptId, setSelectedPromptId] = useState<PromptTemplateId>('pi_copilot_core');
  const [promptDraft, setPromptDraft] = useState('');
  const [copiedContract, setCopiedContract] = useState(false);
  const [showContract, setShowContract] = useState(true);

  const [selectedSkillId, setSelectedSkillId] = useState<string>('comfy-graph-reading');
  const [skillEnabledDraft, setSkillEnabledDraft] = useState(true);
  const [skillTriggersDraft, setSkillTriggersDraft] = useState('');
  const [skillInstructionsDraft, setSkillInstructionsDraft] = useState('');
  const [highlightedToolName, setHighlightedToolName] = useState<string | null>(null);

  const promptTextareaRef = useRef<HTMLTextAreaElement>(null);

  const loadRegistry = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAgentRegistry();
      setSnapshot(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载注册中心失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setStatusNotice(null);
    void loadRegistry();
  }, [isOpen, initialTab, loadRegistry]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const activeWorkflow = useMemo(() => {
    const workflows = snapshot?.workflows ?? [];
    if (workflows.length === 0) return null;
    return workflows.find(workflow => workflow.id === selectedWorkflowId) || workflows[0];
  }, [snapshot, selectedWorkflowId]);

  const activePrompt: PromptTemplateRecord | null = useMemo(() => {
    if (!snapshot || snapshot.prompts.length === 0) return null;
    return snapshot.prompts.find(p => p.id === selectedPromptId) || snapshot.prompts[0];
  }, [snapshot, selectedPromptId]);

  const activeSkill: AgentSkillRecord | null = useMemo(() => {
    if (!snapshot || snapshot.skills.length === 0) return null;
    return snapshot.skills.find(s => s.id === selectedSkillId) || snapshot.skills[0];
  }, [snapshot, selectedSkillId]);

  const workflowsForSkill = useMemo(() => {
    if (!activeSkill) return [];
    return (snapshot?.workflows ?? []).filter(workflow =>
      workflow.skills.includes(activeSkill.id)
    );
  }, [snapshot, activeSkill]);

  const workflowsForPrompt = useMemo(() => {
    if (!activePrompt) return [];
    return (snapshot?.workflows ?? []).filter(workflow =>
      workflow.prompts.includes(activePrompt.id)
    );
  }, [snapshot, activePrompt]);

  useEffect(() => {
    if (activeWorkflow) {
      setSelectedWorkflowId(activeWorkflow.id);
    }
  }, [activeWorkflow?.id]);

  useEffect(() => {
    if (activePrompt) {
      setSelectedPromptId(activePrompt.id);
      setPromptDraft(activePrompt.policy);
    }
  }, [activePrompt?.id, activePrompt?.policy, activePrompt?.updatedAt]);

  useEffect(() => {
    if (activeSkill) {
      setSelectedSkillId(activeSkill.id);
      setSkillEnabledDraft(activeSkill.enabled);
      setSkillTriggersDraft(activeSkill.triggers.join(', '));
      setSkillInstructionsDraft(activeSkill.instructions);
    }
  }, [
    activeSkill?.id,
    activeSkill?.enabled,
    activeSkill?.instructions,
    activeSkill?.updatedAt,
    activeSkill?.triggers
  ]);

  const isPromptDirty = activePrompt ? promptDraft !== activePrompt.policy : false;
  const parsedDraftTriggers = useMemo(() => parseTriggersInput(skillTriggersDraft), [skillTriggersDraft]);
  const isSkillDirty = activeSkill
    ? skillEnabledDraft !== activeSkill.enabled ||
      skillInstructionsDraft !== activeSkill.instructions ||
      !sameStringList(parsedDraftTriggers, activeSkill.triggers)
    : false;

  const handleInsertVariable = (varKey: string) => {
    const token = `{{${varKey}}}`;
    const el = promptTextareaRef.current;
    if (!el) {
      setPromptDraft(prev => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${token}`);
      return;
    }
    const start = el.selectionStart ?? promptDraft.length;
    const end = el.selectionEnd ?? promptDraft.length;
    setPromptDraft(`${promptDraft.slice(0, start)}${token}${promptDraft.slice(end)}`);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleCopyContract = async () => {
    if (!activePrompt) return;
    try {
      await navigator.clipboard.writeText(activePrompt.coreContract);
      setCopiedContract(true);
      window.setTimeout(() => setCopiedContract(false), 1600);
    } catch {}
  };

  const handleSavePrompt = async () => {
    if (!activePrompt || !isPromptDirty || saving) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      const updated = await savePromptPolicy(activePrompt.id, promptDraft);
      setSnapshot(prev =>
        prev ? { ...prev, prompts: prev.prompts.map(p => (p.id === updated.id ? updated : p)) } : prev
      );
      setStatusNotice({ kind: 'success', text: `已保存「${updated.name}」业务策略，下次推理立即生效。` });
    } catch (err) {
      setStatusNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '保存提示词策略失败'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetPrompt = async () => {
    if (!activePrompt || saving) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      const restored = await resetPromptTemplate(activePrompt.id);
      setSnapshot(prev =>
        prev ? { ...prev, prompts: prev.prompts.map(p => (p.id === restored.id ? restored : p)) } : prev
      );
      setPromptDraft(restored.policy);
      setStatusNotice({ kind: 'success', text: `已将「${restored.name}」恢复为代码内建默认策略。` });
    } catch (err) {
      setStatusNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '恢复默认策略失败'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSkill = async () => {
    if (!activeSkill || !isSkillDirty || saving) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      const updated = await saveAgentSkill(activeSkill.id, {
        enabled: skillEnabledDraft,
        triggers: parsedDraftTriggers,
        instructions: skillInstructionsDraft
      });
      setSnapshot(prev =>
        prev ? { ...prev, skills: prev.skills.map(s => (s.id === updated.id ? updated : s)) } : prev
      );
      setStatusNotice({
        kind: 'success',
        text: `已保存领域 Skill「${updated.name}」，渐进披露路由已实时更新。`
      });
    } catch (err) {
      setStatusNotice({ kind: 'error', text: err instanceof Error ? err.message : '保存 Skill 失败' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetSkill = async () => {
    if (!activeSkill || saving) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      const restored = await resetAgentSkill(activeSkill.id);
      setSnapshot(prev =>
        prev ? { ...prev, skills: prev.skills.map(s => (s.id === restored.id ? restored : s)) } : prev
      );
      setSkillEnabledDraft(restored.enabled);
      setSkillTriggersDraft(restored.triggers.join(', '));
      setSkillInstructionsDraft(restored.instructions);
      setStatusNotice({ kind: 'success', text: `已将领域 Skill「${restored.name}」恢复为默认配置。` });
    } catch (err) {
      setStatusNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '恢复默认 Skill 失败'
      });
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Agent 产品、工作流、提示词与 Skill 治理中心"
      onWheel={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-scrim flex items-center justify-center p-2 sm:p-4 select-text"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-[min(94vw,1220px)] h-[min(88vh,790px)] bg-surface-dialog border border-border-strong rounded-xl shadow-dialog flex flex-col overflow-hidden"
      >
        <header className="h-13 px-4 border-b border-border-base bg-surface-sidebar flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileCode2 className="w-4 h-4 text-primary-text shrink-0" />
            <h2 className="text-sm font-semibold text-text-strong whitespace-nowrap shrink-0">
              Agent 产品与工作流治理中心
            </h2>
            {snapshot && (
              <span className="hidden lg:inline-flex items-center gap-1.5 text-xs text-text-muted truncate">
                <span aria-hidden="true">·</span>
                <span className="font-mono">{snapshot.runtimeEnv}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono truncate max-w-[260px]" title={snapshot.overrideStoreLabel}>
                  {snapshot.overrideStoreLabel}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="tablist"
              aria-label="治理中心模块切换"
              className="flex items-center h-8 p-0.5 rounded-md bg-surface-sunken border border-border-subtle"
            >
              {(
                [
                  { id: 'workflows' as const, label: 'Agent 工作流', count: snapshot?.workflows?.length, icon: GitBranch },
                  { id: 'tasks' as const, label: 'Agent 任务', count: undefined, icon: ListChecks },
                  { id: 'prompts' as const, label: '系统提示词', count: snapshot?.prompts.length, icon: FileCode2 },
                  { id: 'skills' as const, label: '领域 Skill', count: snapshot?.skills.length, icon: Sparkles },
                  { id: 'tools' as const, label: '原子工具', count: snapshot?.tools.length, icon: Wrench },
                  { id: 'releases' as const, label: '发布与观测', count: undefined, icon: ShieldCheck }
                ] as const
              ).map(tab => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setStatusNotice(null);
                    }}
                    className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'bg-surface-card text-text-strong shadow-card' : 'text-text-muted hover:text-text-strong'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && (
                      <span className="font-mono tabular-nums text-[10px] opacity-75">{tab.count}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void loadRegistry()}
              disabled={loading}
              className="w-7 h-7 flex items-center justify-center rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong transition-colors cursor-pointer"
              title="重新从服务端同步配置"
              aria-label="刷新注册中心"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="关闭 (Esc)"
              aria-label="关闭治理中心"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {(errorMsg || statusNotice) && (
          <div
            className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 shrink-0 ${
              errorMsg || statusNotice?.kind === 'error'
                ? 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
                : 'bg-status-success-soft border-status-success-border text-status-success-text'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {errorMsg || statusNotice?.kind === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{errorMsg || statusNotice?.text}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setStatusNotice(null);
              }}
              className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer shrink-0"
            >
              关闭提示
            </button>
          </div>
        )}

        {loading && !snapshot ? (
          <div className="flex-1 flex items-center justify-center text-xs text-text-muted bg-surface-canvas">
            正在从服务端加载 Agent 工作流、提示词模板、领域 Skill 与原子工具注册中心...
          </div>
        ) : !snapshot ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-xs text-text-muted bg-surface-canvas p-6">
            <p>未能读取服务端注册中心数据。</p>
            <button
              type="button"
              onClick={() => void loadRegistry()}
              className="h-8 px-3 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-text-strong cursor-pointer"
            >
              重试加载
            </button>
          </div>
        ) : activeTab === 'workflows' ? (
          <RegistryWorkflowsTab
            workflows={snapshot.workflows ?? []}
            activeWorkflow={activeWorkflow}
            onSelectWorkflow={id => {
              setSelectedWorkflowId(id);
              setStatusNotice(null);
            }}
            onJumpToSkill={skillId => {
              setSelectedSkillId(skillId);
              setActiveTab('skills');
            }}
            onJumpToPrompt={promptId => {
              setSelectedPromptId(promptId);
              setActiveTab('prompts');
            }}
          />
        ) : activeTab === 'tasks' ? (
          <RegistryTasksTab />
        ) : activeTab === 'releases' ? (
          <RegistryReleasesTab onRegistryRestored={() => loadRegistry()} />
        ) : activeTab === 'prompts' ? (
          <RegistryPromptsTab
            prompts={snapshot.prompts}
            activePrompt={activePrompt}
            onSelectPrompt={id => {
              setSelectedPromptId(id);
              setStatusNotice(null);
            }}
            promptDraft={promptDraft}
            onChangePromptDraft={setPromptDraft}
            isPromptDirty={isPromptDirty}
            saving={saving}
            onSavePrompt={() => void handleSavePrompt()}
            onResetPrompt={() => void handleResetPrompt()}
            onInsertVariable={handleInsertVariable}
            copiedContract={copiedContract}
            onCopyContract={() => void handleCopyContract()}
            showContract={showContract}
            onToggleShowContract={() => setShowContract(prev => !prev)}
            promptTextareaRef={promptTextareaRef}
            relatedWorkflows={workflowsForPrompt}
            onJumpToWorkflow={workflowId => {
              setSelectedWorkflowId(workflowId);
              setActiveTab('workflows');
            }}
            formatUpdatedTime={formatUpdatedTime}
          />
        ) : activeTab === 'skills' ? (
          <RegistrySkillsTab
            skills={snapshot.skills}
            activeSkill={activeSkill}
            onSelectSkill={id => {
              setSelectedSkillId(id);
              setStatusNotice(null);
            }}
            skillEnabledDraft={skillEnabledDraft}
            onToggleSkillEnabled={() => setSkillEnabledDraft(prev => !prev)}
            skillTriggersDraft={skillTriggersDraft}
            onChangeSkillTriggers={setSkillTriggersDraft}
            parsedDraftTriggersCount={parsedDraftTriggers.length}
            skillInstructionsDraft={skillInstructionsDraft}
            onChangeSkillInstructions={setSkillInstructionsDraft}
            isSkillDirty={isSkillDirty}
            saving={saving}
            onSaveSkill={() => void handleSaveSkill()}
            onResetSkill={() => void handleResetSkill()}
            onJumpToTool={toolName => {
              setHighlightedToolName(toolName);
              setActiveTab('tools');
            }}
            relatedWorkflows={workflowsForSkill}
            onJumpToWorkflow={workflowId => {
              setSelectedWorkflowId(workflowId);
              setActiveTab('workflows');
            }}
            formatUpdatedTime={formatUpdatedTime}
          />
        ) : (
          <RegistryToolsTab
            tools={snapshot.tools}
            highlightedToolName={highlightedToolName}
            onClearHighlight={() => setHighlightedToolName(null)}
          />
        )}
      </div>
    </div>,
    document.body
  );
};
