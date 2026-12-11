/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'node:path';
import type {
  AssetRecord,
  AssetSummaryRecord,
  AssetUsage,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  WorkflowLayoutRecord,
  WorkflowRecord,
  WorkflowSummaryRecord,
  WorkflowVersionRecord
} from '../../src/types/workflow.ts';
import { SqliteAssetStore } from './sqlite/assetStore.ts';
import { SqliteBackupAndSessionStore } from './sqlite/backupService.ts';
import {
  openWorkspaceSqliteDb,
  seedDefaultTaxonomyIfEmpty,
  type SqliteDatabaseLike
} from './sqlite/schema.ts';
import { SqliteTaxonomyStore } from './sqlite/taxonomyStore.ts';
import { SqliteWorkflowStore } from './sqlite/workflowStore.ts';
import type {
  IWorkspaceRepository,
  ServerWorkflowAssetRow,
  ServerWorkflowTagRow,
  WorkspaceRuntimeConfig
} from './types.ts';

export class SqliteWorkspaceRepository implements IWorkspaceRepository {
  private readonly workspaceDir: string;
  private readonly sqlitePath: string;
  private db: SqliteDatabaseLike | null = null;
  private dbPromise: Promise<SqliteDatabaseLike> | null = null;
  private initialized = false;
  private initializePromise: Promise<void> | null = null;

  private readonly workflowStore: SqliteWorkflowStore;
  private readonly taxonomyStore: SqliteTaxonomyStore;
  private readonly assetStore: SqliteAssetStore;
  private readonly backupAndSessionStore: SqliteBackupAndSessionStore;

  constructor(workspaceDir: string) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.sqlitePath = path.join(this.workspaceDir, 'flowlens.db');

    const ensureDb = () => this.ensureDb();
    this.workflowStore = new SqliteWorkflowStore(this.workspaceDir, ensureDb);
    this.taxonomyStore = new SqliteTaxonomyStore(ensureDb);
    this.assetStore = new SqliteAssetStore(this.workspaceDir, ensureDb);
    this.backupAndSessionStore = new SqliteBackupAndSessionStore({
      workspaceDir: this.workspaceDir,
      ensureDb,
      initializeRepo: () => this.initialize(),
      workflowStore: this.workflowStore,
      taxonomyStore: this.taxonomyStore,
      assetStore: this.assetStore
    });
  }

  getConfig(): WorkspaceRuntimeConfig {
    return {
      configured: true,
      workspaceDir: this.workspaceDir,
      sqlitePath: this.sqlitePath
    };
  }

  private async ensureDb(): Promise<SqliteDatabaseLike> {
    if (this.db) return this.db;
    if (!this.dbPromise) {
      this.dbPromise = openWorkspaceSqliteDb(this.workspaceDir, this.sqlitePath)
        .then(db => {
          this.db = db;
          return db;
        })
        .catch(err => {
          this.dbPromise = null;
          throw err;
        });
    }
    return this.dbPromise;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (!this.initializePromise) {
      this.initializePromise = (async () => {
        const db = await this.ensureDb();
        seedDefaultTaxonomyIfEmpty(db);
        this.initialized = true;
      })().finally(() => {
        this.initializePromise = null;
      });
    }
    return this.initializePromise;
  }

  getAllWorkflows(): Promise<WorkflowRecord[]> {
    return this.workflowStore.getAllWorkflows();
  }

  getAllWorkflowSummaries(): Promise<WorkflowSummaryRecord[]> {
    return this.workflowStore.getAllWorkflowSummaries();
  }

  getWorkflowById(id: string): Promise<WorkflowRecord | null> {
    return this.workflowStore.getWorkflowById(id);
  }

  saveWorkflow(record: WorkflowRecord): Promise<void> {
    return this.workflowStore.saveWorkflow(record);
  }

  deleteWorkflow(id: string): Promise<void> {
    return this.workflowStore.deleteWorkflow(id);
  }

  toggleFavorite(id: string): Promise<boolean> {
    return this.workflowStore.toggleFavorite(id);
  }

  setWorkflowCover(
    workflowId: string,
    assetId: string | null,
    previewMode?: WorkflowRecord['previewMode']
  ): Promise<void> {
    return this.workflowStore.setWorkflowCover(workflowId, assetId, previewMode);
  }

  setWorkflowPreviewMode(
    workflowId: string,
    previewMode: NonNullable<WorkflowRecord['previewMode']>
  ): Promise<void> {
    return this.workflowStore.setWorkflowPreviewMode(workflowId, previewMode);
  }

  getWorkflowNote(workflowId: string): Promise<string> {
    return this.workflowStore.getWorkflowNote(workflowId);
  }

  saveWorkflowNote(workflowId: string, markdown: string): Promise<void> {
    return this.workflowStore.saveWorkflowNote(workflowId, markdown);
  }

  getWorkflowLayout(workflowId: string): Promise<WorkflowLayoutRecord | null> {
    return this.workflowStore.getWorkflowLayout(workflowId);
  }

  saveWorkflowLayout(layout: WorkflowLayoutRecord): Promise<void> {
    return this.workflowStore.saveWorkflowLayout(layout);
  }

  getWorkflowVersions(workflowId: string): Promise<WorkflowVersionRecord[]> {
    return this.workflowStore.getWorkflowVersions(workflowId);
  }

  saveWorkflowVersion(version: WorkflowVersionRecord): Promise<void> {
    return this.workflowStore.saveWorkflowVersion(version);
  }

  deleteWorkflowVersion(workflowId: string, versionId: string): Promise<void> {
    return this.workflowStore.deleteWorkflowVersion(workflowId, versionId);
  }

  getAllCategories(): Promise<TagCategory[]> {
    return this.taxonomyStore.getAllCategories();
  }

  saveCategory(cat: TagCategory): Promise<void> {
    return this.taxonomyStore.saveCategory(cat);
  }

  getAllTags(): Promise<Tag[]> {
    return this.taxonomyStore.getAllTags();
  }

  saveTag(tag: Tag): Promise<void> {
    return this.taxonomyStore.saveTag(tag);
  }

  deleteTag(tagId: string): Promise<void> {
    return this.taxonomyStore.deleteTag(tagId);
  }

  getWorkflowTags(workflowId: string): Promise<ServerWorkflowTagRow[]> {
    return this.taxonomyStore.getWorkflowTags(workflowId);
  }

  setWorkflowTags(
    workflowId: string,
    tags: { tagId: string; isAutoDetected?: boolean }[]
  ): Promise<void> {
    return this.taxonomyStore.setWorkflowTags(workflowId, tags);
  }

  getAllAssets(): Promise<AssetRecord[]> {
    return this.assetStore.getAllAssets();
  }

  getAllAssetSummaries(): Promise<AssetSummaryRecord[]> {
    return this.assetStore.getAllAssetSummaries();
  }

  getAssetById(assetId: string): Promise<AssetRecord | null> {
    return this.assetStore.getAssetById(assetId);
  }

  getAssetDiskPath(assetId: string): Promise<{ filePath: string; mimeType: string } | null> {
    return this.assetStore.getAssetDiskPath(assetId);
  }

  saveAsset(asset: AssetRecord): Promise<void> {
    return this.assetStore.saveAsset(asset);
  }

  deleteAsset(assetId: string): Promise<void> {
    return this.assetStore.deleteAsset(assetId);
  }

  batchDeleteAssets(assetIds: string[]): Promise<void> {
    return this.assetStore.batchDeleteAssets(assetIds);
  }

  getWorkflowAssets(workflowId: string): Promise<ServerWorkflowAssetRow[]> {
    return this.assetStore.getWorkflowAssets(workflowId);
  }

  linkAssetToWorkflow(link: WorkflowAssetRecord): Promise<void> {
    return this.assetStore.linkAssetToWorkflow(link);
  }

  bindAssetToNode(
    workflowId: string,
    assetId: string,
    nodeId?: number | string | null,
    paramName?: string,
    slotIndex?: number
  ): Promise<void> {
    return this.assetStore.bindAssetToNode(workflowId, assetId, nodeId, paramName, slotIndex);
  }

  unbindNodeAsset(workflowId: string, nodeId: number | string): Promise<void> {
    return this.assetStore.unbindNodeAsset(workflowId, nodeId);
  }

  unlinkAssetFromWorkflow(workflowId: string, assetId: string): Promise<void> {
    return this.assetStore.unlinkAssetFromWorkflow(workflowId, assetId);
  }

  getAllWorkflowAssetLinks(): Promise<WorkflowAssetRecord[]> {
    return this.assetStore.getAllWorkflowAssetLinks();
  }

  getAssetUsagesRecord(): Promise<Record<string, AssetUsage[]>> {
    return this.assetStore.getAssetUsagesRecord();
  }

  getAgentSession(
    scopeKey: string
  ): Promise<{ updatedAt: number; messages: unknown[] } | null> {
    return this.backupAndSessionStore.getAgentSession(scopeKey);
  }

  saveAgentSession(scopeKey: string, messages: unknown[]): Promise<void> {
    return this.backupAndSessionStore.saveAgentSession(scopeKey, messages);
  }

  exportFullBackup(): Promise<Record<string, unknown>> {
    return this.backupAndSessionStore.exportFullBackup();
  }

  importFullBackup(data: Record<string, unknown>): Promise<{ importedCount: number }> {
    return this.backupAndSessionStore.importFullBackup(data);
  }

  close(): void {
    this.workflowStore.clearCache();
    if (!this.db) return;
    try {
      this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // Ignore checkpoint error during shutdown
    }
    try {
      this.db.close?.();
    } catch {
      // Ignore close error during shutdown
    }
    this.db = null;
    this.dbPromise = null;
    this.initialized = false;
    this.initializePromise = null;
  }
}
