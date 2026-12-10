/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { TagCategory, Tag } from '../../types/workflow';
import {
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

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !addingTagCatId && !isAddingCategory) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, addingTagCatId, isAddingCategory, onClose]);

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
      <div className="flex items-center justify-between pb-3 border-b border-border-subtle mb-4">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-semibold text-text-strong">多维标签筛选</span>
          <span className="text-[11px] text-text-subtle hidden sm:inline">
            同组任一匹配，跨组同时满足
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedTagIds.size > 0 && (
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-1 h-7 text-xs text-text-muted hover:text-text-strong px-2.5 rounded-md bg-surface-sunken border border-border-base hover:bg-state-hover transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span className="tabular-nums">清空已选 ({selectedTagIds.size})</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center text-text-muted hover:text-text-strong rounded-md hover:bg-state-hover transition-colors cursor-pointer"
            title="收起筛选面板 (ESC)"
            aria-label="收起筛选面板"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Flat Dimension Grid (No nested cards-within-cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5">
        {categories.map(cat => {
          const catTags = allTags.filter(t => t.categoryId === cat.id);
          const activeInCatCount = catTags.filter(t => selectedTagIds.has(t.id)).length;

          return (
            <div key={cat.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-text-strong">{cat.name}</span>
                  {activeInCatCount > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-primary-text font-medium">
                      已选 {activeInCatCount}
                    </span>
                  )}
                </div>

                {isManageMode && (
                  <button
                    type="button"
                    onClick={() => setAddingTagCatId(addingTagCatId === cat.id ? null : cat.id)}
                    className="text-[11px] text-primary-text hover:underline transition-colors cursor-pointer inline-flex items-center gap-0.5"
                    title="为该维度新增标签"
                  >
                    <Plus className="w-3 h-3" />
                    <span>新增</span>
                  </button>
                )}
              </div>

              {addingTagCatId === cat.id && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder={`新增 ${cat.name} 标签...`}
                    value={newTagName}
                    onChange={e => setNewTagName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') void handleCreateTagSubmit(cat.id);
                      if (e.key === 'Escape') setAddingTagCatId(null);
                    }}
                    autoFocus
                    className="flex-1 h-7 bg-surface-sunken text-xs text-text-strong px-2 rounded-sm outline-none border border-border-base focus:border-primary-border"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateTagSubmit(cat.id)}
                    className="h-7 px-2.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-xs font-medium cursor-pointer"
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingTagCatId(null)}
                    className="w-7 h-7 flex items-center justify-center text-text-muted hover:text-text-strong cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                {catTags.length === 0 ? (
                  <span className="text-[11px] text-text-subtle">暂无标签</span>
                ) : (
                  catTags.map(tag => {
                    const isSelected = selectedTagIds.has(tag.id);
                    const count = tagCountsMap.get(tag.id) || 0;

                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => onToggleTagFilter(tag.id)}
                        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs transition-colors cursor-pointer border ${
                          isSelected
                            ? 'bg-primary-soft text-primary-text border-primary-border font-medium'
                            : 'bg-surface-sunken/70 hover:bg-state-hover text-text-muted hover:text-text-strong border-transparent hover:border-border-base'
                        }`}
                      >
                        <span>{tag.name}</span>
                        {count > 0 && (
                          <span className="text-[10px] font-mono tabular-nums opacity-70">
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

      {/* Bottom Progressive Disclosure */}
      <div className="mt-4 pt-3 border-t border-border-subtle">
        {!isManageMode ? (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setIsManageMode(true)}
              className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text-strong transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>管理分类维度与标签</span>
            </button>

            <span className="text-[11px] text-text-subtle font-mono tabular-nums">
              {categories.length} 个维度 · {allTags.length} 个标签
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              {isAddingCategory ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="新维度名称（如：授权类型）..."
                    value={newCatName}
                    onChange={e => setNewCatName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') void handleCreateCategorySubmit();
                      if (e.key === 'Escape') setIsAddingCategory(false);
                    }}
                    className="h-7 bg-surface-sunken text-xs text-text-strong px-2.5 rounded-sm border border-border-base focus:border-primary-border outline-none w-52"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleCreateCategorySubmit}
                    className="h-7 px-3 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-xs font-medium cursor-pointer"
                  >
                    创建
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingCategory(false)}
                    className="w-7 h-7 flex items-center justify-center text-text-muted hover:text-text-strong cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddingCategory(true)}
                  className="inline-flex items-center gap-1 text-xs text-primary-text hover:underline transition-colors cursor-pointer font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新建标签维度</span>
                </button>
              )}
              <span className="text-[11px] text-text-subtle hidden sm:inline">
                点击各维度右侧「新增」即可添加标签
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsManageMode(false);
                setIsAddingCategory(false);
                setAddingTagCatId(null);
              }}
              className="h-7 px-3 bg-surface-sunken hover:bg-state-hover border border-border-base text-text-strong rounded-md text-xs font-medium transition-colors cursor-pointer"
            >
              完成管理
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
