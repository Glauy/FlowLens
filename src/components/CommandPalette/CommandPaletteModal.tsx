/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { WorkflowSummaryRecord, Tag, TagCategory } from '../../types/workflow';
import { Search, X } from 'lucide-react';
import { useAppearance } from '../../lib/appearance';
import { usePreferences } from '../../lib/preferences';
import {
  buildCommandPaletteItems,
  CATEGORY_TABS,
  type PaletteCategory,
  type PaletteItem
} from './paletteItemBuilder';
import { PaletteResultsList } from './PaletteResultsList';

export type { PaletteCategory };

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflows: WorkflowSummaryRecord[];
  allTags: Tag[];
  categories: TagCategory[];
  workflowTagsMap: Map<string, { tag: Tag; category: TagCategory }[]>;
  workflowNotesMap: Map<string, string>;
  onSelectWorkflow: (id: string) => void;
  onSelectTag: (tagId: string) => void;
  onOpenImport: () => void;
  onOpenAssetHub?: () => void;
  onToggleViewMode: () => void;
  onClearFilters: () => void;
  onToggleFavorites: () => void;
  onAskAiAssistant?: (query: string) => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  workflows,
  allTags,
  categories,
  workflowNotesMap,
  onSelectWorkflow,
  onSelectTag,
  onOpenImport,
  onOpenAssetHub,
  onToggleViewMode,
  onClearFilters,
  onToggleFavorites,
  onAskAiAssistant
}) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<PaletteCategory>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { theme: currentTheme, mode: currentMode, setTheme, toggleMode } = useAppearance();
  const { preferences, updatePreferences } = usePreferences();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveCategory('all');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const cleanQuery = query.trim().toLowerCase();

  const sortedWorkflows = useMemo(
    () => [...workflows].sort((a, b) => b.updatedAt - a.updatedAt),
    [workflows]
  );

  const items = useMemo(
    () =>
      buildCommandPaletteItems({
        cleanQuery,
        rawQuery: query,
        activeCategory,
        sortedWorkflows,
        allTags,
        categories,
        workflowNotesMap,
        onClose,
        onSelectWorkflow,
        onSelectTag,
        onOpenImport,
        onOpenAssetHub,
        onToggleViewMode,
        onClearFilters,
        onToggleFavorites,
        onAskAiAssistant,
        currentTheme,
        currentMode,
        setTheme,
        toggleMode,
        enableAssistant: preferences.enableAssistant,
        updatePreferences
      }),
    [
      cleanQuery,
      query,
      activeCategory,
      sortedWorkflows,
      allTags,
      categories,
      workflowNotesMap,
      onClose,
      onOpenImport,
      onOpenAssetHub,
      onToggleFavorites,
      onClearFilters,
      onToggleViewMode,
      onSelectWorkflow,
      onSelectTag,
      onAskAiAssistant,
      currentTheme,
      currentMode,
      setTheme,
      toggleMode,
      preferences.enableAssistant,
      updatePreferences
    ]
  );

  const filteredItems = useMemo(() => {
    if (activeCategory === 'all') return items;
    if (activeCategory === 'workflows') return items.filter(i => i.type === 'workflow');
    if (activeCategory === 'tags') return items.filter(i => i.type === 'tag');
    if (activeCategory === 'notes') return items.filter(i => i.type === 'note');
    if (activeCategory === 'nodes') return items.filter(i => i.type === 'node');
    if (activeCategory === 'actions') return items.filter(i => i.type === 'action');
    return items;
  }, [items, activeCategory]);

  const groupedSections = useMemo(() => {
    const groups: { label: string; items: { item: PaletteItem; flatIndex: number }[] }[] = [];
    const groupMap = new Map<
      string,
      { label: string; items: { item: PaletteItem; flatIndex: number }[] }
    >();

    filteredItems.forEach((item, flatIndex) => {
      let group = groupMap.get(item.section);
      if (!group) {
        group = { label: item.section, items: [] };
        groupMap.set(item.section, group);
        groups.push(group);
      }
      group.items.push({ item, flatIndex });
    });

    return groups;
  }, [filteredItems]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredItems]);

  const scrollIntoView = (index: number) => {
    if (!listRef.current) return;
    const elements = listRef.current.querySelectorAll('[data-palette-item]');
    if (elements[index]) {
      elements[index].scrollIntoView({ block: 'nearest' });
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const idx = CATEGORY_TABS.findIndex(t => t.key === activeCategory);
      const nextIdx = e.shiftKey
        ? (idx - 1 + CATEGORY_TABS.length) % CATEGORY_TABS.length
        : (idx + 1) % CATEGORY_TABS.length;
      setActiveCategory(CATEGORY_TABS[nextIdx].key);
      return;
    }

    if (filteredItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = selectedIndex + 1 < filteredItems.length ? selectedIndex + 1 : 0;
      setSelectedIndex(nextIdx);
      scrollIntoView(nextIdx);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = selectedIndex - 1 >= 0 ? selectedIndex - 1 : filteredItems.length - 1;
      setSelectedIndex(prevIdx);
      scrollIntoView(prevIdx);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].onExecute();
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh] px-4 bg-scrim backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局指令搜索"
        className="w-full max-w-xl bg-surface-dialog border border-border-base rounded-xl shadow-dialog overflow-hidden flex flex-col max-h-[70vh] text-text-base"
        onClick={e => e.stopPropagation()}
      >
        <div className="h-12 px-4 border-b border-border-subtle flex items-center gap-3 shrink-0">
          <Search className="w-4 h-4 text-text-subtle shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="搜索工作流、标签、笔记、节点算子或执行指令..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            className="flex-1 bg-transparent text-sm text-text-strong placeholder:text-text-subtle outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-sm text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer transition-colors"
              aria-label="清空搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-text-subtle bg-surface-sunken border border-border-subtle rounded-sm">
              ESC
            </kbd>
          )}
        </div>

        <PaletteResultsList
          activeCategory={activeCategory}
          onSelectCategory={setActiveCategory}
          query={query}
          cleanQuery={cleanQuery}
          filteredItems={filteredItems}
          groupedSections={groupedSections}
          selectedIndex={selectedIndex}
          onHoverIndex={setSelectedIndex}
          listRef={listRef}
        />
      </div>
    </div>
  );
};
