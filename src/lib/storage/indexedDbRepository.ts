/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  WorkflowRecord,
  WorkflowSummaryRecord,
  TagCategory,
  Tag,
  AssetRecord,
  AssetSummaryRecord,
  WorkflowAssetRecord,
  AssetUsage,
  WorkflowLayoutRecord,
  WorkflowVersionRecord
} from '../../types/workflow';
import {
  IWorkspaceStorageRepository,
  WorkflowLinkedAsset,
  WorkflowTagWithCategory
} from './types';
import { ALL_BACKUP_STORE_NAMES, getStore, openDB, reqToPromise, txToPromise } from './idb/idbCore';
import {
  cleanupLegacyCoverWorkflowAssets,
  ensureSampleAssets,
  hasCompletedSampleSync,
  markCompletedSampleSync,
  seedInitialData,
  syncDefaultTaxonomy,
  syncMissingSampleWorkflows,
  syncWorkflowsModelInfo
} from './idb/sampleSeedSync';
import {
  deleteWorkflowIdb,
  deleteWorkflowVersionIdb,
  getAllWorkflowSummariesIdb,
  getAllWorkflowsIdb,
  getWorkflowByIdIdb,
  getWorkflowLayoutIdb,
  getWorkflowNoteIdb,
  getWorkflowVersionsIdb,
  saveWorkflowIdb,
  saveWorkflowLayoutIdb,
  saveWorkflowNoteIdb,
  saveWorkflowVersionIdb,
  setWorkflowCoverIdb,
  setWorkflowPreviewModeIdb,
  SummaryDigestCache,
  toggleFavoriteIdb
} from './idb/workflowIdbStore';
import {
  deleteTagIdb,
  getAllCategoriesIdb,
  getAllTagsIdb,
  getWorkflowTagsIdb,
  saveCategoryIdb,
  saveTagIdb,
  setWorkflowTagsIdb
} from './idb/taxonomyIdbStore';
import {
  batchDeleteAssetsIdb,
  bindAssetToNodeIdb,
  deleteAssetIdb,
  getAllAssetSummariesIdb,
  getAllAssetsIdb,
  getAllWorkflowAssetLinksIdb,
  getAssetByIdIdb,
  getAssetUsagesMapIdb,
  getWorkflowAssetsIdb,
  linkAssetToWorkflowIdb,
  saveAssetIdb,
  unbindNodeAssetIdb,
  unlinkAssetFromWorkflowIdb,
  updateAssetIdb
} from './idb/assetIdbStore';

let isDbInitialized = false;

export class IndexedDbStorageRepository implements IWorkspaceStorageRepository {
  readonly driverId = 'indexeddb' as const;
  private summaryDigestCache: SummaryDigestCache = new Map();

  async initialize(): Promise<void> {
    if (isDbInitialized) return;

    const { store } = await getStore('workflows', 'readonly');
    const count = await reqToPromise(store.count());

    if (count === 0) {
      await seedInitialData();
      markCompletedSampleSync();
      isDbInitialized = true;
      return;
    }

    await syncDefaultTaxonomy();
    if (!hasCompletedSampleSync()) {
      await syncWorkflowsModelInfo();
      await syncMissingSampleWorkflows();
      await ensureSampleAssets();
      await cleanupLegacyCoverWorkflowAssets();
      markCompletedSampleSync();
    }

    isDbInitialized = true;
  }

  getAllWorkflows(): Promise<WorkflowRecord[]> {
    return getAllWorkflowsIdb();
  }

  getAllWorkflowSummaries(): Promise<WorkflowSummaryRecord[]> {
    return getAllWorkflowSummariesIdb(this.summaryDigestCache);
  }

  getWorkflowById(id: string): Promise<WorkflowRecord | null> {
    return getWorkflowByIdIdb(id);
  }

  saveWorkflow(record: WorkflowRecord): Promise<void> {
    return saveWorkflowIdb(record, this.summaryDigestCache);
  }

  deleteWorkflow(id: string): Promise<void> {
    return deleteWorkflowIdb(id, this.summaryDigestCache);
  }

  toggleFavorite(id: string): Promise<boolean> {
    return toggleFavoriteIdb(id, this.summaryDigestCache);
  }

  getAllCategories(): Promise<TagCategory[]> {
    return getAllCategoriesIdb();
  }

  saveCategory(cat: TagCategory): Promise<void> {
    return saveCategoryIdb(cat);
  }

  getAllTags(): Promise<Tag[]> {
    return getAllTagsIdb();
  }

  saveTag(tag: Tag): Promise<void> {
    return saveTagIdb(tag);
  }

  deleteTag(tagId: string): Promise<void> {
    return deleteTagIdb(tagId);
  }

  getWorkflowTags(workflowId: string): Promise<WorkflowTagWithCategory[]> {
    return getWorkflowTagsIdb(workflowId);
  }

  setWorkflowTags(workflowId: string, tags: { tagId: string; isAutoDetected?: boolean }[]): Promise<void> {
    return setWorkflowTagsIdb(workflowId, tags);
  }

  getWorkflowAssets(workflowId: string): Promise<WorkflowLinkedAsset[]> {
    return getWorkflowAssetsIdb(workflowId);
  }

  getAllAssets(): Promise<AssetRecord[]> {
    return getAllAssetsIdb();
  }

  getAllAssetSummaries(): Promise<AssetSummaryRecord[]> {
    return getAllAssetSummariesIdb();
  }

  getAssetById(assetId: string): Promise<AssetRecord | null> {
    return getAssetByIdIdb(assetId);
  }

  setWorkflowCover(
    workflowId: string,
    assetId: string | null,
    previewMode?: WorkflowRecord['previewMode']
  ): Promise<void> {
    return setWorkflowCoverIdb(workflowId, assetId, previewMode, this.summaryDigestCache);
  }

  setWorkflowPreviewMode(
    workflowId: string,
    previewMode: NonNullable<WorkflowRecord['previewMode']>
  ): Promise<void> {
    return setWorkflowPreviewModeIdb(workflowId, previewMode, this.summaryDigestCache);
  }

  saveAsset(asset: AssetRecord): Promise<void> {
    return saveAssetIdb(asset);
  }

  linkAssetToWorkflow(link: WorkflowAssetRecord): Promise<void> {
    return linkAssetToWorkflowIdb(link);
  }

  bindAssetToNode(
    workflowId: string,
    assetId: string,
    nodeId?: number | string | null,
    paramName?: string,
    slotIndex?: number
  ): Promise<void> {
    return bindAssetToNodeIdb(workflowId, assetId, nodeId, paramName, slotIndex);
  }

  unbindNodeAsset(workflowId: string, nodeId: number | string): Promise<void> {
    return unbindNodeAssetIdb(workflowId, nodeId);
  }

  unlinkAssetFromWorkflow(workflowId: string, assetId: string): Promise<void> {
    return unlinkAssetFromWorkflowIdb(workflowId, assetId);
  }

  updateAsset(asset: AssetRecord): Promise<void> {
    return updateAssetIdb(asset);
  }

  deleteAsset(assetId: string): Promise<void> {
    return deleteAssetIdb(assetId);
  }

  batchDeleteAssets(assetIds: string[]): Promise<void> {
    return batchDeleteAssetsIdb(assetIds);
  }

  getAllWorkflowAssetLinks(): Promise<WorkflowAssetRecord[]> {
    return getAllWorkflowAssetLinksIdb();
  }

  getAssetUsagesMap(): Promise<Map<string, AssetUsage[]>> {
    return getAssetUsagesMapIdb();
  }

  async getAssetUsage(assetId: string): Promise<AssetUsage[]> {
    const usagesMap = await this.getAssetUsagesMap();
    return usagesMap.get(assetId) || [];
  }

  getWorkflowNote(workflowId: string): Promise<string> {
    return getWorkflowNoteIdb(workflowId);
  }

  saveWorkflowNote(workflowId: string, markdown: string): Promise<void> {
    return saveWorkflowNoteIdb(workflowId, markdown);
  }

  getWorkflowLayout(workflowId: string): Promise<WorkflowLayoutRecord | null> {
    return getWorkflowLayoutIdb(workflowId);
  }

  saveWorkflowLayout(layout: WorkflowLayoutRecord): Promise<void> {
    return saveWorkflowLayoutIdb(layout);
  }

  getWorkflowVersions(workflowId: string): Promise<WorkflowVersionRecord[]> {
    return getWorkflowVersionsIdb(workflowId);
  }

  saveWorkflowVersion(version: WorkflowVersionRecord): Promise<void> {
    return saveWorkflowVersionIdb(version);
  }

  deleteWorkflowVersion(_workflowId: string, versionId: string): Promise<void> {
    return deleteWorkflowVersionIdb(versionId);
  }

  async exportFullBackup(): Promise<string> {
    const db = await openDB();
    const backup: Record<string, unknown> = {
      version: 1,
      exportedAt: Date.now()
    };

    const tx = db.transaction(ALL_BACKUP_STORE_NAMES, 'readonly');
    for (const name of ALL_BACKUP_STORE_NAMES) {
      backup[name] = await reqToPromise(tx.objectStore(name).getAll());
    }

    return JSON.stringify(backup, null, 2);
  }

  async importFullBackup(jsonStr: string): Promise<{ importedCount: number }> {
    const data = JSON.parse(jsonStr);
    const db = await openDB();
    const tx = db.transaction(ALL_BACKUP_STORE_NAMES, 'readwrite');
    for (const name of ALL_BACKUP_STORE_NAMES) {
      if (Array.isArray(data[name])) {
        const store = tx.objectStore(name);
        for (const item of data[name]) {
          store.put(item);
        }
      }
    }
    await txToPromise(tx);

    return { importedCount: (data.workflows || []).length };
  }
}
