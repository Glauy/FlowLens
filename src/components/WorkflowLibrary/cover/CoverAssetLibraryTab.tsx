/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowRight, Check, Image as ImageIcon, Link2, Search } from 'lucide-react';
import type { AssetRecord } from '../../../types/workflow';

interface CoverAssetLibraryTabProps {
  assets: AssetRecord[];
  filteredAssets: AssetRecord[];
  assetUsages: Map<string, number>;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  typeFilter: 'all' | 'cover' | 'reference' | 'input';
  onChangeTypeFilter: (filter: 'all' | 'cover' | 'reference' | 'input') => void;
  isLoading: boolean;
  selectedCoverId: string | null;
  isSettingCover: boolean;
  onSelectCover: (assetId: string) => void;
  onClose: () => void;
  onOpenAssetHub?: () => void;
}

export const CoverAssetLibraryTab: React.FC<CoverAssetLibraryTabProps> = ({
  assets,
  filteredAssets,
  assetUsages,
  searchQuery,
  onChangeSearchQuery,
  typeFilter,
  onChangeTypeFilter,
  isLoading,
  selectedCoverId,
  isSettingCover,
  onSelectCover,
  onClose,
  onOpenAssetHub
}) => {
  const filterBtnClass = (active: boolean) =>
    `px-2.5 py-1 rounded-sm font-medium transition-colors cursor-pointer border ${
      active
        ? 'bg-primary-soft text-primary-text border-primary-border'
        : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
    }`;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-3 border-b border-border-subtle bg-surface-card flex items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="搜索素材库中的图片名称..."
            value={searchQuery}
            onChange={e => onChangeSearchQuery(e.target.value)}
            className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md pl-8 pr-3 py-1.5 text-xs text-text-strong outline-none"
          />
        </div>

        {onOpenAssetHub && (
          <button
            type="button"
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
        <button onClick={() => onChangeTypeFilter('all')} className={filterBtnClass(typeFilter === 'all')}>
          全部图片 ({assets.length})
        </button>
        <button onClick={() => onChangeTypeFilter('cover')} className={filterBtnClass(typeFilter === 'cover')}>
          封面 / 展示成果
        </button>
        <button
          onClick={() => onChangeTypeFilter('reference')}
          className={filterBtnClass(typeFilter === 'reference')}
        >
          参考垫图 / 肖像
        </button>
        <button onClick={() => onChangeTypeFilter('input')} className={filterBtnClass(typeFilter === 'input')}>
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
                  onClick={() => onSelectCover(asset.id)}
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
  );
};
