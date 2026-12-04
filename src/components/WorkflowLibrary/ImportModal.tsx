/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  FileCode,
  CheckCircle2,
  AlertTriangle,
  Download,
  Database,
  FilePlus2,
  ArrowRight
} from 'lucide-react';
import { computeFingerprint, parseComfyUIWorkflow } from '../../lib/parser';
import { StorageService } from '../../lib/storage';
import { ComfyWorkflowRaw, WorkflowRecord } from '../../types/workflow';

interface ImportModalProps {
  existingWorkflows: WorkflowRecord[];
  onImportSuccess: (importedId?: string) => void;
  onClose: () => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  existingWorkflows,
  onImportSuccess,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<'blank' | 'upload' | 'paste' | 'backup'>('upload');
  const [blankName, setBlankName] = useState('');
  const [blankDesc, setBlankDesc] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [resultMessage, setResultMessage] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const existingFingerprints = new Set(existingWorkflows.map(w => w.fingerprint));

  const nextBlankNumber =
    existingWorkflows.filter(w => w.name.startsWith('空白工作流')).length + 1;
  const defaultBlankName = `空白工作流 ${nextBlankNumber}`;

  const handleCreateBlankWorkflow = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    setResultMessage(null);
    try {
      const blankRaw: ComfyWorkflowRaw = {
        last_node_id: 0,
        last_link_id: 0,
        nodes: [],
        links: [],
        groups: [],
        config: {},
        extra: {},
        version: 0.4
      };
      const rawJson = JSON.stringify(blankRaw, null, 2);
      const now = Date.now();
      const id = 'wf_' + now.toString(36) + '_' + Math.random().toString(36).substring(2, 7);
      const finalName = blankName.trim() || defaultBlankName;
      const finalDesc =
        blankDesc.trim() || '空白工作流画布，待添加节点或由智能副驾直接构建链路。';

      const record: WorkflowRecord = {
        id,
        name: finalName,
        description: finalDesc,
        source: '空白新建',
        createdAt: now,
        updatedAt: now,
        isFavorite: false,
        fingerprint: `${computeFingerprint(blankRaw)}_${now.toString(36)}`,
        nodeCount: 0,
        linkCount: 0,
        modelInfo: 'Universal',
        extractedMeta: {
          checkpoints: [],
          loras: [],
          controlnets: [],
          samplers: [],
          vaes: [],
          upscalers: [],
          customNodeTypes: [],
          hasInpaint: false,
          hasVideo: false,
          hasFaceRestore: false,
          hasAudio: false,
          hasTTS: false,
          hasMusic: false
        },
        rawJson
      };

      await StorageService.saveWorkflow(record);
      await StorageService.saveWorkflowLayout({
        workflowId: record.id,
        layoutType: 'smart',
        direction: 'LR',
        nodePositions: {},
        groupPositions: {},
        viewport: { x: 80, y: 80, zoom: 0.9 },
        updatedAt: now
      });
      await StorageService.saveWorkflowNote(
        record.id,
        `### 空白工作流画布\n\n- 创建方式: 空白画布新建\n- 当前节点数: 0\n\n可按 \`⌘J\` 打开右侧「智能副驾」，直接用自然语言描述目标效果，在当前画布生成节点与连线。`
      );

      onImportSuccess(record.id);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '创建失败';
      setResultMessage({ type: 'error', text: '创建空白工作流失败: ' + msg });
      setIsProcessing(false);
    }
  };

  const processWorkflowString = async (content: string, fileName?: string) => {
    try {
      const { raw, record, suggestedTags } = parseComfyUIWorkflow(content, fileName);

      const isDuplicate = existingFingerprints.has(record.fingerprint);
      if (isDuplicate && raw.nodes.length > 0) {
        setResultMessage({
          type: 'warning',
          text: `检测到已存在结构相同的工作流（指纹: ${record.fingerprint}）。已为您更新收录。`
        });
      }

      await StorageService.saveWorkflow(record);

      await StorageService.saveWorkflowLayout({
        workflowId: record.id,
        layoutType: 'smart',
        direction: 'LR',
        nodePositions: {},
        groupPositions: {},
        viewport: { x: 40, y: 40, zoom: 0.8 },
        updatedAt: Date.now()
      });

      await StorageService.saveWorkflowNote(
        record.id,
        raw.nodes.length === 0
          ? `### 空白工作流画布\n\n- 来源: ${record.source || '空白新建'}\n- 当前节点数: 0\n\n可按 \`⌘J\` 打开右侧「智能副驾」，直接用自然语言描述目标效果，在当前画布生成节点与连线。`
          : `### 工作流导入备忘\n\n- 来源: ${record.source || '本地导入'}\n- 包含节点数: ${raw.nodes.length}\n- 识别模型: ${record.modelInfo}\n\n在此记录您的第一印象与使用心得...`
      );

      const allCats = await StorageService.getAllCategories();
      const allTags = await StorageService.getAllTags();
      const tagsToLink: { tagId: string; isAutoDetected: boolean }[] = [];

      for (const st of suggestedTags) {
        const cat = allCats.find(c => c.key === st.categoryKey);
        if (cat) {
          let foundTag = allTags.find(t => t.name === st.tagName && t.categoryId === cat.id);
          if (!foundTag) {
            const newId = 'tag_' + Math.random().toString(36).substring(2, 8);
            foundTag = { id: newId, categoryId: cat.id, name: st.tagName, isAutoDetected: true };
            await StorageService.saveTag(foundTag);
          }
          tagsToLink.push({ tagId: foundTag.id, isAutoDetected: true });
        }
      }

      if (tagsToLink.length > 0) {
        await StorageService.setWorkflowTags(record.id, tagsToLink);
      }

      setResultMessage({
        type: 'success',
        text: `成功导入工作流: "${record.name}" (${record.modelInfo}, ${raw.nodes.length} 节点)`
      });

      setTimeout(() => {
        onImportSuccess(record.id);
        onClose();
      }, 800);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '文件解析错误';
      setResultMessage({
        type: 'error',
        text: '导入失败: ' + msg
      });
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsProcessing(true);
    setResultMessage(null);

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const text = await file.text();
        await processWorkflowString(text, file.name);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : '未知错误';
        setResultMessage({ type: 'error', text: '读取文件出错: ' + msg });
      }
    }
    setIsProcessing(false);
  };

  const handleFullBackupExport = async () => {
    try {
      const backupJson = await StorageService.exportFullBackup();
      const blob = new Blob([backupJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FlowLens_Full_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setResultMessage({ type: 'success', text: '全量备份文件已生成并开始下载。' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '未知错误';
      setResultMessage({ type: 'error', text: '导出备份失败: ' + msg });
    }
  };

  const handleFullBackupImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    try {
      const text = await e.target.files[0].text();
      const res = await StorageService.importFullBackup(text);
      setResultMessage({
        type: 'success',
        text: `全量备份恢复成功！共恢复 ${res.importedCount} 个工作流及关联数据。`
      });
      setTimeout(() => {
        onImportSuccess();
        onClose();
      }, 900);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '文件格式无效';
      setResultMessage({
        type: 'error',
        text: '恢复备份失败，请检查文件是否为有效的 FlowLens 备份包: ' + msg
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-border-subtle bg-surface-sidebar flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-primary-text" />
            <h3 className="text-sm font-bold text-text-strong">收录与新建 ComfyUI 工作流</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-state-hover rounded-sm text-text-muted hover:text-text-strong transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border-subtle bg-surface-card text-xs font-medium">
          <button
            onClick={() => {
              setActiveTab('blank');
              setResultMessage(null);
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'blank'
                ? 'border-primary-base text-primary-text bg-surface-sunken/50'
                : 'border-transparent text-text-muted hover:text-text-strong'
            }`}
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>新建空白流</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('upload');
              setResultMessage(null);
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'upload'
                ? 'border-primary-base text-primary-text bg-surface-sunken/50'
                : 'border-transparent text-text-muted hover:text-text-strong'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            <span>上传 JSON</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('paste');
              setResultMessage(null);
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'paste'
                ? 'border-primary-base text-primary-text bg-surface-sunken/50'
                : 'border-transparent text-text-muted hover:text-text-strong'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>粘贴 JSON</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('backup');
              setResultMessage(null);
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'backup'
                ? 'border-primary-base text-primary-text bg-surface-sunken/50'
                : 'border-transparent text-text-muted hover:text-text-strong'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>全量备份</span>
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4">
          {activeTab === 'blank' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="blank-workflow-name"
                  className="block text-xs font-medium text-text-strong"
                >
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
                      void handleCreateBlankWorkflow();
                    }
                  }}
                  placeholder={defaultBlankName}
                  className="w-full px-3 py-2 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md text-xs text-text-strong placeholder:text-text-subtle outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="blank-workflow-desc"
                  className="block text-xs font-medium text-text-strong"
                >
                  用途说明（可选）
                </label>
                <textarea
                  id="blank-workflow-desc"
                  rows={2}
                  value={blankDesc}
                  onChange={e => setBlankDesc(e.target.value)}
                  placeholder="记录该空白画布计划搭建的场景或流程目标..."
                  className="w-full px-3 py-2 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md text-xs text-text-base placeholder:text-text-subtle outline-none resize-none leading-relaxed"
                />
              </div>

              <div className="px-3 py-2.5 rounded-md bg-surface-sunken border border-border-subtle text-xs text-text-muted leading-relaxed">
                将创建一个空白 ComfyUI 画布（0 节点）并直接进入编辑视图；进入后可打开右侧「智能副驾」，通过对话直接在画布上生成节点与连线。
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => void handleCreateBlankWorkflow()}
                className="w-full py-2.5 bg-primary-base hover:bg-primary-hover disabled:bg-surface-sunken disabled:text-text-subtle text-text-on-primary rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>{isProcessing ? '正在创建空白画布...' : '创建空白工作流并进入画布'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {activeTab === 'upload' && (
            <div>
              <div
                onDragOver={e => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={e => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-primary-border bg-primary-soft'
                    : 'border-border-strong hover:border-primary-border bg-surface-sunken'
                }`}
              >
                <Upload className="w-8 h-8 text-primary-text mb-3" />
                <div className="text-sm font-semibold text-text-strong">
                  点击选择或拖拽 ComfyUI 工作流 JSON 到此处
                </div>
                <div className="text-xs text-text-muted mt-1 max-w-sm">
                  支持标准 Web UI 导出的工作流 JSON 及 API Prompt 格式
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  multiple
                  onChange={e => handleFiles(e.target.files)}
                  className="hidden"
                />
              </div>
            </div>
          )}

          {activeTab === 'paste' && (
            <div className="space-y-3">
              <textarea
                value={jsonText}
                onChange={e => setJsonText(e.target.value)}
                placeholder="直接粘贴 ComfyUI 工作流的原始 JSON 代码..."
                rows={9}
                className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md p-3 text-xs text-text-base font-mono outline-none resize-none leading-relaxed"
              />
              <button
                disabled={!jsonText.trim() || isProcessing}
                onClick={() => processWorkflowString(jsonText)}
                className="w-full py-2.5 bg-primary-base hover:bg-primary-hover disabled:bg-surface-sunken disabled:text-text-subtle text-text-on-primary rounded-md text-xs font-semibold transition-colors cursor-pointer"
              >
                {isProcessing ? '正在解析工作流...' : '解析并收录'}
              </button>
            </div>
          )}

          {activeTab === 'backup' && (
            <div className="space-y-4">
              <div className="p-4 bg-surface-card border border-border-base rounded-md space-y-2">
                <div className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-primary-text" />
                  <span>导出 FlowLens 完整数据库</span>
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  将所有工作流、多维标签、个人整理布局、使用心得笔记与关联素材打包备份为单文件。
                </p>
                <button
                  onClick={handleFullBackupExport}
                  className="px-4 py-2 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer"
                >
                  立即下载全量备份 (.json)
                </button>
              </div>

              <div className="p-4 bg-surface-card border border-border-base rounded-md space-y-2">
                <div className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-text-muted" />
                  <span>恢复数据库备份</span>
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  选择之前导出的 FlowLens 备份文件进行一键还原。
                </p>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleFullBackupImport}
                  className="hidden"
                />
                <button
                  onClick={() => backupInputRef.current?.click()}
                  className="px-4 py-2 bg-surface-sunken hover:bg-state-hover border border-border-base text-text-base rounded-md text-xs font-medium transition-colors cursor-pointer"
                >
                  选择备份文件还原
                </button>
              </div>
            </div>
          )}

          {resultMessage && (
            <div
              className={`p-3 rounded-md text-xs flex items-center gap-2 border ${
                resultMessage.type === 'success'
                  ? 'bg-status-success-soft border-status-success-border text-status-success-text'
                  : resultMessage.type === 'warning'
                  ? 'bg-status-warning-soft border-status-warning-border text-status-warning-text'
                  : 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
              }`}
            >
              {resultMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{resultMessage.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
