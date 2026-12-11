/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Music,
  Video as VideoIcon,
  FileText,
  Image as ImageIcon,
  Link2,
  Trash2,
  Download,
  Play,
  Pause,
  Edit2,
  FolderOpen,
  ExternalLink
} from 'lucide-react';
import { AssetRecord, AssetUsage } from '../../../types/workflow';
import { decodeTextAssetContent } from '../../../utils/assetUtils';
import {
  AssetViewMode,
  ASSET_TYPE_LABELS,
  getMediaKind,
  formatAssetSize,
  formatCompactDate
} from './assetMediaUtils';

const TextAssetThumbnail: React.FC<{ source: string }> = ({ source }) => {
  const [text, setText] = React.useState(() =>
    source.startsWith('data:') ? decodeTextAssetContent(source) : ''
  );

  React.useEffect(() => {
    if (source.startsWith('data:')) {
      setText(decodeTextAssetContent(source));
      return;
    }
    let cancelled = false;
    void fetch(source)
      .then(res => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(value => {
        if (!cancelled) setText(value);
      })
      .catch(() => {
        if (!cancelled) setText('文本内容读取失败');
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  return (
    <div className="w-full h-full p-3 bg-surface-sunken text-[11px] text-text-muted font-mono overflow-hidden leading-relaxed">
      <div className="text-text-base line-clamp-5 break-words whitespace-pre-wrap">
        {text ? text.slice(0, 220) : '正在读取文本...'}
      </div>
    </div>
  );
};

interface AssetHubContentProps {
  isLoading: boolean;
  viewMode: AssetViewMode;
  filteredAssets: AssetRecord[];
  usagesMap: Map<string, AssetUsage[]>;
  playingAudioId: string | null;
  failedImages: Set<string>;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onOpenUpload: () => void;
  onPreviewAsset: (asset: AssetRecord) => void;
  onAssignAsset: (asset: AssetRecord) => void;
  onOpenWorkflow: (workflowId: string) => void;
  onTogglePlayAudio: (asset: AssetRecord) => void;
  onOpenEdit: (asset: AssetRecord, e: React.MouseEvent) => void;
  onDownloadAsset: (asset: AssetRecord, e: React.MouseEvent) => void;
  onDeleteAsset: (asset: AssetRecord, e: React.MouseEvent) => void;
  onMarkImageFailed: (id: string) => void;
}

export const AssetHubContent: React.FC<AssetHubContentProps> = ({
  isLoading,
  viewMode,
  filteredAssets,
  usagesMap,
  playingAudioId,
  failedImages,
  hasActiveFilters,
  onResetFilters,
  onOpenUpload,
  onPreviewAsset,
  onAssignAsset,
  onOpenWorkflow,
  onTogglePlayAudio,
  onOpenEdit,
  onDownloadAsset,
  onDeleteAsset,
  onMarkImageFailed
}) => {
  if (isLoading) {
    return viewMode === 'grid' ? (
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {Array.from({ length: 10 }).map((_, idx) => (
          <div key={idx} className="bg-surface-card border border-border-base rounded-lg overflow-hidden animate-pulse">
            <div className="aspect-video w-full bg-surface-sunken" />
            <div className="p-3 space-y-2">
              <div className="h-3.5 w-3/4 bg-surface-sunken rounded-sm" />
              <div className="h-3 w-1/2 bg-surface-sunken rounded-sm" />
            </div>
          </div>
        ))}
      </div>
    ) : (
      <div className="bg-surface-card border border-border-base rounded-lg divide-y divide-border-subtle">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="px-4 py-3 flex items-center gap-4 animate-pulse">
            <div className="w-12 h-8 rounded-sm bg-surface-sunken shrink-0" />
            <div className="h-3.5 w-48 bg-surface-sunken rounded-sm" />
            <div className="ml-auto h-3 w-20 bg-surface-sunken rounded-sm" />
          </div>
        ))}
      </div>
    );
  }

  if (filteredAssets.length === 0) {
    return (
      <div className="h-72 flex flex-col items-center justify-center text-center text-text-muted">
        <div className="w-11 h-11 rounded-lg bg-surface-card border border-border-base flex items-center justify-center mb-3">
          <FolderOpen className="w-5 h-5 text-text-subtle" />
        </div>
        <h3 className="text-sm font-semibold text-text-strong">
          {hasActiveFilters ? '没有符合当前筛选条件的素材' : '素材库暂无内容'}
        </h3>
        <p className="text-xs text-text-muted max-w-sm mt-1 leading-relaxed">
          {hasActiveFilters
            ? '可调整筛选维度或清空搜索关键词，查看全部已入库资产。'
            : '上传常用参考图、线稿底图、音频或提示词，即可在多个工作流中无损复用。'}
        </p>
        <div className="flex items-center gap-2 mt-4">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="h-8 px-3 bg-surface-card hover:bg-state-hover border border-border-base text-text-strong rounded-md text-xs font-medium cursor-pointer transition-colors"
            >
              清空筛选
            </button>
          )}
          <button
            type="button"
            onClick={onOpenUpload}
            className="h-8 px-3.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-medium cursor-pointer transition-colors"
          >
            上传素材入库
          </button>
        </div>
      </div>
    );
  }

  if (viewMode === 'grid') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {filteredAssets.map(asset => {
          const usages = usagesMap.get(asset.id) || [];
          const isCoverForAny = usages.some(u => u.isCover);
          const kind = getMediaKind(asset);
          const isPlaying = playingAudioId === asset.id;
          const imgFailed = failedImages.has(asset.id);
          const roleLabel = ASSET_TYPE_LABELS[asset.type] || asset.type;

          return (
            <article
              key={asset.id}
              onClick={() => onPreviewAsset(asset)}
              className="group relative bg-surface-card border border-border-base hover:border-border-strong shadow-card hover:shadow-popover rounded-lg overflow-hidden flex flex-col transition-[border-color,box-shadow] duration-150 cursor-pointer"
            >
              <div className="relative aspect-video w-full bg-surface-sunken overflow-hidden flex items-center justify-center border-b border-border-subtle">
                {kind === 'audio' ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-surface-sunken">
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onTogglePlayAudio(asset);
                      }}
                      className="w-10 h-10 rounded-full bg-primary-base hover:bg-primary-hover text-text-on-primary flex items-center justify-center transition-colors cursor-pointer"
                      aria-label={isPlaying ? '暂停试听' : '点击试听音频'}
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                    </button>
                    <span className="text-[11px] text-text-muted mt-2 font-medium">
                      {isPlaying ? '播放中' : '试听音频'}
                    </span>
                  </div>
                ) : kind === 'video' ? (
                  <div className="w-full h-full relative bg-surface-media flex items-center justify-center">
                    <video
                      src={asset.dataUrl}
                      className="w-full h-full object-cover"
                      muted
                      loop
                      playsInline
                      onMouseEnter={e => {
                        try {
                          (e.target as HTMLVideoElement).play();
                        } catch {}
                      }}
                      onMouseLeave={e => {
                        try {
                          const v = e.target as HTMLVideoElement;
                          v.pause();
                          v.currentTime = 0;
                        } catch {}
                      }}
                    />
                    <span className="absolute bottom-2 left-2 px-1.5 py-0.5 bg-media-scrim rounded-sm text-[10px] text-text-on-media flex items-center gap-1">
                      <VideoIcon className="w-2.5 h-2.5" />
                      <span>视频</span>
                    </span>
                  </div>
                ) : kind === 'text' ? (
                  <TextAssetThumbnail source={asset.dataUrl} />
                ) : imgFailed ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-text-subtle p-3">
                    <ImageIcon className="w-6 h-6 opacity-50" />
                    <span className="text-[11px] truncate max-w-full">{asset.name}</span>
                  </div>
                ) : (
                  <img
                    src={asset.dataUrl}
                    alt={asset.name}
                    referrerPolicy="no-referrer"
                    onError={() => onMarkImageFailed(asset.id)}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    loading="lazy"
                  />
                )}

                {isCoverForAny && (
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-sm text-[10px] font-medium bg-media-scrim text-text-on-media">
                    封面
                  </span>
                )}

                <div
                  onClick={e => e.stopPropagation()}
                  className="absolute top-2 right-2 z-10 flex items-center gap-0.5 p-0.5 rounded-md bg-surface-popover/95 backdrop-blur-md border border-border-base shadow-card opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                >
                  <button
                    type="button"
                    onClick={() => onAssignAsset(asset)}
                    className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-primary-text hover:bg-state-hover transition-colors cursor-pointer"
                    title="关联工作流 / 设为封面"
                    aria-label="关联工作流"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={e => onOpenEdit(asset, e)}
                    className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                    title="修改名称与分类"
                    aria-label="修改名称与分类"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={e => onDownloadAsset(asset, e)}
                    className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                    title="下载原文件"
                    aria-label="下载原文件"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={e => onDeleteAsset(asset, e)}
                    className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-status-danger-text hover:bg-status-danger-soft transition-colors cursor-pointer"
                    title="删除素材"
                    aria-label="删除素材"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="px-3 py-2.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <h4
                    className="text-[13px] font-medium text-text-strong group-hover:text-primary-text transition-colors truncate"
                    title={asset.name}
                  >
                    {asset.name}
                  </h4>
                  <span className="text-[11px] text-text-subtle shrink-0">{roleLabel}</span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted font-mono tabular-nums">
                  <span className="truncate">
                    {formatAssetSize(asset.size)} · {formatCompactDate(asset.createdAt)}
                  </span>
                  {usages.length > 0 ? (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onAssignAsset(asset);
                      }}
                      className="inline-flex items-center gap-1 text-primary-text hover:underline font-sans font-medium shrink-0 cursor-pointer"
                      title={`已被 ${usages.length} 个工作流引用，点击查看或管理`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span className="tabular-nums">{usages.length}</span>
                    </button>
                  ) : (
                    <span className="text-text-subtle font-sans">未引用</span>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <div className="bg-surface-card border border-border-base rounded-lg overflow-hidden">
      <div className="grid grid-cols-[minmax(0,2fr)_88px_minmax(0,1.4fr)_84px_76px_124px] items-center gap-3 px-4 h-9 bg-surface-sunken border-b border-border-base text-[11px] font-medium text-text-muted">
        <span>素材名称</span>
        <span>分类</span>
        <span>引用工作流</span>
        <span className="text-right">大小</span>
        <span className="text-right">入库</span>
        <span className="text-right">操作</span>
      </div>

      <div className="divide-y divide-border-subtle">
        {filteredAssets.map(asset => {
          const usages = usagesMap.get(asset.id) || [];
          const kind = getMediaKind(asset);
          const imgFailed = failedImages.has(asset.id);
          const isPlaying = playingAudioId === asset.id;

          return (
            <div
              key={asset.id}
              onClick={() => onPreviewAsset(asset)}
              className="grid grid-cols-[minmax(0,2fr)_88px_minmax(0,1.4fr)_84px_76px_124px] items-center gap-3 px-4 py-2.5 hover:bg-state-hover transition-colors cursor-pointer group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-7 rounded-sm bg-surface-sunken border border-border-subtle overflow-hidden flex items-center justify-center shrink-0">
                  {kind === 'audio' ? (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onTogglePlayAudio(asset);
                      }}
                      className="w-full h-full flex items-center justify-center text-primary-text hover:bg-primary-soft cursor-pointer"
                      title={isPlaying ? '暂停' : '试听'}
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Music className="w-3.5 h-3.5" />}
                    </button>
                  ) : kind === 'video' ? (
                    <VideoIcon className="w-3.5 h-3.5 text-text-muted" />
                  ) : kind === 'text' ? (
                    <FileText className="w-3.5 h-3.5 text-text-muted" />
                  ) : imgFailed ? (
                    <ImageIcon className="w-3.5 h-3.5 text-text-subtle" />
                  ) : (
                    <img
                      src={asset.dataUrl}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      onError={() => onMarkImageFailed(asset.id)}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  )}
                </div>
                <span
                  className="text-[13px] font-medium text-text-strong group-hover:text-primary-text truncate transition-colors"
                  title={asset.name}
                >
                  {asset.name}
                </span>
              </div>

              <span className="text-xs text-text-muted truncate">
                {ASSET_TYPE_LABELS[asset.type] || asset.type}
              </span>

              <div className="flex items-center gap-2 min-w-0 text-xs">
                {usages.length === 0 ? (
                  <span className="text-text-subtle">未引用</span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenWorkflow(usages[0].workflowId);
                      }}
                      className="inline-flex items-center gap-1 text-text-base hover:text-primary-text truncate cursor-pointer transition-colors"
                      title={`打开工作流：${usages[0].workflowName}`}
                    >
                      <span className="truncate">{usages[0].workflowName}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                    </button>
                    {usages.length > 1 && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onAssignAsset(asset);
                        }}
                        className="text-[11px] font-mono tabular-nums text-primary-text hover:underline shrink-0 cursor-pointer"
                      >
                        +{usages.length - 1}
                      </button>
                    )}
                  </>
                )}
              </div>

              <span className="text-xs font-mono tabular-nums text-text-muted text-right">
                {formatAssetSize(asset.size)}
              </span>

              <span className="text-xs font-mono tabular-nums text-text-subtle text-right">
                {formatCompactDate(asset.createdAt)}
              </span>

              <div onClick={e => e.stopPropagation()} className="flex items-center justify-end gap-0.5">
                <button
                  type="button"
                  onClick={() => onAssignAsset(asset)}
                  className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-primary-text hover:bg-surface-card transition-colors cursor-pointer"
                  title="关联工作流 / 设为封面"
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={e => onOpenEdit(asset, e)}
                  className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-text-strong hover:bg-surface-card transition-colors cursor-pointer"
                  title="修改名称与分类"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={e => onDownloadAsset(asset, e)}
                  className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-text-strong hover:bg-surface-card transition-colors cursor-pointer"
                  title="下载原文件"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={e => onDeleteAsset(asset, e)}
                  className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-status-danger-text hover:bg-status-danger-soft transition-colors cursor-pointer"
                  title="删除素材"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
