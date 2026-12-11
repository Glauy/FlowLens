/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  AssetRecord,
  AssetType,
  AssetUsage
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { matchOutputImageToWorkflow } from '../../lib/assetAutoMatcher';
import { AssetUploadModal } from './AssetUploadModal';
import { AssignToWorkflowModal } from './AssignToWorkflowModal';
import { MediaViewerModal } from '../MediaViewer';
import { decodeTextAssetContent, getAssetDownloadFilename } from '../../utils/assetUtils';
import {
  MediaTab,
  RoleFilter,
  UsageFilter,
  SortField,
  AssetViewMode,
  ASSET_TYPE_LABELS,
  getMediaKind,
  formatAssetSize
} from './hub/assetMediaUtils';
import { AssetHubHeaderBar } from './hub/AssetHubHeaderBar';
import { AssetHubContent } from './hub/AssetHubItems';
import { AssetHubBanners, AssetEditModal, AssetDeleteConfirmModal } from './hub/AssetHubModals';

interface AssetHubViewProps {
  onOpenWorkflow: (workflowId: string) => void;
  onNavigateToWorkflows: () => void;
  externalSearchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  isUploadModalOpen?: boolean;
  onRequestUpload?: () => void;
  onCloseUploadModal?: () => void;
  onDataChange?: () => void;
  previewAssetExternal?: AssetRecord | null;
  onClearPreviewAsset?: () => void;
  refreshTrigger?: number;
}

export const AssetHubView: React.FC<AssetHubViewProps> = ({
  onOpenWorkflow,
  externalSearchQuery,
  onSearchQueryChange,
  isUploadModalOpen: externalUploadOpen,
  onRequestUpload,
  onCloseUploadModal,
  onDataChange,
  previewAssetExternal,
  onClearPreviewAsset,
  refreshTrigger = 0
}) => {
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [usagesMap, setUsagesMap] = useState<Map<string, AssetUsage[]>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());

  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = onSearchQueryChange || setInternalSearchQuery;

  const [mediaTab, setMediaTab] = useState<MediaTab>('all');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [usageFilter, setUsageFilter] = useState<UsageFilter>('all');
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [viewMode, setViewMode] = useState<AssetViewMode>('grid');

  const [internalUploadOpen, setInternalUploadOpen] = useState(false);
  const isUploadModalOpen = externalUploadOpen !== undefined ? externalUploadOpen : internalUploadOpen;
  const setIsUploadModalOpen = (open: boolean) => {
    if (open) {
      if (onRequestUpload) onRequestUpload();
      else setInternalUploadOpen(true);
      return;
    }
    if (onCloseUploadModal) onCloseUploadModal();
    else setInternalUploadOpen(false);
  };

  const [assigningAsset, setAssigningAsset] = useState<AssetRecord | null>(null);
  const [previewAsset, setPreviewAsset] = useState<AssetRecord | null>(null);
  const [editingAsset, setEditingAsset] = useState<AssetRecord | null>(null);
  const [deletingAsset, setDeletingAsset] = useState<AssetRecord | null>(null);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AssetType>('reference');

  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = React.useRef<HTMLAudioElement | null>(null);
  const smartMatchInputRef = React.useRef<HTMLInputElement | null>(null);
  const [isSmartArchiving, setIsSmartArchiving] = useState(false);
  const [isConfirmingCleanup, setIsConfirmingCleanup] = useState(false);
  const [isCleaningUnused, setIsCleaningUnused] = useState(false);
  const [hubBanner, setHubBanner] = useState<{
    type: 'success' | 'info' | 'warning';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (previewAssetExternal) {
      setPreviewAsset(previewAssetExternal);
      onClearPreviewAsset?.();
    }
  }, [previewAssetExternal, onClearPreviewAsset]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      await StorageService.initialize();
      const [allAssets, usages] = await Promise.all([
        StorageService.getAllAssets(),
        StorageService.getAssetUsagesMap()
      ]);
      setAssets(allAssets);
      setUsagesMap(usages);
    } catch (err: unknown) {
      setHubBanner({
        type: 'warning',
        text:
          err instanceof Error
            ? `素材库读取失败：${err.message}`
            : '素材库读取失败，请检查存储服务后重试。'
      });
    } finally {
      setIsLoading(false);
    }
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
    try {
      await StorageService.updateAsset(updated);
      setEditingAsset(null);
      await loadData();
      onDataChange?.();
    } catch (err: unknown) {
      setHubBanner({
        type: 'warning',
        text: err instanceof Error ? `保存素材失败：${err.message}` : '保存素材失败，请重试。'
      });
    }
  };

  const handleSmartArchiveOutputs = async (files: FileList | null) => {
    if (!files || files.length === 0 || isSmartArchiving) return;
    setIsSmartArchiving(true);
    setHubBanner(null);

    try {
      const workflows = await StorageService.getAllWorkflowSummaries();
      const fileList = Array.from(files);
      let matchedCount = 0;
      let autoCoverCount = 0;
      let unmatchedCount = 0;

      for (const file of fileList) {
        if (file.size > 20 * 1024 * 1024) continue;
        const buffer = await file.arrayBuffer();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('读取图片失败'));
          reader.readAsDataURL(file);
        });
        const dims = await new Promise<{ width?: number; height?: number }>(resolve => {
          const img = new Image();
          img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
          img.onerror = () => resolve({});
          img.src = dataUrl;
        });

        const assetId = `asset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const assetRecord: AssetRecord = {
          id: assetId,
          name: file.name,
          type: 'output',
          mimeType: file.type || 'image/png',
          dataUrl,
          size: file.size,
          width: dims.width,
          height: dims.height,
          createdAt: Date.now()
        };
        await StorageService.saveAsset(assetRecord);

        const match = matchOutputImageToWorkflow(buffer, workflows);
        if (match) {
          matchedCount += 1;
          const existingLinks = await StorageService.getWorkflowAssets(match.workflow.id);
          await StorageService.linkAssetToWorkflow({
            workflowId: match.workflow.id,
            assetId,
            assetType: 'output',
            caption:
              match.matchType === 'exact'
                ? '出图智能归档（精确匹配工作流指纹）'
                : `出图智能归档（拓扑相似度 ${Math.round(match.similarity * 100)}%）`,
            order: existingLinks.length + 1
          });
          if (!match.workflow.coverAssetId) {
            await StorageService.setWorkflowCover(match.workflow.id, assetId, 'cover');
            match.workflow.coverAssetId = assetId;
            autoCoverCount += 1;
          }
        } else {
          unmatchedCount += 1;
        }
      }

      await loadData();
      onDataChange?.();
      setHubBanner({
        type: matchedCount > 0 ? 'success' : 'info',
        text:
          matchedCount > 0
            ? `已智能归档 ${fileList.length} 张出图：自动匹配并关联到工作流 ${matchedCount} 张${
                autoCoverCount > 0 ? `（顺带补齐 ${autoCoverCount} 个工作流封面）` : ''
              }${unmatchedCount > 0 ? `，其余 ${unmatchedCount} 张已存入素材池` : ''}。`
            : `已入库 ${fileList.length} 张图片，但未检测到匹配现有工作流的 ComfyUI 元数据，可手动关联工作流。`
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '归档失败';
      setHubBanner({ type: 'warning', text: `智能归档过程出现异常：${msg}` });
    } finally {
      setIsSmartArchiving(false);
    }
  };

  const unusedAssets = useMemo(() => {
    return assets.filter(a => (usagesMap.get(a.id) || []).length === 0);
  }, [assets, usagesMap]);

  const unusedTotalBytes = useMemo(() => {
    return unusedAssets.reduce((sum, a) => sum + (a.size || 0), 0);
  }, [unusedAssets]);

  const handleConfirmCleanupUnused = async () => {
    if (isCleaningUnused || unusedAssets.length === 0) return;
    setIsCleaningUnused(true);
    try {
      const ids = unusedAssets.map(a => a.id);
      if (playingAudioId && ids.includes(playingAudioId) && audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        setPlayingAudioId(null);
      }
      await StorageService.batchDeleteAssets(ids);
      setIsConfirmingCleanup(false);
      await loadData();
      onDataChange?.();
      setHubBanner({
        type: 'success',
        text: `已安全清理 ${ids.length} 个未引用闲置素材（释放约 ${formatAssetSize(unusedTotalBytes)}）。`
      });
    } finally {
      setIsCleaningUnused(false);
    }
  };

  const stats = useMemo(() => {
    let images = 0;
    let audios = 0;
    let videos = 0;
    let texts = 0;
    let usedCount = 0;

    assets.forEach(a => {
      const kind = getMediaKind(a);
      if (kind === 'video') videos++;
      else if (kind === 'audio') audios++;
      else if (kind === 'text') texts++;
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
        const kind = getMediaKind(a);
        if (mediaTab !== 'all' && kind !== mediaTab) return false;

        if ((mediaTab === 'all' || mediaTab === 'image') && roleFilter !== 'all') {
          if (roleFilter === 'reference' && a.type !== 'reference') return false;
          if (roleFilter === 'input' && a.type !== 'input') return false;
          if (
            roleFilter === 'output' &&
            a.type !== 'output' &&
            a.type !== 'cover' &&
            a.type !== 'showcase'
          ) {
            return false;
          }
        }

        const usages = usagesMap.get(a.id) || [];
        if (usageFilter === 'used' && usages.length === 0) return false;
        if (usageFilter === 'unused' && usages.length > 0) return false;

        if (q) {
          const nameMatch = a.name.toLowerCase().includes(q);
          const typeLabel = (ASSET_TYPE_LABELS[a.type] || a.type).toLowerCase();
          const typeMatch = a.type.toLowerCase().includes(q) || typeLabel.includes(q);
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
  }, [assets, usagesMap, searchQuery, mediaTab, roleFilter, usageFilter, sortField, sortOrder]);

  const hasActiveFilters =
    mediaTab !== 'all' || roleFilter !== 'all' || usageFilter !== 'all' || Boolean(searchQuery);

  const resetAllFilters = () => {
    setMediaTab('all');
    setRoleFilter('all');
    setUsageFilter('all');
    setSearchQuery('');
  };

  const mediaTabs: { key: MediaTab; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: stats.total },
    { key: 'image', label: '图片', count: stats.images },
    { key: 'audio', label: '音频', count: stats.audios },
    { key: 'video', label: '视频', count: stats.videos },
    { key: 'text', label: '文本', count: stats.texts }
  ];

  const markImageFailed = (id: string) => {
    setFailedImages(prev => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-surface-canvas select-none">
      <audio
        ref={audioPlayerRef}
        onEnded={() => setPlayingAudioId(null)}
        onPause={() => setPlayingAudioId(null)}
      />

      <AssetHubHeaderBar
        mediaTabs={mediaTabs}
        mediaTab={mediaTab}
        searchQuery={searchQuery}
        onChangeSearchQuery={setSearchQuery}
        onSelectMediaTab={tab => {
          setMediaTab(tab);
          if (tab !== 'all' && tab !== 'image') {
            setRoleFilter('all');
          }
        }}
        roleFilter={roleFilter}
        onSelectRoleFilter={setRoleFilter}
        smartMatchInputRef={smartMatchInputRef}
        isSmartArchiving={isSmartArchiving}
        onSmartArchiveFiles={files => void handleSmartArchiveOutputs(files)}
        unusedCount={stats.unusedCount}
        usedCount={stats.usedCount}
        isConfirmingCleanup={isConfirmingCleanup}
        onToggleConfirmCleanup={() => setIsConfirmingCleanup(prev => !prev)}
        usageFilter={usageFilter}
        onSelectUsageFilter={setUsageFilter}
        sortField={sortField}
        onChangeSortField={setSortField}
        sortOrder={sortOrder}
        onToggleSortOrder={() => setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'))}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
      />

      <main className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
        <AssetHubBanners
          isConfirmingCleanup={isConfirmingCleanup}
          unusedCount={unusedAssets.length}
          unusedTotalBytes={unusedTotalBytes}
          isCleaningUnused={isCleaningUnused}
          onViewUnused={() => setUsageFilter('unused')}
          onCancelCleanup={() => setIsConfirmingCleanup(false)}
          onConfirmCleanup={() => void handleConfirmCleanupUnused()}
          hubBanner={hubBanner}
          onDismissBanner={() => setHubBanner(null)}
        />

        <AssetHubContent
          isLoading={isLoading}
          viewMode={viewMode}
          filteredAssets={filteredAssets}
          usagesMap={usagesMap}
          playingAudioId={playingAudioId}
          failedImages={failedImages}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={resetAllFilters}
          onOpenUpload={() => setIsUploadModalOpen(true)}
          onPreviewAsset={setPreviewAsset}
          onAssignAsset={setAssigningAsset}
          onOpenWorkflow={onOpenWorkflow}
          onTogglePlayAudio={handleTogglePlayAudio}
          onOpenEdit={handleOpenEdit}
          onDownloadAsset={handleDownloadAsset}
          onDeleteAsset={handleDeleteAsset}
          onMarkImageFailed={markImageFailed}
        />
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

      <AssetEditModal
        editingAsset={editingAsset}
        newName={newName}
        setNewName={setNewName}
        newType={newType}
        setNewType={setNewType}
        onClose={() => setEditingAsset(null)}
        onSave={() => void handleSaveEdit()}
      />

      <AssetDeleteConfirmModal
        deletingAsset={deletingAsset}
        usages={deletingAsset ? usagesMap.get(deletingAsset.id) || [] : []}
        onClose={() => setDeletingAsset(null)}
        onConfirmDelete={() => void executeDeleteAsset()}
      />
    </div>
  );
};
