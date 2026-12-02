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
import { Star, Image as ImageIcon, Layers, ChevronRight, Video, Music, Sparkles, Cpu, FileText } from 'lucide-react';
import { getModelVisualTheme } from '../../utils/modelBadges';
import { StorageService } from '../../lib/storage';

interface WorkflowCardProps {
  workflow: WorkflowRecord;
  tags: { tag: Tag; category: TagCategory }[];
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  noteSnippet: string;
  isSelected: boolean;
  coverAsset?: AssetRecord | null;
  onToggleSelect?: (id: string, e: React.MouseEvent) => void;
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

export const WorkflowCard: React.FC<WorkflowCardProps> = ({
  workflow,
  tags,
  assets,
  noteSnippet,
  isSelected,
  coverAsset = null,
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
      className={`group relative bg-surface-card border rounded-lg overflow-hidden transition-colors cursor-pointer flex flex-col shadow-card ${
        isSelected
          ? 'border-primary-border ring-2 ring-focus-ring'
          : 'border-border-base hover:border-border-strong'
      }`}
    >
      {/* Top Media / Cover Preview */}
      <div className="relative h-40 w-full bg-surface-sunken overflow-hidden border-b border-border-subtle flex items-center justify-center">
        {hasValidCover && resolvedCover ? (
          <img
            src={resolvedCover.dataUrl}
            alt={workflow.name}
            onError={() => setImageError(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : isCoverConfigured && imageError ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 select-none bg-surface-sunken text-center">
            <div className="w-8 h-8 rounded-md bg-status-warning-soft border border-status-warning-border flex items-center justify-center text-status-warning-text mb-1.5">
              <ImageIcon className="w-4 h-4" />
            </div>
            <span className="text-[11px] font-semibold text-status-warning-text">封面图片加载失败</span>
            <span className="text-[10px] text-text-subtle mt-0.5">资源格式不兼容或路径失效</span>
          </div>
        ) : (
          /* Quiet Architectural Placeholder Frame */
          <div className="w-full h-full flex flex-col items-center justify-center p-4 select-none bg-surface-sunken">
            <div className="w-11 h-11 rounded-md border border-border-base bg-surface-card flex items-center justify-center text-text-muted mb-2">
              {modelTheme.category === 'audio' && <Music className="w-5 h-5" />}
              {modelTheme.category === 'video' && <Video className="w-5 h-5" />}
              {modelTheme.category === 'image' && <Sparkles className="w-5 h-5" />}
              {modelTheme.category === 'universal' && <Layers className="w-5 h-5" />}
            </div>
            <span className="text-[11px] font-mono text-text-subtle">
              {workflow.nodeCount} 节点 · {workflow.linkCount} 连线
            </span>
          </div>
        )}

        {/* Top-Left: Model Architecture Label */}
        <div className="absolute top-2.5 left-2.5 z-10">
          <span className="px-2 py-0.5 rounded-sm text-[10px] font-medium bg-media-scrim backdrop-blur-sm border border-border-on-media text-text-on-media flex items-center gap-1.5">
            {modelTheme.category === 'video' && <Video className="w-2.5 h-2.5 shrink-0 text-text-on-media-muted" />}
            {modelTheme.category === 'audio' && <Music className="w-2.5 h-2.5 shrink-0 text-text-on-media-muted" />}
            {modelTheme.category === 'image' && <Sparkles className="w-2.5 h-2.5 shrink-0 text-text-on-media-muted" />}
            {modelTheme.category === 'universal' && <Cpu className="w-2.5 h-2.5 shrink-0 text-text-on-media-muted" />}
            <span>{workflow.modelInfo}</span>
          </span>
        </div>

        {/* Top-Right: Favorite Star Button */}
        <button
          onClick={e => onToggleFavorite(workflow.id, e)}
          className={`absolute top-2.5 right-2.5 p-1.5 rounded-md backdrop-blur-sm transition-colors z-10 cursor-pointer border ${
            workflow.isFavorite
              ? 'bg-primary-base text-text-on-primary border-primary-border'
              : 'bg-media-scrim text-text-on-media-muted hover:text-text-on-media border-border-on-media'
          }`}
          title={workflow.isFavorite ? '取消收藏' : '加入收藏'}
        >
          <Star className={`w-3.5 h-3.5 ${workflow.isFavorite ? 'fill-current' : ''}`} />
        </button>

        {/* Bottom-Left: Change Cover Button */}
        <button
          onClick={e => {
            e.stopPropagation();
            onChangeCover?.(workflow, e);
          }}
          className={`absolute bottom-2 left-2 px-2 py-1 rounded-sm backdrop-blur-sm text-[10px] font-medium border border-border-base transition-opacity flex items-center gap-1 z-10 cursor-pointer bg-surface-popover/95 hover:bg-surface-dialog text-text-base hover:text-text-strong ${
            hasValidCover ? 'opacity-0 group-hover:opacity-100' : 'opacity-80 group-hover:opacity-100'
          }`}
          title={isCoverConfigured ? '更换工作流视觉封面' : '为该工作流设置独立视觉封面'}
        >
          <ImageIcon className="w-3 h-3 text-primary-text" />
          <span>{isCoverConfigured ? '换封面' : '+ 设置封面'}</span>
        </button>

        {/* Bottom-Right: Linked Asset Count */}
        {assets.length > 0 && (
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-sm bg-media-scrim backdrop-blur-sm text-[10px] text-text-on-media border border-border-on-media flex items-center gap-1 font-mono tabular-nums">
            <ImageIcon className="w-3 h-3 text-text-on-media-muted" />
            <span>{assets.length}</span>
          </div>
        )}
      </div>

      {/* Body Info */}
      <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
        <div>
          <h3
            className="text-sm font-semibold text-text-strong group-hover:text-primary-text transition-colors truncate"
            title={workflow.name}
          >
            {workflow.name}
          </h3>

          <p
            className="text-xs text-text-muted line-clamp-1 mt-1 leading-relaxed"
            title={workflow.description}
          >
            {workflow.description}
          </p>
        </div>

        {/* Tags & Note Indicator Row */}
        <div className="flex items-center gap-1.5 flex-wrap min-h-[22px]">
          {tags.slice(0, 2).map(({ tag }) => (
            <span
              key={tag.id}
              className="text-[11px] px-2 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-subtle font-medium"
            >
              {tag.name}
            </span>
          ))}
          {tags.length > 2 && (
            <span className="text-[11px] px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-subtle font-mono tabular-nums">
              +{tags.length - 2}
            </span>
          )}

          {noteSnippet && (
            <span
              className="inline-flex items-center gap-1 text-[11px] text-text-muted ml-auto"
              title={`备忘心得：\n${noteSnippet.replace(/[#*`_]/g, '').trim().slice(0, 150)}...`}
            >
              <FileText className="w-3 h-3 text-text-subtle" />
              <span>含备忘</span>
            </span>
          )}
        </div>

        {/* Footer Meta */}
        <div className="pt-2.5 border-t border-border-subtle flex items-center justify-between text-[11px] text-text-muted">
          <div className="flex items-center gap-1.5 font-mono tabular-nums min-w-0 truncate">
            <span className="flex items-center gap-1 text-text-base shrink-0">
              <Layers className="w-3 h-3 text-text-muted" />
              {workflow.nodeCount} 节点
            </span>
            {workflow.extractedMeta?.quantization && (
              <>
                <span className="text-text-subtle">·</span>
                <span className="text-text-muted font-semibold shrink-0">
                  {workflow.extractedMeta.quantization}
                </span>
              </>
            )}
            <span className="text-text-subtle">·</span>
            <span className="text-text-subtle truncate">{formatTimeAgo(workflow.updatedAt)}</span>
          </div>

          <div className="flex items-center gap-0.5 text-primary-text text-xs font-medium shrink-0 ml-2">
            <span>进入画布</span>
            <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </div>
      </div>
    </div>
  );
};
