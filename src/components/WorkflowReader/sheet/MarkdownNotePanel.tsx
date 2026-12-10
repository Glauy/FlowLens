/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Eye, Check, FilePlus2, BotMessageSquare } from 'lucide-react';
import type { WorkflowAssistTaskType } from '../../../lib/backend';

const NOTE_TEMPLATE = `### 适用场景与特点
- 核心用途：
- 推荐画幅与采样步数：

### 关键参数与模型配比
- Checkpoint：
- LoRA 与权重：

### 避坑与调优记录
- `;

function renderInlineMd(text: string): React.ReactNode[] {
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
          className="px-1 py-0.5 bg-surface-card border border-border-subtle rounded-xs font-mono text-[11px] text-primary-text"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderSafeMarkdown(md: string): React.ReactNode {
  const lines = md.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-text-base select-text">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1.5" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h3 key={i} className="text-xs font-semibold text-text-strong pt-2">
              {renderInlineMd(trimmed.slice(4))}
            </h3>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h2 key={i} className="text-[13px] font-semibold text-text-strong pt-2.5">
              {renderInlineMd(trimmed.slice(3))}
            </h2>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h1 key={i} className="text-sm font-semibold text-text-strong pt-3">
              {renderInlineMd(trimmed.slice(2))}
            </h1>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-text-subtle select-none">•</span>
              <span className="flex-1">{renderInlineMd(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMd(trimmed)}</p>;
      })}
    </div>
  );
}

interface MarkdownNotePanelProps {
  workflowName: string;
  noteContent: string;
  noteSavedBadge: boolean;
  isNotePreview: boolean;
  onTogglePreview: () => void;
  onNoteChange: (val: string) => void;
  onAskAgent?: (
    intent: string,
    taskType?: WorkflowAssistTaskType,
    overrideNodeIds?: string[]
  ) => void;
}

export const MarkdownNotePanel: React.FC<MarkdownNotePanelProps> = ({
  workflowName,
  noteContent,
  noteSavedBadge,
  isNotePreview,
  onTogglePreview,
  onNoteChange,
  onAskAgent
}) => {
  return (
    <div className="p-4 flex flex-col h-full gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-text-strong">Markdown 笔记</span>
          {noteSavedBadge && (
            <span className="text-[11px] text-status-success-text inline-flex items-center gap-0.5">
              <Check className="w-3 h-3" /> 已保存
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {!noteContent.trim() && !isNotePreview && (
            <button
              type="button"
              onClick={() => onNoteChange(NOTE_TEMPLATE)}
              className="h-7 px-2 text-[11px] rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-text-muted hover:text-text-strong transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <FilePlus2 className="w-3 h-3" />
              <span>插入模板</span>
            </button>
          )}
          <button
            type="button"
            onClick={onTogglePreview}
            className="h-7 px-2.5 text-xs rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-text-base transition-colors cursor-pointer inline-flex items-center gap-1"
          >
            <Eye className="w-3 h-3" />
            <span>{isNotePreview ? '继续编辑' : '预览'}</span>
          </button>
        </div>
      </div>

      {onAskAgent && (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() =>
              onAskAgent(
                `请读取当前工作流拓扑结构与既有备忘，为《${workflowName}》撰写一份结构化中文使用说明文档（涵盖核心用途、关键采样与模型参数、适用画幅及避坑要点），并生成可一键归档的备忘录提案`,
                'product_command'
              )
            }
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-primary-border text-[11px] font-medium text-text-base hover:text-primary-text transition-colors cursor-pointer whitespace-nowrap"
          >
            <BotMessageSquare className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span>AI 生成使用文档</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onAskAgent(
                `请提取《${workflowName}》所需的全部模型权重文件名、ComfyUI 标准落盘目录与第三方 Custom Node 插件安装清单，并生成可直接归档到备忘录的 Markdown 装机清单提案`,
                'product_command'
              )
            }
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-[11px] font-medium text-text-muted hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>AI 提取装机清单</span>
          </button>
        </div>
      )}

      {isNotePreview ? (
        <div className="flex-1 p-3.5 bg-surface-sunken/60 rounded-lg border border-border-base min-h-[360px]">
          {noteContent.trim() ? (
            renderSafeMarkdown(noteContent)
          ) : (
            <div className="text-xs text-text-subtle">暂无心得记录，可切换至编辑模式填写。</div>
          )}
        </div>
      ) : (
        <textarea
          value={noteContent}
          onChange={e => onNoteChange(e.target.value)}
          placeholder="记录采样参数、LoRA 权重配比、最佳画幅比例与避坑心得（支持 Markdown）..."
          className="flex-1 w-full bg-surface-sunken/60 border border-border-base focus:border-primary-border rounded-lg p-3.5 text-xs text-text-base outline-none leading-relaxed font-mono resize-none min-h-[360px] select-text"
        />
      )}
    </div>
  );
};
