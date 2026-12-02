/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Search,
  Upload,
  Check,
  Image as ImageIcon,
  Sparkles,
  Trash2,
  Layers,
  ArrowRight,
  Link2
} from 'lucide-react';
import { AssetRecord, WorkflowRecord } from '../../types/workflow';
import { StorageService } from '../../lib/storage';

interface CoverPickerModalProps {
  workflow: WorkflowRecord;
  onSelectCover: (assetId: string | null) => Promise<void>;
  onClose: () => void;
  onOpenAssetHub?: () => void;
}

export const CoverPickerModal: React.FC<CoverPickerModalProps> = ({
  workflow,
  onSelectCover,
  onClose,
  onOpenAssetHub
}) => {
  const [activeTab, setActiveTab] = useState<'library' | 'upload'>('library');
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [assetUsages, setAssetUsages] = useState<Map<string, number>>(new Map());
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'cover' | 'reference' | 'input'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCoverId, setSelectedCoverId] = useState<string | null>(workflow.coverAssetId || null);
  const [isSettingCover, setIsSettingCover] = useState(false);

  useEffect(() => {
    setSelectedCoverId(workflow.coverAssetId || null);
  }, [workflow.coverAssetId]);

  const handleSelectCover = async (assetId: string | null) => {
    if (isSettingCover) return;
    try {
      setIsSettingCover(true);
      setSelectedCoverId(assetId);
      await onSelectCover(assetId);
      onClose();
    } catch (err) {
      console.error('Failed to update workflow cover:', err);
    } finally {
      setIsSettingCover(false);
    }
  };

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [assetName, setAssetName] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setIsLoading(true);
    const [allAssets, usagesMap] = await Promise.all([
      StorageService.getAllAssets(),
      StorageService.getAssetUsagesMap()
    ]);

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
    setIsLoading(false);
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
    setIsUploading(true);

    try {
      const assetId = 'asset_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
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
      await onSelectCover(assetId);
      onClose();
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

  const filterBtnClass = (active: boolean) =>
    `px-2.5 py-1 rounded-sm font-medium transition-colors cursor-pointer border ${
      active
        ? 'bg-primary-soft text-primary-text border-primary-border'
        : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
    }`;

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-text-strong">设置工作流封面</h3>
                <span className="text-[11px] px-2 py-0.5 rounded-sm bg-surface-sunken border border-border-base text-text-muted font-mono">
                  {workflow.name}
                </span>
              </div>
              <p className="text-[11px] text-text-muted mt-0.5">
                封面仅为工作流展示图引用（数据统一存放在素材库），不会向工作流添加节点绑定素材。
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between px-4 pt-3 border-b border-border-subtle bg-surface-card">
          <div className="flex items-center gap-4">
            <button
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
              onClick={() => handleSelectCover(null)}
              disabled={isSettingCover}
              className="mb-2 text-[11px] text-status-danger-text flex items-center gap-1 hover:underline cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3 h-3" />
              <span>{isSettingCover && selectedCoverId === null ? '正在清除...' : '清除当前封面'}</span>
            </button>
          )}
        </div>

        {/* Tab 1: Library View */}
        {activeTab === 'library' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-3 border-b border-border-subtle bg-surface-card flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="搜索素材库中的图片名称..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md pl-8 pr-3 py-1.5 text-xs text-text-strong outline-none"
                />
              </div>

              {onOpenAssetHub && (
                <button
                  onClick={() => {
                    onClose();
                    onOpenAssetHub();
                  }}
                  className="text-[11px] text-primary-text hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span>前往完整素材库</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center gap-1.5 overflow-x-auto text-[11px]">
              <button onClick={() => setTypeFilter('all')} className={filterBtnClass(typeFilter === 'all')}>
                全部图片 ({assets.length})
              </button>
              <button onClick={() => setTypeFilter('cover')} className={filterBtnClass(typeFilter === 'cover')}>
                封面 / 展示成果
              </button>
              <button onClick={() => setTypeFilter('reference')} className={filterBtnClass(typeFilter === 'reference')}>
                参考垫图 / 肖像
              </button>
              <button onClick={() => setTypeFilter('input')} className={filterBtnClass(typeFilter === 'input')}>
                输入图 / 姿势线稿
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {isLoading ? (
                <div className="h-48 flex items-center justify-center text-xs text-text-muted font-mono">
                  正在加载素材库...
                </div>
              ) : filteredAssets.length === 0 ? (
                <div className="h-48 flex flex-col items-center justify-center text-center text-xs text-text-muted">
                  <ImageIcon className="w-8 h-8 text-text-subtle mb-2" />
                  <span>未找到匹配图片，可切换至「上传本地新图片」标签页</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {filteredAssets.map(asset => {
                    const isCurrentCover = selectedCoverId === asset.id;
                    const usageCount = assetUsages.get(asset.id) || 0;

                    return (
                      <div
                        key={asset.id}
                        onClick={() => handleSelectCover(asset.id)}
                        className={`group relative rounded-md overflow-hidden border bg-surface-card transition-colors cursor-pointer flex flex-col ${
                          isCurrentCover
                            ? 'border-primary-border ring-2 ring-focus-ring'
                            : 'border-border-base hover:border-border-strong'
                        }`}
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-surface-media">
                          <img
                            src={asset.dataUrl}
                            alt={asset.name}
                            onError={e => {
                              (e.currentTarget as HTMLElement).style.display = 'none';
                            }}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          {isCurrentCover && (
                            <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-sm bg-primary-base text-text-on-primary text-[10px] font-bold flex items-center gap-1">
                              <Check className="w-3 h-3" />
                              <span>{isSettingCover && selectedCoverId === asset.id ? '设置中...' : '当前封面'}</span>
                            </div>
                          )}
                          <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between text-[10px] text-text-on-media bg-media-scrim px-1.5 py-0.5 rounded-sm">
                            <span className="capitalize font-mono">{asset.type}</span>
                            {usageCount > 0 && (
                              <span className="flex items-center gap-0.5 font-mono tabular-nums">
                                <Link2 className="w-2.5 h-2.5" />
                                {usageCount}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="p-2 bg-surface-card border-t border-border-subtle">
                          <div className="text-xs text-text-base font-medium truncate group-hover:text-primary-text transition-colors">
                            {asset.name}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Upload View */}
        {activeTab === 'upload' && (
          <div className="flex-1 p-6 overflow-y-auto flex flex-col items-center justify-center">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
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
                    onClick={() => {
                      setUploadedFile(null);
                      setPreviewUrl(null);
                    }}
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
                    onChange={e => setAssetName(e.target.value)}
                    placeholder="输入素材名称..."
                    className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-strong outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    onClick={() => {
                      setUploadedFile(null);
                      setPreviewUrl(null);
                    }}
                    className="px-3 py-1.5 rounded-md text-xs text-text-muted hover:text-text-strong bg-surface-sunken hover:bg-state-hover border border-border-base cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSaveUploadedCover}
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
        )}
      </div>
    </div>
  );
};
