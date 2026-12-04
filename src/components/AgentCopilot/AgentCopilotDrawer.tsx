/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  Square,
  RotateCcw,
  Check,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  FolderKanban,
  FileText,
  Tag as TagIcon,
  Link2,
  PlusSquare,
  Crosshair,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Undo2,
  Wrench,
  Copy,
  Download,
  GripHorizontal,
  LocateFixed,
  Sparkles,
  Minus
} from 'lucide-react';
import {
  AgentExecutionMode,
  AgentMessage,
  ActionExecStatus,
  FocusNodesOptions
} from '../../hooks/useProductAgent';
import {
  AgentPlanStep,
  AgentRichArtifact,
  BackendAgentProfile,
  WorkflowAssistTaskType,
  WorkflowProposalAction
} from '../../lib/backend';

export interface ControlParamEdit {
  nodeId: string;
  widgetIndex: number;
  value: string | number;
}

interface AgentCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onToggle?: () => void;
  presentation?: 'docked' | 'floating';
  scopeLabel: string;
  scopeMode: 'library' | 'canvas';
  isBlankWorkflow?: boolean;
  selectedNodesSummary?: string | null;
  profiles: BackendAgentProfile[];
  activeProfileId: string;
  onSelectProfile: (profileId: string) => void;
  executionMode: AgentExecutionMode;
  onChangeExecutionMode: (mode: AgentExecutionMode) => void;
  messages: AgentMessage[];
  isStreaming: boolean;
  onSendMessage: (intent: string, taskType?: WorkflowAssistTaskType) => void;
  onAbort: () => void;
  onClear: () => void;
  onApplyAction: (messageId: string, actionIndex: number) => void;
  onApplyAllActions: (messageId: string) => void;
  onUndoAction: (messageId: string, actionIndex: number) => void;
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onClearSpotlight?: () => void;
  onApplyControlEdits?: (edits: ControlParamEdit[]) => Promise<void> | void;
  onUndoControlEdits?: () => Promise<void> | void;
  canUndoControlEdits?: boolean;
  onExportControlJson?: (edits: ControlParamEdit[], mode: 'copy' | 'download') => Promise<void> | void;
}

/**
 * Safe inline text formatter (**bold** and `code`) without raw HTML injection.
 */
function renderInlineTokens(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-text-strong">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 bg-surface-sunken border border-border-subtle rounded-sm font-mono text-[11px] text-primary-text"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderReadableText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-text-base">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-text-subtle select-none">•</span>
              <span className="flex-1">{renderInlineTokens(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineTokens(trimmed)}</p>;
      })}
    </div>
  );
}

function getActionMeta(action: WorkflowProposalAction): {
  title: string;
  detail: string;
  buttonLabel: string;
  previewText?: string;
  icon: React.ReactNode;
} {
  switch (action.type) {
    case 'CREATE_WORKFLOW': {
      const chainPreview = action.rawWorkflow.nodes
        .slice(0, 6)
        .map(n => n.type)
        .join(' → ');
      const extraCount =
        action.rawWorkflow.nodes.length > 6
          ? ` (+${action.rawWorkflow.nodes.length - 6})`
          : '';
      return {
        title: `新建骨架工作流：${action.name}`,
        detail: `${action.modelInfo} · ${action.rawWorkflow.nodes.length} 节点 · 含备忘与 ${action.tags.length} 项标签`,
        previewText: `节点拓扑：${chainPreview}${extraCount}`,
        buttonLabel: '创建并入库',
        icon: <PlusSquare className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    }
    case 'DRAFT_NOTE':
      return {
        title: `归档工程解析到「资料与备忘」`,
        detail: `《${action.workflowName || '当前工作流'}》 · ${action.markdown.length} 字结构文档`,
        previewText: action.markdown,
        buttonLabel: '写入备忘',
        icon: <FileText className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'SUGGEST_TAGS':
      return {
        title: `补充检索标签 (${action.tags.length})`,
        detail: `《${action.workflowName || '目标工作流'}》 · ${action.tags.map(t => t.name).join(' / ')}`,
        buttonLabel: '保存标签',
        icon: <TagIcon className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'LINK_ASSET': {
      const targetWfLabel =
        action.workflowId === '$LAST_CREATED_WORKFLOW'
          ? `新建工作流《${action.workflowName}》`
          : `《${action.workflowName}》`;
      return {
        title: `挂载素材：${action.assetName}`,
        detail: action.nodeId
          ? `绑定至${targetWfLabel}节点 #${action.nodeId} (${action.nodeTitle || '输入槽'})`
          : `关联到${targetWfLabel} (${action.assetType})`,
        buttonLabel: '确认挂载',
        icon: <Link2 className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    }
    case 'ASSIGN_GROUPS':
      return {
        title: `固化阶段分组排版 (${action.assignments.length} 组)`,
        detail: action.assignments.map(g => g.title).join(' / '),
        buttonLabel: '应用分组',
        icon: <FolderKanban className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'FOCUS_NODES':
      return {
        title: `画布聚焦节点 (${action.nodeIds.length})`,
        detail: `${action.reason ? `${action.reason} · ` : ''}#${action.nodeIds.join(', #')}`,
        buttonLabel: '定位聚焦',
        icon: <Crosshair className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'OPEN_WORKFLOW':
      return {
        title: `打开工作流：${action.workflowName}`,
        detail: action.reason || '切换至该工作流画布',
        buttonLabel: '打开画布',
        icon: <ArrowUpRight className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'MODIFY_WORKFLOW_GRAPH':
      return {
        title: `画布结构改写：${action.summaryTitle}`,
        detail: `《${action.workflowName}》 · 改写后共 ${action.patchedRaw.nodes.length} 个节点（支持一键撤回）`,
        previewText: action.operationsSummary.map((op, i) => `${i + 1}. ${op}`).join('\n'),
        buttonLabel: '应用画布改写',
        icon: <Wrench className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
  }
}

const PlanStepRow: React.FC<{ step: AgentPlanStep; index: number }> = ({ step, index }) => (
  <div className="flex items-start gap-2 text-[11px] leading-snug">
    <div className="mt-0.5 shrink-0">
      {step.status === 'running' ? (
        <Loader2 className="w-3 h-3 animate-spin text-primary-text" />
      ) : step.status === 'completed' ? (
        <Check className="w-3 h-3 text-status-success-text" />
      ) : (
        <span className="inline-block w-3 text-center font-mono tabular-nums text-[10px] text-text-subtle">
          {index + 1}
        </span>
      )}
    </div>
    <span
      className={
        step.status === 'completed'
          ? 'text-text-muted'
          : step.status === 'running'
            ? 'text-text-strong font-medium'
            : 'text-text-subtle'
      }
    >
      {step.title}
    </span>
  </div>
);

/* ============================================================================
 * Mature Product-Native Interactive Artifacts
 * ============================================================================ */

const GuidedTourCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'guided_tour' }>;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onClearSpotlight?: () => void;
}> = ({ artifact, onFocusNodes, onClearSpotlight }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const chapters = artifact.chapters;
  const activeChapter = chapters[activeIdx];

  const activateChapter = (idx: number) => {
    if (idx < 0 || idx >= chapters.length) return;
    setActiveIdx(idx);
    const ch = chapters[idx];
    if (ch && ch.nodeIds.length > 0 && onFocusNodes) {
      onFocusNodes(ch.nodeIds, { fitGroup: true, spotlight: true });
    }
  };

  if (chapters.length === 0) return null;

  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      {/* Header + Stepper Controls */}
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-text-strong truncate">
            画布分步导览 · 第 <span className="font-mono tabular-nums">{activeIdx + 1}/{chapters.length}</span> 章
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={activeIdx === 0}
            onClick={() => activateChapter(activeIdx - 1)}
            className={`p-1 rounded-sm border border-border-base transition-colors ${
              activeIdx === 0
                ? 'text-text-subtle opacity-40 cursor-not-allowed'
                : 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
            }`}
            title="上一章"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={activeIdx >= chapters.length - 1}
            onClick={() => activateChapter(activeIdx + 1)}
            className={`p-1 rounded-sm border border-border-base transition-colors ${
              activeIdx >= chapters.length - 1
                ? 'text-text-subtle opacity-40 cursor-not-allowed'
                : 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
            }`}
            title="下一章"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {onClearSpotlight && (
            <button
              type="button"
              onClick={onClearSpotlight}
              className="px-1.5 py-0.5 rounded-sm border border-border-base text-[10px] text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer transition-colors"
              title="取消画布聚光遮罩"
            >
              全览
            </button>
          )}
        </div>
      </div>

      {/* Chapter Index Strip */}
      <div className="divide-y divide-border-subtle">
        {chapters.map((ch, idx) => {
          const isCurrent = idx === activeIdx;
          return (
            <div
              key={ch.id}
              className={isCurrent ? 'bg-primary-soft/40' : 'hover:bg-state-hover/60'}
            >
              <button
                type="button"
                onClick={() => activateChapter(idx)}
                className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-mono tabular-nums text-[10px] w-4 shrink-0 ${
                      isCurrent ? 'text-primary-text font-bold' : 'text-text-subtle'
                    }`}
                  >
                    0{idx + 1}
                  </span>
                  <span
                    className={`text-xs truncate ${
                      isCurrent ? 'font-semibold text-text-strong' : 'text-text-base'
                    }`}
                  >
                    {ch.title}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[10px] text-text-subtle shrink-0">
                  {ch.nodeIds.length} 节点
                </span>
              </button>

              {isCurrent && activeChapter && (
                <div className="px-3 pb-2.5 pt-0.5 space-y-2">
                  <p className="text-[11px] text-text-base leading-relaxed">
                    {activeChapter.summary}
                  </p>
                  <div className="font-mono text-[10px] text-text-muted bg-surface-sunken px-2 py-1 rounded-sm border border-border-subtle truncate">
                    {activeChapter.signalFlow}
                  </div>
                  {activeChapter.keyKnobs.length > 0 && (
                    <div className="space-y-1 pt-0.5">
                      <div className="text-[10px] text-text-subtle font-medium">
                        本阶段可调关键节点（点击单点定位）：
                      </div>
                      {activeChapter.keyKnobs.map((k, kIdx) => (
                        <button
                          key={`${k.nodeId}_${kIdx}`}
                          type="button"
                          onClick={() =>
                            onFocusNodes?.([k.nodeId], { fitGroup: false, spotlight: false })
                          }
                          className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-subtle hover:border-primary-border text-left cursor-pointer transition-colors"
                        >
                          <span className="text-[11px] text-text-strong truncate">
                            <span className="font-mono text-primary-text">#{k.nodeId}</span>{' '}
                            {k.nodeTitle} · {k.paramLabel}
                          </span>
                          <span className="font-mono text-[10px] text-text-muted truncate max-w-[140px]">
                            {k.value}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const ControlSurfaceCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'control_surface' }>;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onApplyControlEdits?: (edits: ControlParamEdit[]) => Promise<void> | void;
  onUndoControlEdits?: () => Promise<void> | void;
  canUndoControlEdits?: boolean;
  onExportControlJson?: (edits: ControlParamEdit[], mode: 'copy' | 'download') => Promise<void> | void;
}> = ({
  artifact,
  onFocusNodes,
  onApplyControlEdits,
  onUndoControlEdits,
  canUndoControlEdits,
  onExportControlJson
}) => {
  const [showDeps, setShowDeps] = useState(true);
  const [draftValues, setDraftValues] = useState<Record<string, string | number>>(() => {
    const init: Record<string, string | number> = {};
    for (const k of artifact.knobs) {
      if (k.widgetIndex !== undefined) {
        init[k.id] = k.editableValue !== undefined ? k.editableValue : k.currentValue;
      }
    }
    return init;
  });
  const [applyStatus, setApplyStatus] = useState<'idle' | 'applying' | 'applied'>('idle');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied'>('idle');

  useEffect(() => {
    const next: Record<string, string | number> = {};
    for (const k of artifact.knobs) {
      if (k.widgetIndex !== undefined) {
        next[k.id] = k.editableValue !== undefined ? k.editableValue : k.currentValue;
      }
    }
    setDraftValues(next);
    setApplyStatus('idle');
  }, [artifact.knobs]);

  const editableKnobs = artifact.knobs.filter(k => k.widgetIndex !== undefined);
  const dirtyEdits: ControlParamEdit[] = editableKnobs.reduce<ControlParamEdit[]>((acc, knob) => {
    if (knob.widgetIndex === undefined) return acc;
    const initialVal = knob.editableValue !== undefined ? knob.editableValue : knob.currentValue;
    const currentVal = draftValues[knob.id];
    if (currentVal !== undefined && String(currentVal) !== String(initialVal)) {
      const normalized =
        knob.valueType === 'number'
          ? Number(currentVal)
          : String(currentVal);
      if (knob.valueType === 'number' && Number.isNaN(normalized)) {
        return acc;
      }
      acc.push({
        nodeId: knob.nodeId,
        widgetIndex: knob.widgetIndex,
        value: normalized
      });
    }
    return acc;
  }, []);

  const updateDraft = (knobId: string, val: string | number) => {
    setDraftValues(prev => ({ ...prev, [knobId]: val }));
    setApplyStatus('idle');
  };

  const handleApplyToCanvas = async () => {
    if (!onApplyControlEdits || dirtyEdits.length === 0) return;
    setApplyStatus('applying');
    try {
      await onApplyControlEdits(dirtyEdits);
      setApplyStatus('applied');
    } catch {
      setApplyStatus('idle');
    }
  };

  const handleExport = async (mode: 'copy' | 'download') => {
    if (!onExportControlJson) return;
    await onExportControlJson(dirtyEdits, mode);
    if (mode === 'copy') {
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus('idle'), 1800);
    }
  };

  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong">
          AI 应用式参数控制面 ({artifact.knobs.length})
        </span>
        <span className="font-mono text-[10px] text-text-muted truncate">
          {artifact.modelFamily} · {artifact.estimatedVramTier}
        </span>
      </div>

      {/* Model Dependencies Section */}
      {artifact.dependencies.length > 0 && (
        <div className="border-b border-border-subtle">
          <button
            type="button"
            onClick={() => setShowDeps(prev => !prev)}
            className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-medium text-text-muted hover:text-text-strong cursor-pointer"
          >
            <span>本地权重依赖 ({artifact.dependencies.length} 个文件)</span>
            {showDeps ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
          {showDeps && (
            <div className="px-3 pb-2 space-y-1">
              {artifact.dependencies.map((dep, i) => (
                <button
                  key={`${dep.nodeId}_${i}`}
                  type="button"
                  onClick={() =>
                    onFocusNodes?.([dep.nodeId], { fitGroup: false, spotlight: false })
                  }
                  className="w-full flex items-center justify-between gap-2 text-left py-1 px-2 rounded-sm hover:bg-state-hover border border-transparent hover:border-border-subtle cursor-pointer transition-colors"
                >
                  <span className="text-[11px] text-text-muted shrink-0">{dep.role}</span>
                  <span className="font-mono text-[10px] text-text-strong truncate">
                    {dep.fileName}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Control Knobs Form */}
      <div className="divide-y divide-border-subtle">
        {artifact.knobs.length === 0 ? (
          <div className="px-3 py-2.5 text-[11px] text-text-subtle">
            未检测到标准提示词或采样参数控件。
          </div>
        ) : (
          artifact.knobs.map(knob => {
            const isEditable = Boolean(onApplyControlEdits && knob.widgetIndex !== undefined);
            const draftVal = draftValues[knob.id] ?? knob.editableValue ?? knob.currentValue;
            const initialVal =
              knob.editableValue !== undefined ? knob.editableValue : knob.currentValue;
            const isDirty = isEditable && String(draftVal) !== String(initialVal);

            return (
              <div key={knob.id} className="px-3 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-text-strong truncate">
                    {knob.categoryLabel} · {knob.paramLabel}
                    {isDirty && (
                      <span className="ml-1.5 font-mono text-[10px] text-primary-text">
                        已改
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNodes?.([knob.nodeId], { fitGroup: false, spotlight: false })
                    }
                    className="font-mono text-[10px] text-primary-text hover:underline shrink-0 cursor-pointer"
                    title="在画布中定位该节点"
                  >
                    #{knob.nodeId} {knob.nodeTitle}
                  </button>
                </div>

                {isEditable ? (
                  knob.valueType === 'text' ? (
                    <textarea
                      rows={2}
                      value={String(draftVal)}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1.5 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono text-text-strong outline-none resize-y leading-snug"
                    />
                  ) : knob.valueType === 'select' && knob.options && knob.options.length > 0 ? (
                    <select
                      value={String(draftVal)}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono text-text-strong outline-none cursor-pointer"
                    >
                      {!knob.options.includes(String(draftVal)) && (
                        <option value={String(draftVal)}>{String(draftVal)}</option>
                      )}
                      {knob.options.map(opt => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : knob.valueType === 'number' ? (
                    <input
                      type="number"
                      step={
                        /cfg|strength|scale|denoise|weight/i.test(knob.paramLabel) ||
                        String(draftVal).includes('.')
                          ? 0.05
                          : 1
                      }
                      value={draftVal}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono tabular-nums text-text-strong outline-none"
                    />
                  ) : (
                    <input
                      type="text"
                      value={String(draftVal)}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono text-text-strong outline-none"
                    />
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNodes?.([knob.nodeId], { fitGroup: false, spotlight: false })
                    }
                    className="w-full text-left font-mono text-[11px] text-text-muted hover:text-text-strong break-all leading-snug cursor-pointer"
                  >
                    {knob.currentValue}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Live Write & Ready-to-Run JSON Export Bar */}
      {(onApplyControlEdits || onExportControlJson) && artifact.knobs.length > 0 && (
        <div className="px-3 py-2 border-t border-border-subtle bg-surface-sunken flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10px] text-text-muted">
            {dirtyEdits.length > 0 ? (
              <span className="text-primary-text font-medium">
                待应用 {dirtyEdits.length} 项调参
              </span>
            ) : applyStatus === 'applied' ? (
              <span className="text-status-success-text font-medium">已同步到画布</span>
            ) : (
              <span>直接修改上方参数并同步画布或导出</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {canUndoControlEdits && onUndoControlEdits && (
              <button
                type="button"
                onClick={() => void onUndoControlEdits()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[10px] text-text-muted hover:text-text-strong cursor-pointer transition-colors"
                title="撤回最近一次参数面板写入"
              >
                <Undo2 className="w-2.5 h-2.5" />
                <span>撤回改参</span>
              </button>
            )}

            {onExportControlJson && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExport('copy')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[10px] text-text-base hover:text-text-strong cursor-pointer transition-colors"
                  title="复制含当前表单参数的可运行 ComfyUI JSON"
                >
                  {copyStatus === 'copied' ? (
                    <>
                      <Check className="w-2.5 h-2.5 text-status-success-text" />
                      <span className="text-status-success-text">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-2.5 h-2.5" />
                      <span>复制 JSON</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('download')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[10px] text-text-base hover:text-text-strong cursor-pointer transition-colors"
                  title="导出调参后的 ComfyUI JSON 文件"
                >
                  <Download className="w-2.5 h-2.5" />
                  <span>导出 JSON</span>
                </button>
              </>
            )}

            {onApplyControlEdits && (
              <button
                type="button"
                disabled={dirtyEdits.length === 0 || applyStatus === 'applying'}
                onClick={() => void handleApplyToCanvas()}
                className={`px-2.5 py-1 rounded-sm text-[10px] font-medium transition-colors ${
                  dirtyEdits.length > 0 && applyStatus !== 'applying'
                    ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
                    : 'bg-surface-card text-text-subtle border border-border-subtle cursor-not-allowed'
                }`}
              >
                {applyStatus === 'applying' ? '写入中...' : '应用到画布'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const TaskMatchCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'task_match' }>;
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
}> = ({ artifact, onOpenWorkflow }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong truncate">
          任务与素材装配候选 ({artifact.candidates.length})
        </span>
        <span className="text-[10px] text-text-muted truncate max-w-[160px]" title={artifact.intentSummary}>
          {artifact.intentSummary}
        </span>
      </div>

      <div className="divide-y divide-border-subtle">
        {artifact.candidates.length === 0 ? (
          <div className="px-3 py-2.5 text-[11px] text-text-subtle">
            知识库中暂未匹配到兼容该任务的工作流。
          </div>
        ) : (
          artifact.candidates.map((cand, idx) => {
            const focusIds = [
              ...(cand.targetNodeId ? [cand.targetNodeId] : []),
              ...(cand.controlNodeIds || [])
            ];
            return (
              <div key={cand.workflowId} className="px-3 py-2.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-text-strong truncate">
                      <span className="font-mono text-primary-text mr-1">#{idx + 1}</span>
                      {cand.workflowName}
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5">
                      {cand.modelInfo} · {cand.nodeCount} 节点 · {cand.scoreReason}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenWorkflow(cand.workflowId, focusIds)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base hover:border-primary-border text-[10px] font-medium text-primary-text shrink-0 cursor-pointer transition-colors"
                  >
                    <span>打开聚焦</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>

                {cand.recommendedAsset && cand.targetNodeId && (
                  <div className="px-2 py-1 rounded-sm bg-surface-sunken border border-border-subtle text-[10px] text-text-base truncate">
                    可挂载素材「{cand.recommendedAsset.name}」→ 输入槽{' '}
                    <span className="font-mono text-primary-text">
                      #{cand.targetNodeId}
                    </span>{' '}
                    {cand.targetNodeTitle || ''}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

const PreflightAuditCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'preflight_audit' }>;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
}> = ({ artifact, onFocusNodes }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong">
          运行前工程体检 ({artifact.diagnostics.length} 项校验)
        </span>
        <span className="font-mono text-[10px] text-text-muted truncate">
          {artifact.estimatedVramTier}
        </span>
      </div>

      <div className="divide-y divide-border-subtle">
        {artifact.diagnostics.map(diag => {
          const isCritical = diag.severity === 'critical';
          const isWarning = diag.severity === 'warning';
          return (
            <div key={diag.id} className="px-3 py-2.5 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {isCritical ? (
                    <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0 mt-0.5" />
                  ) : isWarning ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-status-warning-text shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0 mt-0.5" />
                  )}
                  <span
                    className={`text-xs font-semibold leading-snug ${
                      isCritical
                        ? 'text-status-danger-text'
                        : isWarning
                          ? 'text-text-strong'
                          : 'text-text-base'
                    }`}
                  >
                    {diag.title}
                  </span>
                </div>

                {diag.nodeIds.length > 0 && onFocusNodes && (
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNodes(diag.nodeIds, {
                        fitGroup: diag.nodeIds.length > 1,
                        spotlight: true
                      })
                    }
                    className="px-2 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base hover:border-primary-border text-[10px] font-mono text-primary-text shrink-0 cursor-pointer transition-colors"
                  >
                    定位 ({diag.nodeIds.length})
                  </button>
                )}
              </div>

              <p className="pl-5 text-[11px] text-text-muted leading-relaxed">
                {diag.detail}
              </p>
              {diag.suggestion && (
                <p className="pl-5 text-[11px] text-text-base leading-relaxed">
                  建议：{diag.suggestion}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const WorkflowDiffCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'workflow_diff' }>;
  onOpenWorkflow: (workflowId: string) => void;
}> = ({ artifact, onOpenWorkflow }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong">
          工作流语义差异矩阵
        </span>
        <button
          type="button"
          onClick={() => onOpenWorkflow(artifact.rightWorkflow.id)}
          className="inline-flex items-center gap-1 text-[10px] text-primary-text hover:underline cursor-pointer"
        >
          <span>打开对比目标</span>
          <ArrowUpRight className="w-3 h-3" />
        </button>
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-[76px_1fr_1fr] border-b border-border-subtle bg-surface-sunken/50 text-[10px] font-semibold text-text-muted">
        <div className="px-2.5 py-1.5">维度</div>
        <div className="px-2.5 py-1.5 truncate border-l border-border-subtle" title={artifact.leftWorkflow.name}>
          {artifact.leftWorkflow.name}
        </div>
        <div className="px-2.5 py-1.5 truncate border-l border-border-subtle" title={artifact.rightWorkflow.name}>
          {artifact.rightWorkflow.name}
        </div>
      </div>

      {/* Comparison Rows */}
      <div className="divide-y divide-border-subtle">
        {artifact.rows.map(row => (
          <div
            key={row.dimension}
            className={`grid grid-cols-[76px_1fr_1fr] text-[11px] ${
              row.changed ? 'bg-primary-soft/25' : ''
            }`}
          >
            <div className="px-2.5 py-1.5 text-text-muted font-medium">{row.dimension}</div>
            <div className="px-2.5 py-1.5 border-l border-border-subtle text-text-base break-words">
              {row.leftValue}
            </div>
            <div
              className={`px-2.5 py-1.5 border-l border-border-subtle break-words ${
                row.changed ? 'text-text-strong font-medium' : 'text-text-base'
              }`}
            >
              {row.rightValue}
            </div>
          </div>
        ))}
      </div>

      {(artifact.addedNodeTypes.length > 0 || artifact.removedNodeTypes.length > 0) && (
        <div className="px-3 py-2 border-t border-border-subtle space-y-1 bg-surface-sunken/40 text-[10px] font-mono">
          {artifact.addedNodeTypes.length > 0 && (
            <div className="text-status-success-text break-words">
              + 右侧新增节点：{artifact.addedNodeTypes.join(', ')}
            </div>
          )}
          {artifact.removedNodeTypes.length > 0 && (
            <div className="text-text-muted break-words">
              − 仅左侧包含：{artifact.removedNodeTypes.join(', ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const LibraryHealthCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'library_health' }>;
  onOpenWorkflow: (workflowId: string) => void;
}> = ({ artifact, onOpenWorkflow }) => {
  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-text-strong">
          全库健康度明细 ({artifact.totalWorkflows} 份工作流)
        </span>
        <span className="font-mono tabular-nums text-text-muted">
          缺备忘 {artifact.missingNoteCount} · 未绑素材 {artifact.unlinkedWorkflowCount}
        </span>
      </div>

      <div className="divide-y divide-border-subtle max-h-56 overflow-y-auto">
        {artifact.entries.map(entry => {
          const needsAttention = !entry.hasNote || (entry.inputSlotCount > 0 && entry.linkedAssetCount === 0);
          return (
            <div
              key={entry.workflowId}
              className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-state-hover/60"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-text-strong truncate">
                  {entry.workflowName}
                </div>
                <div className="text-[10px] text-text-muted truncate">
                  {entry.modelInfo} · {entry.hasNote ? '已有文档' : '缺工程备忘'} ·{' '}
                  {entry.linkedAssetCount > 0
                    ? `已绑 ${entry.linkedAssetCount} 素材`
                    : entry.recommendedAssetName
                      ? `待绑（可匹配 ${entry.recommendedAssetName}）`
                      : '未关联素材'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenWorkflow(entry.workflowId)}
                className={`px-2 py-0.5 rounded-sm border text-[10px] shrink-0 cursor-pointer transition-colors ${
                  needsAttention
                    ? 'border-primary-border text-primary-text hover:bg-primary-soft'
                    : 'border-border-base text-text-muted hover:text-text-strong'
                }`}
              >
                打开
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const AgentCopilotDrawer: React.FC<AgentCopilotDrawerProps> = ({
  isOpen,
  onClose,
  onToggle,
  presentation = 'docked',
  scopeLabel,
  scopeMode,
  isBlankWorkflow = false,
  selectedNodesSummary,
  profiles,
  activeProfileId,
  onSelectProfile,
  executionMode,
  onChangeExecutionMode,
  messages,
  isStreaming,
  onSendMessage,
  onAbort,
  onClear,
  onApplyAction,
  onApplyAllActions,
  onUndoAction,
  onOpenWorkflow,
  onFocusNodes,
  onClearSpotlight,
  onApplyControlEdits,
  onUndoControlEdits,
  canUndoControlEdits,
  onExportControlJson
}) => {
  const [input, setInput] = useState('');
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [expandedPreviews, setExpandedPreviews] = useState<Record<string, boolean>>({});
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Floating draggable position state (relative to canvas container)
  const panelRef = useRef<HTMLElement>(null);
  const [floatingPos, setFloatingPos] = useState<{ x: number; y: number } | null>(null);
  const [hasCustomPos, setHasCustomPos] = useState(false);
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  // Keep unified floating widget (both collapsed trigger & expanded window) aligned and clamped inside canvas container
  useEffect(() => {
    if (presentation !== 'floating') return;
    const panelEl = panelRef.current;
    const parentEl = panelEl?.parentElement;
    if (!panelEl || !parentEl) return;

    const clampOrAlignPosition = () => {
      const parentRect = parentEl.getBoundingClientRect();
      const panelWidth = panelEl.offsetWidth || (isOpen ? 400 : 144);
      const panelHeight = panelEl.offsetHeight || (isOpen ? 620 : 38);
      const margin = 12;
      const topDefault = 16;
      const rightDefault = 16;
      const maxX = Math.max(margin, parentRect.width - panelWidth - margin);
      const maxY = Math.max(margin, parentRect.height - panelHeight - margin);

      if (!hasCustomPos) {
        setFloatingPos({
          x: Math.max(margin, parentRect.width - panelWidth - rightDefault),
          y: Math.min(maxY, topDefault)
        });
        return;
      }

      setFloatingPos(prev => {
        if (!prev) {
          return {
            x: Math.max(margin, parentRect.width - panelWidth - rightDefault),
            y: Math.min(maxY, topDefault)
          };
        }
        return {
          x: Math.min(Math.max(margin, prev.x), maxX),
          y: Math.min(Math.max(margin, prev.y), maxY)
        };
      });
    };

    clampOrAlignPosition();
    const ro = new ResizeObserver(() => clampOrAlignPosition());
    ro.observe(parentEl);
    ro.observe(panelEl);
    return () => ro.disconnect();
  }, [isOpen, presentation, hasCustomPos]);

  const handleResetFloatingPos = () => {
    const panelEl = panelRef.current;
    const parentEl = panelEl?.parentElement;
    if (!panelEl || !parentEl) return;
    const parentRect = parentEl.getBoundingClientRect();
    const panelWidth = panelEl.offsetWidth || (isOpen ? 400 : 144);
    const panelHeight = panelEl.offsetHeight || (isOpen ? 620 : 38);
    const maxY = Math.max(12, parentRect.height - panelHeight - 12);
    setFloatingPos({
      x: Math.max(12, parentRect.width - panelWidth - 16),
      y: Math.min(maxY, 16)
    });
    setHasCustomPos(false);
  };

  const startFloatingDrag = (
    e: React.PointerEvent<HTMLElement>,
    onClickWithoutDrag?: () => void
  ) => {
    if (presentation !== 'floating' || e.button !== 0) return;
    const panelEl = panelRef.current;
    const parentEl = panelEl?.parentElement;
    if (!panelEl || !parentEl) return;

    e.preventDefault();
    e.stopPropagation();

    const parentRect = parentEl.getBoundingClientRect();
    const panelRect = panelEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = floatingPos ? floatingPos.x : panelRect.left - parentRect.left;
    const originY = floatingPos ? floatingPos.y : panelRect.top - parentRect.top;
    let didDrag = false;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!didDrag && Math.hypot(dx, dy) <= 4) {
        return;
      }
      if (!didDrag) {
        didDrag = true;
        setIsDraggingPanel(true);
      }
      const margin = 12;
      const maxX = Math.max(margin, parentRect.width - panelRect.width - margin);
      const maxY = Math.max(margin, parentRect.height - panelRect.height - margin);
      const nextX = Math.min(Math.max(margin, originX + dx), maxX);
      const nextY = Math.min(Math.max(margin, originY + dy), maxY);
      setFloatingPos({ x: nextX, y: nextY });
      setHasCustomPos(true);
    };

    const handlePointerUp = () => {
      setIsDraggingPanel(false);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      if (!didDrag && onClickWithoutDrag) {
        onClickWithoutDrag();
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  if (!isOpen && presentation !== 'floating') return null;

  if (!isOpen && presentation === 'floating') {
    return (
      <aside
        ref={panelRef}
        data-canvas-overlay="true"
        aria-label="展开工作流智能副驾"
        onWheel={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        style={
          floatingPos
            ? {
                left: `${floatingPos.x}px`,
                top: `${floatingPos.y}px`
              }
            : {
                right: '16px',
                top: '16px'
              }
        }
        className={`absolute z-30 flex items-center rounded-xl bg-surface-popover/95 backdrop-blur-md border shadow-popover select-none transition-colors ${
          isDraggingPanel
            ? 'border-primary-border ring-2 ring-focus-ring'
            : 'border-border-strong hover:border-primary-border'
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          onPointerDown={e =>
            startFloatingDrag(e, () => {
              if (onToggle) onToggle();
              else onClose();
            })
          }
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (onToggle) onToggle();
              else onClose();
            }
          }}
          title="点击展开工作流智能副驾 (⌘J)，按住可拖拽移动"
          className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-text-strong cursor-grab active:cursor-grabbing whitespace-nowrap"
        >
          <GripHorizontal className="w-3.5 h-3.5 text-text-subtle shrink-0" />
          <Sparkles className="w-3.5 h-3.5 text-primary-text shrink-0" />
          <span>智能副驾</span>
          <span className="text-[10px] font-mono text-text-muted ml-0.5">⌘J</span>
        </div>

        {hasCustomPos && (
          <button
            type="button"
            onPointerDown={e => e.stopPropagation()}
            onClick={handleResetFloatingPos}
            className="pr-2.5 pl-1.5 py-1.5 border-l border-border-subtle text-text-muted hover:text-text-strong cursor-pointer transition-colors"
            title="归位到右上角"
          >
            <LocateFixed className="w-3 h-3" />
          </button>
        )}
      </aside>
    );
  }

  const presets: {
    title: string;
    subtitle: string;
    prompt: string;
    taskType: WorkflowAssistTaskType;
  }[] =
    scopeMode === 'canvas' && isBlankWorkflow
      ? [
          {
            title: '在空白画布搭建 Flux.1 Dev 文生图 + 2x 超分链路',
            subtitle: '自动装配 UNET/CLIP/VAE 加载、正向提示词、采样器、超分放大与保存节点',
            prompt: '在当前空白画布搭建 Flux.1 Dev 文生图并追加 2x 超分放大链路',
            taskType: 'modify_workflow'
          },
          {
            title: '在空白画布搭建 Qwen Image 2.1 文生图链路',
            subtitle: '生成完整千问生图节点链与工程连线并聚光定位全部节点',
            prompt: '在当前空白画布搭建 Qwen Image 2.1 文生图标准工作流',
            taskType: 'modify_workflow'
          },
          {
            title: '在空白画布搭建 Wan 2.1 图生视频 (I2V) 链路',
            subtitle: '装配视频输入、模型加载、时序采样与视频导出节点',
            prompt: '在当前空白画布搭建 Wan 2.1 图生视频工作流',
            taskType: 'modify_workflow'
          },
          {
            title: '在空白画布搭建局部遮罩重绘 (Inpaint) 链路',
            subtitle: '创建加载图像、遮罩重绘编码与采样输出链路',
            prompt: '在当前空白画布搭建局部重绘（Inpaint）工作流节点',
            taskType: 'modify_workflow'
          }
        ]
      : scopeMode === 'canvas'
        ? [
            {
              title: '分步导览当前工作流（画布聚光灯）',
              subtitle: '拆解为顺序执行章节，步进时自动框选并聚光高亮对应子图',
              prompt: '请分步导览讲解当前工作流，按阶段用画布聚光灯带我梳理核心链路',
              taskType: 'guided_tour'
            },
            {
              title: 'AI 应用式调参控制面与导出 JSON',
              subtitle: '直接修改提示词、步数、CFG 与权重，应用到画布或复制可运行 JSON',
              prompt: '提取当前工作流的核心可调参数面，让我直接改参并导出可运行 JSON',
              taskType: 'extract_controls'
            },
            {
              title: '画布局部改写：追加 2x 超分或 8步加速',
              subtitle: '自动在 VAEDecode 后接高清放大链路或插接蒸馏 LoRA，改动可一键撤销',
              prompt: '在当前工作流 VAEDecode 后追加 2x 高清放大链路（Upscale），并聚光定位新增节点',
              taskType: 'modify_workflow'
            },
            {
              title: '运行前参数冲突与断路体检',
              subtitle: '排查蒸馏 LoRA 与步数冲突、高 CFG、未连线节点与爆显存风险',
              prompt: '对当前工作流做运行前工程体检，标出风险节点和配置建议',
              taskType: 'preflight_audit'
            }
          ]
      : [
          {
            title: '按素材与任务智能召回工作流',
            subtitle: '自动匹配兼容工作流与空闲输入槽位，生成装配提案并在打开后聚光定位',
            prompt: '我有一张人像素材图，帮我匹配最合适的高画质工作流并装配好输入节点',
            taskType: 'match_workflow'
          },
          {
            title: '全库文档盲区巡检与素材槽位匹配',
            subtitle: '扫描缺少工程备忘的工作流与未绑定素材的输入节点，一键补齐',
            prompt: '请巡检知识库里所有工作流，找出缺少工程文档或未绑定输入素材的条目',
            taskType: 'audit_library'
          },
          {
            title: '语义对比两个工作流版本差异',
            subtitle: '生成节点规模、模型精度、LoRA 与采样参数对照表及选型结论',
            prompt: '语义对比知识库中两个相似工作流的节点、模型和采样参数差异',
            taskType: 'compare_workflows'
          },
          {
            title: '按显存条件检索或新建骨架流',
            subtitle: '筛选低显存 / FP8 工作流，或用自然语言生成可运行的 ComfyUI 骨架',
            prompt: '帮我创建一个适合 8G 显存的文生图加 2x 高清放大工作流并打开画布',
            taskType: 'product_command'
          }
        ];

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    onSendMessage(trimmed, 'product_command');
  };

  const isFloating = presentation === 'floating';

  return (
    <aside
      ref={panelRef}
      data-canvas-overlay="true"
      aria-label="工作流智能副驾"
      onWheel={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={
        isFloating
          ? floatingPos
            ? {
                left: `${floatingPos.x}px`,
                top: `${floatingPos.y}px`
              }
            : {
                right: '16px',
                top: '16px'
              }
          : undefined
      }
      className={
        isFloating
          ? `absolute z-30 w-[380px] sm:w-[410px] max-w-[calc(100%-24px)] h-[min(640px,calc(100%-32px))] min-h-[380px] rounded-xl bg-surface-popover/95 backdrop-blur-md border shadow-dialog flex flex-col select-text overflow-hidden ${
              isDraggingPanel ? 'border-primary-border ring-2 ring-focus-ring' : 'border-border-strong'
            }`
          : 'w-[390px] sm:w-[430px] h-full shrink-0 bg-surface-sidebar border-l border-border-base flex flex-col select-text z-30'
      }
    >
      {/* Header (Draggable handle in floating mode) */}
      <div
        onPointerDown={e => startFloatingDrag(e)}
        title={isFloating ? '按住标题栏可拖拽移动位置' : undefined}
        className={`px-4 border-b border-border-subtle flex items-center justify-between shrink-0 ${
          isFloating
            ? 'h-12 bg-surface-sidebar/90 cursor-grab active:cursor-grabbing select-none'
            : 'h-14'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isFloating && (
            <>
              <GripHorizontal className="w-3.5 h-3.5 text-text-subtle shrink-0" />
              <Sparkles className="w-3.5 h-3.5 text-primary-text shrink-0" />
            </>
          )}
          <h2 className="text-sm font-semibold text-text-strong truncate">工作流智能副驾</h2>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={e => e.stopPropagation()}
        >
          {isFloating && hasCustomPos && (
            <button
              type="button"
              onClick={handleResetFloatingPos}
              className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="归位到右上角"
            >
              <LocateFixed className="w-3.5 h-3.5" />
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="清空对话并重置聚焦"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {isFloating ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="收起为悬浮按钮 (⌘J)"
            >
              <Minus className="w-3.5 h-3.5" />
              <span>收起</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="隐藏副驾面板 (⌘J)"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Agent Profile Switcher, Execution Policy & Spatial Selection Strip */}
      <div className="px-4 py-2.5 border-b border-border-subtle bg-surface-sunken space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="agent-profile-select"
            className="text-[11px] font-medium text-text-muted whitespace-nowrap shrink-0"
          >
            后端引擎
          </label>
          <select
            id="agent-profile-select"
            value={activeProfileId}
            onChange={e => onSelectProfile(e.target.value)}
            disabled={isStreaming}
            className="flex-1 min-w-0 bg-surface-card border border-border-base rounded-md px-2 py-1 text-xs text-text-strong outline-none focus:border-primary-border cursor-pointer"
          >
            {profiles.map(p => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-text-muted truncate" title={scopeLabel}>
            {scopeLabel}
          </span>

          <div
            className="flex items-center bg-surface-card border border-border-base rounded-md p-0.5 shrink-0"
            title="选择收到操作提案后的执行策略"
          >
            <button
              type="button"
              onClick={() => onChangeExecutionMode('confirm')}
              className={`px-2 py-0.5 rounded-sm text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                executionMode === 'confirm'
                  ? 'bg-primary-soft text-primary-text'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              预览确认
            </button>
            <button
              type="button"
              onClick={() => onChangeExecutionMode('auto')}
              className={`px-2 py-0.5 rounded-sm text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                executionMode === 'auto'
                  ? 'bg-primary-soft text-primary-text'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              自动落库
            </button>
          </div>
        </div>

        {/* Spatial Selection Awareness Strip (Canvas Mode) */}
        {scopeMode === 'canvas' && selectedNodesSummary && (
          <div className="pt-1.5 border-t border-border-subtle flex items-center justify-between gap-2">
            <span className="text-[11px] text-primary-text font-medium truncate">
              {selectedNodesSummary}
            </span>
            <button
              type="button"
              disabled={isStreaming}
              onClick={() =>
                onSendMessage('追踪当前选中节点的上下游信号流向与参数作用', 'inspect_selection')
              }
              className="px-2 py-0.5 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base hover:border-primary-border text-[10px] font-medium text-text-strong whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              溯源上下游
            </button>
          </div>
        )}
      </div>

      {/* Conversation & Interactive Surfaces Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-text-strong">
                面向复杂工作流的阅读理解与工程体检
              </p>
              <p className="text-xs text-text-muted leading-relaxed">
                在画布聚光灯导览、核心参数控制面、参数冲突体检与版本差异矩阵间无缝协作；所有对知识库与画布的写入均需校验并支持撤销。
              </p>
            </div>

            <div className="border-t border-border-subtle pt-3 space-y-2">
              <div className="text-[11px] font-medium text-text-subtle">
                常用产品级 Agent 能力
              </div>
              <div className="divide-y divide-border-subtle border border-border-base rounded-md bg-surface-card overflow-hidden">
                {presets.map(preset => (
                  <button
                    key={preset.title}
                    type="button"
                    onClick={() => onSendMessage(preset.prompt, preset.taskType)}
                    className="w-full text-left px-3 py-2.5 hover:bg-state-hover transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-strong group-hover:text-primary-text transition-colors">
                        {preset.title}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-text-subtle group-hover:text-primary-text shrink-0" />
                    </div>
                    <p className="text-[11px] text-text-muted mt-0.5 leading-snug">
                      {preset.subtitle}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map(msg => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] px-3 py-2 rounded-md bg-primary-soft border border-primary-border text-xs text-text-strong leading-relaxed">
                    {msg.text}
                  </div>
                </div>
              );
            }

            const traces = msg.toolTraces || [];
            const planSteps = msg.planSteps || [];
            const artifacts = msg.artifacts || [];
            const isTraceOpen = expandedTraces[msg.id] ?? false;
            const actionableIndices =
              msg.proposal?.actions
                .map((_, idx) => idx)
                .filter(idx => {
                  const st = msg.proposal!.statuses[idx];
                  return st === 'pending' || st === 'undone';
                }) || [];

            return (
              <div
                key={msg.id}
                className="space-y-3 border-t border-border-subtle pt-3 first:border-t-0 first:pt-0"
              >
                {/* Metadata Header */}
                <div className="flex items-center justify-between gap-2 text-[11px] text-text-subtle">
                  <span className="font-medium text-text-muted truncate">
                    {msg.profileName || '工作流智能副驾'}
                  </span>
                  {msg.stage && msg.stage !== 'completed' && (
                    <span className="flex items-center gap-1 font-mono text-[10px] text-primary-text shrink-0">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>{msg.stageMessage || msg.stage}</span>
                    </span>
                  )}
                </div>

                {/* Live Multi-Step Plan */}
                {planSteps.length > 0 && (
                  <div className="bg-surface-card border border-border-subtle rounded-md px-3 py-2 space-y-1.5">
                    <div className="text-[10px] font-semibold text-text-muted">
                      执行轨迹 ({planSteps.filter(s => s.status === 'completed').length}/
                      {planSteps.length})
                    </div>
                    <div className="space-y-1">
                      {planSteps.map((step, sIdx) => (
                        <PlanStepRow key={step.id} step={step} index={sIdx} />
                      ))}
                    </div>
                  </div>
                )}

                {/* Collapsible Tool Trace */}
                {traces.length > 0 && (
                  <div className="bg-surface-sunken border border-border-subtle rounded-md px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTraces(prev => ({ ...prev, [msg.id]: !isTraceOpen }))
                      }
                      className="w-full flex items-center justify-between text-[11px] text-text-muted hover:text-text-strong cursor-pointer"
                    >
                      <span className="font-mono tabular-nums">
                        Python 工具调用 ({traces.length} 次)
                      </span>
                      {isTraceOpen ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                    </button>
                    {isTraceOpen && (
                      <div className="mt-1.5 pt-1.5 border-t border-border-subtle space-y-1">
                        {traces.map((t, idx) => (
                          <div
                            key={idx}
                            className="text-[11px] font-mono text-text-muted leading-snug"
                          >
                            <span className="text-primary-text">{t.toolName}</span>
                            <span className="text-text-subtle"> · </span>
                            <span>{t.detail}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Streamed Text */}
                {msg.text && renderReadableText(msg.text)}

                {/* Product-Native Interactive Artifacts */}
                {artifacts.map((art, aIdx) => {
                  switch (art.kind) {
                    case 'guided_tour':
                      return (
                        <GuidedTourCard
                          key={`${msg.id}_art_${aIdx}`}
                          artifact={art}
                          onFocusNodes={onFocusNodes}
                          onClearSpotlight={onClearSpotlight}
                        />
                      );
                    case 'control_surface':
                      return (
                        <ControlSurfaceCard
                          key={`${msg.id}_art_${aIdx}`}
                          artifact={art}
                          onFocusNodes={onFocusNodes}
                          onApplyControlEdits={onApplyControlEdits}
                          onUndoControlEdits={onUndoControlEdits}
                          canUndoControlEdits={canUndoControlEdits}
                          onExportControlJson={onExportControlJson}
                        />
                      );
                    case 'preflight_audit':
                      return (
                        <PreflightAuditCard
                          key={`${msg.id}_art_${aIdx}`}
                          artifact={art}
                          onFocusNodes={onFocusNodes}
                        />
                      );
                    case 'workflow_diff':
                      return (
                        <WorkflowDiffCard
                          key={`${msg.id}_art_${aIdx}`}
                          artifact={art}
                          onOpenWorkflow={onOpenWorkflow}
                        />
                      );
                    case 'library_health':
                      return (
                        <LibraryHealthCard
                          key={`${msg.id}_art_${aIdx}`}
                          artifact={art}
                          onOpenWorkflow={onOpenWorkflow}
                        />
                      );
                    case 'task_match':
                      return (
                        <TaskMatchCard
                          key={`${msg.id}_art_${aIdx}`}
                          artifact={art}
                          onOpenWorkflow={onOpenWorkflow}
                        />
                      );
                  }
                })}

                {/* Error State */}
                {msg.error && (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-md bg-status-danger-soft border border-status-danger-border text-xs text-status-danger-text">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{msg.error}</span>
                  </div>
                )}

                {/* Reversible State Mutation Proposals */}
                {msg.proposal && msg.proposal.actions.length > 0 && (
                  <div className="bg-surface-card border border-border-base rounded-md overflow-hidden">
                    <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-2 bg-surface-sunken">
                      <span className="text-[11px] font-semibold text-text-strong truncate">
                        {msg.proposal.summary || '可落库操作提案'}
                      </span>
                      {actionableIndices.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onApplyAllActions(msg.id)}
                          className="px-2 py-1 rounded-sm bg-primary-base hover:bg-primary-hover text-text-on-primary text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                        >
                          全部执行 ({actionableIndices.length})
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-border-subtle">
                      {msg.proposal.actions.map((action, idx) => {
                        const meta = getActionMeta(action);
                        const status: ActionExecStatus =
                          msg.proposal!.statuses[idx] || 'pending';
                        const resultMsg = msg.proposal!.results[idx];
                        const createdWfId = msg.proposal!.createdWorkflowIds[idx];
                        const hasUndo = Boolean(msg.proposal!.undoSnapshots[idx]);
                        const previewKey = `${msg.id}_${idx}`;
                        const isPreviewExpanded = expandedPreviews[previewKey] ?? false;

                        return (
                          <div key={idx} className="px-3 py-2.5 space-y-1.5">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                <div className="mt-0.5">{meta.icon}</div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-text-strong leading-snug">
                                    {meta.title}
                                  </div>
                                  <div className="text-[11px] text-text-muted mt-0.5 leading-snug break-words">
                                    {meta.detail}
                                  </div>
                                </div>
                              </div>

                              <div className="shrink-0 flex items-center gap-1.5">
                                {(status === 'pending' || status === 'undone') && (
                                  <button
                                    type="button"
                                    onClick={() => onApplyAction(msg.id, idx)}
                                    className="px-2.5 py-1 rounded-sm bg-primary-base hover:bg-primary-hover text-text-on-primary text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
                                  >
                                    {status === 'undone' ? '重新执行' : meta.buttonLabel}
                                  </button>
                                )}
                                {status === 'applying' && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>执行中</span>
                                  </span>
                                )}
                                {status === 'applied' && (
                                  <>
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-success-text">
                                      <Check className="w-3.5 h-3.5" />
                                      <span>已执行</span>
                                    </span>
                                    {hasUndo && (
                                      <button
                                        type="button"
                                        onClick={() => onUndoAction(msg.id, idx)}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base text-[10px] text-text-muted hover:text-text-strong cursor-pointer transition-colors"
                                        title="撤销此次变更"
                                      >
                                        <Undo2 className="w-2.5 h-2.5" />
                                        <span>撤销</span>
                                      </button>
                                    )}
                                  </>
                                )}
                                {status === 'error' && (
                                  <button
                                    type="button"
                                    onClick={() => onApplyAction(msg.id, idx)}
                                    className="px-2 py-1 rounded-sm bg-status-danger-soft text-status-danger-text border border-status-danger-border text-[11px] font-medium cursor-pointer"
                                  >
                                    重试
                                  </button>
                                )}
                              </div>
                            </div>

                            {meta.previewText && (
                              <div className="pl-5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPreviews(prev => ({
                                      ...prev,
                                      [previewKey]: !isPreviewExpanded
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[10px] text-text-subtle hover:text-text-strong cursor-pointer"
                                >
                                  {isPreviewExpanded ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                  <span>{isPreviewExpanded ? '收起内容预览' : '预览写入内容'}</span>
                                </button>
                                {isPreviewExpanded && (
                                  <pre className="mt-1 p-2 rounded-sm bg-surface-sunken border border-border-subtle text-[10px] font-mono text-text-muted whitespace-pre-wrap break-words max-h-36 overflow-y-auto leading-relaxed">
                                    {meta.previewText}
                                  </pre>
                                )}
                              </div>
                            )}

                            {resultMsg && (
                              <div className="flex items-center justify-between gap-2 pl-5 text-[11px]">
                                <span
                                  className={
                                    status === 'error'
                                      ? 'text-status-danger-text'
                                      : status === 'undone'
                                        ? 'text-text-muted'
                                        : 'text-status-success-text'
                                  }
                                >
                                  {resultMsg}
                                </span>
                                {status === 'applied' && createdWfId && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenWorkflow(createdWfId)}
                                    className="inline-flex items-center gap-1 text-primary-text hover:underline font-medium shrink-0 cursor-pointer"
                                  >
                                    <span>进入画布</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                  </button>
                                )}
                                {status === 'applied' &&
                                  action.type === 'FOCUS_NODES' &&
                                  onFocusNodes && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onFocusNodes(action.nodeIds, {
                                          fitGroup: action.fitGroup ?? action.nodeIds.length > 1,
                                          spotlight: action.spotlight
                                        })
                                      }
                                      className="inline-flex items-center gap-1 text-primary-text hover:underline font-medium shrink-0 cursor-pointer"
                                    >
                                      <span>再次定位</span>
                                    </button>
                                  )}
                                {status === 'applied' &&
                                  action.type === 'MODIFY_WORKFLOW_GRAPH' &&
                                  action.highlightedNodeIds.length > 0 &&
                                  onFocusNodes && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onFocusNodes(action.highlightedNodeIds, {
                                          fitGroup: action.highlightedNodeIds.length > 1,
                                          spotlight: true
                                        })
                                      }
                                      className="inline-flex items-center gap-1 text-primary-text hover:underline font-medium shrink-0 cursor-pointer"
                                    >
                                      <span>聚光改动节点</span>
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Bottom Input Composer */}
      <div className="p-3 border-t border-border-subtle bg-surface-sidebar shrink-0">
        <div className="bg-surface-sunken border border-border-base focus-within:border-primary-border rounded-md p-2 space-y-2 transition-colors">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              scopeMode === 'canvas' && isBlankWorkflow
                ? '描述你想在当前空白画布搭建的节点链路，例如“搭建 Flux 文生图加 2x 超分”...'
                : scopeMode === 'canvas'
                  ? '可输入“追加 2x 高清放大链路”“改用分块 VAE 解码”“开启调参面板”“分步导览”“运行体检”...'
                  : '可输入“我有一张人像图，帮我匹配工作流”“巡检缺文档的工作流”“对比两个 Qwen 流”...'
            }
            className="w-full bg-transparent text-xs text-text-strong placeholder:text-text-subtle outline-none resize-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-text-subtle">
              Enter 发送 · Shift+Enter 换行
            </span>

            {isStreaming ? (
              <button
                type="button"
                onClick={onAbort}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-status-danger-soft hover:bg-status-danger-base text-status-danger-text hover:text-status-danger-on border border-status-danger-border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!input.trim()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  input.trim()
                    ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
                    : 'bg-surface-card text-text-subtle border border-border-subtle cursor-not-allowed'
                }`}
              >
                <Send className="w-3 h-3" />
                <span>发送</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
