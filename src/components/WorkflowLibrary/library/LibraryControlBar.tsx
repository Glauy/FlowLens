/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ArrowUpDown,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Star,
  X
} from 'lucide-react';
import type { Tag } from '../../../types/workflow';
import type { AppNav } from '../../Navigation/AppSidebar';
import type { SortField, SortOrder } from './useLibraryWorkflows';

interface LibraryControlBarProps {
  activeNav: AppNav;
  totalCount: number;
  favoritesCount: number;
  isOnlyFavorites: boolean;
  onChangeOnlyFavorites: (val: boolean) => void;
  quickInlineTags: { tag: Tag; count: number; isModel: boolean }[];
  allTags: Tag[];
  selectedTagIds: Set<string>;
  searchQuery: string;
  onClearSearchQuery: () => void;
  onToggleTagFilter: (tagId: string) => void;
  onClearFilters: () => void;
  isFilterPanelOpen: boolean;
  onToggleFilterPanel: () => void;
  sortField: SortField;
  sortOrder: SortOrder;
  onChangeSort: (field: SortField, order: SortOrder) => void;
  viewMode: 'grid' | 'list';
  onChangeViewMode: (mode: 'grid' | 'list') => void;
  hasActiveFilters: boolean;
}

export const LibraryControlBar: React.FC<LibraryControlBarProps> = ({
  activeNav,
  totalCount,
  favoritesCount,
  isOnlyFavorites,
  onChangeOnlyFavorites,
  quickInlineTags,
  allTags,
  selectedTagIds,
  searchQuery,
  onClearSearchQuery,
  onToggleTagFilter,
  onClearFilters,
  isFilterPanelOpen,
  onToggleFilterPanel,
  sortField,
  sortOrder,
  onChangeSort,
  viewMode,
  onChangeViewMode,
  hasActiveFilters
}) => {
  return (
    <>
      <div className="h-12 px-6 border-b border-border-subtle bg-surface-canvas flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-5 min-w-0 h-full">
          <div className="flex items-center gap-4 h-full shrink-0" role="tablist" aria-label="视图范围">
            <button
              type="button"
              role="tab"
              aria-selected={!isOnlyFavorites}
              onClick={() => onChangeOnlyFavorites(false)}
              className={`relative h-full inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                !isOnlyFavorites
                  ? 'text-text-strong font-semibold'
                  : 'text-text-muted hover:text-text-strong font-medium'
              }`}
            >
              <span>全部</span>
              <span className="text-[11px] font-mono tabular-nums text-text-subtle">
                {totalCount}
              </span>
              {!isOnlyFavorites && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary-base rounded-full" />
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={isOnlyFavorites}
              onClick={() => onChangeOnlyFavorites(true)}
              className={`relative h-full inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                isOnlyFavorites
                  ? 'text-text-strong font-semibold'
                  : 'text-text-muted hover:text-text-strong font-medium'
              }`}
            >
              <span>标星</span>
              <span className="text-[11px] font-mono tabular-nums text-text-subtle">
                {favoritesCount}
              </span>
              {isOnlyFavorites && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary-base rounded-full" />
              )}
            </button>
          </div>

          {quickInlineTags.length > 0 && (
            <>
              <div className="hidden xl:block w-px h-3.5 bg-border-base shrink-0" />
              <div className="hidden xl:flex items-center gap-1 min-w-0">
                {quickInlineTags.map(({ tag, count }) => {
                  const isSelected = selectedTagIds.has(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => onToggleTagFilter(tag.id)}
                      className={`h-7 px-2 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-primary-soft text-primary-text font-medium'
                          : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
                      }`}
                    >
                      <span>{tag.name}</span>
                      <span className="text-[10px] font-mono tabular-nums opacity-65">{count}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleFilterPanel}
            className={`h-8 flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer border whitespace-nowrap ${
              isFilterPanelOpen || selectedTagIds.size > 0
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-state-hover border-border-base text-text-base hover:text-text-strong'
            }`}
            title="展开/收起多维标签筛选"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>筛选</span>
            {selectedTagIds.size > 0 && (
              <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-primary-base text-text-on-primary font-semibold">
                {selectedTagIds.size}
              </span>
            )}
          </button>

          <div className="h-8 flex items-center gap-1.5 bg-surface-card border border-border-base hover:border-border-strong rounded-md px-2.5 transition-colors">
            <ArrowUpDown className="w-3.5 h-3.5 text-text-subtle shrink-0" aria-hidden="true" />
            <select
              value={`${sortField}-${sortOrder}`}
              onChange={e => {
                const [f, o] = e.target.value.split('-') as [SortField, SortOrder];
                onChangeSort(f, o);
              }}
              aria-label="排序方式"
              className="bg-transparent text-text-base text-xs outline-none cursor-pointer"
            >
              <option value="updatedAt-desc">最近更新</option>
              <option value="createdAt-desc">最近收录</option>
              <option value="name-asc">名称排序</option>
              <option value="nodeCount-desc">节点数量</option>
            </select>
          </div>

          <div
            className="h-8 flex items-center bg-surface-sunken border border-border-subtle rounded-md p-0.5"
            role="group"
            aria-label="切换展示视图"
          >
            <button
              type="button"
              onClick={() => onChangeViewMode('grid')}
              className={`h-7 w-7 rounded-sm flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="网格视图"
              aria-label="网格视图"
              aria-pressed={viewMode === 'grid'}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('list')}
              className={`h-7 w-7 rounded-sm flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="数据表格视图"
              aria-label="数据表格视图"
              aria-pressed={viewMode === 'list'}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {hasActiveFilters && (
        <div className="px-6 py-2 bg-surface-sunken/70 border-b border-border-subtle flex items-center flex-wrap gap-2 shrink-0 text-xs">
          <span className="text-[11px] text-text-subtle">已筛选</span>
          {isOnlyFavorites && activeNav !== 'starred' && (
            <button
              type="button"
              onClick={() => onChangeOnlyFavorites(false)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-primary-soft text-primary-text text-[11px] cursor-pointer hover:opacity-85"
            >
              <Star className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
              <span>标星</span>
              <X className="w-2.5 h-2.5" aria-hidden="true" />
            </button>
          )}
          {searchQuery && (
            <button
              type="button"
              onClick={onClearSearchQuery}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-primary-soft text-primary-text text-[11px] cursor-pointer hover:opacity-85"
            >
              <span>“{searchQuery}”</span>
              <X className="w-2.5 h-2.5" aria-hidden="true" />
            </button>
          )}
          {Array.from(selectedTagIds).map(tId => {
            const tag = allTags.find(t => t.id === tId);
            if (!tag) return null;
            return (
              <button
                key={tId}
                type="button"
                onClick={() => onToggleTagFilter(tId)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-card text-text-base text-[11px] border border-border-base cursor-pointer hover:border-border-strong"
              >
                <span>{tag.name}</span>
                <X className="w-2.5 h-2.5 text-text-subtle" aria-hidden="true" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={onClearFilters}
            className="text-[11px] text-text-muted hover:text-text-strong ml-1 transition-colors cursor-pointer"
          >
            清除全部
          </button>
        </div>
      )}
    </>
  );
};
