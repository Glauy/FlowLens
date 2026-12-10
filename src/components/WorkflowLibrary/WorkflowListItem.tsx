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
import { Star, Image as ImageIcon, FileText } from 'lucide-react';
import { StorageService } from '../../lib/storage';
import { resolveEffectiveCardDisplay, usePreferences } from '../../lib/preferences';
import { WorkflowTopologyPreview } from './WorkflowTopologyPreview';

interface WorkflowListItemProps {
  workflow: WorkflowSummaryRecord;
  tags: { tag: Tag; category: TagCategory }[];
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  noteSnippet?: string;
  isSelected: boolean;
  coverAsset?: AssetRecord | null;
  onToggleSelect: (id: string, e: React.MouseEvent) => void;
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

  const displayTags = tags
    .filter(t => t.tag.name.toLowerCase() !== workflow.modelInfo.toLowerCase())
    .slice(0, 2);

  return (
    <div
      onClick={() => onOpen(workflow.id)}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(workflow.id);
        }
      }}
      tabIndex={0}
      role="row"
      className={`group px-4 py-2.5 grid grid-cols-[auto_auto_minmax(0,1fr)_auto] md:grid-cols-[auto_auto_minmax(0,1.6fr)_136px_minmax(0,1fr)_84px_76px] items-center gap-3 transition-colors cursor-pointer ${
        isSelected ? 'bg-primary-soft/65' : 'hover:bg-state-hover'
      }`}
    >
      {/* Checkbox */}
      <input
        type="checkbox"
        checked={isSelected}
        onChange={e => onToggleSelect(workflow.id, e as unknown as React.MouseEvent)}
        onClick={e => e.stopPropagation()}
        aria-label={`选择 ${workflow.name}`}
        className="w-3.5 h-3.5 rounded-sm border-border-strong bg-surface-sunken accent-[var(--color-primary-base)] cursor-pointer"
      />

      {/* Star */}
      <button
        type="button"
        onClick={e => onToggleFavorite(workflow.id, e)}
        className={`w-6 h-6 rounded-sm flex items-center justify-center transition-colors cursor-pointer ${
          workflow.isFavorite
            ? 'text-primary-text'
            : 'text-text-subtle opacity-50 group-hover:opacity-100 hover:text-text-strong'
        }`}
        title={workflow.isFavorite ? '取消标星' : '标星收藏'}
        aria-label={workflow.isFavorite ? '取消标星' : '标星收藏'}
      >
        <Star className={`w-3.5 h-3.5 ${workflow.isFavorite ? 'fill-current' : ''}`} />
      </button>

      {/* Thumbnail + Title */}
      <div className="flex items-center gap-3 min-w-0">
        <div
          onClick={e => {
            if (onChangeCover) {
              e.stopPropagation();
              onChangeCover(workflow, e);
            }
          }}
          className="relative group/thumb w-11 h-7 rounded-sm overflow-hidden shrink-0 border border-border-subtle bg-surface-sunken cursor-pointer"
          title={isCoverConfigured ? '设置封面或展示模式' : '设置封面'}
        >
          {showCover && resolvedCover ? (
            <img
              src={resolvedCover.dataUrl}
              alt=""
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
              variant="compact"
            />
          )}
          <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity">
            <ImageIcon className="w-3 h-3 text-text-on-media" />
          </div>
        </div>

        <div className="min-w-0 flex items-center gap-2">
          <span
            className="text-[13px] font-medium text-text-strong group-hover:text-primary-text truncate transition-colors"
            title={workflow.name}
          >
            {workflow.name}
          </span>
          {noteSnippet && (
            <span
              className="text-text-subtle shrink-0"
              title={`备忘心得：${noteSnippet.replace(/[#*`_]/g, '').trim().slice(0, 120)}`}
              aria-label="包含备忘笔记"
            >
              <FileText className="w-3 h-3" />
            </span>
          )}
          {assets.length > 0 && (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums text-text-subtle shrink-0"
              title={`已关联 ${assets.length} 个素材`}
            >
              <ImageIcon className="w-3 h-3" aria-hidden="true" />
              {assets.length}
            </span>
          )}
        </div>
      </div>

      {/* Model Architecture + Quantization */}
      <div className="hidden md:flex items-center gap-1.5 min-w-0">
        <span className="text-xs text-text-base truncate">{workflow.modelInfo}</span>
        {workflow.extractedMeta?.quantization && (
          <span className="text-[10px] font-mono text-text-subtle shrink-0">
            {workflow.extractedMeta.quantization}
          </span>
        )}
      </div>

      {/* Quiet Tags */}
      <div className="hidden md:block text-xs text-text-subtle truncate">
        {displayTags.length > 0 ? displayTags.map(t => t.tag.name).join(' / ') : '—'}
      </div>

      {/* Node / Link Count (Right-aligned tabular numerals) */}
      <div className="text-right font-mono tabular-nums text-xs text-text-base">
        {workflow.nodeCount}
        <span className="text-text-subtle text-[11px] ml-0.5">节点</span>
      </div>

      {/* Updated Time */}
      <div className="hidden md:block text-right font-mono tabular-nums text-[11px] text-text-subtle">
        {formatTimeAgo(workflow.updatedAt)}
      </div>
    </div>
  );
};
