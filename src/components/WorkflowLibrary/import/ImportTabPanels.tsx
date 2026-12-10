/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  Sparkles,
  Upload
} from 'lucide-react';
import type {
  ImportedWorkflowSummary,
  ImportResultBanner
} from './workflowIngestionService';

interface UploadDropzonePanelProps {
  isDragging: boolean;
  setIsDragging: (dragging: boolean) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFiles: (files: FileList | null) => void;
}

export const UploadDropzonePanel: React.FC<UploadDropzonePanelProps> = ({
  isDragging,
  setIsDragging,
  fileInputRef,
  onFiles
}) => (
  <div
    onDragOver={e => {
      e.preventDefault();
      setIsDragging(true);
    }}
    onDragLeave={() => setIsDragging(false)}
    onDrop={e => {
      e.preventDefault();
      setIsDragging(false);
      onFiles(e.dataTransfer.files);
    }}
    onClick={() => fileInputRef.current?.click()}
    className={`border border-dashed rounded-lg px-6 py-10 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
      isDragging
        ? 'border-primary-border bg-primary-soft/50'
        : 'border-border-strong hover:border-primary-border bg-surface-sunken/50'
    }`}
  >
    <div className="w-10 h-10 rounded-lg bg-surface-card border border-border-base flex items-center justify-center mb-3">
      <Upload className="w-5 h-5 text-primary-text" />
    </div>
    <div className="text-[13px] font-semibold text-text-strong">
      点击选择或拖拽 ComfyUI JSON / .flowlens.json 归档包 / PNG·WebP 成果图
    </div>
    <div className="text-xs text-text-muted mt-1 max-w-sm">
      支持工作流 JSON、API Prompt、单工作流归档包（含素材与笔记），以及 ComfyUI 成果图反向提取，支持批量多选
    </div>
    <input
      ref={fileInputRef}
      type="file"
      accept=".json,application/json,image/png,image/webp,.png,.webp"
      multiple
      onChange={e => {
        onFiles(e.target.files);
        e.target.value = '';
      }}
      className="hidden"
    />
  </div>
);

interface PasteJsonPanelProps {
  jsonText: string;
  setJsonText: (val: string) => void;
  isProcessing: boolean;
  onPasteImport: () => void;
}

export const PasteJsonPanel: React.FC<PasteJsonPanelProps> = ({
  jsonText,
  setJsonText,
  isProcessing,
  onPasteImport
}) => (
  <div className="space-y-3">
    <textarea
      value={jsonText}
      onChange={e => setJsonText(e.target.value)}
      placeholder="直接粘贴 ComfyUI 工作流的原始 JSON 代码..."
      rows={9}
      autoFocus
      className="w-full bg-surface-sunken/70 border border-border-base focus:border-primary-border rounded-lg p-3 text-xs text-text-base font-mono outline-none resize-none leading-relaxed"
    />
    <button
      type="button"
      disabled={!jsonText.trim() || isProcessing}
      onClick={onPasteImport}
      className="w-full h-9 bg-primary-base hover:bg-primary-hover disabled:bg-surface-sunken disabled:text-text-subtle text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer"
    >
      {isProcessing ? '正在解析工作流...' : '解析并收录'}
    </button>
  </div>
);

interface BlankWorkflowPanelProps {
  blankName: string;
  setBlankName: (val: string) => void;
  blankDesc: string;
  setBlankDesc: (val: string) => void;
  defaultBlankName: string;
  isProcessing: boolean;
  onCreateBlank: () => void;
}

export const BlankWorkflowPanel: React.FC<BlankWorkflowPanelProps> = ({
  blankName,
  setBlankName,
  blankDesc,
  setBlankDesc,
  defaultBlankName,
  isProcessing,
  onCreateBlank
}) => (
  <div className="space-y-3.5">
    <div className="space-y-1">
      <label htmlFor="blank-workflow-name" className="block text-xs font-medium text-text-muted">
        工作流名称
      </label>
      <input
        id="blank-workflow-name"
        type="text"
        value={blankName}
        onChange={e => setBlankName(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onCreateBlank();
          }
        }}
        placeholder={defaultBlankName}
        autoFocus
        className="w-full h-9 px-3 bg-surface-sunken/70 border border-border-base focus:border-primary-border rounded-md text-xs text-text-strong placeholder:text-text-subtle outline-none"
      />
    </div>

    <div className="space-y-1">
      <label htmlFor="blank-workflow-desc" className="block text-xs font-medium text-text-muted">
        用途说明（可选）
      </label>
      <textarea
        id="blank-workflow-desc"
        rows={2}
        value={blankDesc}
        onChange={e => setBlankDesc(e.target.value)}
        placeholder="记录该空白画布计划搭建的场景或流程目标..."
        className="w-full px-3 py-2 bg-surface-sunken/70 border border-border-base focus:border-primary-border rounded-md text-xs text-text-base placeholder:text-text-subtle outline-none resize-none leading-relaxed"
      />
    </div>

    <p className="text-[11px] text-text-muted leading-relaxed">
      创建后将直接进入空白画布，可按 ⌘J 打开「智能副驾」通过对话搭建节点与连线。
    </p>

    <button
      type="button"
      disabled={isProcessing}
      onClick={onCreateBlank}
      className="w-full h-9 bg-primary-base hover:bg-primary-hover disabled:bg-surface-sunken disabled:text-text-subtle text-text-on-primary rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
    >
      <span>{isProcessing ? '正在创建...' : '创建空白工作流并进入画布'}</span>
      <ArrowRight className="w-3.5 h-3.5" />
    </button>
  </div>
);

interface BackupPanelProps {
  backupInputRef: React.RefObject<HTMLInputElement | null>;
  onExport: () => void;
  onImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export const BackupPanel: React.FC<BackupPanelProps> = ({
  backupInputRef,
  onExport,
  onImport
}) => (
  <div className="divide-y divide-border-subtle">
    <div className="pb-4 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
          <Download className="w-3.5 h-3.5 text-primary-text" />
          <span>导出完整知识库备份</span>
        </div>
        <p className="text-[11px] text-text-muted mt-1 leading-relaxed">
          包含全部工作流、多维标签、整理布局、心得笔记与关联素材。
        </p>
      </div>
      <button
        type="button"
        onClick={onExport}
        className="h-8 px-3.5 shrink-0 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
      >
        导出备份
      </button>
    </div>

    <div className="pt-4 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5 text-text-muted" />
          <span>从备份文件恢复</span>
        </div>
        <p className="text-[11px] text-text-muted mt-1 leading-relaxed">
          导入之前导出的 FlowLens 全量 JSON 备份包。
        </p>
      </div>
      <input
        ref={backupInputRef}
        type="file"
        accept=".json"
        onChange={onImport}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => backupInputRef.current?.click()}
        className="h-8 px-3.5 shrink-0 bg-surface-card hover:bg-state-hover border border-border-base text-text-strong rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
      >
        选择文件还原
      </button>
    </div>
  </div>
);

interface ImportResultBannerCardProps {
  resultMessage: ImportResultBanner;
  lastImported: ImportedWorkflowSummary | null;
  onEnterWorkflow: (id: string) => void;
  onAutoCatalogWorkflow?: (workflow: { id: string; name: string }) => void;
  onClose: () => void;
}

export const ImportResultBannerCard: React.FC<ImportResultBannerCardProps> = ({
  resultMessage,
  lastImported,
  onEnterWorkflow,
  onAutoCatalogWorkflow,
  onClose
}) => (
  <div
    className={`p-3 rounded-md text-xs space-y-2 border ${
      resultMessage.type === 'success'
        ? 'bg-status-success-soft border-status-success-border text-status-success-text'
        : resultMessage.type === 'warning'
          ? 'bg-status-warning-soft border-status-warning-border text-status-warning-text'
          : 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
    }`}
  >
    <div className="flex items-center gap-2">
      {resultMessage.type === 'success' ? (
        <CheckCircle2 className="w-4 h-4 shrink-0" />
      ) : (
        <AlertTriangle className="w-4 h-4 shrink-0" />
      )}
      <span>{resultMessage.text}</span>
    </div>

    {lastImported && lastImported.similarMatches.length > 0 && (
      <div className="pl-6 text-[11px] opacity-90 leading-relaxed">
        拓扑相似度查重提示：与已有工作流「{lastImported.similarMatches[0].name}」结构相似度达{' '}
        {Math.round(lastImported.similarMatches[0].similarity * 100)}%
        {lastImported.similarMatches.length > 1
          ? `（另有 ${lastImported.similarMatches.length - 1} 份相近版本）`
          : ''}
        ，可勾选后使用「AI 深度对比」查看差异。
      </div>
    )}

    {lastImported && (
      <div className="pl-6 pt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            onEnterWorkflow(lastImported.id);
            onClose();
          }}
          className="inline-flex items-center gap-1 h-7 px-3 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-[11px] font-medium transition-colors cursor-pointer"
        >
          <span>直接进入画布</span>
          <ArrowRight className="w-3 h-3" />
        </button>
        {onAutoCatalogWorkflow && (
          <button
            type="button"
            onClick={() => {
              onAutoCatalogWorkflow({ id: lastImported.id, name: lastImported.name });
              onClose();
            }}
            className="inline-flex items-center gap-1 h-7 px-3 rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-text-strong text-[11px] font-medium transition-colors cursor-pointer"
          >
            <Sparkles className="w-3 h-3 text-primary-text" />
            <span>AI 自动建档（简介·标签·装机清单）</span>
          </button>
        )}
      </div>
    )}
  </div>
);
