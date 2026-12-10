/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Upload, Music, Video, FileText, Check, AlertCircle, Link2 } from 'lucide-react';
import { AssetRecord, AssetType, WorkflowSummaryRecord } from '../../types/workflow';
import { StorageService } from '../../lib/storage';

interface AssetUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface PendingFile {
  file: File;
  name: string;
  type: AssetType;
  previewUrl: string;
  size: number;
}

export const AssetUploadModal: React.FC<AssetUploadModalProps> = ({
  isOpen,
  onClose,
  onSuccess
}) => {
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [defaultType] = useState<AssetType>('reference');
  const [workflows, setWorkflows] = useState<WorkflowSummaryRecord[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');
  const [setAsCover, setSetAsCover] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingFilesRef = useRef<PendingFile[]>([]);
  pendingFilesRef.current = pendingFiles;

  const revokeAllPreviews = useCallback((files: PendingFile[]) => {
    files.forEach(item => {
      if (item.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(item.previewUrl);
      }
    });
  }, []);

  const resetFormState = useCallback(() => {
    revokeAllPreviews(pendingFilesRef.current);
    setPendingFiles([]);
    setSelectedWorkflowId('');
    setSetAsCover(false);
    setIsDragActive(false);
    setUploadError(null);
  }, [revokeAllPreviews]);

  const handleRequestClose = useCallback(() => {
    if (isSubmitting) return;
    resetFormState();
    onClose();
  }, [isSubmitting, resetFormState, onClose]);

  useEffect(() => {
    if (isOpen) {
      StorageService.getAllWorkflowSummaries().then(setWorkflows);
    } else {
      resetFormState();
    }
  }, [isOpen, resetFormState]);

  useEffect(() => {
    return () => {
      revokeAllPreviews(pendingFilesRef.current);
    };
  }, [revokeAllPreviews]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleRequestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, handleRequestClose]);

  if (!isOpen) return null;

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);

    const newPending: PendingFile[] = [];
    Array.from(files).forEach(file => {
      let inferredType: AssetType = defaultType;
      if (file.type.startsWith('audio/') || /\.(wav|mp3|ogg|flac)$/i.test(file.name)) {
        inferredType = 'audio';
      } else if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name)) {
        inferredType = 'video';
      } else if (file.type.startsWith('text/') || /\.(txt|json|md)$/i.test(file.name)) {
        inferredType = 'text';
      }

      const previewUrl = URL.createObjectURL(file);
      newPending.push({
        file,
        name: file.name.replace(/\.[^/.]+$/, ''),
        type: inferredType,
        previewUrl,
        size: file.size
      });
    });

    setPendingFiles(prev => [...prev, ...newPending]);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragActive) setIsDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragActive(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  const handleRemovePending = (index: number) => {
    setPendingFiles(prev => {
      const target = prev[index];
      if (target && target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleUploadAll = async () => {
    if (pendingFiles.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    setUploadError(null);

    try {
      for (const item of pendingFiles) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error(`读取文件「${item.file.name}」失败`));
          reader.readAsDataURL(item.file);
        });

        const assetId = 'asset_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
        const record: AssetRecord = {
          id: assetId,
          name: item.name.trim() || item.file.name,
          type: item.type,
          mimeType: item.file.type || (item.type === 'text' ? 'text/plain' : 'application/octet-stream'),
          dataUrl,
          size: item.size,
          createdAt: Date.now()
        };

        await StorageService.saveAsset(record);

        if (selectedWorkflowId) {
          await StorageService.linkAssetToWorkflow({
            workflowId: selectedWorkflowId,
            assetId,
            assetType: item.type,
            order: 0
          });
          if (setAsCover) {
            await StorageService.setWorkflowCover(selectedWorkflowId, assetId);
          }
        }
      }

      resetFormState();
      onSuccess();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : '素材保存失败，请检查文件大小或浏览器存储空间';
      setUploadError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={handleRequestClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text-strong">批量存入全局素材库</h3>
              <p className="text-[11px] text-text-muted">
                素材入库后，可在所有工作流中自由引用、设为封面或作为节点输入。
              </p>
            </div>
          </div>

          <button
            onClick={handleRequestClose}
            disabled={isSubmitting}
            className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover disabled:opacity-40 rounded-md transition-colors cursor-pointer"
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          {uploadError && (
            <div className="p-3 rounded-md bg-status-danger-soft border border-status-danger-border text-status-danger-text text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,.txt,.json"
            onChange={e => {
              handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-lg p-6 flex flex-col items-center justify-center cursor-pointer transition-colors group ${
              isDragActive
                ? 'border-primary-border bg-primary-soft'
                : 'border-border-strong hover:border-primary-border bg-surface-sunken hover:bg-primary-soft/50'
            }`}
          >
            <div
              className={`w-11 h-11 rounded-md flex items-center justify-center transition-colors mb-2 ${
                isDragActive
                  ? 'bg-primary-base text-text-on-primary'
                  : 'bg-surface-card group-hover:bg-primary-soft text-text-muted group-hover:text-primary-text'
              }`}
            >
              <Upload className="w-5 h-5" />
            </div>
            <div className="text-xs font-semibold text-text-strong group-hover:text-primary-text">
              {isDragActive ? '松开鼠标即可添加至待入库清单' : '点击选择或拖放文件至此处 (支持多选)'}
            </div>
            <div className="text-[11px] text-text-muted mt-0.5">
              支持 图片 (JPG/PNG/WEBP), 视频 (MP4/WEBM), 音频 (WAV/MP3), 提示词文本 (.txt / .json)
            </div>
          </div>

          {pendingFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-text-muted px-1">
                <span>待入库文件清单 ({pendingFiles.length})</span>
                <span className="text-[11px] text-text-subtle">可独立修改名称与分类</span>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {pendingFiles.map((item, index) => (
                  <div
                    key={`${item.file.name}_${index}`}
                    className="p-2.5 bg-surface-card border border-border-base rounded-md flex items-center justify-between gap-3"
                  >
                    <div className="w-12 h-12 rounded-sm bg-surface-sunken border border-border-base shrink-0 overflow-hidden flex items-center justify-center">
                      {item.file.type.startsWith('image/') ? (
                        <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                      ) : item.file.type.startsWith('video/') ? (
                        <Video className="w-5 h-5 text-text-muted" />
                      ) : item.file.type.startsWith('audio/') ? (
                        <Music className="w-5 h-5 text-text-muted" />
                      ) : (
                        <FileText className="w-5 h-5 text-text-muted" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <input
                        type="text"
                        value={item.name}
                        onChange={e => {
                          const val = e.target.value;
                          setPendingFiles(prev =>
                            prev.map((f, i) => (i === index ? { ...f, name: val } : f))
                          );
                        }}
                        className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-sm px-2.5 py-1 text-xs text-text-strong outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <select
                          value={item.type}
                          onChange={e => {
                            const val = e.target.value as AssetType;
                            setPendingFiles(prev =>
                              prev.map((f, i) => (i === index ? { ...f, type: val } : f))
                            );
                          }}
                          className="bg-surface-sunken border border-border-base rounded-sm text-[10px] text-text-base px-1.5 py-0.5 outline-none cursor-pointer"
                        >
                          <option value="reference">参考垫图 (Reference)</option>
                          <option value="cover">封面图 (Cover)</option>
                          <option value="showcase">演示效果图 (Showcase)</option>
                          <option value="input">输入线稿/底图 (Input)</option>
                          <option value="output">生成成果 (Output)</option>
                          <option value="comparison">对比样张 (Comparison)</option>
                          <option value="audio">音频伴奏 (Audio)</option>
                          <option value="video">视频片段 (Video)</option>
                          <option value="text">提示词/配置 (Text)</option>
                        </select>
                        <span className="text-[10px] font-mono tabular-nums text-text-muted">
                          {(item.size / 1024).toFixed(1)} KB
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleRemovePending(index)}
                      className="p-1.5 text-text-muted hover:text-status-danger-text rounded-md transition-colors cursor-pointer"
                      title="移出清单"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendingFiles.length > 0 && workflows.length > 0 && (
            <div className="p-3 bg-surface-card border border-border-base rounded-md space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-primary-text" />
                  <span>入库时同时关联至工作流 (可选)</span>
                </span>
                {selectedWorkflowId && (
                  <label className="flex items-center gap-1.5 text-xs text-primary-text cursor-pointer">
                    <input
                      type="checkbox"
                      checked={setAsCover}
                      onChange={e => setSetAsCover(e.target.checked)}
                      className="accent-[var(--color-primary-base)] rounded-sm cursor-pointer"
                    />
                    <span>设为该工作流封面</span>
                  </label>
                )}
              </div>
              <select
                value={selectedWorkflowId}
                onChange={e => setSelectedWorkflowId(e.target.value)}
                className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-2.5 py-1.5 text-xs text-text-base outline-none cursor-pointer"
              >
                <option value="">仅存入全局素材库（不绑定特定工作流）</option>
                {workflows.map(wf => (
                  <option key={wf.id} value={wf.id}>
                    关联至: {wf.name} ({wf.modelInfo})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border-subtle bg-surface-sidebar flex items-center justify-between">
          <div className="text-[11px] text-text-muted font-mono tabular-nums">
            {pendingFiles.length > 0 ? `已准备 ${pendingFiles.length} 项素材` : '请先选择或拖放文件'}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleRequestClose}
              disabled={isSubmitting}
              className="px-3.5 py-1.5 rounded-md text-xs text-text-muted hover:text-text-strong bg-surface-card hover:bg-surface-popover border border-border-base disabled:opacity-40 cursor-pointer"
            >
              取消
            </button>
            <button
              onClick={handleUploadAll}
              disabled={pendingFiles.length === 0 || isSubmitting}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-primary-base hover:bg-primary-hover disabled:opacity-50 text-text-on-primary rounded-md text-xs font-semibold cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSubmitting ? '正在存入素材库...' : `保存入库 (${pendingFiles.length})`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
