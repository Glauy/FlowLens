/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Search, Check, Upload, Image as ImageIcon, Video as VideoIcon, Music } from 'lucide-react';
import { AssetRecord, WorkflowAssetRecord } from '../../../types/workflow';

interface BindAssetGalleryProps {
  assetTypeFilter: 'all' | 'image' | 'video' | 'audio';
  onChangeTypeFilter: (filter: 'all' | 'image' | 'video' | 'audio') => void;
  assetSearchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onUploadAndBind: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isLoadingAssets: boolean;
  filteredAssets: AssetRecord[];
  selectedAssetId: string | null;
  onSelectAsset: (assetId: string) => void;
  currentlyBoundToThisNode?: { link: WorkflowAssetRecord; asset: AssetRecord };
  workflowAssetLinks: { link: WorkflowAssetRecord; asset: AssetRecord }[];
}

export const BindAssetGallery: React.FC<BindAssetGalleryProps> = ({
  assetTypeFilter,
  onChangeTypeFilter,
  assetSearchQuery,
  onChangeSearchQuery,
  fileInputRef,
  onUploadAndBind,
  isLoadingAssets,
  filteredAssets,
  selectedAssetId,
  onSelectAsset,
  currentlyBoundToThisNode,
  workflowAssetLinks
}) => {
  return (
    <div className="flex-1 flex flex-col min-h-0 bg-surface-canvas">
      {/* Asset Hub Filter & Upload Toolbar */}
      <div className="p-4 border-b border-border-base flex flex-wrap items-center justify-between gap-3 bg-surface-card shrink-0">
        <div className="flex items-center gap-1.5">
          {(['all', 'image', 'video', 'audio'] as const).map(tabKey => (
            <button
              key={tabKey}
              type="button"
              onClick={() => onChangeTypeFilter(tabKey)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
                assetTypeFilter === tabKey
                  ? 'bg-primary-soft text-primary-text border-primary-border'
                  : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
              }`}
            >
              {tabKey === 'all' && '全部素材'}
              {tabKey === 'image' && '图片'}
              {tabKey === 'video' && '视频'}
              {tabKey === 'audio' && '音频'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="搜索素材库中的图片、视频..."
              value={assetSearchQuery}
              onChange={e => onChangeSearchQuery(e.target.value)}
              className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md pl-8 pr-2.5 py-1.5 text-xs text-text-strong outline-none"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*"
            onChange={onUploadAndBind}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-sunken hover:bg-state-hover text-text-base rounded-md text-xs font-medium border border-border-base transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-primary-text" />
            <span>上传新素材并绑定</span>
          </button>
        </div>
      </div>

      {/* Full Asset Grid Browser */}
      <div className="flex-1 overflow-y-auto p-4 min-h-0">
        {isLoadingAssets ? (
          <div className="h-48 flex items-center justify-center text-xs text-text-muted font-mono">
            正在加载素材库资产...
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="h-56 flex flex-col items-center justify-center text-center p-4">
            <ImageIcon className="w-10 h-10 text-text-subtle mb-2.5" />
            <span className="text-xs text-text-base font-medium">素材库暂无匹配资产</span>
            <span className="text-[11px] text-text-muted mt-1 max-w-sm">
              点击右上角「上传新素材并绑定」可直接从本地选取图片或视频，存入素材库并同步挂载至节点
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {filteredAssets.map(asset => {
              const isSelected = selectedAssetId === asset.id;
              const isBoundToCurrentNode = currentlyBoundToThisNode?.asset.id === asset.id;
              const boundLink = workflowAssetLinks.find(
                l => l.asset.id === asset.id && l.link.nodeId !== undefined && l.link.nodeId !== null
              );

              return (
                <div
                  key={asset.id}
                  onClick={() => onSelectAsset(asset.id)}
                  className={`group relative rounded-lg overflow-hidden border transition-colors cursor-pointer flex flex-col bg-surface-card ${
                    isSelected
                      ? 'border-primary-border ring-2 ring-focus-ring bg-surface-popover'
                      : isBoundToCurrentNode
                      ? 'border-status-success-border ring-1 ring-status-success-border'
                      : 'border-border-base hover:border-border-strong'
                  }`}
                >
                  <div className="relative aspect-video sm:aspect-square w-full bg-surface-sunken flex items-center justify-center overflow-hidden">
                    {asset.mimeType.startsWith('video/') ? (
                      <div className="relative w-full h-full flex items-center justify-center bg-surface-media">
                        <video src={asset.dataUrl} className="w-full h-full object-cover opacity-80" />
                        <VideoIcon className="w-6 h-6 text-text-strong absolute" />
                      </div>
                    ) : asset.mimeType.startsWith('audio/') ? (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-surface-sunken p-2">
                        <Music className="w-6 h-6 text-primary-text mb-1" />
                        <span className="text-[9px] text-text-muted font-mono">Audio Sample</span>
                      </div>
                    ) : (
                      <img
                        src={asset.dataUrl}
                        alt={asset.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    )}

                    {isSelected && (
                      <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-primary-base text-text-on-primary flex items-center justify-center shadow-card">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                    )}

                    {isBoundToCurrentNode ? (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-status-success-base text-status-success-on flex items-center gap-0.5">
                        当前绑定
                      </span>
                    ) : boundLink ? (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-medium bg-surface-popover text-primary-text border border-primary-border">
                        已绑 #{boundLink.link.nodeId}
                      </span>
                    ) : null}
                  </div>

                  <div className="p-2 flex-1 flex flex-col justify-between space-y-1">
                    <div className="text-[11px] font-medium text-text-strong truncate" title={asset.name}>
                      {asset.name}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-text-muted font-mono tabular-nums">
                      <span>{Math.round(asset.size / 1024)} KB</span>
                      <span className="uppercase text-[9px] px-1 rounded-sm bg-surface-sunken border border-border-subtle text-text-muted">
                        {asset.type}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
