/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  WorkflowRecord,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  AssetRecord
} from '../../types/workflow';
import { Star, Image as ImageIcon, ChevronRight, Video, Music, Sparkles, Layers, FileText } from 'lucide-react';
import { getModelVisualTheme } from '../../utils/modelBadges';
import { StorageService } from '../../lib/storage';

interface WorkflowListItemProps {
  workflow: WorkflowRecord;
  tags: { tag: Tag; category: TagCategory }[];
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  noteSnippet?: string;
  isSelected: boolean;
  coverAsset?: AssetRecord | null;
  onToggleSelect: (id: string, e: React.MouseEvent) => void;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
  onOpen: (id: string) => void;
  onChangeCover?: (workflow: WorkflowRecord, e: React.MouseEvent) => void;
}

function formatTimeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < 5 * minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)}小时前`;
  if (diff < 30 * day) return `${Math.floor(diff / day)}天前`;
  return new Date(timestamp).toLocaleDateString();
}

export const WorkflowListItem: React.FC<WorkflowListItemProps> = ({
  workflow,
  tags,
  assets,
  noteSnippet = '',
  isSelected,
  coverAsset = null,
  onToggleSelect,
  onToggleFavorite,
  onOpen,
  onChangeCover
}) => {
  const [internalCover, setInternalCover] = React.useState<AssetRecord | null>(coverAsset || null);
  const [imageError, setImageError] = React.useState(false);

  React.useEffect(() => {
    setImageError(false);
    if (coverAsset) {
      setInternalCover(coverAsset);
      return;
    }
    if (workflow.coverAssetId) {
      StorageService.getAssetById(workflow.coverAssetId).then((asset: AssetRecord | null) => {
        if (asset) setInternalCover(asset);
      });
    } else {
      setInternalCover(null);
    }
  }, [workflow.coverAssetId, coverAsset]);

  const resolvedCover = coverAsset || internalCover;
  const isCoverConfigured = Boolean(workflow.coverAssetId);
  const hasValidCover = Boolean(resolvedCover && !imageError);
  const modelTheme = getModelVisualTheme(workflow.modelInfo);

  return (
    <div
      onClick={() => onOpen(workflow.id)}
      className={`group px-4 py-3 bg-surface-card hover:bg-surface-popover border rounded-md flex items-center justify-between gap-4 transition-colors cursor-pointer ${
        isSelected ? 'border-primary-border bg-primary-soft' : 'border-border-base hover:border-border-strong'
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={e => onToggleSelect(workflow.id, e as unknown as React.MouseEvent)}
          onClick={e => e.stopPropagation()}
          className="rounded-sm border-border-strong bg-surface-sunken accent-[var(--color-primary-base)] cursor-pointer"
        />

        <button
          onClick={e => onToggleFavorite(workflow.id, e)}
          className={`p-1 rounded-sm transition-colors cursor-pointer ${
            workflow.isFavorite ? 'text-primary-text' : 'text-text-subtle hover:text-text-strong'
          }`}
          title={workflow.isFavorite ? '取消收藏' : '加入收藏'}
        >
          <Star className={`w-4 h-4 ${workflow.isFavorite ? 'fill-current' : ''}`} />
        </button>

        {/* Mini Preview Thumbnail */}
        <div
          onClick={e => {
            if (onChangeCover) {
              e.stopPropagation();
              onChangeCover(workflow, e);
            }
          }}
          className="relative group/thumb w-12 h-12 rounded-md overflow-hidden shrink-0 flex items-center justify-center cursor-pointer transition-colors border bg-surface-sunken border-border-base hover:border-primary-border text-text-muted"
          title={isCoverConfigured ? '更换封面' : '未设置封面 (点击可添加)'}
        >
          {hasValidCover && resolvedCover ? (
            <img
              src={resolvedCover.dataUrl}
              alt=""
              onError={() => setImageError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center">
              {modelTheme.category === 'audio' && <Music className="w-5 h-5" />}
              {modelTheme.category === 'video' && <Video className="w-5 h-5" />}
              {modelTheme.category === 'image' && <Sparkles className="w-5 h-5" />}
              {modelTheme.category === 'universal' && <Layers className="w-5 h-5" />}
            </div>
          )}
          <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity text-[10px] text-text-on-media font-medium">
            {isCoverConfigured ? '换封面' : '+ 封面'}
          </div>
        </div>

        {/* Workflow Title & Desc */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-semibold text-text-strong group-hover:text-primary-text truncate transition-colors">
              {workflow.name}
            </h4>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-subtle shrink-0">
              {workflow.modelInfo}
            </span>
            {workflow.extractedMeta?.quantization && (
              <span className="text-[10px] font-mono text-text-subtle shrink-0">
                {workflow.extractedMeta.quantization}
              </span>
            )}
            {noteSnippet && (
              <div
                className="relative group/note flex items-center gap-1 text-[11px] text-text-muted hover:text-text-strong cursor-pointer transition-colors shrink-0"
                title="查看该工作流心得备忘"
                onClick={e => {
                  e.stopPropagation();
                  onOpen(workflow.id);
                }}
              >
                <span className="px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle flex items-center gap-1">
                  <FileText className="w-3 h-3 text-text-subtle" />
                  <span>含备忘</span>
                </span>
                <div className="absolute left-0 bottom-full mb-2 hidden group-hover/note:block z-30 w-64 p-2.5 bg-surface-popover border border-border-base rounded-md shadow-popover pointer-events-none">
                  <div className="text-[10px] font-semibold text-text-strong mb-1">
                    心得备忘提要
                  </div>
                  <p className="text-xs text-text-muted line-clamp-3 leading-relaxed">
                    {noteSnippet.replace(/^[#*\-`\s]+/gm, '')}
                  </p>
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-text-muted truncate mt-0.5 max-w-xl">
            {workflow.description}
          </p>
        </div>
      </div>

      {/* Middle Tags */}
      <div className="hidden lg:flex items-center gap-1.5 flex-wrap max-w-xs shrink-0">
        {tags.slice(0, 3).map(({ tag }) => (
          <span
            key={tag.id}
            className="text-[11px] px-2 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-subtle"
          >
            {tag.name}
          </span>
        ))}
      </div>

      {/* Right Stats & Action */}
      <div className="flex items-center gap-5 text-xs text-text-muted shrink-0 font-mono tabular-nums">
        <div className="hidden sm:block text-right">
          <div className="text-text-base">{workflow.nodeCount} 节点</div>
          <div className="text-[10px] text-text-subtle">{workflow.linkCount} 连线</div>
        </div>

        {assets.length > 0 && (
          <div className="hidden md:flex items-center gap-1 text-text-muted">
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{assets.length}</span>
          </div>
        )}

        <div className="hidden sm:block text-[11px] text-text-subtle">
          {formatTimeAgo(workflow.updatedAt)}
        </div>

        <ChevronRight className="w-4 h-4 text-text-subtle group-hover:text-primary-text transition-colors" />
      </div>
    </div>
  );
};
