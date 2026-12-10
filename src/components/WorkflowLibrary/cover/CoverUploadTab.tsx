/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Sparkles, Upload, X } from 'lucide-react';

interface CoverUploadTabProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  previewUrl: string | null;
  assetName: string;
  isUploading: boolean;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onChangeAssetName: (name: string) => void;
  onResetSelection: () => void;
  onSaveUploadedCover: () => void;
}

export const CoverUploadTab: React.FC<CoverUploadTabProps> = ({
  fileInputRef,
  previewUrl,
  assetName,
  isUploading,
  onFileChange,
  onChangeAssetName,
  onResetSelection,
  onSaveUploadedCover
}) => {
  return (
    <div className="flex-1 p-6 overflow-y-auto flex flex-col items-center justify-center">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={onFileChange}
        className="hidden"
      />

      {!previewUrl ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="w-full max-w-md border-2 border-dashed border-border-strong hover:border-primary-border bg-surface-sunken hover:bg-primary-soft/40 rounded-lg p-8 flex flex-col items-center justify-center cursor-pointer transition-colors group"
        >
          <div className="w-12 h-12 rounded-md bg-surface-card group-hover:bg-primary-soft flex items-center justify-center text-text-muted group-hover:text-primary-text transition-colors mb-3">
            <Upload className="w-6 h-6" />
          </div>
          <div className="text-sm font-semibold text-text-strong group-hover:text-primary-text">
            点击选择或拖拽图片文件
          </div>
          <div className="text-xs text-text-muted mt-1">
            支持 JPG, PNG, WEBP 高清图片，上传后将存入全局素材库
          </div>
        </div>
      ) : (
        <div className="w-full max-w-md bg-surface-card border border-border-base rounded-lg p-4 flex flex-col gap-4">
          <div className="relative aspect-video w-full rounded-md overflow-hidden bg-surface-media border border-border-base">
            <img
              src={previewUrl}
              alt="Preview"
              onError={e => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
              className="w-full h-full object-cover"
            />
            <button
              type="button"
              onClick={onResetSelection}
              className="absolute top-2 right-2 p-1 bg-media-scrim text-text-on-media rounded-sm cursor-pointer"
              title="重新选择"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-text-muted mb-1">
              素材命名 (存入素材库)
            </label>
            <input
              type="text"
              value={assetName}
              onChange={e => onChangeAssetName(e.target.value)}
              placeholder="输入素材名称..."
              className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-strong outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onResetSelection}
              className="px-3 py-1.5 rounded-md text-xs text-text-muted hover:text-text-strong bg-surface-sunken hover:bg-state-hover border border-border-base cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onSaveUploadedCover}
              disabled={isUploading}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-primary-base hover:bg-primary-hover disabled:opacity-50 text-text-on-primary rounded-md text-xs font-semibold cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isUploading ? '保存并入库中...' : '入库并设为封面'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
