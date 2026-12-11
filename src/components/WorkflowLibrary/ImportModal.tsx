/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { X, Upload, FileCode, Database, FilePlus2 } from 'lucide-react';
import { StorageService } from '../../lib/storage';
import { WorkflowRecord, WorkflowSummaryRecord } from '../../types/workflow';
import {
  MAX_IMPORT_FILE_BYTES,
  createBlankWorkflowRecord,
  importPastedWorkflowText,
  processImportFilesBatch,
  type ImportedWorkflowSummary,
  type ImportResultBanner
} from './import/workflowIngestionService';
import {
  BackupPanel,
  BlankWorkflowPanel,
  ImportResultBannerCard,
  PasteJsonPanel,
  UploadDropzonePanel
} from './import/ImportTabPanels';

interface ImportModalProps {
  existingWorkflows: (WorkflowRecord | WorkflowSummaryRecord)[];
  onImportSuccess: (importedId?: string) => void;
  onAutoCatalogWorkflow?: (workflow: { id: string; name: string }) => void;
  onClose: () => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  existingWorkflows,
  onImportSuccess,
  onAutoCatalogWorkflow,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<'blank' | 'upload' | 'paste' | 'backup'>('upload');
  const [blankName, setBlankName] = useState('');
  const [blankDesc, setBlankDesc] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastImported, setLastImported] = useState<ImportedWorkflowSummary | null>(null);
  const [resultMessage, setResultMessage] = useState<ImportResultBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, [onClose]);

  const scheduleClose = (importedId?: string, delayMs = 700) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onImportSuccess(importedId);
      onClose();
    }, delayMs);
  };

  const existingByFingerprint = new Map(existingWorkflows.map(w => [w.fingerprint, w]));
  const nextBlankNumber = existingWorkflows.filter(w => w.name.startsWith('空白工作流')).length + 1;
  const defaultBlankName = `空白工作流 ${nextBlankNumber}`;

  const handleCreateBlankWorkflow = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    setResultMessage(null);
    try {
      const record = await createBlankWorkflowRecord(
        blankName.trim() || defaultBlankName,
        blankDesc.trim() || '空白工作流画布，待添加节点或由智能副驾直接构建链路。'
      );
      onImportSuccess(record.id);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '创建失败';
      setResultMessage({ type: 'error', text: '创建空白工作流失败: ' + msg });
      setIsProcessing(false);
    }
  };

  const handlePasteImport = async () => {
    if (!jsonText.trim() || isProcessing) return;
    if (jsonText.length > MAX_IMPORT_FILE_BYTES) {
      setResultMessage({ type: 'error', text: '粘贴的 JSON 内容超过 20MB 上限，请精简后重试。' });
      return;
    }
    setIsProcessing(true);
    setResultMessage(null);
    setLastImported(null);
    try {
      const { summary, banner } = await importPastedWorkflowText(
        jsonText,
        existingWorkflows,
        existingByFingerprint
      );
      onImportSuccess();
      setLastImported(summary);
      setResultMessage(banner);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '文件解析错误';
      setResultMessage({ type: 'error', text: '导入失败: ' + msg });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || isProcessing) return;
    setIsProcessing(true);
    setResultMessage(null);
    setLastImported(null);

    try {
      const outcome = await processImportFilesBatch(files, existingWorkflows, existingByFingerprint);
      setResultMessage(outcome.banner);
      if (outcome.shouldRefreshList) {
        onImportSuccess();
      }
      if (outcome.singleImported) {
        setLastImported(outcome.singleImported);
      }
      if (outcome.shouldScheduleClose) {
        scheduleClose(undefined, 750);
      }
    } catch (err: unknown) {
      setResultMessage({
        type: 'error',
        text: `导入失败：${err instanceof Error ? err.message : '服务端存储不可用，请重试。'}`
      });
    } finally {
      setIsProcessing(false);
    }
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
        text: `备份恢复成功，共恢复 ${res.importedCount} 个工作流及关联数据。`
      });
      scheduleClose(undefined, 800);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '文件格式无效';
      setResultMessage({
        type: 'error',
        text: '恢复备份失败，请确认文件为有效的 FlowLens 备份包: ' + msg
      });
    }
  };

  const tabs: { key: 'upload' | 'paste' | 'blank' | 'backup'; label: string; icon: React.ReactNode }[] = [
    { key: 'upload', label: '上传 JSON / 成果图', icon: <FileCode className="w-3.5 h-3.5" /> },
    { key: 'paste', label: '粘贴代码', icon: <Upload className="w-3.5 h-3.5" /> },
    { key: 'blank', label: '新建空白流', icon: <FilePlus2 className="w-3.5 h-3.5" /> },
    { key: 'backup', label: '备份与还原', icon: <Database className="w-3.5 h-3.5" /> }
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="收录与新建工作流"
        className="w-full max-w-lg bg-surface-dialog border border-border-base rounded-xl shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        <div className="h-12 px-5 border-b border-border-subtle flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text-strong">收录与新建工作流</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center hover:bg-state-hover rounded-md text-text-muted hover:text-text-strong transition-colors cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="h-10 px-5 border-b border-border-subtle flex items-center gap-5 text-xs">
          {tabs.map(tab => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setResultMessage(null);
                }}
                className={`relative h-full flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  isActive
                    ? 'text-text-strong font-semibold'
                    : 'text-text-muted hover:text-text-strong font-medium'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {isActive && (
                  <span className="absolute bottom-0 inset-x-0 h-[2px] bg-primary-base rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>

        <div className="p-5 space-y-4">
          {activeTab === 'upload' && (
            <UploadDropzonePanel
              isDragging={isDragging}
              setIsDragging={setIsDragging}
              fileInputRef={fileInputRef}
              onFiles={files => void handleFiles(files)}
            />
          )}

          {activeTab === 'paste' && (
            <PasteJsonPanel
              jsonText={jsonText}
              setJsonText={setJsonText}
              isProcessing={isProcessing}
              onPasteImport={() => void handlePasteImport()}
            />
          )}

          {activeTab === 'blank' && (
            <BlankWorkflowPanel
              blankName={blankName}
              setBlankName={setBlankName}
              blankDesc={blankDesc}
              setBlankDesc={setBlankDesc}
              defaultBlankName={defaultBlankName}
              isProcessing={isProcessing}
              onCreateBlank={() => void handleCreateBlankWorkflow()}
            />
          )}

          {activeTab === 'backup' && (
            <BackupPanel
              backupInputRef={backupInputRef}
              onExport={() => void handleFullBackupExport()}
              onImport={handleFullBackupImport}
            />
          )}

          {resultMessage && (
            <ImportResultBannerCard
              resultMessage={resultMessage}
              lastImported={lastImported}
              onEnterWorkflow={id => onImportSuccess(id)}
              onAutoCatalogWorkflow={onAutoCatalogWorkflow}
              onClose={onClose}
            />
          )}
        </div>
      </div>
    </div>
  );
};
