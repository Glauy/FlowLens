/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { TagCategory, Tag } from '../../types/workflow';
import {
  SlidersHorizontal,
  ChevronUp,
  X,
  RotateCcw,
  Plus,
  Settings
} from 'lucide-react';

interface WorkflowFilterPanelProps {
  categories: TagCategory[];
  allTags: Tag[];
  selectedTagIds: Set<string>;
  onToggleTagFilter: (tagId: string) => void;
  onClearFilters: () => void;
  onCreateTag: (categoryId: string, tagName: string) => Promise<void>;
  onCreateCategory: (name: string, color: string) => Promise<void>;
  tagCountsMap: Map<string, number>;
  isOpen: boolean;
  onClose: () => void;
}

export const WorkflowFilterPanel: React.FC<WorkflowFilterPanelProps> = ({
  categories,
  allTags,
  selectedTagIds,
  onToggleTagFilter,
  onClearFilters,
  onCreateTag,
  onCreateCategory,
  tagCountsMap,
  isOpen,
  onClose
}) => {
  const [addingTagCatId, setAddingTagCatId] = useState<string | null>(null);
  const [newTagName, setNewTagName] = useState('');

  const [isManageMode, setIsManageMode] = useState(false);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  if (!isOpen) return null;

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

  return (
    <div className="border-b border-border-base bg-surface-card px-6 py-4">
      <div className="flex items-center justify-between pb-3 border-b border-border-subtle mb-3.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-primary-text" />
          <span className="text-xs font-semibold text-text-strong">工作流多维标签筛选</span>
          <span className="text-[11px] text-text-muted">
            (同维度标签多选为 OR 析取，跨维度为 AND 连取)
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedTagIds.size > 0 && (
            <button
              onClick={onClearFilters}
              className="flex items-center gap-1 text-xs text-text-muted hover:text-text-strong px-2.5 py-1 rounded-md bg-surface-sunken border border-border-base hover:bg-state-hover transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span className="tabular-nums">清空标签 ({selectedTagIds.size})</span>
            </button>
          )}

          <button
            onClick={onClose}
            className="p-1 text-text-muted hover:text-text-strong rounded-md hover:bg-state-hover transition-colors cursor-pointer"
            title="收起筛选面板"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Categories Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {categories.map(cat => {
          const catTags = allTags.filter(t => t.categoryId === cat.id);
          const activeInCatCount = catTags.filter(t => selectedTagIds.has(t.id)).length;

          return (
            <div
              key={cat.id}
              className={`p-3 rounded-md border transition-colors ${
                activeInCatCount > 0
                  ? 'bg-surface-sunken border-primary-border'
                  : 'bg-surface-sunken/70 border-border-subtle'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-text-strong">{cat.name}</span>
                  {activeInCatCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-primary-soft text-primary-text border border-primary-border">
                      已选 {activeInCatCount}
                    </span>
                  )}
                </div>

                {isManageMode && (
                  <button
                    onClick={() => setAddingTagCatId(addingTagCatId === cat.id ? null : cat.id)}
                    className="text-[11px] text-primary-text hover:underline transition-colors cursor-pointer flex items-center gap-0.5 bg-primary-soft px-1.5 py-0.5 rounded-sm border border-primary-border"
                    title="为该维度添加自定义标签"
                  >
                    <Plus className="w-3 h-3" />
                    <span>添加</span>
                  </button>
                )}
              </div>

              {addingTagCatId === cat.id && (
                <div className="mb-2 p-2 bg-surface-card rounded-md border border-border-base flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder={`添加 ${cat.name} 标签...`}
                    value={newTagName}
                    onChange={e => setNewTagName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleCreateTagSubmit(cat.id);
                      if (e.key === 'Escape') setAddingTagCatId(null);
                    }}
                    autoFocus
                    className="flex-1 bg-surface-sunken text-xs text-text-strong px-2 py-1 rounded-sm outline-none border border-border-base focus:border-primary-border"
                  />
                  <button
                    onClick={() => handleCreateTagSubmit(cat.id)}
                    className="px-2 py-1 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-[11px] font-medium cursor-pointer"
                  >
                    保存
                  </button>
                  <button
                    onClick={() => setAddingTagCatId(null)}
                    className="p-1 text-text-muted hover:text-text-strong cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                {catTags.length === 0 ? (
                  <span className="text-[11px] text-text-subtle">暂无标签</span>
                ) : (
                  catTags.map(tag => {
                    const isSelected = selectedTagIds.has(tag.id);
                    const count = tagCountsMap.get(tag.id) || 0;

                    return (
                      <button
                        key={tag.id}
                        onClick={() => onToggleTagFilter(tag.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs transition-colors cursor-pointer border ${
                          isSelected
                            ? 'bg-primary-soft text-primary-text border-primary-border'
                            : 'bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border-border-subtle'
                        }`}
                      >
                        <span className="font-medium">{tag.name}</span>
                        {count > 0 && (
                          <span className="text-[10px] font-mono tabular-nums opacity-75">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom: Progressive Disclosure for Tag/Dimension Management */}
      <div className="mt-4 pt-3 border-t border-border-subtle">
        {!isManageMode ? (
          <div className="flex items-center justify-between">
            <button
              onClick={() => setIsManageMode(true)}
              className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text-strong transition-colors cursor-pointer group"
            >
              <Settings className="w-3.5 h-3.5 text-text-muted group-hover:text-primary-text transition-colors" />
              <span>管理分类维度与标签</span>
            </button>

            <div className="text-[11px] text-text-subtle font-mono tabular-nums">
              共 {categories.length} 个维度 · {allTags.length} 个标签
            </div>
          </div>
        ) : (
          <div className="space-y-3 bg-surface-sunken p-3 rounded-md border border-border-base">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-primary-text flex items-center gap-1.5">
                  <Settings className="w-3.5 h-3.5" />
                  维度与标签管理模式
                </span>
                <span className="text-[11px] text-text-muted hidden sm:inline">
                  可在上方各维度卡片中添加新标签，或在下方新建自定义维度
                </span>
              </div>
              <button
                onClick={() => {
                  setIsManageMode(false);
                  setIsAddingCategory(false);
                  setAddingTagCatId(null);
                }}
                className="px-2.5 py-1 bg-surface-card hover:bg-surface-popover border border-border-base text-text-strong rounded-sm text-xs font-medium transition-colors cursor-pointer"
              >
                完成退出管理
              </button>
            </div>

            {isAddingCategory ? (
              <div className="flex items-center gap-2 bg-surface-card p-2 rounded-md border border-border-base">
                <input
                  type="text"
                  placeholder="维度名称 (如: 商业授权 / 硬件配置)..."
                  value={newCatName}
                  onChange={e => setNewCatName(e.target.value)}
                  className="bg-surface-sunken text-xs text-text-strong px-2.5 py-1.5 rounded-sm border border-border-base focus:border-primary-border outline-none w-56"
                  autoFocus
                />
                <button
                  onClick={handleCreateCategorySubmit}
                  className="px-3 py-1.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-xs font-semibold cursor-pointer"
                >
                  确定新建
                </button>
                <button
                  onClick={() => setIsAddingCategory(false)}
                  className="p-1.5 text-text-muted hover:text-text-strong cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsAddingCategory(true)}
                className="inline-flex items-center gap-1.5 text-xs text-primary-text hover:underline transition-colors cursor-pointer py-0.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建自定义标签维度</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
