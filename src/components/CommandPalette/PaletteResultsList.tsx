/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CornerDownLeft } from 'lucide-react';
import {
  CATEGORY_TABS,
  renderHighlightedText,
  type PaletteCategory,
  type PaletteItem
} from './paletteItemBuilder';

interface PaletteResultsListProps {
  activeCategory: PaletteCategory;
  onSelectCategory: (category: PaletteCategory) => void;
  query: string;
  cleanQuery: string;
  filteredItems: PaletteItem[];
  groupedSections: { label: string; items: { item: PaletteItem; flatIndex: number }[] }[];
  selectedIndex: number;
  onHoverIndex: (idx: number) => void;
  listRef: React.RefObject<HTMLDivElement | null>;
}

export const PaletteResultsList: React.FC<PaletteResultsListProps> = ({
  activeCategory,
  onSelectCategory,
  query,
  cleanQuery,
  filteredItems,
  groupedSections,
  selectedIndex,
  onHoverIndex,
  listRef
}) => {
  return (
    <>
      <div className="h-9 px-4 border-b border-border-subtle bg-surface-canvas/40 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-4 h-full">
          {CATEGORY_TABS.map(tab => {
            const isActive = activeCategory === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectCategory(tab.key)}
                className={`relative h-full flex items-center text-xs transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-text-strong font-semibold'
                    : 'text-text-muted hover:text-text-strong font-medium'
                }`}
              >
                <span>{tab.label}</span>
                {isActive && (
                  <span className="absolute bottom-0 inset-x-0 h-[2px] bg-primary-base rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-mono tabular-nums text-text-subtle hidden sm:inline">
          {filteredItems.length} 项
        </span>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-3">
        {filteredItems.length === 0 ? (
          <div className="py-12 text-center space-y-1.5">
            <p className="text-xs font-medium text-text-base">
              {query ? `未找到与「${query}」匹配的内容` : '当前分类下暂无可展示结果'}
            </p>
            <p className="text-[11px] text-text-subtle">
              {activeCategory === 'nodes' && !query
                ? '输入节点类名（如 KSampler、ControlNet）或模型名开始检索'
                : '可尝试搜索模型名（Flux / Qwen / Wan）、标签或快捷操作'}
            </p>
          </div>
        ) : (
          groupedSections.map(section => (
            <div key={section.label} className="space-y-0.5">
              <div className="px-2.5 py-1 text-[11px] font-medium text-text-subtle">
                {section.label}
              </div>
              {section.items.map(({ item, flatIndex }) => {
                const isSelected = flatIndex === selectedIndex;

                return (
                  <button
                    key={item.id}
                    type="button"
                    data-palette-item
                    onMouseEnter={() => onHoverIndex(flatIndex)}
                    onClick={item.onExecute}
                    className={`w-full text-left px-2.5 py-2 rounded-md flex items-center gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary-soft text-text-strong'
                        : 'hover:bg-state-hover text-text-base'
                    }`}
                  >
                    <span className="w-5 h-5 flex items-center justify-center shrink-0">
                      {item.icon}
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium truncate">
                        {renderHighlightedText(item.title, cleanQuery)}
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-text-muted truncate mt-0.5">
                          {renderHighlightedText(item.subtitle, cleanQuery)}
                        </div>
                      )}
                    </div>

                    {item.meta && (
                      <span className="text-[11px] font-mono tabular-nums text-text-subtle shrink-0 max-w-[140px] truncate">
                        {item.meta}
                      </span>
                    )}

                    {isSelected && (
                      <kbd className="shrink-0 inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-primary-text bg-surface-card border border-primary-border rounded-sm">
                        <CornerDownLeft className="w-2.5 h-2.5" />
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>

      <div className="px-4 py-2 bg-surface-canvas/50 border-t border-border-subtle flex items-center justify-between text-[11px] text-text-subtle shrink-0">
        <div className="flex items-center gap-3.5 font-mono">
          <span className="flex items-center gap-1">
            <kbd className="px-1 bg-surface-card border border-border-base rounded-xs text-text-muted">↑</kbd>
            <kbd className="px-1 bg-surface-card border border-border-base rounded-xs text-text-muted">↓</kbd>
            <span className="font-sans">选择</span>
          </span>
          <span className="flex items-center gap-1">
            <kbd className="px-1 bg-surface-card border border-border-base rounded-xs text-text-muted">↵</kbd>
            <span className="font-sans">打开</span>
          </span>
          <span className="flex items-center gap-1">
            <kbd className="px-1 bg-surface-card border border-border-base rounded-xs text-text-muted">Tab</kbd>
            <span className="font-sans">切分类</span>
          </span>
        </div>
        <span className="hidden sm:inline text-text-subtle">⌘K 快速唤起</span>
      </div>
    </>
  );
};
