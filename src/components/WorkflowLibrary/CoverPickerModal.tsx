/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { X, Upload, Image as ImageIcon, Trash2, Layers } from 'lucide-react';
import { AssetRecord, WorkflowPreviewMode, WorkflowSummaryRecord } from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { usePreferences } from '../../lib/preferences';
import { CoverAssetLibraryTab } from './cover/CoverAssetLibraryTab';
import { CoverUploadTab } from './cover/CoverUploadTab';

interface CoverPickerModalProps {
  workflow: WorkflowSummaryRecord;
  onSelectCover: (assetId: string | null, previewMode?: WorkflowPreviewMode) => Promise<void>;
  onUpdatePreviewMode?: (previewMode: WorkflowPreviewMode) => Promise<void>;
  onClose: () => void;
  onOpenAssetHub?: () => void;
}

export const CoverPickerModal: React.FC<CoverPickerModalProps> = ({
  workflow,
  onSelectCover,
  onUpdatePreviewMode,
  onClose,
  onOpenAssetHub
}) => {
  const { preferences } = usePreferences();
  const [activeTab, setActiveTab] = useState<'library' | 'upload'>('library');
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [assetUsages, setAssetUsages] = useState<Map<string, number>>(new Map());
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'cover' | 'reference' | 'input'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [selectedCoverId, setSelectedCoverId] = useState<string | null>(workflow.coverAssetId || null);
  const [selectedPreviewMode, setSelectedPreviewMode] = useState<WorkflowPreviewMode>(
    workflow.previewMode || 'inherit'
  );
  const [isSettingCover, setIsSettingCover] = useState(false);

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [assetName, setAssetName] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelectedCoverId(workflow.coverAssetId || null);
    setSelectedPreviewMode(workflow.previewMode || 'inherit');
  }, [workflow.coverAssetId, workflow.previewMode]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        await StorageService.initialize();
        const [allAssets, usagesMap] = await Promise.all([
          StorageService.getAllAssets(),
          StorageService.getAssetUsagesMap()
        ]);
        if (cancelled) return;

        const imageAssets = allAssets.filter(
          a =>
            a.mimeType.startsWith('image/') ||
            ['cover', 'showcase', 'input', 'reference', 'output', 'comparison'].includes(a.type)
        );

        const counts = new Map<string, number>();
        usagesMap.forEach((list, id) => {
          counts.set(id, list.length);
        });

        setAssets(imageAssets.sort((a, b) => b.createdAt - a.createdAt));
        setAssetUsages(counts);
      } catch (err: unknown) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '素材库读取失败，请重试。');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void loadData();
    return () => {
      cancelled = true;
    };
  }, [loadKey]);

  const handleChangePreviewMode = async (mode: WorkflowPreviewMode) => {
    setActionError(null);
    setSelectedPreviewMode(mode);
    if (onUpdatePreviewMode) {
      try {
        await onUpdatePreviewMode(mode);
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : '更新封面展示模式失败，请重试。');
      }
    }
  };

  const handleSelectCover = async (assetId: string | null) => {
    if (isSettingCover) return;
    try {
      setIsSettingCover(true);
      setSelectedCoverId(assetId);
      let nextMode: WorkflowPreviewMode | undefined = undefined;
      if (assetId) {
        if (
          selectedPreviewMode === 'topology' ||
          (selectedPreviewMode === 'inherit' && preferences.defaultCardDisplay === 'topology-only')
        ) {
          nextMode = 'cover';
          setSelectedPreviewMode('cover');
        }
      } else if (selectedPreviewMode === 'cover') {
        nextMode = 'inherit';
        setSelectedPreviewMode('inherit');
      }
      await onSelectCover(assetId, nextMode);
      onClose();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '设置封面失败，请检查服务端存储后重试。');
    } finally {
      setIsSettingCover(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    setUploadedFile(file);
    setAssetName(file.name.replace(/\.[^/.]+$/, ''));

    const reader = new FileReader();
    reader.onload = ev => {
      setPreviewUrl(ev.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveUploadedCover = async () => {
    if (!uploadedFile || !previewUrl) return;
    setActionError(null);
    setIsUploading(true);
    try {
      const assetId =
        'asset_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
      const newAsset: AssetRecord = {
        id: assetId,
        name: assetName.trim() || uploadedFile.name,
        type: 'cover',
        mimeType: uploadedFile.type || 'image/jpeg',
        dataUrl: previewUrl,
        size: uploadedFile.size,
        createdAt: Date.now()
      };

      await StorageService.saveAsset(newAsset);
      let nextMode: WorkflowPreviewMode | undefined = undefined;
      if (
        selectedPreviewMode === 'topology' ||
        (selectedPreviewMode === 'inherit' && preferences.defaultCardDisplay === 'topology-only')
      ) {
        nextMode = 'cover';
      }
      await onSelectCover(assetId, nextMode);
      onClose();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '上传封面失败，请检查服务端存储后重试。');
    } finally {
      setIsUploading(false);
    }
  };

  const filteredAssets = assets.filter(a => {
    const matchesSearch = a.name.toLowerCase().includes(searchQuery.trim().toLowerCase());
    if (!matchesSearch) return false;
    if (typeFilter === 'all') return true;
    if (typeFilter === 'cover') return a.type === 'cover' || a.type === 'showcase' || a.type === 'output';
    if (typeFilter === 'reference') return a.type === 'reference';
    if (typeFilter === 'input') return a.type === 'input';
    return true;
  });

  const globalDefaultLabel =
    preferences.defaultCardDisplay === 'topology-only' ? '全库默认拓扑图' : '有封面则显示封面';

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-4 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-text-strong shrink-0">封面与卡片展示</h3>
                <span className="text-[11px] px-2 py-0.5 rounded-sm bg-surface-sunken border border-border-base text-text-muted font-mono truncate">
                  {workflow.name}
                </span>
              </div>
              <p className="text-[11px] text-text-muted mt-0.5 truncate">
                未单独覆盖时按全局设置展示；即使切为「节点拓扑图」，已绑定的封面图也会安全保留。
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-border-subtle bg-surface-sunken/70 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <span className="font-medium text-text-strong">本工作流卡片展示：</span>
            <span className="text-[11px] text-text-muted">当前全局为「{globalDefaultLabel}」</span>
          </div>

          <div
            className="flex items-center bg-surface-card border border-border-base rounded-md p-0.5 text-[11px]"
            role="group"
            aria-label="本工作流卡片展示方式"
          >
            {(
              [
                { id: 'inherit', label: '跟随全局' },
                { id: 'cover', label: '优先显示封面' },
                { id: 'topology', label: '始终节点拓扑' }
              ] as { id: WorkflowPreviewMode; label: string }[]
            ).map(opt => {
              const isSelected = selectedPreviewMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void handleChangePreviewMode(opt.id)}
                  className={`h-6 px-2.5 rounded-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-primary-soft text-primary-text'
                      : 'text-text-muted hover:text-text-strong'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between px-4 pt-3 border-b border-border-subtle bg-surface-card">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`pb-2.5 text-xs font-semibold cursor-pointer border-b-2 transition-colors flex items-center gap-1.5 ${
                activeTab === 'library'
                  ? 'border-primary-base text-primary-text'
                  : 'border-transparent text-text-muted hover:text-text-strong'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="tabular-nums">从素材库挑选已有素材 ({assets.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className={`pb-2.5 text-xs font-semibold cursor-pointer border-b-2 transition-colors flex items-center gap-1.5 ${
                activeTab === 'upload'
                  ? 'border-primary-base text-primary-text'
                  : 'border-transparent text-text-muted hover:text-text-strong'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>上传本地新图片</span>
            </button>
          </div>

          {selectedCoverId && (
            <button
              type="button"
              onClick={() => void handleSelectCover(null)}
              disabled={isSettingCover}
              className="mb-2 text-[11px] text-status-danger-text flex items-center gap-1 hover:underline cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3 h-3" />
              <span>{isSettingCover && selectedCoverId === null ? '正在清除...' : '清除当前封面'}</span>
            </button>
          )}
        </div>

        {actionError && (
          <div className="mx-4 mt-3 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-[11px] text-status-danger-text break-words">
            {actionError}
          </div>
        )}

        {loadError && (
          <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-[11px] text-status-danger-text">
            <span className="break-words flex-1">{loadError}</span>
            <button
              type="button"
              onClick={() => setLoadKey(k => k + 1)}
              className="shrink-0 h-7 px-2.5 rounded-md bg-surface-card border border-border-base text-text-base text-[11px] font-medium hover:bg-state-hover cursor-pointer"
            >
              重新加载
            </button>
          </div>
        )}

        {activeTab === 'library' ? (
          <CoverAssetLibraryTab
            assets={assets}
            filteredAssets={filteredAssets}
            assetUsages={assetUsages}
            searchQuery={searchQuery}
            onChangeSearchQuery={setSearchQuery}
            typeFilter={typeFilter}
            onChangeTypeFilter={setTypeFilter}
            isLoading={isLoading}
            selectedCoverId={selectedCoverId}
            isSettingCover={isSettingCover}
            onSelectCover={id => void handleSelectCover(id)}
            onClose={onClose}
            onOpenAssetHub={onOpenAssetHub}
          />
        ) : (
          <CoverUploadTab
            fileInputRef={fileInputRef}
            previewUrl={previewUrl}
            assetName={assetName}
            isUploading={isUploading}
            onFileChange={handleFileChange}
            onChangeAssetName={setAssetName}
            onResetSelection={() => {
              setUploadedFile(null);
              setPreviewUrl(null);
            }}
            onSaveUploadedCover={() => void handleSaveUploadedCover()}
          />
        )}
      </div>
    </div>
  );
};
