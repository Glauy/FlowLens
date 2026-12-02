/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Music,
  Video as VideoIcon,
  FileText,
  Star,
  Link2,
  Trash2,
  Download,
  Maximize2,
  Play,
  Pause,
  ArrowUpDown,
  Edit2,
  RefreshCw,
  FolderOpen,
  AlertTriangle
} from 'lucide-react';
import {
  AssetRecord,
  AssetType,
  AssetUsage
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { AssetUploadModal } from './AssetUploadModal';
import { AssignToWorkflowModal } from './AssignToWorkflowModal';
import { MediaViewerModal } from '../MediaViewer';
import { decodeTextAssetContent, getAssetDownloadFilename } from '../../utils/assetUtils';

interface AssetHubViewProps {
  onOpenWorkflow: (workflowId: string) => void;
  onNavigateToWorkflows: () => void;
  externalSearchQuery?: string;
  isUploadModalOpen?: boolean;
  onCloseUploadModal?: () => void;
  onDataChange?: () => void;
  previewAssetExternal?: AssetRecord | null;
  onClearPreviewAsset?: () => void;
  refreshTrigger?: number;
}

type FilterCategory = 'all' | 'image' | 'reference' | 'input' | 'output' | 'audio' | 'video' | 'text';
type UsageFilter = 'all' | 'used' | 'unused';
type SortField = 'createdAt' | 'usages' | 'size' | 'name';

export const AssetHubView: React.FC<AssetHubViewProps> = ({
  onOpenWorkflow,
  externalSearchQuery,
  isUploadModalOpen: externalUploadOpen,
  onCloseUploadModal,
  onDataChange,
  previewAssetExternal,
  onClearPreviewAsset,
  refreshTrigger = 0
}) => {
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [usagesMap, setUsagesMap] = useState<Map<string, AssetUsage[]>>(new Map());
  const [isLoading, setIsLoading] = useState(true);

  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = setInternalSearchQuery;

  const [categoryFilter, setCategoryFilter] = useState<FilterCategory>('all');
  const [usageFilter, setUsageFilter] = useState<UsageFilter>('all');
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const [internalUploadOpen, setInternalUploadOpen] = useState(false);
  const isUploadModalOpen = externalUploadOpen !== undefined ? externalUploadOpen : internalUploadOpen;
  const setIsUploadModalOpen = (open: boolean) => {
    if (onCloseUploadModal && !open) {
      onCloseUploadModal();
    } else {
      setInternalUploadOpen(open);
    }
  };
  const [assigningAsset, setAssigningAsset] = useState<AssetRecord | null>(null);
  const [previewAsset, setPreviewAsset] = useState<AssetRecord | null>(null);
  const [editingAsset, setEditingAsset] = useState<AssetRecord | null>(null);
  const [deletingAsset, setDeletingAsset] = useState<AssetRecord | null>(null);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AssetType>('reference');

  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = React.useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (previewAssetExternal) {
      setPreviewAsset(previewAssetExternal);
      onClearPreviewAsset?.();
    }
  }, [previewAssetExternal, onClearPreviewAsset]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    await StorageService.initialize();

    const [allAssets, usages] = await Promise.all([
      StorageService.getAllAssets(),
      StorageService.getAssetUsagesMap()
    ]);

    setAssets(allAssets);
    setUsagesMap(usages);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTrigger]);

  useEffect(() => {
    return () => {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
    };
  }, []);

  useEffect(() => {
    if (!editingAsset && !deletingAsset) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setEditingAsset(null);
        setDeletingAsset(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingAsset, deletingAsset]);

  const handleTogglePlayAudio = (asset: AssetRecord) => {
    if (playingAudioId === asset.id) {
      audioPlayerRef.current?.pause();
      setPlayingAudioId(null);
    } else {
      setPlayingAudioId(asset.id);
      if (audioPlayerRef.current) {
        audioPlayerRef.current.src = asset.dataUrl;
        audioPlayerRef.current.play().catch(() => setPlayingAudioId(null));
      }
    }
  };

  const handleDeleteAsset = (asset: AssetRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingAsset(asset);
  };

  const executeDeleteAsset = async () => {
    if (!deletingAsset) return;
    if (playingAudioId === deletingAsset.id && audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setPlayingAudioId(null);
    }
    await StorageService.deleteAsset(deletingAsset.id);
    setDeletingAsset(null);
    await loadData();
    onDataChange?.();
  };

  const handleDownloadAsset = (asset: AssetRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    const filename = getAssetDownloadFilename(asset.name, asset.mimeType);
    const isTxt =
      asset.mimeType.startsWith('text/') ||
      asset.type === 'text' ||
      asset.dataUrl.endsWith('.txt') ||
      asset.dataUrl.endsWith('.json');

    if (isTxt && !asset.dataUrl.startsWith('http') && !asset.dataUrl.startsWith('/')) {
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

  const handleOpenEdit = (asset: AssetRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingAsset(asset);
    setNewName(asset.name);
    setNewType(asset.type);
  };

  const handleSaveEdit = async () => {
    if (!editingAsset) return;
    const updated: AssetRecord = {
      ...editingAsset,
      name: newName.trim() || editingAsset.name,
      type: newType
    };
    await StorageService.updateAsset(updated);
    setEditingAsset(null);
    await loadData();
    onDataChange?.();
  };

  const stats = useMemo(() => {
    let images = 0;
    let audios = 0;
    let videos = 0;
    let texts = 0;
    let usedCount = 0;

    assets.forEach(a => {
      const isVid =
        a.mimeType.startsWith('video/') ||
        a.type === 'video' ||
        a.dataUrl.endsWith('.mp4') ||
        a.dataUrl.endsWith('.webm');
      const isAud =
        a.mimeType.startsWith('audio/') ||
        a.type === 'audio' ||
        a.dataUrl.endsWith('.wav') ||
        a.dataUrl.endsWith('.mp3');
      const isTxt =
        a.mimeType.startsWith('text/') ||
        a.type === 'text' ||
        a.dataUrl.endsWith('.txt');

      if (isVid) videos++;
      else if (isAud) audios++;
      else if (isTxt) texts++;
      else images++;

      if ((usagesMap.get(a.id) || []).length > 0) usedCount++;
    });

    return {
      total: assets.length,
      images,
      audios,
      videos,
      texts,
      usedCount,
      unusedCount: assets.length - usedCount
    };
  }, [assets, usagesMap]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return assets
      .filter(a => {
        const isVid =
          a.mimeType.startsWith('video/') ||
          a.type === 'video' ||
          a.dataUrl.endsWith('.mp4') ||
          a.dataUrl.endsWith('.webm');
        const isAud =
          a.mimeType.startsWith('audio/') ||
          a.type === 'audio' ||
          a.dataUrl.endsWith('.wav') ||
          a.dataUrl.endsWith('.mp3');
        const isTxt =
          a.mimeType.startsWith('text/') ||
          a.type === 'text' ||
          a.dataUrl.endsWith('.txt');

        if (categoryFilter === 'image') {
          if (isVid || isAud || isTxt) return false;
        } else if (categoryFilter === 'reference') {
          if (a.type !== 'reference') return false;
        } else if (categoryFilter === 'input') {
          if (a.type !== 'input') return false;
        } else if (categoryFilter === 'output') {
          if (a.type !== 'output' && a.type !== 'cover' && a.type !== 'showcase') return false;
        } else if (categoryFilter === 'audio') {
          if (!isAud) return false;
        } else if (categoryFilter === 'video') {
          if (!isVid) return false;
        } else if (categoryFilter === 'text') {
          if (!isTxt) return false;
        }

        const usages = usagesMap.get(a.id) || [];
        if (usageFilter === 'used' && usages.length === 0) return false;
        if (usageFilter === 'unused' && usages.length > 0) return false;

        if (q) {
          const nameMatch = a.name.toLowerCase().includes(q);
          const typeMatch = a.type.toLowerCase().includes(q);
          const wfMatch = usages.some(u => u.workflowName.toLowerCase().includes(q));
          if (!nameMatch && !typeMatch && !wfMatch) return false;
        }

        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortField === 'createdAt') diff = b.createdAt - a.createdAt;
        else if (sortField === 'usages') {
          const uA = (usagesMap.get(a.id) || []).length;
          const uB = (usagesMap.get(b.id) || []).length;
          diff = uB - uA;
        } else if (sortField === 'size') diff = (b.size || 0) - (a.size || 0);
        else if (sortField === 'name') diff = a.name.localeCompare(b.name);
        return sortOrder === 'desc' ? diff : -diff;
      });
  }, [assets, usagesMap, searchQuery, categoryFilter, usageFilter, sortField, sortOrder]);

  const categoryTabClass = (active: boolean) =>
    `px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer border ${
      active
        ? 'bg-primary-soft text-primary-text border-primary-border'
        : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
    }`;

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-surface-canvas select-none">
      <audio
        ref={audioPlayerRef}
        onEnded={() => setPlayingAudioId(null)}
        onPause={() => setPlayingAudioId(null)}
      />

      {/* Secondary Controls & Category Filter Bar */}
      <div className="px-6 py-3 border-b border-border-subtle bg-surface-sidebar flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <button onClick={() => setCategoryFilter('all')} className={categoryTabClass(categoryFilter === 'all')}>
            <span>全部</span>
            <span className="font-mono tabular-nums text-[11px] opacity-80">({stats.total})</span>
          </button>

          <button onClick={() => setCategoryFilter('reference')} className={categoryTabClass(categoryFilter === 'reference')}>
            <span>参考垫图 / 肖像</span>
          </button>

          <button onClick={() => setCategoryFilter('input')} className={categoryTabClass(categoryFilter === 'input')}>
            <span>输入底图 / 线稿</span>
          </button>

          <button onClick={() => setCategoryFilter('output')} className={categoryTabClass(categoryFilter === 'output')}>
            <span>输出成果 / 封面</span>
          </button>

          <button onClick={() => setCategoryFilter('audio')} className={categoryTabClass(categoryFilter === 'audio')}>
            <Music className="w-3 h-3" />
            <span>音频 ({stats.audios})</span>
          </button>

          <button onClick={() => setCategoryFilter('video')} className={categoryTabClass(categoryFilter === 'video')}>
            <VideoIcon className="w-3 h-3" />
            <span>视频 ({stats.videos})</span>
          </button>

          <button onClick={() => setCategoryFilter('text')} className={categoryTabClass(categoryFilter === 'text')}>
            <FileText className="w-3 h-3" />
            <span>提示词配置 ({stats.texts})</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          {/* Usage Status Filter */}
          <div className="flex items-center gap-1 bg-surface-sunken p-1 border border-border-base rounded-md text-xs">
            <button
              onClick={() => setUsageFilter('all')}
              className={`px-2 py-1 rounded-sm transition-colors cursor-pointer ${
                usageFilter === 'all' ? 'bg-surface-card text-text-strong font-medium' : 'text-text-muted hover:text-text-strong'
              }`}
            >
              全部
            </button>
            <button
              onClick={() => setUsageFilter('used')}
              className={`px-2 py-1 rounded-sm transition-colors flex items-center gap-1 cursor-pointer ${
                usageFilter === 'used'
                  ? 'bg-primary-soft text-primary-text font-medium'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="仅看被工作流引用的素材"
            >
              <Link2 className="w-3 h-3" />
              <span className="tabular-nums">已引用 ({stats.usedCount})</span>
            </button>
            <button
              onClick={() => setUsageFilter('unused')}
              className={`px-2 py-1 rounded-sm transition-colors cursor-pointer ${
                usageFilter === 'unused' ? 'bg-surface-card text-text-strong font-medium' : 'text-text-muted hover:text-text-strong'
              }`}
              title="未被任何工作流引用的闲置素材"
            >
              <span className="tabular-nums">未引用 ({stats.unusedCount})</span>
            </button>
          </div>

          {/* Sort Selector */}
          <div className="flex items-center gap-1.5 bg-surface-sunken border border-border-base rounded-md px-2.5 py-1 text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-text-muted" />
            <select
              value={sortField}
              onChange={e => setSortField(e.target.value as SortField)}
              className="bg-transparent text-text-base outline-none cursor-pointer"
            >
              <option value="createdAt">最新入库</option>
              <option value="usages">最多引用</option>
              <option value="size">文件大小</option>
              <option value="name">素材名称</option>
            </select>
            <button
              onClick={() => setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'))}
              className="text-text-muted hover:text-text-strong cursor-pointer px-1"
              title={sortOrder === 'desc' ? '降序排列' : '升序排列'}
            >
              {sortOrder === 'desc' ? '↓' : '↑'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Asset Grid Content */}
      <main className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="h-64 flex flex-col items-center justify-center text-xs text-text-muted font-mono gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-primary-text" />
            <span>正在加载全局素材库...</span>
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center text-text-muted">
            <div className="w-12 h-12 rounded-lg bg-surface-card border border-border-base flex items-center justify-center mb-3">
              <FolderOpen className="w-6 h-6 text-text-subtle" />
            </div>
            <h3 className="text-sm font-semibold text-text-strong">素材库暂无匹配内容</h3>
            <p className="text-xs text-text-muted max-w-sm mt-1">
              可以调整筛选条件，或者点击右上角「上传素材入库」添加常用参考图、线稿底图或音频素材。
            </p>
            {(categoryFilter !== 'all' || usageFilter !== 'all' || searchQuery) && (
              <button
                onClick={() => {
                  setCategoryFilter('all');
                  setUsageFilter('all');
                  setSearchQuery('');
                }}
                className="mt-3 px-3 py-1.5 bg-surface-card hover:bg-surface-popover border border-border-base text-primary-text rounded-md text-xs font-medium cursor-pointer transition-colors"
              >
                清空当前筛选条件
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {filteredAssets.map(asset => {
              const usages = usagesMap.get(asset.id) || [];
              const isCoverForAny = usages.some(u => u.isCover);
              const isAudio =
                asset.mimeType.startsWith('audio/') ||
                asset.type === 'audio' ||
                asset.dataUrl.endsWith('.wav') ||
                asset.dataUrl.endsWith('.mp3');
              const isVideo =
                asset.mimeType.startsWith('video/') ||
                asset.type === 'video' ||
                asset.dataUrl.endsWith('.mp4') ||
                asset.dataUrl.endsWith('.webm');
              const isText =
                asset.mimeType.startsWith('text/') ||
                asset.type === 'text' ||
                asset.dataUrl.endsWith('.txt');
              const isPlaying = playingAudioId === asset.id;

              return (
                <div
                  key={asset.id}
                  onClick={() => setPreviewAsset(asset)}
                  className="group relative bg-surface-card border border-border-base hover:border-border-strong shadow-card rounded-lg overflow-hidden flex flex-col transition-colors cursor-pointer"
                >
                  {/* Media Preview Box */}
                  <div className="relative aspect-video w-full bg-surface-sunken overflow-hidden flex items-center justify-center border-b border-border-subtle">
                    {isAudio ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-surface-sunken">
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            handleTogglePlayAudio(asset);
                          }}
                          className="w-11 h-11 rounded-full bg-primary-base hover:bg-primary-hover text-text-on-primary flex items-center justify-center transition-colors cursor-pointer"
                        >
                          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                        </button>
                        <span className="text-[11px] text-text-muted mt-2 font-medium">
                          {isPlaying ? '播放中...' : '点击试听音频'}
                        </span>
                      </div>
                    ) : isVideo ? (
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
                        <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-media-scrim rounded-sm text-[10px] text-text-on-media flex items-center gap-1 border border-border-on-media">
                          <VideoIcon className="w-3 h-3 text-text-on-media-muted" />
                          <span>视频</span>
                        </div>
                      </div>
                    ) : isText ? (
                      <div className="w-full h-full p-3 bg-surface-sunken text-[10px] text-text-muted font-mono overflow-hidden leading-relaxed">
                        <div className="text-text-subtle mb-1 flex items-center gap-1 font-sans">
                          <FileText className="w-3 h-3 text-text-muted shrink-0" />
                          <span>提示词 / 配置文本</span>
                        </div>
                        <div className="text-text-base line-clamp-4 break-words whitespace-pre-wrap">
                          {decodeTextAssetContent(asset.dataUrl).slice(0, 180)}
                        </div>
                      </div>
                    ) : (
                      <img
                        src={asset.dataUrl}
                        alt={asset.name}
                        onError={e => {
                          (e.currentTarget as HTMLElement).style.display = 'none';
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                    )}

                    {/* Top Overlay Badges */}
                    <div className="absolute top-2 left-2 flex items-center gap-1.5 z-10">
                      <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-medium bg-media-scrim text-text-on-media border border-border-on-media uppercase">
                        {asset.type}
                      </span>
                      {isCoverForAny && (
                        <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-semibold bg-primary-base text-text-on-primary flex items-center gap-1">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          <span>封面</span>
                        </span>
                      )}
                    </div>

                    {/* Hover Actions Bar */}
                    <div className="absolute inset-0 bg-scrim opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          setPreviewAsset(asset);
                        }}
                        className="p-2 bg-surface-popover hover:bg-surface-dialog border border-border-base text-text-strong rounded-md cursor-pointer transition-colors"
                        title="查看高清预览与播放"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>

                      <button
                        onClick={e => {
                          e.stopPropagation();
                          setAssigningAsset(asset);
                        }}
                        className="p-2 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md cursor-pointer transition-colors"
                        title="设为工作流封面 / 关联工作流"
                      >
                        <Link2 className="w-4 h-4" />
                      </button>

                      <button
                        onClick={e => handleDownloadAsset(asset, e)}
                        className="p-2 bg-surface-popover hover:bg-surface-dialog border border-border-base text-text-strong rounded-md cursor-pointer transition-colors"
                        title="下载原文件"
                      >
                        <Download className="w-4 h-4" />
                      </button>

                      <button
                        onClick={e => handleDeleteAsset(asset, e)}
                        className="p-2 bg-surface-popover hover:bg-status-danger-base border border-border-base text-text-muted hover:text-status-danger-on rounded-md cursor-pointer transition-colors"
                        title="从素材库删除"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Body Info */}
                  <div className="p-3 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <h4
                          className="text-xs font-semibold text-text-strong group-hover:text-primary-text transition-colors truncate"
                          title={asset.name}
                        >
                          {asset.name}
                        </h4>
                        <button
                          onClick={e => handleOpenEdit(asset, e)}
                          className="opacity-0 group-hover:opacity-100 p-1 hover:text-primary-text text-text-muted cursor-pointer transition-opacity"
                          title="修改名称/分类"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-text-muted font-mono tabular-nums mt-1">
                        <div className="flex items-center gap-1.5">
                          <span>
                            {asset.size
                              ? asset.size > 1024 * 1024
                                ? `${(asset.size / (1024 * 1024)).toFixed(1)} MB`
                                : `${(asset.size / 1024).toFixed(0)} KB`
                              : '示例素材'}
                          </span>
                          <span>·</span>
                          <span>{new Date(asset.createdAt).toLocaleDateString()}</span>
                        </div>
                        {usages.length > 0 && (
                          <span
                            className="flex items-center gap-1 text-primary-text text-[11px]"
                            title={`已在 ${usages.length} 个工作流中引用`}
                          >
                            <Link2 className="w-2.5 h-2.5" />
                            <span>{usages.length}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <AssetUploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSuccess={() => {
          loadData();
          onDataChange?.();
        }}
      />

      {assigningAsset && (
        <AssignToWorkflowModal
          asset={assigningAsset}
          isOpen={true}
          onClose={() => setAssigningAsset(null)}
          onSuccess={loadData}
          onOpenWorkflow={onOpenWorkflow}
        />
      )}

      <MediaViewerModal
        isOpen={Boolean(previewAsset)}
        asset={previewAsset}
        onClose={() => setPreviewAsset(null)}
        usagesCount={previewAsset ? (usagesMap.get(previewAsset.id) || []).length : 0}
        onManageUsages={asset => setAssigningAsset(asset)}
      />

      {editingAsset && (
        <div
          className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingAsset(null)}
        >
          <div
            className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg p-5 shadow-dialog text-text-base"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-text-strong mb-4">修改素材信息</h3>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-text-muted mb-1">素材名称</label>
                <input
                  type="text"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-strong outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-text-muted mb-1">素材用途分类</label>
                <select
                  value={newType}
                  onChange={e => setNewType(e.target.value as AssetType)}
                  className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-strong outline-none cursor-pointer"
                >
                  <option value="reference">参考垫图 (Reference)</option>
                  <option value="cover">封面图 (Cover)</option>
                  <option value="showcase">效果示例 (Showcase)</option>
                  <option value="input">输入底图/线稿 (Input)</option>
                  <option value="output">生成成果 (Output)</option>
                  <option value="comparison">对比样张 (Comparison)</option>
                  <option value="audio">音频伴奏 (Audio)</option>
                  <option value="video">视频 (Video)</option>
                  <option value="text">提示词/配置 (Text)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-5">
              <button
                onClick={() => setEditingAsset(null)}
                className="px-3 py-1.5 rounded-md text-xs text-text-muted hover:text-text-strong bg-surface-card hover:bg-surface-popover border border-border-base cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={handleSaveEdit}
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer"
              >
                保存修改
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingAsset && (
        <div
          className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDeletingAsset(null)}
        >
          <div
            className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg p-5 shadow-dialog space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-md bg-status-danger-soft border border-status-danger-border flex items-center justify-center text-status-danger-text shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-text-strong">彻底删除素材资产</h3>
                <p className="text-xs text-text-base font-medium truncate mt-1">
                  &ldquo;{deletingAsset.name}&rdquo;
                </p>
                {(usagesMap.get(deletingAsset.id) || []).length > 0 ? (
                  <div className="mt-2 p-2.5 bg-status-warning-soft border border-status-warning-border rounded-md text-[11px] text-status-warning-text leading-relaxed flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      该素材已被 {(usagesMap.get(deletingAsset.id) || []).length} 个工作流引用，删除后相关引用与展示封面将被同步解除。
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-text-muted mt-1 leading-relaxed">
                    确定要从全局素材库彻底删除该文件吗？此操作无法撤销。
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
              <button
                onClick={() => setDeletingAsset(null)}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-surface-card hover:bg-surface-popover border border-border-base text-text-base transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={executeDeleteAsset}
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-status-danger-base hover:bg-status-danger-hover text-status-danger-on transition-colors cursor-pointer"
              >
                彻底删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
