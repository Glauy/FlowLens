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
  FolderKanban,
  FileText,
  Tag as TagIcon,
  Link2,
  PlusSquare,
  Crosshair,
  AlertCircle,
  Loader2
} from 'lucide-react';
import {
  AgentMessage,
  ActionExecStatus
} from '../../hooks/useProductAgent';
import {
  BackendAgentProfile,
  WorkflowAssistTaskType,
  WorkflowProposalAction
} from '../../lib/backend';

interface AgentCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  scopeLabel: string;
  scopeMode: 'library' | 'canvas';
  profiles: BackendAgentProfile[];
  activeProfileId: string;
  onSelectProfile: (profileId: string) => void;
  messages: AgentMessage[];
  isStreaming: boolean;
  onSendMessage: (intent: string, taskType?: WorkflowAssistTaskType) => void;
  onAbort: () => void;
  onClear: () => void;
  onApplyAction: (messageId: string, actionIndex: number) => void;
  onApplyAllActions: (messageId: string) => void;
  onOpenWorkflow: (workflowId: string) => void;
  onFocusNodes?: (nodeIds: string[]) => void;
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
  icon: React.ReactNode;
} {
  switch (action.type) {
    case 'CREATE_WORKFLOW':
      return {
        title: `新建工作流：${action.name}`,
        detail: `${action.modelInfo} · ${action.rawWorkflow.nodes.length} 节点 · 含初始备忘与 ${action.tags.length} 个标签`,
        buttonLabel: '创建并入库',
        icon: <PlusSquare className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'DRAFT_NOTE':
      return {
        title: `保存分析结果到「资料与备忘」`,
        detail: `目标：《${action.workflowName || '当前工作流'}》 · ${action.markdown.length} 字结构化解析`,
        buttonLabel: '写入备忘',
        icon: <FileText className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'SUGGEST_TAGS':
      return {
        title: `写入推荐标签 (${action.tags.length})`,
        detail: action.tags.map(t => t.name).join(' / '),
        buttonLabel: '保存标签',
        icon: <TagIcon className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'LINK_ASSET':
      return {
        title: `关联素材：${action.assetName}`,
        detail: action.nodeId
          ? `绑定至《${action.workflowName}》节点 #${action.nodeId} (${action.nodeTitle || '输入节点'})`
          : `关联到《${action.workflowName}》(${action.assetType})`,
        buttonLabel: '确认绑定',
        icon: <Link2 className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'ASSIGN_GROUPS':
      return {
        title: `应用语义分组 (${action.assignments.length} 组)`,
        detail: action.assignments.map(g => g.title).join(' / '),
        buttonLabel: '应用排版',
        icon: <FolderKanban className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'FOCUS_NODES':
      return {
        title: `画布定位关键节点 (${action.nodeIds.length})`,
        detail: `${action.reason ? `${action.reason} · ` : ''}节点 #${action.nodeIds.join(', #')}`,
        buttonLabel: '居中高亮',
        icon: <Crosshair className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
    case 'OPEN_WORKFLOW':
      return {
        title: `打开工作流：${action.workflowName}`,
        detail: action.reason || '进入画布视图',
        buttonLabel: '打开画布',
        icon: <ArrowUpRight className="w-3.5 h-3.5 text-primary-text shrink-0" />
      };
  }
}

export const AgentCopilotDrawer: React.FC<AgentCopilotDrawerProps> = ({
  isOpen,
  onClose,
  scopeLabel,
  scopeMode,
  profiles,
  activeProfileId,
  onSelectProfile,
  messages,
  isStreaming,
  onSendMessage,
  onAbort,
  onClear,
  onApplyAction,
  onApplyAllActions,
  onOpenWorkflow,
  onFocusNodes
}) => {
  const [input, setInput] = useState('');
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const presets: { title: string; subtitle: string; prompt: string; taskType?: WorkflowAssistTaskType }[] =
    scopeMode === 'canvas'
      ? [
          {
            title: '分析当前工作流并保存笔记',
            subtitle: '解析模型依赖、采样参数与断路风险，生成备忘与标签',
            prompt: '请深度分析当前工作流的结构、模型依赖与采样策略，并把结果保存到备忘和推荐标签',
            taskType: 'explain_workflow'
          },
          {
            title: '按执行阶段语义分组整理',
            subtitle: '自动拆分加载/输入/条件/采样/输出并防重叠重排',
            prompt: '帮我按语义阶段把当前工作流自动分组并防重叠排布',
            taskType: 'semantic_group'
          },
          {
            title: '智能关联素材到输入节点',
            subtitle: '从素材库匹配参考图或视频并挂载到当前工作流端口',
            prompt: '在素材库里挑选合适的素材关联到当前工作流的输入节点',
            taskType: 'link_asset'
          },
          {
            title: '按描述创建衍生新工作流',
            subtitle: '直接构建带合规连线的 Flux.1 / Wan 2.1 工作流并入库',
            prompt: '帮我创建一个 Flux.1 Dev 文生图工作流，包含 LoRA 和超分放大节点',
            taskType: 'create_workflow'
          }
        ]
      : [
          {
            title: '创建一个新工作流',
            subtitle: '按描述构建 Flux.1 / Wan 2.1 / Qwen / TTS 标准拓扑图并入库',
            prompt: '帮我创建一个 Wan 2.1 图生视频工作流，带首帧参考输入和视频输出节点',
            taskType: 'create_workflow'
          },
          {
            title: '分析工作流并沉淀笔记',
            subtitle: '解读指定工作流的结构与参数，写入备忘和分类标签',
            prompt: '分析 Qwen Image 2.0 去水印工作流的结构与关键节点，并把分析结果保存到备忘和标签',
            taskType: 'explain_workflow'
          },
          {
            title: '将素材与工作流智能关联',
            subtitle: '按名称或类型匹配素材库资源并绑定到工作流输入节点',
            prompt: '把真人参考图关联到合适的工作流并绑定到输入节点',
            taskType: 'link_asset'
          },
          {
            title: '跨库检索工作流与资产',
            subtitle: '按模型架构、视频能力或 LoRA 条件快速查找并打开',
            prompt: '帮我列出知识库里有哪些视频生成工作流',
            taskType: 'product_command'
          }
        ];

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    onSendMessage(trimmed, 'product_command');
  };

  return (
    <aside
      aria-label="产品智能助手"
      className="w-[380px] sm:w-[420px] h-full shrink-0 bg-surface-sidebar border-l border-border-base flex flex-col select-text z-30"
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-border-subtle flex items-center justify-between shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-strong truncate">工作流智能助手</h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="清空对话"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            title="收起助手面板 (⌘J)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Agent Profile Switcher & Scope Context Strip */}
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

        <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
          <span className="truncate">{scopeLabel}</span>
          <span className="font-mono text-[10px] text-text-subtle shrink-0">
            Web ⇄ Python 模拟网关
          </span>
        </div>
      </div>

      {/* Conversation Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-text-strong">
                通过自然语言直接驱动产品操作
              </p>
              <p className="text-xs text-text-muted leading-relaxed">
                所有指令经标准网关由后端模拟 Agent 解析，返回可预览、可确认写入的工作流创建、分析归档、分组排布与素材绑定提案。
              </p>
            </div>

            <div className="border-t border-border-subtle pt-3 space-y-2">
              <div className="text-[11px] font-medium text-text-subtle">
                快速体验典型指令
              </div>
              <div className="space-y-2">
                {presets.map(preset => (
                  <button
                    key={preset.title}
                    type="button"
                    onClick={() => onSendMessage(preset.prompt, preset.taskType)}
                    className="w-full text-left px-3 py-2.5 rounded-md bg-surface-card hover:bg-state-hover border border-border-base hover:border-primary-border transition-colors cursor-pointer group"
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
                  <div className="max-w-[85%] px-3 py-2 rounded-lg bg-primary-soft border border-primary-border text-xs text-text-strong leading-relaxed">
                    {msg.text}
                  </div>
                </div>
              );
            }

            const traces = msg.toolTraces || [];
            const isTraceOpen = expandedTraces[msg.id] ?? false;
            const pendingCount =
              msg.proposal?.statuses.filter(s => s === 'pending').length || 0;

            return (
              <div key={msg.id} className="space-y-2.5 border-t border-border-subtle pt-3 first:border-t-0 first:pt-0">
                {/* Quiet Metadata Header */}
                <div className="flex items-center justify-between gap-2 text-[11px] text-text-subtle">
                  <span className="font-medium text-text-muted truncate">
                    {msg.profileName || '智能助手'}
                  </span>
                  {msg.stage && msg.stage !== 'completed' && (
                    <span className="flex items-center gap-1 font-mono text-[10px] text-primary-text shrink-0">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>{msg.stageMessage || msg.stage}</span>
                    </span>
                  )}
                </div>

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
                        工具轨迹 ({traces.length} 步)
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

                {/* Streamed Explanation */}
                {msg.text && renderReadableText(msg.text)}

                {/* Error State */}
                {msg.error && (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-md bg-status-danger-soft border border-status-danger-border text-xs text-status-danger-text">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{msg.error}</span>
                  </div>
                )}

                {/* Structured Proposal Actions */}
                {msg.proposal && msg.proposal.actions.length > 0 && (
                  <div className="bg-surface-card border border-border-base rounded-lg overflow-hidden">
                    <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-2 bg-surface-sunken">
                      <span className="text-[11px] font-semibold text-text-strong truncate">
                        {msg.proposal.summary || '可执行操作提案'}
                      </span>
                      {pendingCount > 1 && (
                        <button
                          type="button"
                          onClick={() => onApplyAllActions(msg.id)}
                          className="px-2 py-1 rounded-sm bg-primary-base hover:bg-primary-hover text-text-on-primary text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                        >
                          全部执行 ({pendingCount})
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

                              <div className="shrink-0">
                                {status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => onApplyAction(msg.id, idx)}
                                    className="px-2.5 py-1 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
                                  >
                                    {meta.buttonLabel}
                                  </button>
                                )}
                                {status === 'applying' && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>执行中</span>
                                  </span>
                                )}
                                {status === 'applied' && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-success-text">
                                    <Check className="w-3.5 h-3.5" />
                                    <span>已执行</span>
                                  </span>
                                )}
                                {status === 'error' && (
                                  <button
                                    type="button"
                                    onClick={() => onApplyAction(msg.id, idx)}
                                    className="px-2 py-1 rounded-md bg-status-danger-soft text-status-danger-text border border-status-danger-border text-[11px] font-medium cursor-pointer"
                                  >
                                    重试
                                  </button>
                                )}
                              </div>
                            </div>

                            {resultMsg && (
                              <div className="flex items-center justify-between gap-2 pl-5 text-[11px]">
                                <span
                                  className={
                                    status === 'error'
                                      ? 'text-status-danger-text'
                                      : 'text-status-success-text'
                                  }
                                >
                                  {resultMsg}
                                </span>
                                {createdWfId && (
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
                                      onClick={() => onFocusNodes(action.nodeIds)}
                                      className="inline-flex items-center gap-1 text-primary-text hover:underline font-medium shrink-0 cursor-pointer"
                                    >
                                      <span>再次定位</span>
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
        <div className="bg-surface-sunken border border-border-base focus-within:border-primary-border rounded-lg p-2 space-y-2 transition-colors">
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
            placeholder="描述你想做的操作，如“分析当前工作流并保存笔记”或“创建 Flux.1 文生图工作流”..."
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-status-danger-soft hover:bg-status-danger-base text-status-danger-text hover:text-status-danger-on border border-status-danger-border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!input.trim()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  input.trim()
                    ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
                    : 'bg-surface-card text-text-subtle border border-border-subtle cursor-not-allowed'
                }`}
              >
                <Send className="w-3 h-3" />
                <span>发送指令</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
