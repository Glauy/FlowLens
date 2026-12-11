/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  WorkflowSummaryRecord,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  AssetRecord
} from '../../types/workflow';
import { Check, Star, Image as ImageIcon, FileText } from 'lucide-react';
import { StorageService } from '../../lib/storage';
import { resolveEffectiveCardDisplay, usePreferences } from '../../lib/preferences';
import { WorkflowTopologyPreview } from './WorkflowTopologyPreview';

interface WorkflowCardProps {
  workflow: WorkflowSummaryRecord;
  tags: { tag: Tag; category: TagCategory }[];
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  noteSnippet: string;
  isSelected: boolean;
  coverAsset?: AssetRecord | null;
  onToggleSelect?: (id: string, e: React.MouseEvent) => void;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
  onOpen: (id: string) => void;
  onChangeCover?: (workflow: WorkflowSummaryRecord, e: React.MouseEvent) => void;
}

function formatTimeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < 5 * minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`;
  return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

/**
 * Suppresses boilerplate auto-generated node-count descriptions so cards never repeat
 * the exact same node/link numbers across preview, description, and footer.
 */
function resolveCardSummary(
  workflow: WorkflowSummaryRecord,
  noteSnippet: string,
  tags: { tag: Tag; category: TagCategory }[]
): string {
  const rawDesc = (workflow.description || '').trim();
  const isBoilerplate = /^包含\s*\d+\s*个节点(和\s*\d+\s*条连接)?/.test(rawDesc);

  if (rawDesc && !isBoilerplate) {
    return rawDesc;
  }

  const cleanNote = noteSnippet
    .replace(/^#+\s*/gm, '')
    .replace(/[*`>_~[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanNote) {
    return cleanNote;
  }

  const ckpts = workflow.extractedMeta?.checkpoints || [];
  if (ckpts.length > 0) {
    return ckpts[0].split(/[\\/]/).pop() || ckpts[0];
  }

  if (tags.length > 0) {
    return tags
      .slice(0, 3)
      .map(t => t.tag.name)
      .join(' / ');
  }

  return workflow.nodeCount === 0
    ? '待添加节点或由智能副驾构建链路'
    : `${workflow.modelInfo} 节点拓扑工作流`;
}

export const WorkflowCard: React.FC<WorkflowCardProps> = ({
  workflow,
  tags,
  assets,
  noteSnippet,
  isSelected,
  coverAsset = null,
  onToggleSelect,
  onToggleFavorite,
  onOpen,
  onChangeCover
}) => {
  const { preferences } = usePreferences();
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
  const effectiveDisplay = resolveEffectiveCardDisplay(
    workflow.previewMode,
    preferences.defaultCardDisplay,
    hasValidCover
  );
  const showCover = effectiveDisplay === 'cover' && resolvedCover !== null;

  const summary = resolveCardSummary(workflow, noteSnippet, tags);
  // Display at most 2 concise tags, skipping tags that duplicate the modelInfo already shown
  const displayTags = tags
    .filter(t => t.tag.name.toLowerCase() !== workflow.modelInfo.toLowerCase())
    .slice(0, 2);

  return (
    <article
      onClick={() => onOpen(workflow.id)}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(workflow.id);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`打开工作流：${workflow.name}`}
      className={`group relative bg-surface-card border rounded-lg overflow-hidden shadow-card transition-[border-color,box-shadow,background-color] duration-150 cursor-pointer flex flex-col ${
        isSelected
          ? 'border-primary-border ring-2 ring-focus-ring'
          : 'border-border-base hover:border-border-strong hover:shadow-popover'
      }`}
    >
      {/* Visual Surface: Cover Image OR Live SVG Node-Graph Topology */}
      <div className="relative h-40 w-full bg-surface-sunken overflow-hidden border-b border-border-subtle">
        {showCover && resolvedCover ? (
          <img
            src={resolvedCover.dataUrl}
            alt={workflow.name}
            loading="lazy"
            onError={() => setImageError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <WorkflowTopologyPreview
            workflowId={workflow.id}
            updatedAt={workflow.updatedAt}
            rawJson={workflow.rawJson}
            topologyDigest={workflow.topologyDigest}
            variant="card"
          />
        )}

        {/* Top-Left Selection Control (makes batch actions reachable in grid view) */}
        {onToggleSelect && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onToggleSelect(workflow.id, e);
            }}
            aria-pressed={isSelected}
            aria-label={isSelected ? `取消选择：${workflow.name}` : `选择工作流：${workflow.name}`}
            title={isSelected ? '取消选择' : '选择以批量操作'}
            className={`absolute top-2.5 left-2.5 z-10 w-6 h-6 rounded-md border flex items-center justify-center backdrop-blur-sm transition-[opacity,colors] duration-150 cursor-pointer ${
              isSelected
                ? 'opacity-100 bg-primary-base border-primary-base text-text-on-primary'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-surface-popover/95 border-border-base text-transparent hover:border-primary-border'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Top-Right Quiet Action Cluster (Cover/Display button revealed on hover; Star visible if starred or hovered) */}
        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
          {onChangeCover && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onChangeCover(workflow, e);
              }}
              className={`h-7 px-2 rounded-md text-[11px] font-medium backdrop-blur-sm transition-opacity duration-150 flex items-center gap-1 cursor-pointer opacity-0 group-hover:opacity-100 focus-visible:opacity-100 ${
                showCover
                  ? 'bg-media-scrim text-text-on-media border border-border-on-media hover:bg-surface-media'
                  : 'bg-surface-popover/95 text-text-base border border-border-base hover:text-text-strong hover:border-border-strong shadow-card'
              }`}
              title={isCoverConfigured ? '设置封面或展示模式' : '设置封面与展示模式'}
            >
              <ImageIcon className="w-3 h-3" aria-hidden="true" />
              <span>{isCoverConfigured ? '封面 / 显示' : '设封面'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={e => onToggleFavorite(workflow.id, e)}
            className={`w-7 h-7 rounded-md flex items-center justify-center backdrop-blur-sm transition-[opacity,colors] duration-150 cursor-pointer ${
              workflow.isFavorite
                ? 'opacity-100 bg-primary-base text-text-on-primary'
                : showCover
                ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-media-scrim text-text-on-media border border-border-on-media hover:bg-surface-media'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-surface-popover/95 text-text-muted hover:text-text-strong border border-border-base shadow-card'
            }`}
            title={workflow.isFavorite ? '取消标星' : '标星收藏'}
            aria-label={workflow.isFavorite ? '取消标星' : '标星收藏'}
          >
            <Star className={`w-3.5 h-3.5 ${workflow.isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Bottom-Right Linked Asset Indicator (only when linked assets exist) */}
        {assets.length > 0 && (
          <div
            className={`absolute bottom-2 right-2 px-1.5 py-0.5 rounded-sm text-[10px] font-mono tabular-nums flex items-center gap-1 backdrop-blur-sm ${
              showCover
                ? 'bg-media-scrim text-text-on-media border border-border-on-media'
                : 'bg-surface-popover/90 text-text-muted border border-border-base'
            }`}
            title={`已关联 ${assets.length} 个素材`}
          >
            <ImageIcon className="w-2.5 h-2.5" aria-hidden="true" />
            <span>{assets.length}</span>
          </div>
        )}
      </div>

      {/* Card Body: Strict 3-Line Hierarchy, Zero Duplication */}
      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3
              className="text-[14px] font-semibold text-text-strong group-hover:text-primary-text transition-colors truncate"
              title={workflow.name}
            >
              {workflow.name}
            </h3>
            {noteSnippet && (
              <span
                className="text-text-subtle shrink-0"
                title={`备忘心得：${noteSnippet.replace(/[#*`_]/g, '').trim().slice(0, 120)}`}
                aria-label="包含备忘笔记"
              >
                <FileText className="w-3.5 h-3.5" />
              </span>
            )}
          </div>

          <p
            className="text-xs text-text-muted truncate mt-1 leading-relaxed"
            title={summary}
          >
            {summary}
          </p>
        </div>

        {/* Clean Metadata Footer (No middle-dot chains, no redundant '进入画布 >') */}
        <div className="pt-2.5 border-t border-border-subtle flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-medium text-text-base truncate shrink-0">
              {workflow.modelInfo}
            </span>
            {workflow.extractedMeta?.quantization && (
              <span className="font-mono text-[10px] text-text-subtle shrink-0">
                {workflow.extractedMeta.quantization}
              </span>
            )}
            {displayTags.length > 0 && (
              <span className="text-text-subtle truncate hidden sm:inline">
                {displayTags.map(t => t.tag.name).join(' / ')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 font-mono tabular-nums text-text-subtle shrink-0">
            <span>{workflow.nodeCount} 节点</span>
            <span>{formatTimeAgo(workflow.updatedAt)}</span>
          </div>
        </div>
      </div>
    </article>
  );
};
