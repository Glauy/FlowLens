/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Tag as TagIcon,
  Layers,
  Plus,
  Star,
  FolderOpen,
  SlidersHorizontal,
  RotateCcw,
  BookOpen,
  Cpu,
  Sun,
  Moon,
  Palette,
  Settings,
  BotMessageSquare
} from 'lucide-react';
import type { WorkflowSummaryRecord, Tag, TagCategory } from '../../types/workflow';
import { THEME_OPTIONS, type ThemeId, type ColorMode } from '../../lib/appearance';
import { openWorkspaceSettings, type WorkspacePreferences } from '../../lib/preferences';

export type PaletteCategory = 'all' | 'workflows' | 'tags' | 'notes' | 'nodes' | 'actions';

export interface PaletteItem {
  id: string;
  type: 'workflow' | 'tag' | 'note' | 'node' | 'action';
  section: string;
  title: string;
  subtitle?: string;
  meta?: string;
  icon: React.ReactNode;
  onExecute: () => void;
}

export const CATEGORY_TABS: { key: PaletteCategory; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'workflows', label: '工作流' },
  { key: 'tags', label: '标签' },
  { key: 'notes', label: '笔记' },
  { key: 'nodes', label: '节点与模型' },
  { key: 'actions', label: '快捷指令' }
];

export function renderHighlightedText(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const lowerText = text.toLowerCase();
  const idx = lowerText.indexOf(query);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-primary-soft text-primary-text rounded-xs px-0.5 font-medium">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}

export interface BuildPaletteItemsParams {
  cleanQuery: string;
  rawQuery: string;
  activeCategory: PaletteCategory;
  sortedWorkflows: WorkflowSummaryRecord[];
  allTags: Tag[];
  categories: TagCategory[];
  workflowNotesMap: Map<string, string>;
  onClose: () => void;
  onSelectWorkflow: (id: string) => void;
  onSelectTag: (tagId: string) => void;
  onOpenImport: () => void;
  onOpenAssetHub?: () => void;
  onToggleViewMode: () => void;
  onClearFilters: () => void;
  onToggleFavorites: () => void;
  onAskAiAssistant?: (query: string) => void;
  currentTheme: ThemeId;
  currentMode: ColorMode;
  setTheme: (theme: ThemeId) => void;
  toggleMode: () => void;
  enableAssistant: boolean;
  updatePreferences: (patch: Partial<WorkspacePreferences>) => void;
}

export function buildCommandPaletteItems(params: BuildPaletteItemsParams): PaletteItem[] {
  const {
    cleanQuery,
    rawQuery,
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
    enableAssistant,
    updatePreferences
  } = params;

  const list: PaletteItem[] = [];

  const wfSource = cleanQuery
    ? sortedWorkflows
    : activeCategory === 'all'
      ? sortedWorkflows.slice(0, 6)
      : sortedWorkflows;

  for (const wf of wfSource) {
    const nameMatch = wf.name.toLowerCase().includes(cleanQuery);
    const descMatch = wf.description.toLowerCase().includes(cleanQuery);
    const modelMatch = wf.modelInfo.toLowerCase().includes(cleanQuery);

    if (!cleanQuery || nameMatch || descMatch || modelMatch) {
      const isGenericDesc =
        !wf.description ||
        /^包含\s*\d+\s*个节点/.test(wf.description.trim()) ||
        wf.description.trim() === '空白工作流画布，待添加节点或由智能副驾直接构建链路。';

      list.push({
        id: `wf_${wf.id}`,
        type: 'workflow',
        section: cleanQuery ? '工作流' : '最近工作流',
        title: wf.name,
        subtitle: isGenericDesc ? undefined : wf.description,
        meta: `${wf.modelInfo} · ${wf.nodeCount} 节点`,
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

    if ((cleanQuery && (tagMatch || descMatch)) || (!cleanQuery && activeCategory === 'tags')) {
      list.push({
        id: `tag_${tag.id}`,
        type: 'tag',
        section: '多维标签',
        title: tag.name,
        subtitle: tag.description || undefined,
        meta: cat?.name || '标签',
        icon: <TagIcon className="w-4 h-4 text-text-muted" />,
        onExecute: () => {
          onClose();
          onSelectTag(tag.id);
        }
      });
    }
  }

  if (cleanQuery || activeCategory === 'notes') {
    for (const wf of sortedWorkflows) {
      const note = workflowNotesMap.get(wf.id) || '';
      if (!note.trim()) continue;
      const noteLower = note.toLowerCase();
      const matchPos = cleanQuery ? noteLower.indexOf(cleanQuery) : 0;

      if (matchPos !== -1) {
        const start = Math.max(0, matchPos - 28);
        const end = Math.min(note.length, matchPos + Math.max(cleanQuery.length, 1) + 64);
        const rawSnippet = note.substring(start, end).replace(/[#*`\n]+/g, ' ').trim();
        const formattedSnippet =
          (start > 0 ? '…' : '') + rawSnippet + (end < note.length ? '…' : '');

        list.push({
          id: `note_${wf.id}`,
          type: 'note',
          section: '笔记心得',
          title: wf.name,
          subtitle: formattedSnippet,
          meta: '备忘',
          icon: <BookOpen className="w-4 h-4 text-text-muted" />,
          onExecute: () => {
            onClose();
            onSelectWorkflow(wf.id);
          }
        });
      }
    }
  }

  if (cleanQuery) {
    for (const wf of sortedWorkflows) {
      const customNodes = wf.extractedMeta?.customNodeTypes || [];
      const ckpts = wf.extractedMeta?.checkpoints || [];

      const matchedNode = customNodes.find(cn => cn.toLowerCase().includes(cleanQuery));
      const matchedCkpt = ckpts.find(ck => ck.toLowerCase().includes(cleanQuery));

      if (matchedNode) {
        list.push({
          id: `node_${wf.id}_${matchedNode}`,
          type: 'node',
          section: '节点与模型',
          title: matchedNode,
          subtitle: `位于工作流「${wf.name}」`,
          meta: '算子节点',
          icon: <Cpu className="w-4 h-4 text-text-muted" />,
          onExecute: () => {
            onClose();
            onSelectWorkflow(wf.id);
          }
        });
      } else if (matchedCkpt) {
        list.push({
          id: `ckpt_${wf.id}_${matchedCkpt}`,
          type: 'node',
          section: '节点与模型',
          title: matchedCkpt,
          subtitle: `位于工作流「${wf.name}」`,
          meta: 'Checkpoint',
          icon: <Cpu className="w-4 h-4 text-text-muted" />,
          onExecute: () => {
            onClose();
            onSelectWorkflow(wf.id);
          }
        });
      }
    }
  }

  if (!cleanQuery || '收录工作流 导入 import add new 新建'.includes(cleanQuery)) {
    list.push({
      id: 'action_import',
      type: 'action',
      section: '常用操作',
      title: '收录 / 新建工作流',
      subtitle: '拖入 ComfyUI JSON 或创建空白画布',
      meta: '指令',
      icon: <Plus className="w-4 h-4 text-primary-text" />,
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
      section: '常用操作',
      title: '打开全局素材库',
      subtitle: '浏览参考图、输出成果、音频及全量媒体',
      meta: '导航',
      icon: <FolderOpen className="w-4 h-4 text-text-muted" />,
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
      section: '常用操作',
      title: '切换「已标星」筛选',
      subtitle: '仅显示已标星的工作流',
      meta: '筛选',
      icon: <Star className="w-4 h-4 text-text-muted" />,
      onExecute: () => {
        onClose();
        onToggleFavorites();
      }
    });
  }

  if (!cleanQuery || '切换 视图 列表 网格 view toggle'.includes(cleanQuery)) {
    list.push({
      id: 'action_view_mode',
      type: 'action',
      section: '常用操作',
      title: '切换卡片网格 / 紧凑列表视图',
      subtitle: '在拓扑缩略图与高密度表格之间切换',
      meta: '视图',
      icon: <SlidersHorizontal className="w-4 h-4 text-text-muted" />,
      onExecute: () => {
        onClose();
        onToggleViewMode();
      }
    });
  }

  if (!cleanQuery || '重置 清空 clear reset 筛选'.includes(cleanQuery)) {
    list.push({
      id: 'action_reset',
      type: 'action',
      section: '常用操作',
      title: '重置所有筛选条件',
      subtitle: '清空当前已选标签与搜索词',
      meta: '重置',
      icon: <RotateCcw className="w-4 h-4 text-text-muted" />,
      onExecute: () => {
        onClose();
        onClearFilters();
      }
    });
  }

  if (!cleanQuery || '日间 夜间 深色 浅色 明暗 dark light mode theme'.includes(cleanQuery)) {
    list.push({
      id: 'action_toggle_mode',
      type: 'action',
      section: '常用操作',
      title: currentMode === 'dark' ? '切换为浅色模式' : '切换为深色模式',
      subtitle: '保持当前强调色不变',
      meta: '外观',
      icon:
        currentMode === 'dark' ? (
          <Sun className="w-4 h-4 text-text-muted" />
        ) : (
          <Moon className="w-4 h-4 text-text-muted" />
        ),
      onExecute: () => {
        toggleMode();
        onClose();
      }
    });
  }

  if (!cleanQuery || 'ai 副驾 智能助手 copilot agent 悬浮'.includes(cleanQuery)) {
    list.push({
      id: 'action_toggle_assistant',
      type: 'action',
      section: '常用操作',
      title: enableAssistant ? '隐藏 AI 副驾悬浮窗' : '启用 AI 副驾悬浮工具',
      subtitle: enableAssistant
        ? '关闭全局浮动 AI 副驾，保持界面极简纯净'
        : '在右下角开启可自由拖拽的 AI 副驾（快捷键 ⌘J）',
      meta: enableAssistant ? '已启用' : '未启用',
      icon: <BotMessageSquare className="w-4 h-4 text-primary-text" />,
      onExecute: () => {
        updatePreferences({ enableAssistant: !enableAssistant });
        onClose();
      }
    });
  }

  if (!cleanQuery || '设置 偏好 模型 提供商 封面 拓扑 settings preferences'.includes(cleanQuery)) {
    list.push({
      id: 'action_open_settings',
      type: 'action',
      section: '常用操作',
      title: '打开设置与个人偏好',
      subtitle: '调整卡片封面/拓扑策略、画布默认参数、大模型提供商与备份',
      meta: '⌘,',
      icon: <Settings className="w-4 h-4 text-text-muted" />,
      onExecute: () => {
        onClose();
        openWorkspaceSettings('appearance');
      }
    });
  }

  if (cleanQuery || activeCategory === 'actions') {
    for (const opt of THEME_OPTIONS) {
      if (
        !cleanQuery ||
        `主题 theme ${opt.name} ${opt.englishName} ${opt.accentLabel}`.toLowerCase().includes(cleanQuery)
      ) {
        list.push({
          id: `action_theme_${opt.id}`,
          type: 'action',
          section: '主题配色',
          title: `切换主题：${opt.name}`,
          subtitle: `${opt.contextLabel} · ${opt.accentLabel}`,
          meta: currentTheme === opt.id ? '当前' : opt.englishName,
          icon: <Palette className="w-4 h-4 text-text-muted" />,
          onExecute: () => {
            setTheme(opt.id);
            onClose();
          }
        });
      }
    }
  }

  if (cleanQuery.length >= 2 && onAskAiAssistant) {
    const trimmedOriginal = rawQuery.trim();
    list.push({
      id: 'action_ask_ai_semantic',
      type: 'action',
      section: 'AI 副驾语义检索',
      title: `交由 AI 副驾语义检索并解答：“${trimmedOriginal}”`,
      subtitle: '按意图匹配工作流库、对比版本或分析显存/模型适配建议',
      meta: '⌘J 副驾',
      icon: <BotMessageSquare className="w-4 h-4 text-primary-text" />,
      onExecute: () => {
        onClose();
        onAskAiAssistant(trimmedOriginal);
      }
    });
  }

  return list;
}
