/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Download,
  Link2,
  Video as VideoIcon,
  Music,
  FileText,
  Image as ImageIcon,
  Calendar,
  HardDrive
} from 'lucide-react';
import { AssetRecord } from '../../types/workflow';
import { VideoPlayerView } from './VideoPlayerView';
import { AudioPlayerView } from './AudioPlayerView';
import { TextViewerView } from './TextViewerView';
import { ImageViewerView } from './ImageViewerView';
import { formatTimeAgo } from '../../utils/date';
import { decodeTextAssetContent, getAssetDownloadFilename } from '../../utils/assetUtils';

interface MediaViewerModalProps {
  isOpen: boolean;
  asset: AssetRecord | null;
  onClose: () => void;
  usagesCount?: number;
  onManageUsages?: (asset: AssetRecord) => void;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({
  isOpen,
  asset,
  onClose,
  usagesCount,
  onManageUsages
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || !asset) return null;

  const isVideo =
    asset.mimeType.startsWith('video/') ||
    asset.type === 'video' ||
    asset.dataUrl.endsWith('.mp4') ||
    asset.dataUrl.endsWith('.webm');

  const isAudio =
    asset.mimeType.startsWith('audio/') ||
    asset.type === 'audio' ||
    asset.dataUrl.endsWith('.wav') ||
    asset.dataUrl.endsWith('.mp3');

  const isText =
    asset.mimeType.startsWith('text/') ||
    asset.type === 'text' ||
    asset.dataUrl.endsWith('.txt') ||
    asset.dataUrl.endsWith('.json');

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation();
    const filename = getAssetDownloadFilename(asset.name, asset.mimeType);
    if (isText && !asset.dataUrl.startsWith('http') && !asset.dataUrl.startsWith('/')) {
      const decoded = decodeTextAssetContent(asset.dataUrl);
      const blob = new Blob([decoded], { type: asset.mimeType || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const a = document.createElement('a');
    a.href = asset.dataUrl;
    a.download = filename;
    a.click();
  };

  const getAssetTypeIcon = () => {
    if (isVideo) return <VideoIcon className="w-4 h-4 text-text-base" />;
    if (isAudio) return <Music className="w-4 h-4 text-text-base" />;
    if (isText) return <FileText className="w-4 h-4 text-text-base" />;
    return <ImageIcon className="w-4 h-4 text-primary-text" />;
  };

  const formatSize = (bytes: number) => {
    if (!bytes) return '未知大小';
    if (bytes > 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / 1024).toFixed(0)} KB`;
  };

  const modalContent = (
    <div
      data-canvas-overlay="true"
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
      onMouseDown={e => e.stopPropagation()}
      onWheel={e => e.stopPropagation()}
    >
      <div
        className="relative w-full max-w-5xl max-h-[92vh] bg-surface-dialog border border-border-base rounded-lg overflow-hidden shadow-dialog flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Top Header Bar */}
        <div className="h-14 px-5 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-surface-sunken border border-border-base flex items-center justify-center shrink-0">
              {getAssetTypeIcon()}
            </div>

            <div className="min-w-0 flex flex-col">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-text-strong truncate max-w-sm sm:max-w-md" title={asset.name}>
                  {asset.name}
                </h3>
                <span className="px-2 py-0.5 rounded-sm text-[10px] font-mono font-semibold bg-surface-sunken text-text-muted border border-border-base uppercase shrink-0">
                  {asset.type}
                </span>
              </div>

              <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-text-muted mt-0.5">
                <span className="flex items-center gap-1">
                  <HardDrive className="w-3 h-3 text-text-subtle" />
                  {formatSize(asset.size)}
                </span>
                <span>·</span>
                <span className="flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-text-subtle" />
                  {formatTimeAgo(asset.createdAt)}
                </span>
                {usagesCount !== undefined && usagesCount > 0 && (
                  <>
                    <span>·</span>
                    <button
                      onClick={() => onManageUsages?.(asset)}
                      className="text-primary-text hover:underline flex items-center gap-1 cursor-pointer font-sans"
                      title="查看引用详情与关联工作流"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>{usagesCount} 处工作流引用</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleDownload}
              className="px-2.5 py-1.5 text-text-base hover:text-text-strong bg-surface-card hover:bg-surface-popover border border-border-base rounded-md transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-medium"
              title="下载素材原文件"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">下载</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
              title="关闭预览 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dedicated Media Darkroom Backdrop */}
        <div className="flex-1 min-h-0 overflow-auto overscroll-contain flex items-center justify-center p-6 bg-surface-media">
          {isVideo ? (
            <VideoPlayerView src={asset.dataUrl} title={asset.name} autoPlay />
          ) : isAudio ? (
            <AudioPlayerView src={asset.dataUrl} title={asset.name} autoPlay />
          ) : isText ? (
            <TextViewerView content={asset.dataUrl} title={asset.name} />
          ) : (
            <ImageViewerView src={asset.dataUrl} alt={asset.name} />
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
