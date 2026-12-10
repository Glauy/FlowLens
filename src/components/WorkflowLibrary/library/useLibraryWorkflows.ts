/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import type React from 'react';
import {
  WorkflowSummaryRecord,
  WorkflowPreviewMode,
  TagCategory,
  Tag,
  WorkflowAssetRecord,
  AssetRecord
} from '../../../types/workflow';
import { StorageService } from '../../../lib/storage';
import { getStoredPreferences } from '../../../lib/preferences';
import { AppNav } from '../../Navigation/AppSidebar';

export type SortField = 'updatedAt' | 'createdAt' | 'name' | 'nodeCount';
export type SortOrder = 'asc' | 'desc';

interface UseLibraryWorkflowsOptions {
  activeNav: AppNav;
  externalSearchQuery?: string;
  setExternalSearchQuery?: (q: string) => void;
  externalImportModalOpen?: boolean;
  setExternalImportModalOpen?: (open: boolean) => void;
  externalCmdPaletteOpen?: boolean;
  setExternalCmdPaletteOpen?: (open: boolean) => void;
  onDataChange?: () => void;
  refreshTrigger: number;
}

export function useLibraryWorkflows({
  activeNav,
  externalSearchQuery,
  setExternalSearchQuery,
  externalImportModalOpen,
  setExternalImportModalOpen,
  externalCmdPaletteOpen,
  setExternalCmdPaletteOpen,
  onDataChange,
  refreshTrigger
}: UseLibraryWorkflowsOptions) {
  const [workflows, setWorkflows] = useState<WorkflowSummaryRecord[]>([]);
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

  const [viewMode, setViewMode] = useState<'grid' | 'list'>(
    () => getStoredPreferences().defaultLibraryView
  );
  const [sortField, setSortField] = useState<SortField>(
    () => getStoredPreferences().defaultSortField
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>(
    () => getStoredPreferences().defaultSortOrder
  );

  useEffect(() => {
    const syncPrefs = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          defaultLibraryView?: 'grid' | 'list';
          defaultSortField?: SortField;
          defaultSortOrder?: SortOrder;
        }>
      ).detail;
      if (detail?.defaultLibraryView) setViewMode(detail.defaultLibraryView);
      if (detail?.defaultSortField) setSortField(detail.defaultSortField);
      if (detail?.defaultSortOrder) setSortOrder(detail.defaultSortOrder);
    };
    window.addEventListener('flowlens:preferences-change', syncPrefs);
    return () => window.removeEventListener('flowlens:preferences-change', syncPrefs);
  }, []);

  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [selectedWorkflowIds, setSelectedWorkflowIds] = useState<Set<string>>(new Set());

  const [internalImportOpen, setInternalImportOpen] = useState(false);
  const isImportModalOpen =
    externalImportModalOpen !== undefined ? externalImportModalOpen : internalImportOpen;
  const setIsImportModalOpen = setExternalImportModalOpen || setInternalImportOpen;

  const [isBatchTagModalOpen, setIsBatchTagModalOpen] = useState(false);
  const [internalCmdOpen, setInternalCmdOpen] = useState(false);
  const isCommandPaletteOpen =
    externalCmdPaletteOpen !== undefined ? externalCmdPaletteOpen : internalCmdOpen;
  const setIsCommandPaletteOpen = setExternalCmdPaletteOpen || setInternalCmdOpen;

  const [coverEditingWorkflow, setCoverEditingWorkflow] = useState<WorkflowSummaryRecord | null>(null);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadLibraryData = useCallback(async () => {
    setIsLoading(true);
    const [allWfs, allCats, allTgs] = await Promise.all([
      StorageService.getAllWorkflowSummaries(),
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

  const handleSaveCover = async (assetId: string | null, previewMode?: WorkflowPreviewMode) => {
    if (!coverEditingWorkflow) return;
    const wfId = coverEditingWorkflow.id;
    await StorageService.setWorkflowCover(wfId, assetId, previewMode);

    setWorkflows(prev =>
      prev.map(w => {
        if (w.id !== wfId) return w;
        const nextPreview =
          previewMode === 'inherit'
            ? undefined
            : previewMode !== undefined
              ? previewMode
              : w.previewMode;
        return {
          ...w,
          coverAssetId: assetId || undefined,
          previewMode: nextPreview,
          updatedAt: Date.now()
        };
      })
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
    onDataChange?.();
  };

  const handleUpdatePreviewMode = async (previewMode: WorkflowPreviewMode) => {
    if (!coverEditingWorkflow) return;
    const wfId = coverEditingWorkflow.id;
    await StorageService.setWorkflowPreviewMode(wfId, previewMode);
    const nextPreview = previewMode === 'inherit' ? undefined : previewMode;
    setWorkflows(prev =>
      prev.map(w => (w.id === wfId ? { ...w, previewMode: nextPreview, updatedAt: Date.now() } : w))
    );
    setCoverEditingWorkflow(prev => (prev ? { ...prev, previewMode: nextPreview } : null));
    onDataChange?.();
  };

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
    const newId =
      'tag_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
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

  const quickInlineTags = useMemo(() => {
    const modelCatIds = new Set(categories.filter(c => c.key === 'model').map(c => c.id));
    return allTags
      .map(tag => ({
        tag,
        count: tagCountsMap.get(tag.id) || 0,
        isModel: modelCatIds.has(tag.categoryId)
      }))
      .filter(item => item.count > 0)
      .sort((a, b) => {
        if (a.isModel !== b.isModel) return a.isModel ? -1 : 1;
        return b.count - a.count;
      })
      .slice(0, 4);
  }, [allTags, categories, tagCountsMap]);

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

  const handleSelectAllVisible = () => {
    if (selectedWorkflowIds.size === filteredWorkflows.length) {
      setSelectedWorkflowIds(new Set());
    } else {
      setSelectedWorkflowIds(new Set(filteredWorkflows.map(w => w.id)));
    }
  };

  const handleBatchExport = async () => {
    const selectedIds = workflows.filter(w => selectedWorkflowIds.has(w.id)).map(w => w.id);
    if (selectedIds.length === 0) return;

    const fullWorkflows = (
      await Promise.all(selectedIds.map(id => StorageService.getWorkflowById(id)))
    ).filter((w): w is NonNullable<typeof w> => Boolean(w));
    if (fullWorkflows.length === 0) return;

    const bundle = {
      flowlens_version: 1,
      exportedAt: Date.now(),
      workflows: fullWorkflows.map(w => ({
        ...w,
        tags: (workflowTagsMap.get(w.id) || []).map(t => t.tag.name),
        note: workflowNotesMap.get(w.id) || ''
      }))
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FlowLens_Bundle_${fullWorkflows.length}_Workflows.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const executeBatchDelete = async () => {
    for (const id of Array.from(selectedWorkflowIds)) {
      await StorageService.deleteWorkflow(id);
    }
    setSelectedWorkflowIds(new Set());
    setIsConfirmDeleteOpen(false);
    await loadLibraryData();
  };

  const hasActiveFilters =
    selectedTagIds.size > 0 || (isOnlyFavorites && activeNav !== 'starred') || Boolean(searchQuery);

  return {
    workflows,
    categories,
    allTags,
    workflowTagsMap,
    workflowAssetsMap,
    workflowNotesMap,
    workflowCoversMap,
    searchQuery,
    setSearchQuery,
    selectedTagIds,
    setSelectedTagIds,
    isOnlyFavorites,
    setIsOnlyFavorites,
    viewMode,
    setViewMode,
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    isFilterPanelOpen,
    setIsFilterPanelOpen,
    selectedWorkflowIds,
    setSelectedWorkflowIds,
    isImportModalOpen,
    setIsImportModalOpen,
    isBatchTagModalOpen,
    setIsBatchTagModalOpen,
    isCommandPaletteOpen,
    setIsCommandPaletteOpen,
    coverEditingWorkflow,
    setCoverEditingWorkflow,
    isConfirmDeleteOpen,
    setIsConfirmDeleteOpen,
    isLoading,
    tagCountsMap,
    quickInlineTags,
    favoritesCount,
    filteredWorkflows,
    hasActiveFilters,
    loadLibraryData,
    handleSaveCover,
    handleUpdatePreviewMode,
    handleToggleTagFilter,
    handleClearFilters,
    handleCreateTag,
    handleCreateCategory,
    handleToggleFavorite,
    handleToggleSelect,
    handleSelectAllVisible,
    handleBatchExport,
    executeBatchDelete
  };
}
