/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  ComfyWorkflowTopologyDigest,
  WorkflowLayoutRecord,
  WorkflowRecord,
  WorkflowSummaryRecord,
  WorkflowVersionRecord
} from '../../../src/types/workflow.ts';
import { buildTopologyDigest } from '../../../src/lib/parser.ts';
import {
  resolveConfinedPath,
  sanitizeFilenameSegment,
  writeFileAtomicSync
} from './fileStore.ts';
import type { SqliteDatabaseLike } from './schema.ts';

function defaultExtractedMeta(): WorkflowRecord['extractedMeta'] {
  return {
    checkpoints: [],
    loras: [],
    controlnets: [],
    samplers: [],
    vaes: [],
    upscalers: [],
    customNodeTypes: [],
    hasInpaint: false,
    hasVideo: false,
    hasFaceRestore: false
  };
}

export class SqliteWorkflowStore {
  private readonly workspaceDir: string;
  private readonly ensureDb: () => Promise<SqliteDatabaseLike>;
  private summaryDigestCache = new Map<
    string,
    { updatedAt: number; digest?: ComfyWorkflowTopologyDigest }
  >();

  constructor(workspaceDir: string, ensureDb: () => Promise<SqliteDatabaseLike>) {
    this.workspaceDir = workspaceDir;
    this.ensureDb = ensureDb;
  }

  clearCache(): void {
    this.summaryDigestCache.clear();
  }

  private mapWorkflowRow(row: Record<string, unknown>): WorkflowRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description || ''),
      fingerprint: String(row.fingerprint || row.id),
      modelInfo: String(row.model_info || 'Universal'),
      nodeCount: Number(row.node_count || 0),
      linkCount: Number(row.link_count || 0),
      isFavorite: Boolean(row.is_favorite),
      coverAssetId: row.cover_asset_id ? String(row.cover_asset_id) : undefined,
      previewMode: row.preview_mode
        ? (String(row.preview_mode) as WorkflowRecord['previewMode'])
        : undefined,
      source: row.source ? String(row.source) : undefined,
      rawJson: String(row.raw_json || '{}'),
      extractedMeta: row.extracted_meta_json
        ? (JSON.parse(String(row.extracted_meta_json)) as WorkflowRecord['extractedMeta'])
        : defaultExtractedMeta(),
      createdAt: Number(row.created_at || Date.now()),
      updatedAt: Number(row.updated_at || Date.now())
    };
  }

  private mapWorkflowSummaryRow(
    row: Record<string, unknown>,
    digest?: ComfyWorkflowTopologyDigest
  ): WorkflowSummaryRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description || ''),
      fingerprint: String(row.fingerprint || row.id),
      modelInfo: String(row.model_info || 'Universal'),
      nodeCount: Number(row.node_count || 0),
      linkCount: Number(row.link_count || 0),
      isFavorite: Boolean(row.is_favorite),
      coverAssetId: row.cover_asset_id ? String(row.cover_asset_id) : undefined,
      previewMode: row.preview_mode
        ? (String(row.preview_mode) as WorkflowRecord['previewMode'])
        : undefined,
      source: row.source ? String(row.source) : undefined,
      extractedMeta: row.extracted_meta_json
        ? (JSON.parse(String(row.extracted_meta_json)) as WorkflowRecord['extractedMeta'])
        : defaultExtractedMeta(),
      createdAt: Number(row.created_at || Date.now()),
      updatedAt: Number(row.updated_at || Date.now()),
      ...(digest ? { topologyDigest: digest } : {})
    };
  }

  async getAllWorkflows(): Promise<WorkflowRecord[]> {
    const db = await this.ensureDb();
    const rows = db.prepare('SELECT * FROM workflows ORDER BY updated_at DESC').all();
    return rows.map(r => this.mapWorkflowRow(r));
  }

  async getAllWorkflowSummaries(): Promise<WorkflowSummaryRecord[]> {
    const db = await this.ensureDb();
    const metaRows = db
      .prepare(
        `SELECT id, name, description, fingerprint, model_info, node_count, link_count,
                is_favorite, cover_asset_id, preview_mode, source, extracted_meta_json,
                created_at, updated_at
         FROM workflows ORDER BY updated_at DESC`
      )
      .all();

    const rawStmt = db.prepare('SELECT raw_json FROM workflows WHERE id = ?');
    return metaRows.map(row => {
      const id = String(row.id);
      const updatedAt = Number(row.updated_at || 0);
      const cached = this.summaryDigestCache.get(id);
      let digest = cached && cached.updatedAt === updatedAt ? cached.digest : undefined;
      if (!cached || cached.updatedAt !== updatedAt) {
        const rawRow = rawStmt.get(id);
        digest = rawRow?.raw_json ? buildTopologyDigest(String(rawRow.raw_json)) : undefined;
        if (this.summaryDigestCache.size > 1000) {
          this.summaryDigestCache.clear();
        }
        this.summaryDigestCache.set(id, { updatedAt, digest });
      }
      return this.mapWorkflowSummaryRow(row, digest);
    });
  }

  async getWorkflowById(id: string): Promise<WorkflowRecord | null> {
    const db = await this.ensureDb();
    const row = db.prepare('SELECT * FROM workflows WHERE id = ?').get(id);
    return row ? this.mapWorkflowRow(row) : null;
  }

  async saveWorkflow(record: WorkflowRecord): Promise<void> {
    const db = await this.ensureDb();
    this.summaryDigestCache.delete(record.id);
    const relJsonPath = path.join('workflows', `${sanitizeFilenameSegment(record.id)}.json`);
    const absJsonPath = resolveConfinedPath(this.workspaceDir, relJsonPath);
    writeFileAtomicSync(absJsonPath, Buffer.from(record.rawJson || '{}', 'utf-8'));

    db.prepare(
      `INSERT INTO workflows (
        id, name, description, fingerprint, model_info, node_count, link_count,
        is_favorite, cover_asset_id, preview_mode, source, raw_json_path,
        raw_json, extracted_meta_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        fingerprint = excluded.fingerprint,
        model_info = excluded.model_info,
        node_count = excluded.node_count,
        link_count = excluded.link_count,
        is_favorite = excluded.is_favorite,
        cover_asset_id = excluded.cover_asset_id,
        preview_mode = excluded.preview_mode,
        source = excluded.source,
        raw_json_path = excluded.raw_json_path,
        raw_json = excluded.raw_json,
        extracted_meta_json = excluded.extracted_meta_json,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at`
    ).run(
      record.id,
      record.name,
      record.description || '',
      record.fingerprint || record.id,
      record.modelInfo || 'Universal',
      record.nodeCount || 0,
      record.linkCount || 0,
      record.isFavorite ? 1 : 0,
      record.coverAssetId || null,
      record.previewMode || null,
      record.source || null,
      relJsonPath,
      record.rawJson || '{}',
      record.extractedMeta ? JSON.stringify(record.extractedMeta) : null,
      record.createdAt || Date.now(),
      record.updatedAt || Date.now()
    );
  }

  async deleteWorkflow(id: string): Promise<void> {
    const db = await this.ensureDb();
    this.summaryDigestCache.delete(id);
    db.prepare('DELETE FROM workflows WHERE id = ?').run(id);
    const wfFile = resolveConfinedPath(
      path.join(this.workspaceDir, 'workflows'),
      `${sanitizeFilenameSegment(id)}.json`
    );
    const noteFile = resolveConfinedPath(
      path.join(this.workspaceDir, 'notes'),
      `${sanitizeFilenameSegment(id)}.md`
    );
    if (fs.existsSync(wfFile)) fs.unlinkSync(wfFile);
    if (fs.existsSync(noteFile)) fs.unlinkSync(noteFile);
  }

  async toggleFavorite(id: string): Promise<boolean> {
    const wf = await this.getWorkflowById(id);
    if (!wf) return false;
    wf.isFavorite = !wf.isFavorite;
    wf.updatedAt = Date.now();
    await this.saveWorkflow(wf);
    return wf.isFavorite;
  }

  async setWorkflowCover(
    workflowId: string,
    assetId: string | null,
    previewMode?: WorkflowRecord['previewMode']
  ): Promise<void> {
    const wf = await this.getWorkflowById(workflowId);
    if (!wf) return;
    if (assetId) wf.coverAssetId = assetId;
    else delete wf.coverAssetId;

    if (previewMode !== undefined) {
      if (previewMode === 'inherit') delete wf.previewMode;
      else wf.previewMode = previewMode;
    }
    wf.updatedAt = Date.now();
    await this.saveWorkflow(wf);
  }

  async setWorkflowPreviewMode(
    workflowId: string,
    previewMode: NonNullable<WorkflowRecord['previewMode']>
  ): Promise<void> {
    const wf = await this.getWorkflowById(workflowId);
    if (!wf) return;
    if (previewMode === 'inherit') delete wf.previewMode;
    else wf.previewMode = previewMode;
    wf.updatedAt = Date.now();
    await this.saveWorkflow(wf);
  }

  async getWorkflowNote(workflowId: string): Promise<string> {
    const db = await this.ensureDb();
    const row = db
      .prepare('SELECT markdown FROM workflow_notes WHERE workflow_id = ?')
      .get(workflowId);
    return row?.markdown ? String(row.markdown) : '';
  }

  async saveWorkflowNote(workflowId: string, markdown: string): Promise<void> {
    const db = await this.ensureDb();
    const relPath = path.join('notes', `${sanitizeFilenameSegment(workflowId)}.md`);
    const absPath = resolveConfinedPath(this.workspaceDir, relPath);
    writeFileAtomicSync(absPath, Buffer.from(markdown || '', 'utf-8'));

    db.prepare(
      `INSERT INTO workflow_notes (workflow_id, markdown_path, markdown, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(workflow_id) DO UPDATE SET
         markdown_path = excluded.markdown_path,
         markdown = excluded.markdown,
         updated_at = excluded.updated_at`
    ).run(workflowId, relPath, markdown || '', Date.now());
  }

  async getWorkflowLayout(workflowId: string): Promise<WorkflowLayoutRecord | null> {
    const db = await this.ensureDb();
    const row = db
      .prepare('SELECT layout_json FROM workflow_layouts WHERE workflow_id = ?')
      .get(workflowId);
    if (!row?.layout_json) return null;
    return JSON.parse(String(row.layout_json)) as WorkflowLayoutRecord;
  }

  async saveWorkflowLayout(layout: WorkflowLayoutRecord): Promise<void> {
    const db = await this.ensureDb();
    db.prepare(
      `INSERT INTO workflow_layouts (workflow_id, layout_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(workflow_id) DO UPDATE SET
         layout_json = excluded.layout_json,
         updated_at = excluded.updated_at`
    ).run(layout.workflowId, JSON.stringify(layout), layout.updatedAt || Date.now());
  }

  async getWorkflowVersions(workflowId: string): Promise<WorkflowVersionRecord[]> {
    const db = await this.ensureDb();
    const rows = db
      .prepare(
        'SELECT id, workflow_id, label, source, node_count, link_count, raw_json, created_at FROM workflow_versions WHERE workflow_id = ? ORDER BY created_at DESC LIMIT 25'
      )
      .all(workflowId);
    return rows.map(r => ({
      id: String(r.id),
      workflowId: String(r.workflow_id),
      label: String(r.label || '版本快照'),
      source: String(r.source || 'manual') as WorkflowVersionRecord['source'],
      nodeCount: Number(r.node_count || 0),
      linkCount: Number(r.link_count || 0),
      rawJson: String(r.raw_json || '{}'),
      createdAt: Number(r.created_at || Date.now())
    }));
  }

  async saveWorkflowVersion(version: WorkflowVersionRecord): Promise<void> {
    const db = await this.ensureDb();
    db.prepare(
      `INSERT INTO workflow_versions (id, workflow_id, label, source, node_count, link_count, raw_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         label = excluded.label,
         source = excluded.source,
         node_count = excluded.node_count,
         link_count = excluded.link_count,
         raw_json = excluded.raw_json,
         created_at = excluded.created_at`
    ).run(
      version.id,
      version.workflowId,
      (version.label || '版本快照').slice(0, 120),
      version.source || 'manual',
      Number(version.nodeCount || 0),
      Number(version.linkCount || 0),
      version.rawJson || '{}',
      version.createdAt || Date.now()
    );

    db.prepare(
      `DELETE FROM workflow_versions
       WHERE workflow_id = ?
         AND id NOT IN (
           SELECT id FROM workflow_versions
           WHERE workflow_id = ?
           ORDER BY created_at DESC
           LIMIT 25
         )`
    ).run(version.workflowId, version.workflowId);
  }

  async deleteWorkflowVersion(workflowId: string, versionId: string): Promise<void> {
    const db = await this.ensureDb();
    db.prepare('DELETE FROM workflow_versions WHERE workflow_id = ? AND id = ?').run(
      workflowId,
      versionId
    );
  }
}
