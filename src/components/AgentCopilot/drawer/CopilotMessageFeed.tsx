/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Check,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  Loader2,
  Undo2
} from 'lucide-react';
import {
  AgentMessage,
  ActionExecStatus,
  FocusNodesOptions,
  SendMessageOptions
} from '../../../hooks/useProductAgent';
import { WorkflowAssistTaskType } from '../../../lib/backend';
import {
  ControlParamEdit,
  ControlSurfaceCard,
  getActionMeta,
  GuidedTourCard,
  LibraryHealthCard,
  PlanStepRow,
  PreflightAuditCard,
  renderReadableText,
  TaskMatchCard,
  WorkflowDiffCard
} from '../ArtifactCards';
import { CopilotPresetItem } from './copilotImageUtils';
import type { AgentModelCandidate } from '../../../lib/backend';

const RETRY_TASK_LABELS: Record<string, string> = {
  t2i: '文生图',
  i2i: '图生图',
  inpaint: '局部重绘',
  video: '图生视频',
  tts: '语音克隆'
};

function buildModelCandidatePrompt(
  candidate: AgentModelCandidate,
  requestedTask?: string
): string {
  const task = requestedTask || candidate.tasks[0];
  const label = RETRY_TASK_LABELS[task] || '新';
  return `创建一个 ${candidate.name} ${label}工作流`;
}

function buildTaskCandidatePrompt(label: string, modelName?: string): string {
  return modelName
    ? `创建一个 ${modelName} ${label}工作流`
    : `创建一个 ${label}工作流`;
}

interface CopilotMessageFeedProps {
  messages: AgentMessage[];
  presets: CopilotPresetItem[];
  expandedTraces: Record<string, boolean>;
  setExpandedTraces: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  expandedPreviews: Record<string, boolean>;
  setExpandedPreviews: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  onSendMessage: (
    intent: string,
    taskType?: WorkflowAssistTaskType,
    options?: SendMessageOptions
  ) => void;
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
  scrollEndRef: React.RefObject<HTMLDivElement | null>;
}

export const CopilotMessageFeed: React.FC<CopilotMessageFeedProps> = ({
  messages,
  presets,
  expandedTraces,
  setExpandedTraces,
  expandedPreviews,
  setExpandedPreviews,
  onSendMessage,
  onApplyAction,
  onApplyAllActions,
  onUndoAction,
  onOpenWorkflow,
  onFocusNodes,
  onClearSpotlight,
  onApplyControlEdits,
  onUndoControlEdits,
  canUndoControlEdits,
  onExportControlJson,
  scrollEndRef
}) => {
  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
      {messages.length === 0 ? (
        <div className="space-y-4">
          <div className="pb-3.5 border-b border-border-subtle space-y-1">
            <p className="text-xs font-semibold text-text-strong">
              面向复杂工作流的阅读理解与工程体检
            </p>
            <p className="text-[11px] text-text-muted leading-relaxed">
              支持画布聚光灯导览、参数控制面、视觉崩图/报错截图排查与版本差异对比；所有对画布与资产库的写入均支持预览确认与一键撤回。
            </p>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-medium text-text-subtle">常用产品级 Agent 能力</div>
            <div className="space-y-1.5">
              {presets.map(preset => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => onSendMessage(preset.prompt, preset.taskType)}
                  className="w-full text-left px-3 py-2.5 rounded-md bg-surface-canvas hover:bg-surface-sunken border border-border-subtle hover:border-border-base transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-strong group-hover:text-primary-text transition-colors">
                      {preset.title}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-text-subtle group-hover:text-primary-text shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                  <p className="text-[11px] text-text-muted mt-0.5 leading-snug">{preset.subtitle}</p>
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
                <div className="max-w-[88%] px-3 py-2 rounded-md bg-primary-soft border border-primary-border text-xs text-text-strong leading-relaxed space-y-2">
                  {msg.imageAttachments && msg.imageAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.imageAttachments.map((img, idx) =>
                        img.dataUrl ? (
                          <div
                            key={img.id || idx}
                            className="relative rounded-sm overflow-hidden border border-primary-border/60 bg-surface-card"
                            title={img.name}
                          >
                            <img src={img.dataUrl} alt={img.name} className="w-16 h-16 object-cover block" />
                          </div>
                        ) : (
                          <div
                            key={img.id || idx}
                            className="px-2 py-1 rounded-sm bg-surface-card/80 border border-border-subtle text-[10px] font-mono text-text-muted truncate max-w-[160px]"
                            title={img.name}
                          >
                            [附图] {img.name}
                          </div>
                        )
                      )}
                    </div>
                  )}
                  <div>{msg.text}</div>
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

              {planSteps.length > 0 && (
                <div className="bg-surface-card border border-border-subtle rounded-md px-3 py-2 space-y-1.5">
                  <div className="text-[10px] font-semibold text-text-muted">
                    执行轨迹 ({planSteps.filter(s => s.status === 'completed').length}/{planSteps.length})
                  </div>
                  <div className="space-y-1">
                    {planSteps.map((step, sIdx) => (
                      <PlanStepRow key={step.id} step={step} index={sIdx} />
                    ))}
                  </div>
                </div>
              )}

              {traces.length > 0 && (
                <div className="bg-surface-sunken border border-border-subtle rounded-md px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => setExpandedTraces(prev => ({ ...prev, [msg.id]: !isTraceOpen }))}
                    className="w-full flex items-center justify-between text-[11px] text-text-muted hover:text-text-strong cursor-pointer"
                  >
                    <span className="font-mono tabular-nums">服务端工具调用 ({traces.length} 次)</span>
                    {isTraceOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  </button>
                  {isTraceOpen && (
                    <div className="mt-1.5 pt-1.5 border-t border-border-subtle space-y-1">
                      {traces.map((t, idx) => (
                        <div key={idx} className="text-[11px] font-mono text-text-muted leading-snug">
                          <span className="text-primary-text">{t.toolName}</span>
                          <span className="text-text-subtle"> · </span>
                          <span>{t.detail}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {msg.text && renderReadableText(msg.text)}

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

              {msg.error && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-md bg-status-danger-soft border border-status-danger-border text-xs text-status-danger-text">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{msg.error}</span>
                </div>
              )}

              {msg.errorCandidates && msg.errorCandidates.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.errorCandidates.map(candidate => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() =>
                        onSendMessage(
                          buildModelCandidatePrompt(candidate, msg.errorTask),
                          'product_command',
                          {
                            workflowOverride: {
                              modelId: candidate.id,
                              task: msg.errorTask
                            }
                          }
                        )
                      }
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-primary-border text-[11px] font-medium text-text-strong transition-colors cursor-pointer"
                      title={`使用 ${candidate.name} 重试`}
                    >
                      {candidate.name}
                      <ArrowUpRight className="w-3 h-3 text-text-subtle" />
                    </button>
                  ))}
                </div>
              )}

              {msg.errorTaskCandidates && msg.errorTaskCandidates.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.errorTaskCandidates.map(candidate => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() =>
                        onSendMessage(
                          buildTaskCandidatePrompt(candidate.label, msg.errorModelName),
                          'product_command',
                          {
                            workflowOverride: {
                              modelId: msg.errorModelId,
                              task: candidate.id
                            }
                          }
                        )
                      }
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-primary-border text-[11px] font-medium text-text-strong transition-colors cursor-pointer"
                      title={`选择任务：${candidate.label}`}
                    >
                      {candidate.label}
                      <ArrowUpRight className="w-3 h-3 text-text-subtle" />
                    </button>
                  ))}
                </div>
              )}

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
                      const status: ActionExecStatus = msg.proposal!.statuses[idx] || 'pending';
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
                              {status === 'applied' && action.type === 'FOCUS_NODES' && onFocusNodes && (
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
  );
};
