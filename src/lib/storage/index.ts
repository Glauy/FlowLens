/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { RemoteSqliteStorageRepository } from './remoteSqliteRepository';
import type {
  ActiveStorageModeInfo,
  IWorkspaceStorageRepository,
  ResolvedStorageMode,
  StorageModeSource,
  SystemCapabilitiesResponse
} from './types';

export type {
  ActiveStorageModeInfo,
  IWorkspaceStorageRepository,
  StorageModeSource,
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
const API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);
const remoteSqliteRepo = new RemoteSqliteStorageRepository(API_BASE);

let activeRepoPromise: Promise<IWorkspaceStorageRepository> | null = null;
let cachedCapabilities: SystemCapabilitiesResponse | null = null;
let activeStorageModeInfo: ActiveStorageModeInfo | null = null;
let hasLoggedActiveMode = false;

export async function fetchSystemCapabilities(
  forceRefresh: boolean = false
): Promise<SystemCapabilitiesResponse | null> {
  if (cachedCapabilities && !forceRefresh) return cachedCapabilities;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(`${API_BASE}/system/capabilities`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!res.ok) return null;
    cachedCapabilities = (await res.json()) as SystemCapabilitiesResponse;
    return cachedCapabilities;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Re-probes the server without changing the already-active repository. */
export async function refreshSystemCapabilities(): Promise<SystemCapabilitiesResponse | null> {
  return fetchSystemCapabilities(true);
}

/**
 * Pure server-storage health rule (also unit-tested). There is no browser
 * fallback: capabilities only tell us whether the one server backend is usable.
 */
export function resolveServerStorageModeInfo(
  capabilities: SystemCapabilitiesResponse | null
): { source: StorageModeSource; warning?: string } {
  if (!capabilities) {
    return {
      source: 'server-unreachable',
      warning:
        '无法连接服务端存储能力探测，当前无法读写工作流。请确认服务端已启动后刷新页面。'
    };
  }
  if (!capabilities.storage?.configured) {
    return {
      source: 'server-unconfigured',
      warning:
        '服务端没有可用的工作区（FLOWLENS_WORKSPACE_DIR 配置无效）。请修正服务端配置并重启；本应用不再回退到浏览器存储。'
    };
  }
  return { source: 'server-workspace' };
}

export async function resolveStorageRepository(): Promise<IWorkspaceStorageRepository> {
  if (activeRepoPromise) return activeRepoPromise;

  activeRepoPromise = (async () => {
    const caps = await fetchSystemCapabilities();
    const decision = resolveServerStorageModeInfo(caps);
    activeStorageModeInfo = {
      driverId: 'sqlite-workspace',
      source: decision.source,
      serverCapabilities: caps,
      warning: decision.warning
    };
    return remoteSqliteRepo;
  })();

  const resolved = await activeRepoPromise;
  if (!hasLoggedActiveMode && activeStorageModeInfo) {
    hasLoggedActiveMode = true;
    const info = activeStorageModeInfo;
    console.info(
      `[FlowLens] Active storage: server-sqlite (${info.source})` +
        (info.serverCapabilities?.storage.workspaceDir
          ? ` · workspace=${info.serverCapabilities.storage.workspaceDir}`
          : '')
    );
  }
  return resolved;
}

export async function getActiveStorageModeInfo(): Promise<ActiveStorageModeInfo> {
  if (!activeStorageModeInfo) {
    await resolveStorageRepository();
  }
  return activeStorageModeInfo!;
}

export function getResolvedStorageDriverId(): ResolvedStorageMode {
  return 'sqlite-workspace';
}

/**
 * Stable Facade keeping UI callers untouched. The browser is stateless: every
 * read/write delegates to the server SQLite workspace repository.
 */
export const StorageService: IWorkspaceStorageRepository = {
  get driverId() {
    return getResolvedStorageDriverId();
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
