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

import { apiFetch } from '../accessToken';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init?.headers || {})
    }
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Storage API error (${res.status})`);
  }
  return (await res.json()) as T;
}

/**
 * Remote SQLite + Local Workspace Repository Adapter.
 * Communicates over language-agnostic /api/v1/storage/* HTTP endpoints,
 * backed transparently by transitional Node (server.ts) or future Python FastAPI.
 */
export class RemoteSqliteStorageRepository implements IWorkspaceStorageRepository {
  readonly driverId = 'sqlite-workspace' as const;
  private readonly baseUrl: string;
  private initialized = false;

  constructor(apiBase: string = '/api/v1') {
    this.baseUrl = `${apiBase.replace(/\/+$/, '')}/storage`;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await apiJson<{ ok: boolean }>(`${this.baseUrl}/initialize`, { method: 'POST' });
    this.initialized = true;
  }

  async getAllWorkflows(): Promise<WorkflowRecord[]> {
    return apiJson<WorkflowRecord[]>(`${this.baseUrl}/workflows`);
  }

  async getAllWorkflowSummaries(): Promise<WorkflowSummaryRecord[]> {
    return apiJson<WorkflowSummaryRecord[]>(`${this.baseUrl}/workflows/summaries`);
  }

  async getWorkflowById(id: string): Promise<WorkflowRecord | null> {
    return apiJson<WorkflowRecord | null>(`${this.baseUrl}/workflows/${encodeURIComponent(id)}`);
  }

  async saveWorkflow(record: WorkflowRecord): Promise<void> {
    await apiJson(`${this.baseUrl}/workflows`, {
      method: 'PUT',
      body: JSON.stringify(record)
    });
  }

  async deleteWorkflow(id: string): Promise<void> {
    await apiJson(`${this.baseUrl}/workflows/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  }

  async toggleFavorite(id: string): Promise<boolean> {
    const res = await apiJson<{ isFavorite: boolean }>(
      `${this.baseUrl}/workflows/${encodeURIComponent(id)}/favorite`,
      { method: 'POST' }
    );
    return res.isFavorite;
  }

  async setWorkflowCover(
    workflowId: string,
    assetId: string | null,
    previewMode?: WorkflowRecord['previewMode']
  ): Promise<void> {
    await apiJson(`${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/cover`, {
      method: 'PUT',
      body: JSON.stringify({ assetId, previewMode })
    });
  }

  async setWorkflowPreviewMode(
    workflowId: string,
    previewMode: NonNullable<WorkflowRecord['previewMode']>
  ): Promise<void> {
    await apiJson(`${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/preview-mode`, {
      method: 'PUT',
      body: JSON.stringify({ previewMode })
    });
  }

  async getAllCategories(): Promise<TagCategory[]> {
    return apiJson<TagCategory[]>(`${this.baseUrl}/categories`);
  }

  async saveCategory(cat: TagCategory): Promise<void> {
    await apiJson(`${this.baseUrl}/categories`, {
      method: 'PUT',
      body: JSON.stringify(cat)
    });
  }

  async getAllTags(): Promise<Tag[]> {
    return apiJson<Tag[]>(`${this.baseUrl}/tags`);
  }

  async saveTag(tag: Tag): Promise<void> {
    await apiJson(`${this.baseUrl}/tags`, {
      method: 'PUT',
      body: JSON.stringify(tag)
    });
  }

  async deleteTag(tagId: string): Promise<void> {
    await apiJson(`${this.baseUrl}/tags/${encodeURIComponent(tagId)}`, {
      method: 'DELETE'
    });
  }

  async getWorkflowTags(workflowId: string): Promise<WorkflowTagWithCategory[]> {
    return apiJson<WorkflowTagWithCategory[]>(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/tags`
    );
  }

  async setWorkflowTags(
    workflowId: string,
    tags: { tagId: string; isAutoDetected?: boolean }[]
  ): Promise<void> {
    await apiJson(`${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/tags`, {
      method: 'PUT',
      body: JSON.stringify({ tags })
    });
  }

  async getWorkflowAssets(workflowId: string): Promise<WorkflowLinkedAsset[]> {
    return apiJson<WorkflowLinkedAsset[]>(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/assets`
    );
  }

  async getAllAssets(): Promise<AssetRecord[]> {
    return apiJson<AssetRecord[]>(`${this.baseUrl}/assets`);
  }

  async getAllAssetSummaries(): Promise<AssetSummaryRecord[]> {
    return apiJson<AssetSummaryRecord[]>(`${this.baseUrl}/assets/summaries`);
  }

  async getAssetById(assetId: string): Promise<AssetRecord | null> {
    return apiJson<AssetRecord | null>(`${this.baseUrl}/assets/${encodeURIComponent(assetId)}`);
  }

  async saveAsset(asset: AssetRecord): Promise<void> {
    await apiJson(`${this.baseUrl}/assets`, {
      method: 'PUT',
      body: JSON.stringify(asset)
    });
  }

  async updateAsset(asset: AssetRecord): Promise<void> {
    await this.saveAsset(asset);
  }

  async deleteAsset(assetId: string): Promise<void> {
    await apiJson(`${this.baseUrl}/assets/${encodeURIComponent(assetId)}`, {
      method: 'DELETE'
    });
  }

  async batchDeleteAssets(assetIds: string[]): Promise<void> {
    await apiJson(`${this.baseUrl}/assets/batch-delete`, {
      method: 'POST',
      body: JSON.stringify({ assetIds })
    });
  }

  async linkAssetToWorkflow(link: WorkflowAssetRecord): Promise<void> {
    await apiJson(`${this.baseUrl}/workflow-assets/link`, {
      method: 'POST',
      body: JSON.stringify(link)
    });
  }

  async bindAssetToNode(
    workflowId: string,
    assetId: string,
    nodeId?: number | string | null,
    paramName?: string,
    slotIndex?: number
  ): Promise<void> {
    await apiJson(`${this.baseUrl}/workflow-assets/bind-node`, {
      method: 'POST',
      body: JSON.stringify({ workflowId, assetId, nodeId, paramName, slotIndex })
    });
  }

  async unbindNodeAsset(workflowId: string, nodeId: number | string): Promise<void> {
    await apiJson(`${this.baseUrl}/workflow-assets/unbind-node`, {
      method: 'POST',
      body: JSON.stringify({ workflowId, nodeId })
    });
  }

  async unlinkAssetFromWorkflow(workflowId: string, assetId: string): Promise<void> {
    await apiJson(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/assets/${encodeURIComponent(assetId)}`,
      { method: 'DELETE' }
    );
  }

  async getAllWorkflowAssetLinks(): Promise<WorkflowAssetRecord[]> {
    return apiJson<WorkflowAssetRecord[]>(`${this.baseUrl}/workflow-assets/links`);
  }

  async getAssetUsagesMap(): Promise<Map<string, AssetUsage[]>> {
    const record = await apiJson<Record<string, AssetUsage[]>>(`${this.baseUrl}/assets-usages`);
    return new Map(Object.entries(record || {}));
  }

  async getAssetUsage(assetId: string): Promise<AssetUsage[]> {
    const usagesMap = await this.getAssetUsagesMap();
    return usagesMap.get(assetId) || [];
  }

  async getWorkflowNote(workflowId: string): Promise<string> {
    const res = await apiJson<{ markdown: string }>(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/notes`
    );
    return res.markdown || '';
  }

  async saveWorkflowNote(workflowId: string, markdown: string): Promise<void> {
    await apiJson(`${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ markdown })
    });
  }

  async getWorkflowLayout(workflowId: string): Promise<WorkflowLayoutRecord | null> {
    return apiJson<WorkflowLayoutRecord | null>(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/layouts`
    );
  }

  async saveWorkflowLayout(layout: WorkflowLayoutRecord): Promise<void> {
    await apiJson(
      `${this.baseUrl}/workflows/${encodeURIComponent(layout.workflowId)}/layouts`,
      {
        method: 'PUT',
        body: JSON.stringify(layout)
      }
    );
  }

  async getWorkflowVersions(workflowId: string): Promise<WorkflowVersionRecord[]> {
    return apiJson<WorkflowVersionRecord[]>(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/versions`
    );
  }

  async saveWorkflowVersion(version: WorkflowVersionRecord): Promise<void> {
    await apiJson(
      `${this.baseUrl}/workflows/${encodeURIComponent(version.workflowId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(version)
      }
    );
  }

  async deleteWorkflowVersion(workflowId: string, versionId: string): Promise<void> {
    await apiJson(
      `${this.baseUrl}/workflows/${encodeURIComponent(workflowId)}/versions/${encodeURIComponent(versionId)}`,
      { method: 'DELETE' }
    );
  }

  async exportFullBackup(): Promise<string> {
    const backup = await apiJson<Record<string, unknown>>(`${this.baseUrl}/backup`);
    return JSON.stringify(backup, null, 2);
  }

  async importFullBackup(jsonStr: string): Promise<{ importedCount: number }> {
    const parsed = JSON.parse(jsonStr);
    return apiJson<{ importedCount: number }>(`${this.baseUrl}/backup`, {
      method: 'POST',
      body: JSON.stringify(parsed)
    });
  }
}
