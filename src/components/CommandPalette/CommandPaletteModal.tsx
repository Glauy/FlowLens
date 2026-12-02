/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  WorkflowRecord,
  Tag,
  TagCategory
} from '../../types/workflow';
import {
  Search,
  X,
  Tag as TagIcon,
  Layers,
  Plus,
  Star,
  FolderOpen,
  SlidersHorizontal,
  RotateCcw,
  BookOpen,
  Cpu,
  CornerDownLeft,
  Sun,
  Moon,
  Palette
} from 'lucide-react';
import { THEME_OPTIONS, useAppearance } from '../../lib/appearance';

export type PaletteCategory = 'all' | 'workflows' | 'tags' | 'notes' | 'nodes' | 'actions';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflows: WorkflowRecord[];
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
}

interface PaletteItem {
  id: string;
  type: 'workflow' | 'tag' | 'note' | 'node' | 'action';
  title: string;
  subtitle?: string;
  categoryLabel?: string;
  badge?: string;
  matchedSnippet?: string;
  icon: React.ReactNode;
  onExecute: () => void;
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
  onToggleFavorites
}) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<PaletteCategory>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { theme: currentTheme, mode: currentMode, setTheme, toggleMode } = useAppearance();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveCategory('all');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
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

  const items = useMemo(() => {
    const list: PaletteItem[] = [];

    if (!cleanQuery || '收录工作流 导入 import add new'.includes(cleanQuery)) {
      list.push({
        id: 'action_import',
        type: 'action',
        title: '收录 / 导入新 ComfyUI 工作流',
        subtitle: '支持拖入 JSON / PNG / WebP 原生工作流文件',
        icon: <Plus className="w-4 h-4 text-primary-text" />,
        badge: '快捷指令',
        onExecute: () => {
          onClose();
          onOpenImport();
        }
      });
    }

    if (onOpenAssetHub && (!cleanQuery || '素材库 资产 asset hub media 图片 视频'.includes(cleanQuery))) {
      list.push({
        id: 'action_asset_hub',
        type: 'action',
        title: '前往全局素材资产中心 (Asset Hub)',
        subtitle: '浏览参考图、生成结果、音频及全量媒体库',
        icon: <FolderOpen className="w-4 h-4 text-text-base" />,
        badge: '资源管理',
        onExecute: () => {
          onClose();
          onOpenAssetHub();
        }
      });
    }

    if (!cleanQuery || '收藏 标星 favorite star'.includes(cleanQuery)) {
      list.push({
        id: 'action_fav',
        type: 'action',
        title: '切换标星收藏过滤状态',
        subtitle: '仅显示已标星典藏的高价值工作流',
        icon: <Star className="w-4 h-4 text-text-base" />,
        badge: '视图筛选',
        onExecute: () => {
          onClose();
          onToggleFavorites();
        }
      });
    }

    if (!cleanQuery || '重置 清空 clear reset 筛选'.includes(cleanQuery)) {
      list.push({
        id: 'action_reset',
        type: 'action',
        title: '重置所有多维标签与关键词筛选',
        subtitle: '恢复默认无过滤的工作流浏览状态',
        icon: <RotateCcw className="w-4 h-4 text-text-base" />,
        badge: '重置',
        onExecute: () => {
          onClose();
          onClearFilters();
        }
      });
    }

    if (!cleanQuery || '切换 视图 列表 网格 view toggle'.includes(cleanQuery)) {
      list.push({
        id: 'action_view_mode',
        type: 'action',
        title: '切换卡片网格 / 紧凑列表视图',
        subtitle: '快速切换工作流的视觉缩略图与高密度列表模式',
        icon: <SlidersHorizontal className="w-4 h-4 text-text-base" />,
        badge: '显示切换',
        onExecute: () => {
          onClose();
          onToggleViewMode();
        }
      });
    }

    if (!cleanQuery || '日间 夜间 深色 浅色 明暗 dark light mode theme'.includes(cleanQuery)) {
      list.push({
        id: 'action_toggle_mode',
        type: 'action',
        title: currentMode === 'dark' ? '切换为日间浅色模式 (Light)' : '切换为夜间深色模式 (Dark)',
        subtitle: '仅改变明暗材料映射，保持当前语境主题不变',
        icon: currentMode === 'dark' ? <Sun className="w-4 h-4 text-text-base" /> : <Moon className="w-4 h-4 text-text-base" />,
        badge: '明暗模式',
        onExecute: () => {
          toggleMode();
          onClose();
        }
      });
    }

    for (const opt of THEME_OPTIONS) {
      if (
        !cleanQuery ||
        `主题 theme ${opt.name} ${opt.englishName} ${opt.accentLabel}`.toLowerCase().includes(cleanQuery)
      ) {
        list.push({
          id: `action_theme_${opt.id}`,
          type: 'action',
          title: `切换主题：${opt.name} (${opt.englishName})`,
          subtitle: `${opt.contextLabel} · 主色：${opt.accentLabel}${currentTheme === opt.id ? ' · 当前生效' : ''}`,
          icon: <Palette className="w-4 h-4 text-primary-text" />,
          badge: currentTheme === opt.id ? '当前主题' : '语境主题',
          onExecute: () => {
            setTheme(opt.id);
            onClose();
          }
        });
      }
    }

    for (const wf of workflows) {
      const nameMatch = wf.name.toLowerCase().includes(cleanQuery);
      const descMatch = wf.description.toLowerCase().includes(cleanQuery);
      const modelMatch = wf.modelInfo.toLowerCase().includes(cleanQuery);

      if (!cleanQuery || nameMatch || descMatch || modelMatch) {
        list.push({
          id: `wf_${wf.id}`,
          type: 'workflow',
          title: wf.name,
          subtitle: wf.description || `${wf.modelInfo} 架构 · ${wf.nodeCount} 节点 / ${wf.linkCount} 连线`,
          badge: wf.modelInfo,
          icon: <Layers className="w-4 h-4 text-primary-text" />,
          onExecute: () => {
            onClose();
            onSelectWorkflow(wf.id);
          }
        });
      }
    }

    for (const tag of allTags) {
      const cat = categories.find(c => c.id === tag.categoryId);
      const tagMatch = tag.name.toLowerCase().includes(cleanQuery);
      const descMatch = tag.description && tag.description.toLowerCase().includes(cleanQuery);

      if (cleanQuery && (tagMatch || descMatch)) {
        list.push({
          id: `tag_${tag.id}`,
          type: 'tag',
          title: tag.name,
          subtitle: tag.description || `属于【${cat?.name || '标签'}】分类`,
          categoryLabel: cat?.name,
          badge: cat?.name,
          icon: <TagIcon className="w-4 h-4 text-text-base" />,
          onExecute: () => {
            onClose();
            onSelectTag(tag.id);
          }
        });
      }
    }

    if (cleanQuery) {
      for (const wf of workflows) {
        const note = workflowNotesMap.get(wf.id) || '';
        const noteLower = note.toLowerCase();
        const matchPos = noteLower.indexOf(cleanQuery);

        if (matchPos !== -1) {
          const start = Math.max(0, matchPos - 30);
          const end = Math.min(note.length, matchPos + cleanQuery.length + 50);
          const rawSnippet = note.substring(start, end).replace(/[#*`\n]/g, ' ');
          const formattedSnippet =
            (start > 0 ? '...' : '') + rawSnippet.trim() + (end < note.length ? '...' : '');

          list.push({
            id: `note_${wf.id}`,
            type: 'note',
            title: `笔记穿透: ${wf.name}`,
            subtitle: formattedSnippet,
            matchedSnippet: formattedSnippet,
            badge: '知识备忘',
            icon: <BookOpen className="w-4 h-4 text-text-base" />,
            onExecute: () => {
              onClose();
              onSelectWorkflow(wf.id);
            }
          });
        }
      }
    }

    if (cleanQuery) {
      for (const wf of workflows) {
        const customNodes = wf.extractedMeta?.customNodeTypes || [];
        const ckpts = wf.extractedMeta?.checkpoints || [];

        const matchedNode = customNodes.find(cn => cn.toLowerCase().includes(cleanQuery));
        const matchedCkpt = ckpts.find(ck => ck.toLowerCase().includes(cleanQuery));

        if (matchedNode) {
          list.push({
            id: `node_${wf.id}_${matchedNode}`,
            type: 'node',
            title: `包含算子: ${matchedNode}`,
            subtitle: `来自工作流: ${wf.name} (${wf.modelInfo})`,
            badge: '节点组件',
            icon: <Cpu className="w-4 h-4 text-text-base" />,
            onExecute: () => {
              onClose();
              onSelectWorkflow(wf.id);
            }
          });
        } else if (matchedCkpt) {
          list.push({
            id: `ckpt_${wf.id}_${matchedCkpt}`,
            type: 'node',
            title: `包含模型权重: ${matchedCkpt}`,
            subtitle: `来自工作流: ${wf.name}`,
            badge: 'Checkpoint',
            icon: <Cpu className="w-4 h-4 text-text-base" />,
            onExecute: () => {
              onClose();
              onSelectWorkflow(wf.id);
            }
          });
        }
      }
    }

    return list;
  }, [
    cleanQuery,
    workflows,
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
    currentTheme,
    currentMode,
    setTheme,
    toggleMode
  ]);

  const filteredItems = useMemo(() => {
    if (activeCategory === 'all') return items;
    if (activeCategory === 'workflows') return items.filter(i => i.type === 'workflow');
    if (activeCategory === 'tags') return items.filter(i => i.type === 'tag');
    if (activeCategory === 'notes') return items.filter(i => i.type === 'note');
    if (activeCategory === 'nodes') return items.filter(i => i.type === 'node');
    if (activeCategory === 'actions') return items.filter(i => i.type === 'action');
    return items;
  }, [items, activeCategory]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredItems]);

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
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

  const scrollIntoView = (index: number) => {
    if (!listRef.current) return;
    const elements = listRef.current.querySelectorAll('[data-palette-item]');
    if (elements[index]) {
      elements[index].scrollIntoView({ block: 'nearest' });
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-scrim backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col max-h-[72vh] text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Search Input Box */}
        <div className="p-3.5 border-b border-border-subtle flex items-center gap-3 bg-surface-sidebar">
          <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text shrink-0">
            <Search className="w-4 h-4" />
          </div>
          <input
            ref={inputRef}
            type="text"
            placeholder="全局指令搜索：工作流、多维标签、笔记心得、节点算子 (支持 ⌘K)..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            className="flex-1 bg-transparent text-sm text-text-strong placeholder-text-subtle outline-none"
          />
          {query ? (
            <button
              onClick={() => setQuery('')}
              className="p-1 rounded-sm text-text-muted hover:text-text-strong cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-text-muted bg-surface-sunken border border-border-base rounded-sm">
              ESC
            </kbd>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div className="px-3.5 py-2 border-b border-border-subtle bg-surface-card flex items-center gap-1.5 overflow-x-auto text-xs">
          {[
            { key: 'all', label: '全部' },
            { key: 'workflows', label: '工作流' },
            { key: 'tags', label: '标签' },
            { key: 'notes', label: '笔记心得' },
            { key: 'nodes', label: '节点与模型' },
            { key: 'actions', label: '快捷指令' }
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveCategory(tab.key as PaletteCategory)}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer text-xs font-medium border ${
                activeCategory === tab.key
                  ? 'bg-primary-soft text-primary-text border-primary-border'
                  : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <span className="ml-auto text-[11px] font-mono tabular-nums text-text-subtle hidden sm:inline">
            共 {filteredItems.length} 条结果
          </span>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Search className="w-7 h-7 text-text-subtle mx-auto" />
              <p className="text-xs text-text-muted">未找到包含 &ldquo;{query}&rdquo; 的结果</p>
              <p className="text-[11px] text-text-subtle">
                可尝试搜索模型名称如 Flux、SDXL，或技术如 PuLID、ControlNet
              </p>
            </div>
          ) : (
            filteredItems.map((item, index) => {
              const isSelected = index === selectedIndex;

              return (
                <div
                  key={item.id}
                  data-palette-item
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={item.onExecute}
                  className={`p-2.5 rounded-md flex items-center gap-3 transition-colors cursor-pointer group border ${
                    isSelected
                      ? 'bg-primary-soft border-primary-border text-text-strong'
                      : 'hover:bg-state-hover border-transparent text-text-base'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 transition-colors border ${
                      isSelected
                        ? 'bg-surface-card border-primary-border'
                        : 'bg-surface-sunken border-border-base'
                    }`}
                  >
                    {item.icon}
                  </div>

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold truncate group-hover:text-text-strong transition-colors">
                        {item.title}
                      </span>
                      {item.badge && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-base shrink-0">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    {item.subtitle && (
                      <p className="text-[11px] text-text-muted truncate leading-relaxed">
                        {item.subtitle}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <kbd className="text-[10px] font-mono text-text-muted bg-surface-sunken border border-border-base px-1.5 py-0.5 rounded-sm flex items-center gap-0.5">
                      <span>回车</span>
                      <CornerDownLeft className="w-2.5 h-2.5" />
                    </kbd>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Shortcut Bar */}
        <div className="p-2.5 bg-surface-sidebar border-t border-border-subtle flex items-center justify-between text-[11px] text-text-subtle font-mono">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1 bg-surface-sunken border border-border-base rounded-sm text-text-muted">↑</kbd>
              <kbd className="px-1 bg-surface-sunken border border-border-base rounded-sm text-text-muted">↓</kbd>
              <span>导航</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 bg-surface-sunken border border-border-base rounded-sm text-text-muted">↵</kbd>
              <span>执行 / 打开</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 bg-surface-sunken border border-border-base rounded-sm text-text-muted">ESC</kbd>
              <span>退出</span>
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-text-muted font-sans">
            <span>FlowLens 指令中心</span>
          </div>
        </div>
      </div>
    </div>
  );
};
