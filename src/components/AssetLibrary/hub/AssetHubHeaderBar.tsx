/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Trash2,
  ArrowUpDown,
  LayoutGrid,
  List,
  Sparkles,
  Loader2,
  Search,
  X
} from 'lucide-react';
import { MediaTab, RoleFilter, UsageFilter, SortField, AssetViewMode } from './assetMediaUtils';

interface AssetHubHeaderBarProps {
  mediaTabs: { key: MediaTab; label: string; count: number }[];
  mediaTab: MediaTab;
  onSelectMediaTab: (tab: MediaTab) => void;
  searchQuery: string;
  onChangeSearchQuery: (query: string) => void;
  roleFilter: RoleFilter;
  onSelectRoleFilter: (role: RoleFilter) => void;
  smartMatchInputRef: React.RefObject<HTMLInputElement | null>;
  isSmartArchiving: boolean;
  onSmartArchiveFiles: (files: FileList | null) => void;
  unusedCount: number;
  usedCount: number;
  isConfirmingCleanup: boolean;
  onToggleConfirmCleanup: () => void;
  usageFilter: UsageFilter;
  onSelectUsageFilter: (filter: UsageFilter) => void;
  sortField: SortField;
  onChangeSortField: (field: SortField) => void;
  sortOrder: 'desc' | 'asc';
  onToggleSortOrder: () => void;
  viewMode: AssetViewMode;
  onChangeViewMode: (mode: AssetViewMode) => void;
}

export const AssetHubHeaderBar: React.FC<AssetHubHeaderBarProps> = ({
  mediaTabs,
  mediaTab,
  onSelectMediaTab,
  searchQuery,
  onChangeSearchQuery,
  roleFilter,
  onSelectRoleFilter,
  smartMatchInputRef,
  isSmartArchiving,
  onSmartArchiveFiles,
  unusedCount,
  usedCount,
  isConfirmingCleanup,
  onToggleConfirmCleanup,
  usageFilter,
  onSelectUsageFilter,
  sortField,
  onChangeSortField,
  sortOrder,
  onToggleSortOrder,
  viewMode,
  onChangeViewMode
}) => {
  return (
    <div className="h-12 px-6 border-b border-border-subtle bg-surface-canvas flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-5 h-full min-w-0">
        <div className="flex items-center gap-5 h-full" role="tablist" aria-label="素材媒体类型筛选">
          {mediaTabs.map(tab => {
            const isActive = mediaTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectMediaTab(tab.key)}
                className={`relative h-full flex items-center gap-1.5 text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-text-strong font-semibold'
                    : 'text-text-muted hover:text-text-strong font-medium'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] font-mono tabular-nums text-text-subtle">{tab.count}</span>
                {isActive && (
                  <span className="absolute bottom-0 inset-x-0 h-[2px] bg-primary-base rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>

        {(mediaTab === 'all' || mediaTab === 'image') && (
          <div className="hidden xl:flex items-center gap-1 pl-4 border-l border-border-subtle">
            {(
              [
                { key: 'all', label: '全部用途' },
                { key: 'reference', label: '参考图' },
                { key: 'input', label: '输入底图' },
                { key: 'output', label: '成果与封面' }
              ] as { key: RoleFilter; label: string }[]
            ).map(opt => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onSelectRoleFilter(opt.key)}
                className={`h-7 px-2.5 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                  roleFilter === opt.key
                    ? 'bg-primary-soft text-primary-text font-medium'
                    : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="relative hidden md:block">
          <Search className="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={e => onChangeSearchQuery(e.target.value)}
            placeholder="搜索素材名称..."
            aria-label="搜索素材名称"
            className="h-8 w-44 lg:w-56 bg-surface-card border border-border-base hover:border-border-strong focus:border-primary-border rounded-md pl-8 pr-7 text-xs text-text-base placeholder:text-text-subtle outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-sm text-text-subtle hover:text-text-strong hover:bg-state-hover cursor-pointer"
              aria-label="清除素材搜索"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <input
          ref={smartMatchInputRef}
          type="file"
          accept="image/png,image/webp,.png,.webp"
          multiple
          onChange={e => {
            onSmartArchiveFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />

        <button
          type="button"
          disabled={isSmartArchiving}
          onClick={() => smartMatchInputRef.current?.click()}
          className="h-8 px-2.5 rounded-md bg-primary-soft hover:bg-primary-soft/80 border border-primary-border text-primary-text text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          title="选择 ComfyUI 生成的 PNG/WebP 成果图，自动反解元数据并关联到对应工作流，无封面时自动补齐封面"
        >
          {isSmartArchiving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span className="hidden lg:inline">{isSmartArchiving ? '归档中...' : '出图智能归档'}</span>
        </button>

        {unusedCount > 0 && (
          <button
            type="button"
            onClick={onToggleConfirmCleanup}
            className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              isConfirmingCleanup
                ? 'bg-status-warning-soft border-status-warning-border text-status-warning-text'
                : 'bg-surface-card hover:bg-state-hover border-border-base text-text-muted hover:text-text-strong'
            }`}
            title="一键清理未被任何工作流引用或设为封面的闲置素材"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">清理闲置 ({unusedCount})</span>
          </button>
        )}

        <div className="hidden md:flex items-center p-0.5 h-8 bg-surface-sunken border border-border-base rounded-md text-xs">
          {(
            [
              { key: 'all', label: '全部' },
              { key: 'used', label: `已引用 ${usedCount}` },
              { key: 'unused', label: `闲置 ${unusedCount}` }
            ] as { key: UsageFilter; label: string }[]
          ).map(item => (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelectUsageFilter(item.key)}
              className={`h-7 px-2.5 rounded-sm transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                usageFilter === item.key
                  ? 'bg-surface-card text-text-strong font-medium shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center h-8 gap-1 bg-surface-card border border-border-base rounded-md px-2 text-xs">
          <ArrowUpDown className="w-3.5 h-3.5 text-text-subtle shrink-0" />
          <select
            value={sortField}
            onChange={e => onChangeSortField(e.target.value as SortField)}
            aria-label="排序方式"
            className="bg-transparent text-text-base outline-none cursor-pointer pr-1"
          >
            <option value="createdAt">最新入库</option>
            <option value="usages">最多引用</option>
            <option value="size">文件大小</option>
            <option value="name">素材名称</option>
          </select>
          <button
            type="button"
            onClick={onToggleSortOrder}
            className="w-5 h-5 flex items-center justify-center rounded-sm text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer transition-colors"
            title={sortOrder === 'desc' ? '当前降序，点击切换升序' : '当前升序，点击切换降序'}
          >
            {sortOrder === 'desc' ? '↓' : '↑'}
          </button>
        </div>

        <div className="flex items-center p-0.5 h-8 bg-surface-sunken border border-border-base rounded-md">
          <button
            type="button"
            onClick={() => onChangeViewMode('grid')}
            className={`w-7 h-7 flex items-center justify-center rounded-sm transition-colors cursor-pointer ${
              viewMode === 'grid'
                ? 'bg-surface-card text-text-strong shadow-card'
                : 'text-text-muted hover:text-text-strong'
            }`}
            title="网格画廊视图"
            aria-label="网格画廊视图"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('list')}
            className={`w-7 h-7 flex items-center justify-center rounded-sm transition-colors cursor-pointer ${
              viewMode === 'list'
                ? 'bg-surface-card text-text-strong shadow-card'
                : 'text-text-muted hover:text-text-strong'
            }`}
            title="紧凑列表视图"
            aria-label="紧凑列表视图"
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
