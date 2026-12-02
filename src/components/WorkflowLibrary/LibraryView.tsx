/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  WorkflowRecord,
  TagCategory,
  Tag,
  WorkflowAssetRecord,
  AssetRecord
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { WorkflowCard } from './WorkflowCard';
import { WorkflowListItem } from './WorkflowListItem';
import { AppNav } from '../Navigation/AppSidebar';
import { WorkflowFilterPanel } from './WorkflowFilterPanel';
import { CommandPaletteModal } from '../CommandPalette/CommandPaletteModal';
import { BatchActionBar } from './BatchActionBar';
import { ImportModal } from './ImportModal';
import { BatchTagModal } from './BatchTagModal';
import { CoverPickerModal } from './CoverPickerModal';
import {
  LayoutGrid,
  List,
  SlidersHorizontal,
  Compass,
  ArrowUpDown,
  X,
  Star,
  ChevronDown,
  ChevronUp,
  Trash2
} from 'lucide-react';

interface LibraryViewProps {
  onOpenWorkflow: (id: string) => void;
  onOpenAssetHub?: () => void;
  activeNav?: AppNav;
  searchQuery?: string;
  setSearchQuery?: (q: string) => void;
  isImportModalOpen?: boolean;
  setIsImportModalOpen?: (open: boolean) => void;
  isCommandPaletteOpen?: boolean;
  setIsCommandPaletteOpen?: (open: boolean) => void;
  onDataChange?: () => void;
  refreshTrigger?: number;
}

type SortField = 'updatedAt' | 'createdAt' | 'name' | 'nodeCount';
type SortOrder = 'asc' | 'desc';

export const LibraryView: React.FC<LibraryViewProps> = ({
  onOpenWorkflow,
  onOpenAssetHub,
  activeNav = 'workflows',
  searchQuery: externalSearchQuery,
  setSearchQuery: setExternalSearchQuery,
  isImportModalOpen: externalImportModalOpen,
  setIsImportModalOpen: setExternalImportModalOpen,
  isCommandPaletteOpen: externalCmdPaletteOpen,
  setIsCommandPaletteOpen: setExternalCmdPaletteOpen,
  onDataChange,
  refreshTrigger = 0
}) => {
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [categories, setCategories] = useState<TagCategory[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);

  const [workflowTagsMap, setWorkflowTagsMap] = useState<
    Map<string, { tag: Tag; category: TagCategory }[]>
  >(new Map());
  const [workflowAssetsMap, setWorkflowAssetsMap] = useState<
    Map<string, { link: WorkflowAssetRecord; asset: AssetRecord }[]>
  >(new Map());
  const [workflowNotesMap, setWorkflowNotesMap] = useState<Map<string, string>>(new Map());
  const [workflowCoversMap, setWorkflowCoversMap] = useState<Map<string, AssetRecord>>(new Map());

  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = setExternalSearchQuery || setInternalSearchQuery;

  const [selectedTagIds, setSelectedTagIds] = useState<Set<string>>(new Set());
  const [localOnlyFavorites, setLocalOnlyFavorites] = useState<boolean | null>(null);
  const isOnlyFavorites = localOnlyFavorites !== null ? localOnlyFavorites : activeNav === 'starred';
  const setIsOnlyFavorites = (val: boolean) => setLocalOnlyFavorites(val);

  useEffect(() => {
    setLocalOnlyFavorites(null);
  }, [activeNav]);

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);

  const [selectedWorkflowIds, setSelectedWorkflowIds] = useState<Set<string>>(new Set());

  const [internalImportOpen, setInternalImportOpen] = useState(false);
  const isImportModalOpen = externalImportModalOpen !== undefined ? externalImportModalOpen : internalImportOpen;
  const setIsImportModalOpen = setExternalImportModalOpen || setInternalImportOpen;

  const [isBatchTagModalOpen, setIsBatchTagModalOpen] = useState(false);
  const [internalCmdOpen, setInternalCmdOpen] = useState(false);
  const isCommandPaletteOpen = externalCmdPaletteOpen !== undefined ? externalCmdPaletteOpen : internalCmdOpen;
  const setIsCommandPaletteOpen = setExternalCmdPaletteOpen || setInternalCmdOpen;

  const [coverEditingWorkflow, setCoverEditingWorkflow] = useState<WorkflowRecord | null>(null);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const handleSaveCover = async (assetId: string | null) => {
    if (!coverEditingWorkflow) return;
    const wfId = coverEditingWorkflow.id;
    await StorageService.setWorkflowCover(wfId, assetId);

    setWorkflows(prev =>
      prev.map(w => (w.id === wfId ? { ...w, coverAssetId: assetId || undefined, updatedAt: Date.now() } : w))
    );

    if (assetId) {
      const cover = await StorageService.getAssetById(assetId);
      if (cover) {
        setWorkflowCoversMap(prev => new Map(prev).set(wfId, cover));
      }
    } else {
      setWorkflowCoversMap(prev => {
        const next = new Map(prev);
        next.delete(wfId);
        return next;
      });
    }

    setCoverEditingWorkflow(null);
  };

  const loadLibraryData = useCallback(async () => {
    setIsLoading(true);

    const [allWfs, allCats, allTgs] = await Promise.all([
      StorageService.getAllWorkflows(),
      StorageService.getAllCategories(),
      StorageService.getAllTags()
    ]);

    setWorkflows(allWfs);
    setCategories(allCats);
    setAllTags(allTgs);

    const tMap = new Map<string, { tag: Tag; category: TagCategory }[]>();
    const aMap = new Map<string, { link: WorkflowAssetRecord; asset: AssetRecord }[]>();
    const nMap = new Map<string, string>();
    const cMap = new Map<string, AssetRecord>();

    await Promise.all(
      allWfs.map(async wf => {
        const [wfTags, wfAssets, wfNote, wfCover] = await Promise.all([
          StorageService.getWorkflowTags(wf.id),
          StorageService.getWorkflowAssets(wf.id),
          StorageService.getWorkflowNote(wf.id),
          wf.coverAssetId ? StorageService.getAssetById(wf.coverAssetId) : Promise.resolve(null)
        ]);
        tMap.set(wf.id, wfTags.map(wt => ({ tag: wt.tag, category: wt.category })));
        aMap.set(wf.id, wfAssets);
        nMap.set(wf.id, wfNote);
        if (wfCover) {
          cMap.set(wf.id, wfCover);
        }
      })
    );

    setWorkflowTagsMap(tMap);
    setWorkflowAssetsMap(aMap);
    setWorkflowNotesMap(nMap);
    setWorkflowCoversMap(cMap);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    StorageService.initialize().then(() => {
      loadLibraryData();
    });
  }, [loadLibraryData, refreshTrigger]);

  const handleToggleTagFilter = (tagId: string) => {
    const next = new Set(selectedTagIds);
    if (next.has(tagId)) next.delete(tagId);
    else next.add(tagId);
    setSelectedTagIds(next);
  };

  const handleClearFilters = () => {
    setSelectedTagIds(new Set());
    setIsOnlyFavorites(activeNav === 'starred');
    setSearchQuery('');
  };

  const handleCreateTag = async (categoryId: string, tagName: string) => {
    const newId = 'tag_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const newTag: Tag = { id: newId, categoryId, name: tagName };
    await StorageService.saveTag(newTag);
    const updated = await StorageService.getAllTags();
    setAllTags(updated);
  };

  const handleCreateCategory = async (name: string, color: string) => {
    const newId = 'cat_' + Date.now().toString(36);
    const newCat: TagCategory = {
      id: newId,
      key: 'custom',
      name,
      description: '自定义标签维度',
      color,
      isSystem: false
    };
    await StorageService.saveCategory(newCat);
    const updated = await StorageService.getAllCategories();
    setCategories(updated);
  };

  const handleToggleFavorite = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const isFav = await StorageService.toggleFavorite(id);
    setWorkflows(prev => prev.map(w => (w.id === id ? { ...w, isFavorite: isFav } : w)));
    onDataChange?.();
  };

  const handleToggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = new Set(selectedWorkflowIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedWorkflowIds(next);
  };

  const handleSelectAllVisible = () => {
    if (selectedWorkflowIds.size === filteredWorkflows.length) {
      setSelectedWorkflowIds(new Set());
    } else {
      setSelectedWorkflowIds(new Set(filteredWorkflows.map(w => w.id)));
    }
  };

  const handleBatchExport = () => {
    const selectedWfs = workflows.filter(w => selectedWorkflowIds.has(w.id));
    if (selectedWfs.length === 0) return;

    const bundle = {
      flowlens_version: 1,
      exportedAt: Date.now(),
      workflows: selectedWfs.map(w => ({
        ...w,
        tags: (workflowTagsMap.get(w.id) || []).map(t => t.tag.name),
        note: workflowNotesMap.get(w.id) || ''
      }))
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FlowLens_Bundle_${selectedWfs.length}_Workflows.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBatchDelete = () => {
    if (selectedWorkflowIds.size === 0) return;
    setIsConfirmDeleteOpen(true);
  };

  const executeBatchDelete = async () => {
    for (const id of Array.from(selectedWorkflowIds)) {
      await StorageService.deleteWorkflow(id);
    }
    setSelectedWorkflowIds(new Set());
    setIsConfirmDeleteOpen(false);
    await loadLibraryData();
  };

  const tagCountsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const wf of workflows) {
      const tags = workflowTagsMap.get(wf.id) || [];
      for (const t of tags) {
        map.set(t.tag.id, (map.get(t.tag.id) || 0) + 1);
      }
    }
    return map;
  }, [workflows, workflowTagsMap]);

  const favoritesCount = useMemo(() => workflows.filter(w => w.isFavorite).length, [workflows]);

  const filteredWorkflows = useMemo(() => {
    const tagToCategoryMap = new Map<string, string>();
    allTags.forEach(t => tagToCategoryMap.set(t.id, t.categoryId));

    const selectedByCategory = new Map<string, Set<string>>();
    selectedTagIds.forEach(tId => {
      const catId = tagToCategoryMap.get(tId);
      if (catId) {
        if (!selectedByCategory.has(catId)) selectedByCategory.set(catId, new Set());
        selectedByCategory.get(catId)!.add(tId);
      }
    });

    const query = searchQuery.trim().toLowerCase();

    return workflows
      .filter(wf => {
        if (isOnlyFavorites && !wf.isFavorite) return false;

        if (selectedByCategory.size > 0) {
          const wfTagIds = new Set((workflowTagsMap.get(wf.id) || []).map(t => t.tag.id));
          for (const [, tagIdsInCat] of selectedByCategory) {
            const hasAnyInCat = Array.from(tagIdsInCat).some(tId => wfTagIds.has(tId));
            if (!hasAnyInCat) return false;
          }
        }

        if (query) {
          const nameMatch = wf.name.toLowerCase().includes(query);
          const descMatch = wf.description.toLowerCase().includes(query);
          const modelMatch = wf.modelInfo.toLowerCase().includes(query);
          const ckptMatch = (wf.extractedMeta?.checkpoints || []).some(c =>
            c.toLowerCase().includes(query)
          );
          const noteMatch = (workflowNotesMap.get(wf.id) || '').toLowerCase().includes(query);
          const tagMatch = (workflowTagsMap.get(wf.id) || []).some(t =>
            t.tag.name.toLowerCase().includes(query)
          );

          if (!nameMatch && !descMatch && !modelMatch && !ckptMatch && !noteMatch && !tagMatch) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortField === 'updatedAt') diff = b.updatedAt - a.updatedAt;
        else if (sortField === 'createdAt') diff = b.createdAt - a.createdAt;
        else if (sortField === 'name') diff = a.name.localeCompare(b.name);
        else if (sortField === 'nodeCount') diff = b.nodeCount - a.nodeCount;

        return sortOrder === 'desc' ? diff : -diff;
      });
  }, [
    workflows,
    allTags,
    selectedTagIds,
    isOnlyFavorites,
    searchQuery,
    workflowTagsMap,
    workflowNotesMap,
    sortField,
    sortOrder
  ]);

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-surface-canvas select-none">
      <WorkflowFilterPanel
        categories={categories}
        allTags={allTags}
        selectedTagIds={selectedTagIds}
        onToggleTagFilter={handleToggleTagFilter}
        onClearFilters={handleClearFilters}
        onCreateTag={handleCreateTag}
        onCreateCategory={handleCreateCategory}
        tagCountsMap={tagCountsMap}
        isOpen={isFilterPanelOpen}
        onClose={() => setIsFilterPanelOpen(false)}
      />

      {/* Unified Compact Control Bar */}
      <div className="px-6 py-2.5 border-b border-border-subtle bg-surface-sidebar flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 min-w-0 flex-1">
          <button
            onClick={() => {
              setIsOnlyFavorites(false);
              setSelectedTagIds(new Set());
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors shrink-0 cursor-pointer flex items-center gap-1.5 border ${
              !isOnlyFavorites && selectedTagIds.size === 0
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border-border-subtle'
            }`}
          >
            <span>全部工作流</span>
            <span className="text-[11px] font-mono tabular-nums opacity-80">
              {workflows.length}
            </span>
          </button>

          <button
            onClick={() => setIsOnlyFavorites(!isOnlyFavorites)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors shrink-0 cursor-pointer border ${
              isOnlyFavorites
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border-border-subtle'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isOnlyFavorites ? 'fill-current' : ''}`} />
            <span>标星典藏</span>
            {favoritesCount > 0 && (
              <span className="text-[11px] font-mono tabular-nums opacity-80">
                {favoritesCount}
              </span>
            )}
          </button>

          <div className="w-px h-4 bg-border-base shrink-0 mx-1" />

          {[
            { id: 'tag_qwen_2_1', name: 'Qwen Image 2.1' },
            { id: 'tag_wan', name: 'Wan 2.1' },
            { id: 'tag_production', name: '生产就绪' },
            { id: 'tag_highspeed', name: '秒级极速' },
            { id: 'tag_t2v', name: '视频生成' },
            { id: 'tag_portrait', name: '人像写真' },
            { id: 'tag_flux', name: 'Flux.1' },
            { id: 'tag_sdxl', name: 'SDXL' }
          ].map(item => {
            const matchedTag = allTags.find(t => t.id === item.id || t.name === item.name);
            if (!matchedTag) return null;
            const isSelected = selectedTagIds.has(matchedTag.id);
            const count = tagCountsMap.get(matchedTag.id) || 0;

            return (
              <button
                key={matchedTag.id}
                onClick={() => handleToggleTagFilter(matchedTag.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors shrink-0 cursor-pointer border ${
                  isSelected
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border-border-subtle'
                }`}
              >
                <span>{matchedTag.name}</span>
                {count > 0 && (
                  <span className="text-[10px] font-mono tabular-nums opacity-75">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Actions & Tools */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => setIsFilterPanelOpen(prev => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
              isFilterPanelOpen || selectedTagIds.size > 0
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-state-hover border-border-base text-text-base hover:text-text-strong'
            }`}
            title="展开/收起多维标签筛选抽屉"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>多维筛选</span>
            {selectedTagIds.size > 0 && (
              <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-primary-base text-text-on-primary font-bold">
                {selectedTagIds.size}
              </span>
            )}
            {isFilterPanelOpen ? (
              <ChevronUp className="w-3 h-3 ml-0.5" />
            ) : (
              <ChevronDown className="w-3 h-3 text-text-muted ml-0.5" />
            )}
          </button>

          <div className="flex items-center gap-1.5 bg-surface-sunken border border-border-base rounded-md px-2.5 py-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-text-muted" />
            <select
              value={`${sortField}-${sortOrder}`}
              onChange={e => {
                const [f, o] = e.target.value.split('-') as [SortField, SortOrder];
                setSortField(f);
                setSortOrder(o);
              }}
              className="bg-transparent text-text-base text-xs outline-none cursor-pointer"
            >
              <option value="updatedAt-desc">最近更新</option>
              <option value="createdAt-desc">最近收录</option>
              <option value="name-asc">名称 (A-Z)</option>
              <option value="nodeCount-desc">节点数量</option>
            </select>
          </div>

          <div className="flex items-center bg-surface-sunken border border-border-base rounded-md p-0.5">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-sm transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-surface-card text-primary-text'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="卡片网格视图"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-sm transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-surface-card text-primary-text'
                  : 'text-text-muted hover:text-text-strong'
              }`}
              title="列表清单视图"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Active Filter Breadcrumbs */}
      {(selectedTagIds.size > 0 || isOnlyFavorites || searchQuery) && (
        <div className="px-6 py-1.5 bg-surface-sunken border-b border-border-subtle flex items-center gap-2 overflow-x-auto shrink-0 text-xs text-text-muted">
          <span className="text-[11px] text-text-muted shrink-0 font-medium">当前筛选:</span>
          {isOnlyFavorites && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-primary-soft text-primary-text text-[11px] border border-primary-border shrink-0">
              <Star className="w-2.5 h-2.5 fill-current" />
              <span>标星典藏</span>
              <X
                className="w-2.5 h-2.5 cursor-pointer hover:text-text-strong"
                onClick={() => setIsOnlyFavorites(false)}
              />
            </span>
          )}
          {searchQuery && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-primary-soft text-primary-text text-[11px] border border-primary-border shrink-0">
              <span>关键词: &ldquo;{searchQuery}&rdquo;</span>
              <X
                className="w-2.5 h-2.5 cursor-pointer hover:text-text-strong"
                onClick={() => setSearchQuery('')}
              />
            </span>
          )}
          {Array.from(selectedTagIds).map(tId => {
            const tag = allTags.find(t => t.id === tId);
            if (!tag) return null;
            const cat = categories.find(c => c.id === tag.categoryId);
            return (
              <span
                key={tId}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm bg-surface-card text-text-base text-[11px] border border-border-base shrink-0"
              >
                <span>
                  {cat ? `${cat.name}: ` : ''}
                  {tag.name}
                </span>
                <X
                  className="w-2.5 h-2.5 cursor-pointer hover:text-text-strong"
                  onClick={() => handleToggleTagFilter(tId)}
                />
              </span>
            );
          })}
          <button
            onClick={handleClearFilters}
            className="text-[11px] text-text-muted hover:text-primary-text ml-1 transition-colors cursor-pointer shrink-0 underline"
          >
            重置筛选
          </button>
        </div>
      )}

      {/* Cards / List Display Container */}
      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="h-64 flex items-center justify-center text-xs text-text-muted font-mono">
            正在加载工作流库...
          </div>
        ) : filteredWorkflows.length === 0 ? (
          <div className="h-96 flex flex-col items-center justify-center text-center p-6 border border-dashed border-border-base rounded-lg max-w-md mx-auto my-12 bg-surface-card">
            <Compass className="w-9 h-9 text-text-subtle mb-3" />
            <h3 className="text-sm font-semibold text-text-strong">未找到符合条件的工作流</h3>
            <p className="text-xs text-text-muted mt-1 max-w-xs leading-relaxed">
              尝试清空搜索词、放宽多维标签筛选条件，或收录新的 ComfyUI 工作流。
            </p>
            <div className="flex items-center gap-2 mt-4">
              <button
                onClick={handleClearFilters}
                className="px-3 py-1.5 bg-surface-sunken hover:bg-state-hover border border-border-base text-xs text-text-base rounded-md transition-colors cursor-pointer"
              >
                重置所有筛选
              </button>
              <button
                onClick={() => setIsImportModalOpen(true)}
                className="px-3 py-1.5 bg-primary-base hover:bg-primary-hover text-xs text-text-on-primary rounded-md transition-colors cursor-pointer font-medium"
              >
                导入新工作流
              </button>
            </div>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6">
            {filteredWorkflows.map(wf => (
              <WorkflowCard
                key={wf.id}
                workflow={wf}
                tags={workflowTagsMap.get(wf.id) || []}
                assets={workflowAssetsMap.get(wf.id) || []}
                coverAsset={workflowCoversMap.get(wf.id) || null}
                noteSnippet={workflowNotesMap.get(wf.id) || ''}
                isSelected={selectedWorkflowIds.has(wf.id)}
                onToggleSelect={handleToggleSelect}
                onToggleFavorite={handleToggleFavorite}
                onOpen={onOpenWorkflow}
                onChangeCover={wfItem => setCoverEditingWorkflow(wfItem)}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="px-4 py-2 text-[11px] text-text-muted font-mono flex items-center justify-between border-b border-border-subtle">
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={
                    selectedWorkflowIds.size > 0 &&
                    selectedWorkflowIds.size === filteredWorkflows.length
                  }
                  onChange={handleSelectAllVisible}
                  className="rounded-sm border-border-strong bg-surface-sunken accent-[var(--color-primary-base)] cursor-pointer"
                />
                <span>全选当前列表 ({filteredWorkflows.length})</span>
              </div>
              <div>操作</div>
            </div>

            {filteredWorkflows.map(wf => (
              <WorkflowListItem
                key={wf.id}
                workflow={wf}
                tags={workflowTagsMap.get(wf.id) || []}
                assets={workflowAssetsMap.get(wf.id) || []}
                noteSnippet={workflowNotesMap.get(wf.id) || ''}
                coverAsset={workflowCoversMap.get(wf.id) || null}
                isSelected={selectedWorkflowIds.has(wf.id)}
                onToggleSelect={handleToggleSelect}
                onToggleFavorite={handleToggleFavorite}
                onOpen={onOpenWorkflow}
                onChangeCover={wfItem => setCoverEditingWorkflow(wfItem)}
              />
            ))}
          </div>
        )}
      </div>

      <BatchActionBar
        selectedCount={selectedWorkflowIds.size}
        onOpenBatchTag={() => setIsBatchTagModalOpen(true)}
        onBatchExport={handleBatchExport}
        onBatchDelete={handleBatchDelete}
        onClearSelection={() => setSelectedWorkflowIds(new Set())}
      />

      {isImportModalOpen && (
        <ImportModal
          existingWorkflows={workflows}
          onImportSuccess={importedId => {
            loadLibraryData();
            if (importedId) {
              onOpenWorkflow(importedId);
            }
          }}
          onClose={() => setIsImportModalOpen(false)}
        />
      )}

      {isBatchTagModalOpen && (
        <BatchTagModal
          selectedWorkflowIds={Array.from(selectedWorkflowIds)}
          categories={categories}
          allTags={allTags}
          onSuccess={loadLibraryData}
          onClose={() => setIsBatchTagModalOpen(false)}
        />
      )}

      {coverEditingWorkflow && (
        <CoverPickerModal
          workflow={coverEditingWorkflow}
          onSelectCover={handleSaveCover}
          onClose={() => setCoverEditingWorkflow(null)}
          onOpenAssetHub={onOpenAssetHub}
        />
      )}

      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        workflows={workflows}
        allTags={allTags}
        categories={categories}
        workflowTagsMap={workflowTagsMap}
        workflowNotesMap={workflowNotesMap}
        onSelectWorkflow={id => onOpenWorkflow(id)}
        onSelectTag={tagId => {
          setSelectedTagIds(new Set([tagId]));
        }}
        onOpenImport={() => setIsImportModalOpen(true)}
        onOpenAssetHub={onOpenAssetHub}
        onToggleViewMode={() => setViewMode(v => (v === 'grid' ? 'list' : 'grid'))}
        onClearFilters={handleClearFilters}
        onToggleFavorites={() => {
          setIsOnlyFavorites(!isOnlyFavorites);
        }}
      />

      {isConfirmDeleteOpen && (
        <div className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg p-5 shadow-dialog space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-md bg-status-danger-soft border border-status-danger-border flex items-center justify-center text-status-danger-text shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-text-strong">批量彻底删除工作流</h3>
                <p className="text-xs text-text-muted mt-1 leading-relaxed">
                  确定要彻底删除选中的{' '}
                  <span className="font-semibold text-status-danger-text tabular-nums">
                    {selectedWorkflowIds.size}
                  </span>{' '}
                  个工作流吗？此操作无法撤销，相关节点布局与备忘将同步移除。
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
              <button
                onClick={() => setIsConfirmDeleteOpen(false)}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-surface-card hover:bg-surface-popover border border-border-base text-text-base transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={executeBatchDelete}
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-status-danger-base hover:bg-status-danger-hover text-status-danger-on transition-colors cursor-pointer"
              >
                彻底删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
