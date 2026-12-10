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

export type StorageDriverMode = 'auto' | 'indexeddb' | 'remote';

export type ResolvedStorageMode = 'indexeddb' | 'sqlite-workspace';

export interface SystemStorageCapability {
  mode: ResolvedStorageMode;
  configured: boolean;
  workspaceDir?: string;
  sqlitePath?: string;
}

export interface SystemAgentCapability {
  activeRuntime: string;
  availableRuntimes: string[];
  llmReady: boolean;
  defaultLlmProvider: string;
}

export interface SystemCapabilitiesResponse {
  backendKind: 'node-transition' | 'python-fastapi';
  security?: {
    authRequired: boolean;
    allowCustomComfyUrl: boolean;
  };
  storage: SystemStorageCapability;
  agent: SystemAgentCapability;
}

export interface WorkflowTagWithCategory {
  tag: Tag;
  category: TagCategory;
  isAutoDetected: boolean;
}

export interface WorkflowLinkedAsset {
  link: WorkflowAssetRecord;
  asset: AssetRecord;
}

/**
 * Canonical Workspace Storage Repository Contract.
 * Both browser IndexedDB (zero-config default) and Server SQLite+Workspace
 * (Node transition or future Python FastAPI) strictly implement this interface.
 */
export interface IWorkspaceStorageRepository {
  readonly driverId: ResolvedStorageMode;

  initialize(): Promise<void>;

  // Workflows
  getAllWorkflows(): Promise<WorkflowRecord[]>;
  getAllWorkflowSummaries(): Promise<WorkflowSummaryRecord[]>;
  getWorkflowById(id: string): Promise<WorkflowRecord | null>;
  saveWorkflow(record: WorkflowRecord): Promise<void>;
  deleteWorkflow(id: string): Promise<void>;
  toggleFavorite(id: string): Promise<boolean>;
  setWorkflowCover(
    workflowId: string,
    assetId: string | null,
    previewMode?: WorkflowRecord['previewMode']
  ): Promise<void>;
  setWorkflowPreviewMode(
    workflowId: string,
    previewMode: NonNullable<WorkflowRecord['previewMode']>
  ): Promise<void>;

  // Categories & Tags
  getAllCategories(): Promise<TagCategory[]>;
  saveCategory(cat: TagCategory): Promise<void>;
  getAllTags(): Promise<Tag[]>;
  saveTag(tag: Tag): Promise<void>;
  deleteTag(tagId: string): Promise<void>;
  getWorkflowTags(workflowId: string): Promise<WorkflowTagWithCategory[]>;
  setWorkflowTags(
    workflowId: string,
    tags: { tagId: string; isAutoDetected?: boolean }[]
  ): Promise<void>;

  // Assets & Bindings
  getWorkflowAssets(workflowId: string): Promise<WorkflowLinkedAsset[]>;
  getAllAssets(): Promise<AssetRecord[]>;
  getAllAssetSummaries(): Promise<AssetSummaryRecord[]>;
  getAssetById(assetId: string): Promise<AssetRecord | null>;
  saveAsset(asset: AssetRecord): Promise<void>;
  updateAsset(asset: AssetRecord): Promise<void>;
  deleteAsset(assetId: string): Promise<void>;
  batchDeleteAssets(assetIds: string[]): Promise<void>;
  linkAssetToWorkflow(link: WorkflowAssetRecord): Promise<void>;
  bindAssetToNode(
    workflowId: string,
    assetId: string,
    nodeId?: number | string | null,
    paramName?: string,
    slotIndex?: number
  ): Promise<void>;
  unbindNodeAsset(workflowId: string, nodeId: number | string): Promise<void>;
  unlinkAssetFromWorkflow(workflowId: string, assetId: string): Promise<void>;
  getAllWorkflowAssetLinks(): Promise<WorkflowAssetRecord[]>;
  getAssetUsagesMap(): Promise<Map<string, AssetUsage[]>>;
  getAssetUsage(assetId: string): Promise<AssetUsage[]>;

  // Notes & Layouts
  getWorkflowNote(workflowId: string): Promise<string>;
  saveWorkflowNote(workflowId: string, markdown: string): Promise<void>;
  getWorkflowLayout(workflowId: string): Promise<WorkflowLayoutRecord | null>;
  saveWorkflowLayout(layout: WorkflowLayoutRecord): Promise<void>;

  // Lightweight Version Snapshots
  getWorkflowVersions(workflowId: string): Promise<WorkflowVersionRecord[]>;
  saveWorkflowVersion(version: WorkflowVersionRecord): Promise<void>;
  deleteWorkflowVersion(workflowId: string, versionId: string): Promise<void>;

  // Full Backup Portability
  exportFullBackup(): Promise<string>;
  importFullBackup(jsonStr: string): Promise<{ importedCount: number }>;
}
