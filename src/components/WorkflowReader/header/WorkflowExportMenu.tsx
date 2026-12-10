/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Archive, ChevronDown, Download, FileCode2, Loader2 } from 'lucide-react';

interface WorkflowExportMenuProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onExportWorkflow: () => void;
  onExportApiPrompt?: () => void;
  onExportBundle?: () => void;
  isExportingBundle?: boolean;
}

export const WorkflowExportMenu: React.FC<WorkflowExportMenuProps> = ({
  isOpen,
  onToggle,
  onClose,
  onExportWorkflow,
  onExportApiPrompt,
  onExportBundle,
  isExportingBundle = false
}) => {
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className={`h-8 flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer border whitespace-nowrap ${
          isOpen
            ? 'bg-primary-soft text-primary-text border-primary-border'
            : 'bg-surface-card hover:bg-state-hover text-text-base border-border-base hover:border-border-strong'
        }`}
        title="导出工作流 JSON、ComfyUI API Prompt 或完整归档包"
      >
        {isExportingBundle ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-text shrink-0" />
        ) : (
          <Download className="w-3.5 h-3.5 text-text-muted shrink-0" />
        )}
        <span>{isExportingBundle ? '打包中...' : '导出'}</span>
        <ChevronDown className="w-3.5 h-3.5 text-text-subtle shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-1.5 w-72 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-1.5 z-50 text-xs text-text-base select-none">
          <div className="px-2 py-1 text-[11px] font-medium text-text-subtle">导出与归档格式</div>

          <button
            type="button"
            onClick={() => {
              onExportWorkflow();
              onClose();
            }}
            className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-md text-left hover:bg-state-hover transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-primary-text mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="font-medium text-text-strong">工作流 JSON（Web UI 格式）</div>
              <div className="text-[11px] text-text-muted mt-0.5">
                含节点位置、分组框与完整 UI 参数，可拖回 ComfyUI
              </div>
            </div>
          </button>

          {onExportApiPrompt && (
            <button
              type="button"
              onClick={() => {
                onExportApiPrompt();
                onClose();
              }}
              className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-md text-left hover:bg-state-hover transition-colors cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 text-text-muted mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-text-strong">API Prompt JSON（/prompt 接口）</div>
                <div className="text-[11px] text-text-muted mt-0.5">
                  可直接供后端脚本或 ComfyUI /prompt 接口调用
                </div>
              </div>
            </button>
          )}

          {onExportBundle && (
            <>
              <div className="border-t border-border-subtle my-1" />
              <button
                type="button"
                disabled={isExportingBundle}
                onClick={() => {
                  onExportBundle();
                  onClose();
                }}
                className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-md text-left hover:bg-state-hover disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isExportingBundle ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-text mt-0.5 shrink-0" />
                ) : (
                  <Archive className="w-3.5 h-3.5 text-text-muted mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-text-strong">打包完整归档（.flowlens.json）</div>
                  <div className="text-[11px] text-text-muted mt-0.5">
                    包含工作流、备忘、标签、绑定素材及历史快照
                  </div>
                </div>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
