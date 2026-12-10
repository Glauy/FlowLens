/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { IndexedDbStorageRepository } from './indexedDbRepository';
import { RemoteSqliteStorageRepository } from './remoteSqliteRepository';
import type {
  IWorkspaceStorageRepository,
  StorageDriverMode,
  SystemCapabilitiesResponse
} from './types';

export type {
  IWorkspaceStorageRepository,
  StorageDriverMode,
  ResolvedStorageMode,
  SystemCapabilitiesResponse,
  SystemStorageCapability,
  SystemAgentCapability,
  WorkflowTagWithCategory,
  WorkflowLinkedAsset
} from './types';

const ENV = (import.meta as unknown as { env?: Record<string, string> }).env || {};
function sanitizeApiBase(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1';
}
function sanitizeStorageDriver(raw?: string): StorageDriverMode {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'indexeddb' || normalized === 'remote' || normalized === 'auto') {
    return normalized;
  }
  return 'auto';
}
const API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);
const CONFIGURED_DRIVER = sanitizeStorageDriver(ENV.VITE_STORAGE_DRIVER);

const indexedDbRepo = new IndexedDbStorageRepository();
const remoteSqliteRepo = new RemoteSqliteStorageRepository(API_BASE);

let activeRepoPromise: Promise<IWorkspaceStorageRepository> | null = null;
let cachedCapabilities: SystemCapabilitiesResponse | null = null;

export async function fetchSystemCapabilities(): Promise<SystemCapabilitiesResponse | null> {
  if (cachedCapabilities) return cachedCapabilities;
  try {
    const res = await fetch(`${API_BASE}/system/capabilities`, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    cachedCapabilities = (await res.json()) as SystemCapabilitiesResponse;
    return cachedCapabilities;
  } catch {
    return null;
  }
}

export async function resolveStorageRepository(): Promise<IWorkspaceStorageRepository> {
  if (activeRepoPromise) return activeRepoPromise;

  activeRepoPromise = (async () => {
    if (CONFIGURED_DRIVER === 'indexeddb') {
      return indexedDbRepo;
    }
    if (CONFIGURED_DRIVER === 'remote') {
      return remoteSqliteRepo;
    }

    // 'auto' mode: stay on zero-config IndexedDB unless server explicitly configures a Workspace + SQLite directory
    const caps = await fetchSystemCapabilities();
    if (caps?.storage?.mode === 'sqlite-workspace' && caps.storage.configured) {
      return remoteSqliteRepo;
    }
    return indexedDbRepo;
  })();

  return activeRepoPromise;
}

export function getConfiguredStorageDriverMode(): StorageDriverMode {
  return CONFIGURED_DRIVER;
}

/**
 * Stable Facade keeping existing callers untouched while dynamically delegating
 * to IndexedDbStorageRepository (default) or RemoteSqliteStorageRepository (configured).
 */
export const StorageService: IWorkspaceStorageRepository = {
  get driverId() {
    return cachedCapabilities?.storage?.mode === 'sqlite-workspace' &&
      cachedCapabilities.storage.configured &&
      CONFIGURED_DRIVER !== 'indexeddb'
      ? 'sqlite-workspace'
      : 'indexeddb';
  },

  async initialize() {
    const repo = await resolveStorageRepository();
    return repo.initialize();
  },

  async getAllWorkflows() {
    const repo = await resolveStorageRepository();
    return repo.getAllWorkflows();
  },

  async getAllWorkflowSummaries() {
    const repo = await resolveStorageRepository();
    return repo.getAllWorkflowSummaries();
  },

  async getWorkflowById(id) {
    const repo = await resolveStorageRepository();
    return repo.getWorkflowById(id);
  },

  async saveWorkflow(record) {
    const repo = await resolveStorageRepository();
    return repo.saveWorkflow(record);
  },

  async deleteWorkflow(id) {
    const repo = await resolveStorageRepository();
    return repo.deleteWorkflow(id);
  },

  async toggleFavorite(id) {
    const repo = await resolveStorageRepository();
    return repo.toggleFavorite(id);
  },

  async setWorkflowCover(workflowId, assetId, previewMode) {
    const repo = await resolveStorageRepository();
    return repo.setWorkflowCover(workflowId, assetId, previewMode);
  },

  async setWorkflowPreviewMode(workflowId, previewMode) {
    const repo = await resolveStorageRepository();
    return repo.setWorkflowPreviewMode(workflowId, previewMode);
  },

  async getAllCategories() {
    const repo = await resolveStorageRepository();
    return repo.getAllCategories();
  },

  async saveCategory(cat) {
    const repo = await resolveStorageRepository();
    return repo.saveCategory(cat);
  },

  async getAllTags() {
    const repo = await resolveStorageRepository();
    return repo.getAllTags();
  },

  async saveTag(tag) {
    const repo = await resolveStorageRepository();
    return repo.saveTag(tag);
  },

  async deleteTag(tagId) {
    const repo = await resolveStorageRepository();
    return repo.deleteTag(tagId);
  },

  async getWorkflowTags(workflowId) {
    const repo = await resolveStorageRepository();
    return repo.getWorkflowTags(workflowId);
  },

  async setWorkflowTags(workflowId, tags) {
    const repo = await resolveStorageRepository();
    return repo.setWorkflowTags(workflowId, tags);
  },

  async getWorkflowAssets(workflowId) {
    const repo = await resolveStorageRepository();
    return repo.getWorkflowAssets(workflowId);
  },

  async getAllAssets() {
    const repo = await resolveStorageRepository();
    return repo.getAllAssets();
  },

  async getAllAssetSummaries() {
    const repo = await resolveStorageRepository();
    return repo.getAllAssetSummaries();
  },

  async getAssetById(assetId) {
    const repo = await resolveStorageRepository();
    return repo.getAssetById(assetId);
  },

  async saveAsset(asset) {
    const repo = await resolveStorageRepository();
    return repo.saveAsset(asset);
  },

  async updateAsset(asset) {
    const repo = await resolveStorageRepository();
    return repo.updateAsset(asset);
  },

  async deleteAsset(assetId) {
    const repo = await resolveStorageRepository();
    return repo.deleteAsset(assetId);
  },

  async batchDeleteAssets(assetIds) {
    const repo = await resolveStorageRepository();
    return repo.batchDeleteAssets(assetIds);
  },

  async linkAssetToWorkflow(link) {
    const repo = await resolveStorageRepository();
    return repo.linkAssetToWorkflow(link);
  },

  async bindAssetToNode(workflowId, assetId, nodeId, paramName, slotIndex) {
    const repo = await resolveStorageRepository();
    return repo.bindAssetToNode(workflowId, assetId, nodeId, paramName, slotIndex);
  },

  async unbindNodeAsset(workflowId, nodeId) {
    const repo = await resolveStorageRepository();
    return repo.unbindNodeAsset(workflowId, nodeId);
  },

  async unlinkAssetFromWorkflow(workflowId, assetId) {
    const repo = await resolveStorageRepository();
    return repo.unlinkAssetFromWorkflow(workflowId, assetId);
  },

  async getAllWorkflowAssetLinks() {
    const repo = await resolveStorageRepository();
    return repo.getAllWorkflowAssetLinks();
  },

  async getAssetUsagesMap() {
    const repo = await resolveStorageRepository();
    return repo.getAssetUsagesMap();
  },

  async getAssetUsage(assetId) {
    const repo = await resolveStorageRepository();
    return repo.getAssetUsage(assetId);
  },

  async getWorkflowNote(workflowId) {
    const repo = await resolveStorageRepository();
    return repo.getWorkflowNote(workflowId);
  },

  async saveWorkflowNote(workflowId, markdown) {
    const repo = await resolveStorageRepository();
    return repo.saveWorkflowNote(workflowId, markdown);
  },

  async getWorkflowLayout(workflowId) {
    const repo = await resolveStorageRepository();
    return repo.getWorkflowLayout(workflowId);
  },

  async saveWorkflowLayout(layout) {
    const repo = await resolveStorageRepository();
    return repo.saveWorkflowLayout(layout);
  },

  async getWorkflowVersions(workflowId) {
    const repo = await resolveStorageRepository();
    return repo.getWorkflowVersions(workflowId);
  },

  async saveWorkflowVersion(version) {
    const repo = await resolveStorageRepository();
    return repo.saveWorkflowVersion(version);
  },

  async deleteWorkflowVersion(workflowId, versionId) {
    const repo = await resolveStorageRepository();
    return repo.deleteWorkflowVersion(workflowId, versionId);
  },

  async exportFullBackup() {
    const repo = await resolveStorageRepository();
    return repo.exportFullBackup();
  },

  async importFullBackup(jsonStr) {
    const repo = await resolveStorageRepository();
    return repo.importFullBackup(jsonStr);
  }
};
