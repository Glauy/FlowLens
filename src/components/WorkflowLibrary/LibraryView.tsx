/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense } from 'react';
import { WorkflowSummaryRecord } from '../../types/workflow';
import { AppNav } from '../Navigation/AppSidebar';
import { WorkflowFilterPanel } from './WorkflowFilterPanel';
import { BatchActionBar } from './BatchActionBar';
import { useLibraryWorkflows } from './library/useLibraryWorkflows';
import { LibraryControlBar } from './library/LibraryControlBar';
import {
  BatchDeleteConfirmModal,
  LibraryContentArea
} from './library/LibraryContentArea';

const LazyCommandPaletteModal = lazy(() =>
  import('../CommandPalette/CommandPaletteModal').then(m => ({ default: m.CommandPaletteModal }))
);
const LazyImportModal = lazy(() =>
  import('./ImportModal').then(m => ({ default: m.ImportModal }))
);
const LazyBatchTagModal = lazy(() =>
  import('./BatchTagModal').then(m => ({ default: m.BatchTagModal }))
);
const LazyCoverPickerModal = lazy(() =>
  import('./CoverPickerModal').then(m => ({ default: m.CoverPickerModal }))
);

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
  onCompareWorkflowsWithAi?: (targets: { id: string; name: string }[]) => void;
  onAskAiAssistant?: (query: string) => void;
  onAutoCatalogWorkflow?: (workflow: { id: string; name: string }) => void;
}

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
  refreshTrigger = 0,
  onCompareWorkflowsWithAi,
  onAskAiAssistant,
  onAutoCatalogWorkflow
}) => {
  const lib = useLibraryWorkflows({
    activeNav,
    externalSearchQuery,
    setExternalSearchQuery,
    externalImportModalOpen,
    setExternalImportModalOpen,
    externalCmdPaletteOpen,
    setExternalCmdPaletteOpen,
    onDataChange,
    refreshTrigger
  });

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-surface-canvas select-none">
      <WorkflowFilterPanel
        categories={lib.categories}
        allTags={lib.allTags}
        selectedTagIds={lib.selectedTagIds}
        onToggleTagFilter={lib.handleToggleTagFilter}
        onClearFilters={lib.handleClearFilters}
        onCreateTag={lib.handleCreateTag}
        onCreateCategory={lib.handleCreateCategory}
        tagCountsMap={lib.tagCountsMap}
        isOpen={lib.isFilterPanelOpen}
        onClose={() => lib.setIsFilterPanelOpen(false)}
      />

      <LibraryControlBar
        activeNav={activeNav}
        totalCount={lib.workflows.length}
        favoritesCount={lib.favoritesCount}
        isOnlyFavorites={lib.isOnlyFavorites}
        onChangeOnlyFavorites={lib.setIsOnlyFavorites}
        quickInlineTags={lib.quickInlineTags}
        allTags={lib.allTags}
        selectedTagIds={lib.selectedTagIds}
        searchQuery={lib.searchQuery}
        onClearSearchQuery={() => lib.setSearchQuery('')}
        onToggleTagFilter={lib.handleToggleTagFilter}
        onClearFilters={lib.handleClearFilters}
        isFilterPanelOpen={lib.isFilterPanelOpen}
        onToggleFilterPanel={() => lib.setIsFilterPanelOpen(prev => !prev)}
        sortField={lib.sortField}
        sortOrder={lib.sortOrder}
        onChangeSort={(f, o) => {
          lib.setSortField(f);
          lib.setSortOrder(o);
        }}
        viewMode={lib.viewMode}
        onChangeViewMode={lib.setViewMode}
        hasActiveFilters={lib.hasActiveFilters}
      />

      <LibraryContentArea
        isLoading={lib.isLoading}
        loadError={lib.loadError}
        onRetry={lib.reloadLibrary}
        viewMode={lib.viewMode}
        filteredWorkflows={lib.filteredWorkflows}
        hasActiveFilters={lib.hasActiveFilters}
        selectedWorkflowIds={lib.selectedWorkflowIds}
        workflowTagsMap={lib.workflowTagsMap}
        workflowAssetsMap={lib.workflowAssetsMap}
        workflowCoversMap={lib.workflowCoversMap}
        workflowNotesMap={lib.workflowNotesMap}
        onClearFilters={lib.handleClearFilters}
        onOpenImport={() => lib.setIsImportModalOpen(true)}
        onSelectAllVisible={lib.handleSelectAllVisible}
        onToggleSelect={lib.handleToggleSelect}
        onToggleFavorite={lib.handleToggleFavorite}
        onOpenWorkflow={onOpenWorkflow}
        onChangeCover={wfItem => lib.setCoverEditingWorkflow(wfItem)}
      />

      <BatchActionBar
        selectedCount={lib.selectedWorkflowIds.size}
        onOpenBatchTag={() => lib.setIsBatchTagModalOpen(true)}
        onCompareWithAi={
          onCompareWorkflowsWithAi && lib.selectedWorkflowIds.size === 2
            ? () => {
                const selectedList = Array.from(lib.selectedWorkflowIds)
                  .map(id => lib.workflows.find(w => w.id === id))
                  .filter((w): w is WorkflowSummaryRecord => Boolean(w))
                  .map(w => ({ id: w.id, name: w.name }));
                if (selectedList.length === 2) {
                  onCompareWorkflowsWithAi(selectedList);
                  lib.setSelectedWorkflowIds(new Set());
                }
              }
            : undefined
        }
        onBatchExport={() => void lib.handleBatchExport()}
        onBatchDelete={() => {
          if (lib.selectedWorkflowIds.size > 0) lib.setIsConfirmDeleteOpen(true);
        }}
        onClearSelection={() => lib.setSelectedWorkflowIds(new Set())}
      />

      {lib.isImportModalOpen && (
        <Suspense fallback={null}>
          <LazyImportModal
            existingWorkflows={lib.workflows}
            onImportSuccess={importedId => {
              void lib.loadLibraryData();
              onDataChange?.();
              if (importedId) {
                onOpenWorkflow(importedId);
              }
            }}
            onAutoCatalogWorkflow={onAutoCatalogWorkflow}
            onClose={() => lib.setIsImportModalOpen(false)}
          />
        </Suspense>
      )}

      {lib.isBatchTagModalOpen && (
        <Suspense fallback={null}>
          <LazyBatchTagModal
            selectedWorkflowIds={Array.from(lib.selectedWorkflowIds)}
            categories={lib.categories}
            allTags={lib.allTags}
            onSuccess={() => {
              void lib.loadLibraryData();
              onDataChange?.();
            }}
            onClose={() => lib.setIsBatchTagModalOpen(false)}
          />
        </Suspense>
      )}

      {lib.coverEditingWorkflow && (
        <Suspense fallback={null}>
          <LazyCoverPickerModal
            workflow={lib.coverEditingWorkflow}
            onSelectCover={lib.handleSaveCover}
            onUpdatePreviewMode={lib.handleUpdatePreviewMode}
            onClose={() => lib.setCoverEditingWorkflow(null)}
            onOpenAssetHub={onOpenAssetHub}
          />
        </Suspense>
      )}

      {lib.isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <LazyCommandPaletteModal
            isOpen={lib.isCommandPaletteOpen}
            onClose={() => lib.setIsCommandPaletteOpen(false)}
            workflows={lib.workflows}
            allTags={lib.allTags}
            categories={lib.categories}
            workflowTagsMap={lib.workflowTagsMap}
            workflowNotesMap={lib.workflowNotesMap}
            onSelectWorkflow={id => onOpenWorkflow(id)}
            onSelectTag={tagId => lib.setSelectedTagIds(new Set([tagId]))}
            onOpenImport={() => lib.setIsImportModalOpen(true)}
            onOpenAssetHub={onOpenAssetHub}
            onToggleViewMode={() => lib.setViewMode(v => (v === 'grid' ? 'list' : 'grid'))}
            onClearFilters={lib.handleClearFilters}
            onToggleFavorites={() => lib.setIsOnlyFavorites(!lib.isOnlyFavorites)}
            onAskAiAssistant={onAskAiAssistant}
          />
        </Suspense>
      )}

      {lib.isConfirmDeleteOpen && (
        <BatchDeleteConfirmModal
          selectedCount={lib.selectedWorkflowIds.size}
          onCancel={() => lib.setIsConfirmDeleteOpen(false)}
          onConfirm={() => void lib.executeBatchDelete()}
        />
      )}
    </div>
  );
};
