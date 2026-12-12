/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, Send, Square, ImagePlus, Images } from 'lucide-react';
import { AgentImageAttachment } from '../../../lib/backend';
import { MAX_ATTACHED_IMAGES } from './copilotImageUtils';

export interface CopilotImageAssetItem {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
}

interface CopilotInputComposerProps {
  input: string;
  setInput: (val: string) => void;
  pendingImages: AgentImageAttachment[];
  onRemovePendingImage: (idx: number) => void;
  attachError: string | null;
  onDismissAttachError: () => void;
  isAssetPickerOpen: boolean;
  onToggleAssetPicker: () => void;
  onCloseAssetPicker: () => void;
  selectableAssets: CopilotImageAssetItem[];
  onAttachAssetOption: (asset: CopilotImageAssetItem) => void;
  onAttachFiles: (files: File[], source: 'upload' | 'paste') => void;
  onTextareaPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  isStreaming: boolean;
  canSend: boolean;
  onSubmit: () => void;
  onAbort: () => void;
  scopeMode: 'library' | 'canvas';
  isBlankWorkflow: boolean;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}

export const CopilotInputComposer: React.FC<CopilotInputComposerProps> = ({
  input,
  setInput,
  pendingImages,
  onRemovePendingImage,
  attachError,
  onDismissAttachError,
  isAssetPickerOpen,
  onToggleAssetPicker,
  onCloseAssetPicker,
  selectableAssets,
  onAttachAssetOption,
  onAttachFiles,
  onTextareaPaste,
  isStreaming,
  canSend,
  onSubmit,
  onAbort,
  scopeMode,
  isBlankWorkflow,
  inputRef,
  fileInputRef
}) => {
  return (
    <div className="px-3.5 py-3 border-t border-border-subtle bg-surface-popover shrink-0 relative">
      {isAssetPickerOpen && selectableAssets.length > 0 && (
        <div className="mb-2 p-2 rounded-md bg-surface-card border border-border-strong shadow-popover space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-text-strong">
              从当前工作流素材选择 ({selectableAssets.length})
            </span>
            <button
              type="button"
              onClick={onCloseAssetPicker}
              className="text-text-subtle hover:text-text-strong cursor-pointer"
              aria-label="关闭素材选择"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5 max-h-28 overflow-y-auto">
            {selectableAssets.slice(0, 12).map(asset => (
              <button
                key={asset.id}
                type="button"
                onClick={() => onAttachAssetOption(asset)}
                title={`附加「${asset.name}」进行视觉排查`}
                className="group relative aspect-square rounded-sm overflow-hidden border border-border-subtle hover:border-primary-border bg-surface-sunken cursor-pointer"
              >
                <img
                  src={asset.dataUrl}
                  alt={asset.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="bg-surface-sunken border border-border-base focus-within:bg-surface-card focus-within:border-primary-border rounded-lg px-3 py-2 space-y-2 transition-colors">
        {pendingImages.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pb-1.5 border-b border-border-subtle">
            {pendingImages.map((img, idx) => (
              <div
                key={img.id || idx}
                className="relative group flex items-center gap-1.5 pr-5 pl-1 py-1 rounded-sm bg-surface-card border border-border-base max-w-[140px]"
              >
                <img
                  src={img.dataUrl}
                  alt={img.name}
                  className="w-7 h-7 rounded-xs object-cover shrink-0 border border-border-subtle"
                />
                <span className="text-[10px] font-mono text-text-muted truncate" title={img.name}>
                  {img.name}
                </span>
                <button
                  type="button"
                  onClick={() => onRemovePendingImage(idx)}
                  className="absolute right-1 top-1 w-4 h-4 rounded-xs flex items-center justify-center text-text-subtle hover:text-text-strong hover:bg-state-hover cursor-pointer"
                  title="移除此图片"
                  aria-label={`移除图片 ${img.name}`}
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {attachError && (
          <div className="flex items-center justify-between gap-2 text-[10px] text-status-danger-text">
            <span>{attachError}</span>
            <button
              type="button"
              onClick={onDismissAttachError}
              className="text-text-subtle hover:text-text-strong cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onChange={e => setInput(e.target.value)}
          onPaste={onTextareaPaste}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder={
            pendingImages.length > 0
              ? '描述画面异常或报错背景（留空回车将自动执行视觉根因排查）...'
              : scopeMode === 'canvas' && isBlankWorkflow
                ? '描述你想在当前空白画布搭建的节点链路，例如“搭建 Flux 文生图加 2x 超分”...'
                : scopeMode === 'canvas'
                  ? '可输入指令，或直接 Ctrl+V 粘贴崩图/报错截图让副驾定位故障节点...'
                  : '可输入指令，或粘贴截图进行视觉排查、检索/对比资产库工作流...'
          }
          className="w-full bg-transparent text-xs text-text-strong placeholder:text-text-subtle outline-none resize-none leading-relaxed"
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="hidden"
          onChange={e => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            onAttachFiles(files, 'upload');
          }}
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              disabled={isStreaming || pendingImages.length >= MAX_ATTACHED_IMAGES}
              onClick={() => fileInputRef.current?.click()}
              className={`inline-flex items-center gap-1 h-6 px-1.5 rounded-sm border text-[10px] transition-colors whitespace-nowrap shrink-0 ${
                pendingImages.length >= MAX_ATTACHED_IMAGES
                  ? 'border-border-subtle text-text-subtle opacity-50 cursor-not-allowed'
                  : 'border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-text-muted hover:text-text-strong cursor-pointer'
              }`}
              title="上传崩图或 ComfyUI 报错截图（最多 3 张，也支持 Ctrl+V 粘贴）"
            >
              <ImagePlus className="w-3 h-3" />
              <span>排障附图{pendingImages.length > 0 ? ` (${pendingImages.length}/3)` : ''}</span>
            </button>

            {selectableAssets.length > 0 && (
              <button
                type="button"
                disabled={isStreaming || pendingImages.length >= MAX_ATTACHED_IMAGES}
                onClick={onToggleAssetPicker}
                className={`inline-flex items-center gap-1 h-6 px-1.5 rounded-sm border text-[10px] transition-colors whitespace-nowrap shrink-0 ${
                  isAssetPickerOpen
                    ? 'border-primary-border bg-primary-soft text-primary-text'
                    : pendingImages.length >= MAX_ATTACHED_IMAGES
                      ? 'border-border-subtle text-text-subtle opacity-50 cursor-not-allowed'
                      : 'border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-text-muted hover:text-text-strong cursor-pointer'
                }`}
                title="从当前工作流已关联的图片素材中直接选取"
              >
                <Images className="w-3 h-3" />
                <span>素材</span>
              </button>
            )}

            <span className="text-[10px] text-text-subtle truncate hidden sm:inline ml-1">
              支持粘贴截图
            </span>
          </div>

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
              onClick={onSubmit}
              disabled={!canSend}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                canSend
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
  );
};
