/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Search,
  Plus,
  Check,
  Star,
  Image as ImageIcon,
  FolderOpen
} from 'lucide-react';
import { AssetRecord, AssetType } from '../../types/workflow';
import { StorageService } from '../../lib/storage';

interface AssetPickerModalProps {
  workflowId: string;
  currentCoverAssetId?: string;
  linkedAssetIds: Set<string>;
  onSelectAsCover: (assetId: string) => Promise<void>;
  onLinkAsset: (assetId: string, assetType: AssetType) => Promise<void>;
  onUploadNew: (file: File, type: AssetType, caption?: string) => Promise<void>;
  onClose: () => void;
  mode?: 'cover' | 'link'; // whether opened specifically to select cover, or link assets
}

export const AssetPickerModal: React.FC<AssetPickerModalProps> = ({
  workflowId,
  currentCoverAssetId,
  linkedAssetIds,
  onSelectAsCover,
  onLinkAsset,
  onUploadNew,
  onClose,
  mode = 'link'
}) => {
  const [allAssets, setAllAssets] = useState<AssetRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadType, setUploadType] = useState<AssetType>('showcase');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runAssetAction = async (action: () => Promise<void>) => {
    setActionError(null);
    try {
      await action();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '素材操作失败，请检查服务端存储后重试。');
    }
  };

  const loadAssets = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      await StorageService.initialize();
      const list = await StorageService.getAllAssets();
      setAllAssets(list.sort((a, b) => b.createdAt - a.createdAt));
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : '素材库读取失败，请重试。');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadAssets();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    try {
      await onUploadNew(file, uploadType, file.name);
      await loadAssets();
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : '素材上传失败，请重试。');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredAssets = allAssets.filter(a =>
    a.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] bg-surface-dialog border border-border-strong rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 border-b border-border-base flex items-center justify-between bg-surface-sidebar shrink-0">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-primary-text" />
            <div>
              <h3 className="text-sm font-bold text-text-strong">
                {mode === 'cover' ? '选择工作流封面 (全局素材库)' : '全局素材库 (引用复用)'}
              </h3>
              <p className="text-[11px] text-text-muted">
                素材为全局独立存储，支持跨工作流无损复用，无需重复上传。
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-state-hover rounded-md text-text-muted hover:text-text-strong transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar: Search & Quick Upload */}
        <div className="p-3.5 border-b border-border-base bg-surface-card flex items-center justify-between gap-3 shrink-0">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="搜索素材库文件名称..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md pl-8 pr-3 py-1.5 text-xs text-text-strong outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,audio/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-semibold cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>上传并存入素材库</span>
            </button>
          </div>
        </div>

        {actionError && (
          <div className="mx-4 mt-3 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-[11px] text-status-danger-text break-words">
            {actionError}
          </div>
        )}

        {/* Assets Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {isLoading ? (
            <div className="h-48 flex items-center justify-center text-xs text-text-muted font-mono">
              加载素材库中...
            </div>
          ) : loadError ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-xs text-status-danger-text gap-3 px-6">
              <span className="break-words">{loadError}</span>
              <button
                type="button"
                onClick={() => void loadAssets()}
                className="h-8 px-3.5 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium cursor-pointer"
              >
                重新加载
              </button>
            </div>
          ) : filteredAssets.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-xs text-text-muted">
              <ImageIcon className="w-8 h-8 text-text-subtle mb-2" />
              <span>未找到素材，可直接上传本地文件</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredAssets.map(asset => {
                const isLinked = linkedAssetIds.has(asset.id);
                const isCover = currentCoverAssetId === asset.id;

                return (
                  <div
                    key={asset.id}
                    className={`group relative bg-surface-card border rounded-lg overflow-hidden transition-colors flex flex-col ${
                      isCover
                        ? 'border-status-warning-border ring-1 ring-status-warning-border'
                        : isLinked
                        ? 'border-primary-border bg-surface-popover'
                        : 'border-border-base hover:border-border-strong'
                    }`}
                  >
                    {/* Thumbnail Preview */}
                    <div className="relative h-28 w-full bg-surface-sunken flex items-center justify-center overflow-hidden">
                      {asset.mimeType.startsWith('video/') ? (
                        <video src={asset.dataUrl} className="max-h-full max-w-full object-contain" />
                      ) : (
                        <img
                          src={asset.dataUrl}
                          alt={asset.name}
                          onError={e => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      )}

                      {/* Cover Badge */}
                      {isCover && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-status-warning-base text-status-warning-on flex items-center gap-0.5">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          <span>当前封面</span>
                        </span>
                      )}

                      {/* Linked Badge */}
                      {isLinked && !isCover && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-semibold bg-primary-soft text-primary-text border border-primary-border">
                          已关联
                        </span>
                      )}
                    </div>

                    {/* Metadata & Actions */}
                    <div className="p-2 flex-1 flex flex-col justify-between space-y-1.5">
                      <div className="text-[11px] font-medium text-text-strong truncate" title={asset.name}>
                        {asset.name}
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-text-muted font-mono tabular-nums">
                        <span>{Math.round(asset.size / 1024)} KB</span>
                        <span className="uppercase">{asset.type}</span>
                      </div>

                      {/* Action buttons */}
                      <div className="pt-1 flex items-center gap-1 border-t border-border-subtle">
                        {/* Set as Cover button */}
                        <button
                          onClick={() => void runAssetAction(() => onSelectAsCover(asset.id))}
                          className={`flex-1 py-1 rounded-sm text-[10px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                            isCover
                              ? 'bg-status-warning-base text-status-warning-on'
                              : 'bg-surface-sunken hover:bg-state-hover text-text-base hover:text-text-strong border border-border-base'
                          }`}
                          title="将此图设为当前工作流的代表封面"
                        >
                          <Star className={`w-2.5 h-2.5 ${isCover ? 'fill-current' : ''}`} />
                          <span>{isCover ? '封面' : '设为封面'}</span>
                        </button>

                        {/* Link / Unlink button */}
                        {!isLinked && (
                          <button
                            onClick={() =>
                              void runAssetAction(() =>
                                onLinkAsset(asset.id, asset.type || 'showcase')
                              )
                            }
                            className="px-2.5 py-1 bg-primary-soft hover:bg-primary-base text-primary-text hover:text-text-on-primary border border-primary-border rounded-sm text-[10px] font-medium transition-colors cursor-pointer"
                            title="关联引用到当前工作流"
                          >
                            + 关联入库
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
