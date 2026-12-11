/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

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

export interface WorkspaceRuntimeConfig {
  configured: boolean;
  workspaceDir: string;
  sqlitePath: string;
  /** true when FLOWLENS_WORKSPACE_DIR is empty and the dev default is used. */
  usingDefaultDir?: boolean;
}

export interface ServerWorkflowTagRow {
  tag: Tag;
  category: TagCategory;
  isAutoDetected: boolean;
}

export interface ServerWorkflowAssetRow {
  link: WorkflowAssetRecord;
  asset: AssetRecord;
}

/**
 * Canonical Server-side Storage Repository Interface.
 * Transitional Node SqliteWorkspaceRepository and future Python FastAPI Repository
 * adhere strictly to this exact method and data model contract.
 */
export interface IWorkspaceRepository {
  getConfig(): WorkspaceRuntimeConfig;
  initialize(): Promise<void>;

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

  getAllCategories(): Promise<TagCategory[]>;
  saveCategory(cat: TagCategory): Promise<void>;
  getAllTags(): Promise<Tag[]>;
  saveTag(tag: Tag): Promise<void>;
  deleteTag(tagId: string): Promise<void>;
  getWorkflowTags(workflowId: string): Promise<ServerWorkflowTagRow[]>;
  setWorkflowTags(
    workflowId: string,
    tags: { tagId: string; isAutoDetected?: boolean }[]
  ): Promise<void>;

  getWorkflowAssets(workflowId: string): Promise<ServerWorkflowAssetRow[]>;
  getAllAssets(): Promise<AssetRecord[]>;
  getAllAssetSummaries(): Promise<AssetSummaryRecord[]>;
  getAssetById(assetId: string): Promise<AssetRecord | null>;
  getAssetDiskPath(assetId: string): Promise<{ filePath: string; mimeType: string } | null>;
  saveAsset(asset: AssetRecord): Promise<void>;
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
  getAssetUsagesRecord(): Promise<Record<string, AssetUsage[]>>;

  getWorkflowNote(workflowId: string): Promise<string>;
  saveWorkflowNote(workflowId: string, markdown: string): Promise<void>;

  getWorkflowLayout(workflowId: string): Promise<WorkflowLayoutRecord | null>;
  saveWorkflowLayout(layout: WorkflowLayoutRecord): Promise<void>;

  getWorkflowVersions(workflowId: string): Promise<WorkflowVersionRecord[]>;
  saveWorkflowVersion(version: WorkflowVersionRecord): Promise<void>;
  deleteWorkflowVersion(workflowId: string, versionId: string): Promise<void>;

  getAgentSession(scopeKey: string): Promise<{ updatedAt: number; messages: unknown[] } | null>;
  saveAgentSession(scopeKey: string, messages: unknown[]): Promise<void>;

  exportFullBackup(): Promise<Record<string, unknown>>;
  importFullBackup(data: Record<string, unknown>): Promise<{ importedCount: number }>;
  close?(): void;
}
