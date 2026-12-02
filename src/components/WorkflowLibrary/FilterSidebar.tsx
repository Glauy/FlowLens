/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  TagCategory,
  Tag
} from '../../types/workflow';
import {
  Star,
  Plus,
  ChevronDown,
  ChevronRight,
  Layers,
  Palette,
  Target,
  FolderOpen,
  Clock,
  Inbox,
  Cpu,
  Zap,
  CheckCircle2,
  PanelLeftClose,
  RotateCcw,
  Sparkles,
  X
} from 'lucide-react';

export type SystemNavView = 'all' | 'favorites' | 'recent' | 'untagged';

interface FilterSidebarProps {
  categories: TagCategory[];
  allTags: Tag[];
  selectedTagIds: Set<string>;
  onToggleTagFilter: (tagId: string) => void;
  isOnlyFavorites: boolean;
  onToggleOnlyFavorites: () => void;
  onClearFilters: () => void;
  onCreateTag: (categoryId: string, tagName: string) => Promise<void>;
  onCreateCategory: (name: string, color: string) => Promise<void>;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  totalWorkflowsCount: number;
  favoritesCount: number;
  untaggedCount: number;
  tagCountsMap: Map<string, number>;
  onOpenAssetHub?: () => void;
  activeNavView: SystemNavView;
  onSelectNavView: (view: SystemNavView) => void;
  onToggleSidebar?: () => void;
}

const CATEGORY_ICON_MAP: Record<string, React.ReactNode> = {
  Target: <Target className="w-3.5 h-3.5" />,
  Cpu: <Cpu className="w-3.5 h-3.5" />,
  Zap: <Zap className="w-3.5 h-3.5" />,
  Palette: <Palette className="w-3.5 h-3.5" />,
  Layers: <Layers className="w-3.5 h-3.5" />,
  Sparkles: <Sparkles className="w-3.5 h-3.5" />
};

export const FilterSidebar: React.FC<FilterSidebarProps> = ({
  categories,
  allTags,
  selectedTagIds,
  onToggleTagFilter,
  isOnlyFavorites,
  onToggleOnlyFavorites,
  onClearFilters,
  onCreateTag,
  onCreateCategory,
  isOpenMobile,
  onCloseMobile,
  totalWorkflowsCount,
  favoritesCount,
  untaggedCount,
  tagCountsMap,
  onOpenAssetHub,
  activeNavView,
  onSelectNavView,
  onToggleSidebar
}) => {
  const [openCategories, setOpenCategories] = useState<Set<string>>(() => {
    const init = new Set<string>();
    selectedTagIds.forEach(tId => {
      const tag = allTags.find(t => t.id === tId);
      if (tag) init.add(tag.categoryId);
    });
    return init;
  });

  const [addingTagCatId, setAddingTagCatId] = useState<string | null>(null);
  const [newTagName, setNewTagName] = useState('');

  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  const toggleCategory = (catId: string) => {
    const next = new Set(openCategories);
    if (next.has(catId)) next.delete(catId);
    else next.add(catId);
    setOpenCategories(next);
  };

  const handleClearCategoryTags = (catTags: Tag[]) => {
    catTags.forEach(tag => {
      if (selectedTagIds.has(tag.id)) {
        onToggleTagFilter(tag.id);
      }
    });
  };

  const handleCreateTagSubmit = async (catId: string) => {
    if (!newTagName.trim()) return;
    await onCreateTag(catId, newTagName.trim());
    setNewTagName('');
    setAddingTagCatId(null);
  };

  const handleCreateCategorySubmit = async () => {
    if (!newCatName.trim()) return;
    await onCreateCategory(newCatName.trim(), 'neutral');
    setNewCatName('');
    setIsAddingCategory(false);
  };

  const sortedCategories = useMemo(() => {
    return [...categories].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }, [categories]);

  const totalActiveFilters = selectedTagIds.size + (isOnlyFavorites ? 1 : 0);

  const content = (
    <div className="flex flex-col h-full text-text-base select-none bg-surface-sidebar">
      {/* Sidebar Top Header */}
      <div className="px-3.5 py-3 border-b border-border-subtle flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-strong tracking-wide">
            工作区与筛选
          </span>
          {totalActiveFilters > 0 && (
            <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-primary-soft text-primary-text border border-primary-border">
              {totalActiveFilters} 激活
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {totalActiveFilters > 0 && (
            <button
              onClick={onClearFilters}
              className="text-[11px] text-text-muted hover:text-primary-text flex items-center gap-0.5 transition-colors cursor-pointer"
              title="重置所有筛选"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>重置</span>
            </button>
          )}

          {onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              className="p-1 rounded-sm text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="收起侧边栏 (⌘B)"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <div className="space-y-0.5">
          <div className="px-2 text-[11px] font-semibold text-text-subtle mb-1">
            知识库视图
          </div>

          <button
            onClick={() => onSelectNavView('all')}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
              activeNavView === 'all' && selectedTagIds.size === 0 && !isOnlyFavorites
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'text-text-muted hover:bg-state-hover hover:text-text-strong border-transparent'
            }`}
          >
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5" />
              <span>全部工作流</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-text-subtle">
              {totalWorkflowsCount}
            </span>
          </button>

          <button
            onClick={() => {
              onSelectNavView('favorites');
              onToggleOnlyFavorites();
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
              isOnlyFavorites
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'text-text-muted hover:bg-state-hover hover:text-text-strong border-transparent'
            }`}
          >
            <div className="flex items-center gap-2">
              <Star className={`w-3.5 h-3.5 ${isOnlyFavorites ? 'fill-current' : ''}`} />
              <span>标星典藏</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-text-subtle">
              {favoritesCount}
            </span>
          </button>

          <button
            onClick={() => onSelectNavView('recent')}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
              activeNavView === 'recent'
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'text-text-muted hover:bg-state-hover hover:text-text-strong border-transparent'
            }`}
          >
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5" />
              <span>最近更新</span>
            </div>
          </button>

          <button
            onClick={() => onSelectNavView('untagged')}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
              activeNavView === 'untagged'
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'text-text-muted hover:bg-state-hover hover:text-text-strong border-transparent'
            }`}
          >
            <div className="flex items-center gap-2">
              <Inbox className="w-3.5 h-3.5" />
              <span>待整理收件箱</span>
            </div>
            {untaggedCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-base">
                {untaggedCount}
              </span>
            )}
          </button>

          {onOpenAssetHub && (
            <button
              onClick={onOpenAssetHub}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-text-muted hover:bg-state-hover hover:text-text-strong transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5" />
                <span>素材资产中心</span>
              </div>
            </button>
          )}
        </div>

        {/* Multi-Dimensional Tag Dimensions */}
        <div className="space-y-1.5 pt-2 border-t border-border-subtle">
          <div className="px-2 flex items-center justify-between text-[11px] font-semibold text-text-subtle mb-1">
            <span>多维标签筛选</span>
            <span className="text-[10px] font-normal">按需展开</span>
          </div>

          {sortedCategories.map(cat => {
            const catTags = allTags.filter(t => t.categoryId === cat.id);
            const isOpen = openCategories.has(cat.id);
            const activeCountInCat = catTags.filter(t => selectedTagIds.has(t.id)).length;
            const iconComponent = cat.icon ? CATEGORY_ICON_MAP[cat.icon] : null;

            return (
              <div
                key={cat.id}
                className="bg-surface-card hover:bg-surface-popover/60 border border-border-subtle rounded-md overflow-hidden transition-colors"
              >
                <div className="flex items-center justify-between px-2.5 py-2 group">
                  <button
                    onClick={() => toggleCategory(cat.id)}
                    className="flex items-center gap-2 text-xs font-medium text-text-base hover:text-text-strong cursor-pointer flex-1 text-left"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3 h-3 text-text-muted" />
                    ) : (
                      <ChevronRight className="w-3 h-3 text-text-muted" />
                    )}

                    {iconComponent && (
                      <span className="text-text-muted group-hover:text-text-strong transition-colors">
                        {iconComponent}
                      </span>
                    )}

                    <span>{cat.name}</span>

                    {activeCountInCat > 0 && (
                      <span className="ml-auto text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-primary-soft text-primary-text border border-primary-border font-semibold">
                        {activeCountInCat}
                      </span>
                    )}
                  </button>

                  <div className="flex items-center gap-1.5 ml-2">
                    {activeCountInCat > 0 && (
                      <button
                        onClick={() => handleClearCategoryTags(catTags)}
                        className="text-[10px] text-text-muted hover:text-primary-text transition-colors cursor-pointer"
                        title="清空此分类"
                      >
                        清空
                      </button>
                    )}

                    <button
                      onClick={() => setAddingTagCatId(addingTagCatId === cat.id ? null : cat.id)}
                      className="opacity-0 group-hover:opacity-100 text-[10px] text-text-muted hover:text-primary-text transition-opacity cursor-pointer"
                      title="添加标签"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="px-2.5 pb-2.5 pt-0.5 space-y-2 border-t border-border-subtle">
                    {addingTagCatId === cat.id && (
                      <div className="flex items-center gap-1.5 p-1 bg-surface-sunken rounded-sm border border-border-base mt-1">
                        <input
                          type="text"
                          placeholder="新标签名称..."
                          value={newTagName}
                          onChange={e => setNewTagName(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleCreateTagSubmit(cat.id);
                            if (e.key === 'Escape') setAddingTagCatId(null);
                          }}
                          className="flex-1 bg-transparent px-2 py-0.5 text-xs text-text-strong outline-none placeholder-text-subtle"
                          autoFocus
                        />
                        <button
                          onClick={() => handleCreateTagSubmit(cat.id)}
                          className="px-2 py-0.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-xs cursor-pointer font-medium"
                        >
                          确定
                        </button>
                        <button
                          onClick={() => setAddingTagCatId(null)}
                          className="px-1 text-text-muted hover:text-text-strong cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {catTags.map(tag => {
                        const isSelected = selectedTagIds.has(tag.id);
                        const count = tagCountsMap.get(tag.id) || 0;

                        return (
                          <button
                            key={tag.id}
                            onClick={() => onToggleTagFilter(tag.id)}
                            title={tag.description || tag.name}
                            className={`text-[11px] px-2 py-0.5 rounded-sm border transition-colors cursor-pointer flex items-center gap-1.5 ${
                              isSelected
                                ? 'bg-primary-soft border-primary-border text-primary-text font-medium'
                                : count > 0
                                ? 'bg-surface-sunken border-border-base text-text-base hover:border-border-strong'
                                : 'bg-surface-sunken/50 border-border-subtle text-text-subtle hover:text-text-muted'
                            }`}
                          >
                            <span className="truncate max-w-[120px]">{tag.name}</span>
                            {count > 0 && (
                              <span className="text-[10px] font-mono tabular-nums opacity-70">
                                {count}
                              </span>
                            )}
                            {isSelected && <CheckCircle2 className="w-2.5 h-2.5 text-primary-text shrink-0" />}
                          </button>
                        );
                      })}

                      {catTags.length === 0 && (
                        <span className="text-[11px] text-text-subtle py-0.5">暂无标签</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Custom Category */}
        <div className="pt-1">
          {isAddingCategory ? (
            <div className="p-2.5 bg-surface-card border border-border-base rounded-md space-y-2 text-xs">
              <div className="font-semibold text-text-strong">新建标签分类</div>
              <input
                type="text"
                placeholder="分类名称..."
                value={newCatName}
                onChange={e => setNewCatName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleCreateCategorySubmit();
                  if (e.key === 'Escape') setIsAddingCategory(false);
                }}
                className="w-full bg-surface-sunken border border-border-base rounded-sm px-2 py-1 text-xs text-text-strong placeholder-text-subtle outline-none"
                autoFocus
              />
              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  onClick={() => setIsAddingCategory(false)}
                  className="px-2 py-0.5 text-text-muted hover:text-text-strong cursor-pointer"
                >
                  取消
                </button>
                <button
                  onClick={handleCreateCategorySubmit}
                  className="px-2.5 py-0.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm font-medium cursor-pointer"
                >
                  保存
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setIsAddingCategory(true)}
              className="w-full py-1.5 text-[11px] text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>新建自定义分类</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:flex w-64 shrink-0 border-r border-border-subtle flex-col h-full">
        {content}
      </aside>

      {isOpenMobile && (
        <div
          className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm md:hidden flex justify-start"
          onClick={onCloseMobile}
        >
          <div
            className="w-72 max-w-[85vw] h-full bg-surface-sidebar border-r border-border-base"
            onClick={e => e.stopPropagation()}
          >
            {content}
          </div>
        </div>
      )}
    </>
  );
};
