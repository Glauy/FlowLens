/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  AssetRecord,
  AssetSummaryRecord,
  AssetUsage,
  WorkflowAssetRecord
} from '../../../src/types/workflow.ts';
import type { ServerWorkflowAssetRow } from '../types.ts';
import {
  inferExtension,
  resolveConfinedPath,
  sanitizeFilenameSegment,
  writeFileAtomicSync
} from './fileStore.ts';
import type { SqliteDatabaseLike } from './schema.ts';

export function mapAssetRow(row: Record<string, unknown>): AssetRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    type: String(row.type) as AssetRecord['type'],
    mimeType: String(row.mime_type),
    dataUrl: String(row.data_url),
    size: Number(row.size || 0),
    width: row.width !== null && row.width !== undefined ? Number(row.width) : undefined,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : undefined,
    createdAt: Number(row.created_at || Date.now())
  };
}

export class SqliteAssetStore {
  private readonly workspaceDir: string;
  private readonly ensureDb: () => Promise<SqliteDatabaseLike>;

  constructor(workspaceDir: string, ensureDb: () => Promise<SqliteDatabaseLike>) {
    this.workspaceDir = workspaceDir;
    this.ensureDb = ensureDb;
  }

  async getAllAssets(): Promise<AssetRecord[]> {
    const db = await this.ensureDb();
    const rows = db.prepare('SELECT * FROM assets ORDER BY created_at DESC').all();
    return rows.map(mapAssetRow);
  }

  async getAllAssetSummaries(): Promise<AssetSummaryRecord[]> {
    const db = await this.ensureDb();
    const rows = db
      .prepare(
        'SELECT id, name, type, mime_type, data_url, size, width, height, created_at FROM assets ORDER BY created_at DESC'
      )
      .all();
    return rows.map(row => {
      const rawUrl = String(row.data_url || '');
      const isLargeInline = rawUrl.startsWith('data:') && rawUrl.length > 512;
      return {
        id: String(row.id),
        name: String(row.name),
        type: String(row.type) as AssetRecord['type'],
        mimeType: String(row.mime_type),
        ...(isLargeInline ? {} : { dataUrl: rawUrl }),
        hasInlineData: rawUrl.startsWith('data:'),
        size: Number(row.size || 0),
        width: row.width !== null && row.width !== undefined ? Number(row.width) : undefined,
        height: row.height !== null && row.height !== undefined ? Number(row.height) : undefined,
        createdAt: Number(row.created_at || Date.now())
      };
    });
  }

  async getAssetById(assetId: string): Promise<AssetRecord | null> {
    const db = await this.ensureDb();
    const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(assetId);
    return row ? mapAssetRow(row) : null;
  }

  async getAssetDiskPath(assetId: string): Promise<{ filePath: string; mimeType: string } | null> {
    const db = await this.ensureDb();
    const row = db.prepare('SELECT file_path, mime_type FROM assets WHERE id = ?').get(assetId);
    if (!row || !row.file_path) return null;
    try {
      const absPath = resolveConfinedPath(this.workspaceDir, String(row.file_path));
      if (!fs.existsSync(absPath)) return null;
      return { filePath: absPath, mimeType: String(row.mime_type || 'application/octet-stream') };
    } catch {
      return null;
    }
  }

  async saveAsset(asset: AssetRecord): Promise<void> {
    const db = await this.ensureDb();
    let relFilePath: string | null = null;
    let storedDataUrl = asset.dataUrl;

    const dataUrlMatch = /^data:([^;]+);base64,(.+)$/.exec(asset.dataUrl || '');
    if (dataUrlMatch) {
      const ext = inferExtension(asset.mimeType || dataUrlMatch[1], asset.name);
      relFilePath = path.join('assets', `${sanitizeFilenameSegment(asset.id)}${ext}`);
      const absPath = resolveConfinedPath(this.workspaceDir, relFilePath);
      writeFileAtomicSync(absPath, Buffer.from(dataUrlMatch[2], 'base64'));
      storedDataUrl = `/api/v1/storage/assets/${encodeURIComponent(asset.id)}/content`;
    }

    db.prepare(
      `INSERT INTO assets (id, name, type, mime_type, file_path, data_url, size, width, height, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         type = excluded.type,
         mime_type = excluded.mime_type,
         file_path = COALESCE(excluded.file_path, assets.file_path),
         data_url = excluded.data_url,
         size = excluded.size,
         width = excluded.width,
         height = excluded.height`
    ).run(
      asset.id,
      asset.name,
      asset.type,
      asset.mimeType,
      relFilePath,
      storedDataUrl,
      asset.size || 0,
      asset.width ?? null,
      asset.height ?? null,
      asset.createdAt || Date.now()
    );
  }

  async deleteAsset(assetId: string): Promise<void> {
    const db = await this.ensureDb();
    const existing = db.prepare('SELECT file_path FROM assets WHERE id = ?').get(assetId);
    if (existing?.file_path) {
      try {
        const absPath = resolveConfinedPath(this.workspaceDir, String(existing.file_path));
        if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
      } catch {
        // Skip invalid out-of-bounds path reference safely
      }
    }
    db.prepare('UPDATE workflows SET cover_asset_id = NULL WHERE cover_asset_id = ?').run(assetId);
    db.prepare('DELETE FROM assets WHERE id = ?').run(assetId);
  }

  async batchDeleteAssets(assetIds: string[]): Promise<void> {
    for (const id of assetIds) {
      await this.deleteAsset(id);
    }
  }

  async getWorkflowAssets(workflowId: string): Promise<ServerWorkflowAssetRow[]> {
    const db = await this.ensureDb();
    const rows = db
      .prepare(
        `SELECT
          wa.workflow_id,
          wa.asset_id,
          wa.asset_type,
          wa.caption,
          wa.sort_order,
          wa.node_id,
          wa.param_name,
          wa.slot_index,
          a.id AS a_id,
          a.name AS a_name,
          a.type AS a_type,
          a.mime_type AS a_mime_type,
          a.data_url AS a_data_url,
          a.size AS a_size,
          a.width AS a_width,
          a.height AS a_height,
          a.created_at AS a_created_at
        FROM workflow_assets wa
        INNER JOIN assets a ON a.id = wa.asset_id
        WHERE wa.workflow_id = ?
        ORDER BY wa.sort_order ASC`
      )
      .all(workflowId);

    return rows.map(row => ({
      link: {
        workflowId: String(row.workflow_id),
        assetId: String(row.asset_id),
        assetType: String(row.asset_type) as WorkflowAssetRecord['assetType'],
        caption: row.caption ? String(row.caption) : undefined,
        order: Number(row.sort_order || 0),
        nodeId: row.node_id ? String(row.node_id) : undefined,
        paramName: row.param_name ? String(row.param_name) : undefined,
        slotIndex:
          row.slot_index !== null && row.slot_index !== undefined
            ? Number(row.slot_index)
            : undefined
      },
      asset: {
        id: String(row.a_id),
        name: String(row.a_name),
        type: String(row.a_type) as AssetRecord['type'],
        mimeType: String(row.a_mime_type),
        dataUrl: String(row.a_data_url),
        size: Number(row.a_size || 0),
        width: row.a_width !== null && row.a_width !== undefined ? Number(row.a_width) : undefined,
        height:
          row.a_height !== null && row.a_height !== undefined ? Number(row.a_height) : undefined,
        createdAt: Number(row.a_created_at || Date.now())
      }
    }));
  }

  async linkAssetToWorkflow(link: WorkflowAssetRecord): Promise<void> {
    const db = await this.ensureDb();
    db.exec('SAVEPOINT sp_link_asset');
    try {
      if (link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '') {
        db.prepare(
          'UPDATE workflow_assets SET node_id = NULL, param_name = NULL, slot_index = NULL WHERE workflow_id = ? AND asset_id != ? AND node_id = ?'
        ).run(link.workflowId, link.assetId, String(link.nodeId));
      }
      db.prepare(
        `INSERT INTO workflow_assets (workflow_id, asset_id, asset_type, caption, sort_order, node_id, param_name, slot_index)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workflow_id, asset_id) DO UPDATE SET
           asset_type = excluded.asset_type,
           caption = excluded.caption,
           sort_order = excluded.sort_order,
           node_id = excluded.node_id,
           param_name = excluded.param_name,
           slot_index = excluded.slot_index`
      ).run(
        link.workflowId,
        link.assetId,
        link.assetType,
        link.caption || null,
        link.order || 0,
        link.nodeId !== undefined && link.nodeId !== null ? String(link.nodeId) : null,
        link.paramName || null,
        link.slotIndex ?? null
      );
      db.exec('RELEASE SAVEPOINT sp_link_asset');
    } catch (err) {
      db.exec('ROLLBACK TO SAVEPOINT sp_link_asset');
      db.exec('RELEASE SAVEPOINT sp_link_asset');
      throw err;
    }
  }

  async bindAssetToNode(
    workflowId: string,
    assetId: string,
    nodeId?: number | string | null,
    paramName?: string,
    slotIndex?: number
  ): Promise<void> {
    const asset = await this.getAssetById(assetId);
    const existing = await this.getWorkflowAssets(workflowId);
    const match = existing.find(e => e.asset.id === assetId)?.link;

    if (nodeId !== undefined && nodeId !== null && String(nodeId).trim() !== '') {
      await this.linkAssetToWorkflow({
        workflowId,
        assetId,
        assetType: match?.assetType || asset?.type || 'input',
        caption: match?.caption || asset?.name || '',
        order: match?.order ?? existing.length + 1,
        nodeId: String(nodeId),
        paramName,
        slotIndex
      });
    } else if (match) {
      await this.linkAssetToWorkflow({
        ...match,
        nodeId: undefined,
        paramName: undefined,
        slotIndex: undefined
      });
    }
  }

  async unbindNodeAsset(workflowId: string, nodeId: number | string): Promise<void> {
    const db = await this.ensureDb();
    db.prepare(
      'UPDATE workflow_assets SET node_id = NULL, param_name = NULL, slot_index = NULL WHERE workflow_id = ? AND node_id = ?'
    ).run(workflowId, String(nodeId));
  }

  async unlinkAssetFromWorkflow(workflowId: string, assetId: string): Promise<void> {
    const db = await this.ensureDb();
    db.prepare('DELETE FROM workflow_assets WHERE workflow_id = ? AND asset_id = ?').run(
      workflowId,
      assetId
    );
  }

  async getAllWorkflowAssetLinks(): Promise<WorkflowAssetRecord[]> {
    const db = await this.ensureDb();
    const rows = db.prepare('SELECT * FROM workflow_assets ORDER BY sort_order ASC').all();
    return rows.map(row => ({
      workflowId: String(row.workflow_id),
      assetId: String(row.asset_id),
      assetType: String(row.asset_type) as WorkflowAssetRecord['assetType'],
      caption: row.caption ? String(row.caption) : undefined,
      order: Number(row.sort_order || 0),
      nodeId: row.node_id ? String(row.node_id) : undefined,
      paramName: row.param_name ? String(row.param_name) : undefined,
      slotIndex:
        row.slot_index !== null && row.slot_index !== undefined
          ? Number(row.slot_index)
          : undefined
    }));
  }

  async getAssetUsagesRecord(): Promise<Record<string, AssetUsage[]>> {
    const db = await this.ensureDb();
    const [wfRows, allLinks] = await Promise.all([
      Promise.resolve(db.prepare('SELECT id, name, model_info, cover_asset_id FROM workflows').all()),
      this.getAllWorkflowAssetLinks()
    ]);

    const wfMap = new Map(
      wfRows.map(r => [
        String(r.id),
        {
          id: String(r.id),
          name: String(r.name),
          modelInfo: String(r.model_info || 'Universal'),
          coverAssetId: r.cover_asset_id ? String(r.cover_asset_id) : undefined
        }
      ])
    );

    const usages: Record<string, AssetUsage[]> = {};
    for (const link of allLinks) {
      const wf = wfMap.get(link.workflowId);
      if (!wf) continue;
      if (!usages[link.assetId]) usages[link.assetId] = [];
      if (!usages[link.assetId].some(u => u.workflowId === wf.id)) {
        usages[link.assetId].push({
          workflowId: wf.id,
          workflowName: wf.name,
          modelInfo: wf.modelInfo,
          isCover: wf.coverAssetId === link.assetId,
          assetType: link.assetType,
          caption: link.caption
        });
      }
    }

    for (const wf of wfMap.values()) {
      if (!wf.coverAssetId) continue;
      if (!usages[wf.coverAssetId]) usages[wf.coverAssetId] = [];
      const existing = usages[wf.coverAssetId].find(u => u.workflowId === wf.id);
      if (existing) existing.isCover = true;
      else {
        usages[wf.coverAssetId].push({
          workflowId: wf.id,
          workflowName: wf.name,
          modelInfo: wf.modelInfo,
          isCover: true,
          assetType: 'cover'
        });
      }
    }

    return usages;
  }
}
