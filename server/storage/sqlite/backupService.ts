/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import type {
  AssetRecord,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  WorkflowLayoutRecord,
  WorkflowRecord,
  WorkflowVersionRecord
} from '../../../src/types/workflow.ts';
import {
  computeFingerprint,
  normalizeComfyWorkflowRawJson
} from '../../../src/lib/parser.ts';
import { mapAssetRow, type SqliteAssetStore } from './assetStore.ts';
import { resolveConfinedPath } from './fileStore.ts';
import type { SqliteDatabaseLike } from './schema.ts';
import type { SqliteTaxonomyStore } from './taxonomyStore.ts';
import type { SqliteWorkflowStore } from './workflowStore.ts';

/** Heals backups produced by older builds that stored API-prompt JSON as rawJson. */
function normalizeImportedWorkflow(wf: WorkflowRecord): WorkflowRecord {
  try {
    const normalized = normalizeComfyWorkflowRawJson(wf.rawJson);
    if (!normalized.repaired) return wf;
    return {
      ...wf,
      rawJson: normalized.rawJson,
      fingerprint: computeFingerprint(normalized.raw),
      nodeCount: normalized.raw.nodes.length,
      linkCount: normalized.raw.links.length
    };
  } catch {
    return wf;
  }
}

function normalizeImportedVersion(version: WorkflowVersionRecord): WorkflowVersionRecord {
  try {
    const normalized = normalizeComfyWorkflowRawJson(version.rawJson);
    if (!normalized.repaired) return version;
    return {
      ...version,
      rawJson: normalized.rawJson,
      nodeCount: normalized.raw.nodes.length,
      linkCount: normalized.raw.links.length
    };
  } catch {
    return version;
  }
}

export class SqliteBackupAndSessionStore {
  private readonly workspaceDir: string;
  private readonly ensureDb: () => Promise<SqliteDatabaseLike>;
  private readonly initializeRepo: () => Promise<void>;
  private readonly workflowStore: SqliteWorkflowStore;
  private readonly taxonomyStore: SqliteTaxonomyStore;
  private readonly assetStore: SqliteAssetStore;

  constructor(deps: {
    workspaceDir: string;
    ensureDb: () => Promise<SqliteDatabaseLike>;
    initializeRepo: () => Promise<void>;
    workflowStore: SqliteWorkflowStore;
    taxonomyStore: SqliteTaxonomyStore;
    assetStore: SqliteAssetStore;
  }) {
    this.workspaceDir = deps.workspaceDir;
    this.ensureDb = deps.ensureDb;
    this.initializeRepo = deps.initializeRepo;
    this.workflowStore = deps.workflowStore;
    this.taxonomyStore = deps.taxonomyStore;
    this.assetStore = deps.assetStore;
  }

  async getAgentSession(
    scopeKey: string
  ): Promise<{ updatedAt: number; messages: unknown[] } | null> {
    const db = await this.ensureDb();
    const row = db
      .prepare('SELECT messages_json, updated_at FROM agent_sessions WHERE scope_key = ?')
      .get(scopeKey);
    if (!row?.messages_json) return null;
    try {
      const parsed = JSON.parse(String(row.messages_json));
      return {
        updatedAt: Number(row.updated_at || Date.now()),
        messages: Array.isArray(parsed) ? parsed : []
      };
    } catch {
      return null;
    }
  }

  async saveAgentSession(scopeKey: string, messages: unknown[]): Promise<void> {
    const db = await this.ensureDb();
    if (!Array.isArray(messages) || messages.length === 0) {
      db.prepare('DELETE FROM agent_sessions WHERE scope_key = ?').run(scopeKey);
      return;
    }
    const capped = messages.slice(-30);
    db.prepare(
      `INSERT INTO agent_sessions (scope_key, messages_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(scope_key) DO UPDATE SET
         messages_json = excluded.messages_json,
         updated_at = excluded.updated_at`
    ).run(scopeKey, JSON.stringify(capped), Date.now());
  }

  async exportFullBackup(): Promise<Record<string, unknown>> {
    await this.initializeRepo();
    const db = await this.ensureDb();
    const [categories, tags, workflows, workflow_assets] = await Promise.all([
      this.taxonomyStore.getAllCategories(),
      this.taxonomyStore.getAllTags(),
      this.workflowStore.getAllWorkflows(),
      this.assetStore.getAllWorkflowAssetLinks()
    ]);

    const rawAssetRows = db.prepare('SELECT * FROM assets ORDER BY created_at DESC').all();
    const assets: AssetRecord[] = rawAssetRows.map(row => {
      const mapped = mapAssetRow(row);
      if (row.file_path && mapped.dataUrl.startsWith('/api/')) {
        try {
          const absPath = resolveConfinedPath(this.workspaceDir, String(row.file_path));
          if (fs.existsSync(absPath)) {
            const bytes = fs.readFileSync(absPath);
            const mime = mapped.mimeType || 'application/octet-stream';
            mapped.dataUrl = `data:${mime};base64,${bytes.toString('base64')}`;
          }
        } catch {
          // Keep existing reference if disk file is unavailable
        }
      }
      return mapped;
    });

    const wfTagsRaw = db.prepare('SELECT workflow_id, tag_id, is_auto_detected FROM workflow_tags').all();
    const notesRaw = db.prepare('SELECT workflow_id, markdown, updated_at FROM workflow_notes').all();
    const layoutsRaw = db.prepare('SELECT layout_json FROM workflow_layouts').all();
    const versionsRaw = db
      .prepare(
        'SELECT id, workflow_id, label, source, node_count, link_count, raw_json, created_at FROM workflow_versions ORDER BY created_at DESC'
      )
      .all();
    const agentSessionsRaw = db
      .prepare('SELECT scope_key, messages_json, updated_at FROM agent_sessions')
      .all();

    return {
      version: 1,
      exportedAt: Date.now(),
      categories,
      tags,
      workflows,
      workflow_tags: wfTagsRaw.map(r => ({
        workflowId: String(r.workflow_id),
        tagId: String(r.tag_id),
        isAutoDetected: Boolean(r.is_auto_detected)
      })),
      assets,
      workflow_assets,
      workflow_notes: notesRaw.map(r => ({
        workflowId: String(r.workflow_id),
        markdown: String(r.markdown || ''),
        updatedAt: Number(r.updated_at || Date.now())
      })),
      workflow_layouts: layoutsRaw.map(r => JSON.parse(String(r.layout_json))),
      workflow_versions: versionsRaw.map(r => ({
        id: String(r.id),
        workflowId: String(r.workflow_id),
        label: String(r.label || '版本快照'),
        source: String(r.source || 'manual'),
        nodeCount: Number(r.node_count || 0),
        linkCount: Number(r.link_count || 0),
        rawJson: String(r.raw_json || '{}'),
        createdAt: Number(r.created_at || Date.now())
      })),
      agent_sessions: agentSessionsRaw.map(r => ({
        scopeKey: String(r.scope_key),
        messagesJson: String(r.messages_json || '[]'),
        updatedAt: Number(r.updated_at || Date.now())
      }))
    };
  }

  async importFullBackup(data: Record<string, unknown>): Promise<{ importedCount: number }> {
    const hasBackupContent = [
      'workflows',
      'categories',
      'tags',
      'assets',
      'workflow_assets',
      'workflow_notes',
      'workflow_layouts'
    ].some(key => Array.isArray(data[key]));
    if (!hasBackupContent) {
      throw new Error('备份文件格式无效：缺少 workflows / categories / tags / assets 等备份字段');
    }

    await this.initializeRepo();
    const db = await this.ensureDb();
    const categories = Array.isArray(data.categories) ? (data.categories as TagCategory[]) : [];
    const tags = Array.isArray(data.tags) ? (data.tags as Tag[]) : [];
    const workflows = Array.isArray(data.workflows) ? (data.workflows as WorkflowRecord[]) : [];
    const assets = Array.isArray(data.assets) ? (data.assets as AssetRecord[]) : [];
    const wfTags = Array.isArray(data.workflow_tags)
      ? (data.workflow_tags as { workflowId: string; tagId: string; isAutoDetected?: boolean }[])
      : [];
    const wfAssets = Array.isArray(data.workflow_assets)
      ? (data.workflow_assets as WorkflowAssetRecord[])
      : [];
    const notes = Array.isArray(data.workflow_notes)
      ? (data.workflow_notes as { workflowId: string; markdown: string }[])
      : [];
    const layouts = Array.isArray(data.workflow_layouts)
      ? (data.workflow_layouts as WorkflowLayoutRecord[])
      : [];
    const versions = Array.isArray(data.workflow_versions)
      ? (data.workflow_versions as WorkflowVersionRecord[])
      : [];
    const agentSessions = Array.isArray(data.agent_sessions)
      ? (data.agent_sessions as { scopeKey: string; messagesJson: string }[])
      : [];

    db.exec('BEGIN');
    try {
      for (const c of categories) await this.taxonomyStore.saveCategory(c);
      for (const t of tags) await this.taxonomyStore.saveTag(t);
      for (const a of assets) await this.assetStore.saveAsset(a);
      for (const w of workflows) await this.workflowStore.saveWorkflow(normalizeImportedWorkflow(w));

      const groupedTags = new Map<string, { tagId: string; isAutoDetected?: boolean }[]>();
      for (const wt of wfTags) {
        if (!groupedTags.has(wt.workflowId)) groupedTags.set(wt.workflowId, []);
        groupedTags.get(wt.workflowId)!.push({
          tagId: wt.tagId,
          isAutoDetected: wt.isAutoDetected
        });
      }
      for (const [wfId, list] of groupedTags.entries()) {
        await this.taxonomyStore.setWorkflowTags(wfId, list);
      }

      for (const wa of wfAssets) await this.assetStore.linkAssetToWorkflow(wa);
      for (const n of notes) await this.workflowStore.saveWorkflowNote(n.workflowId, n.markdown);
      for (const l of layouts) await this.workflowStore.saveWorkflowLayout(l);
      for (const v of versions) await this.workflowStore.saveWorkflowVersion(normalizeImportedVersion(v));
      for (const session of agentSessions) {
        if (!session || typeof session.scopeKey !== 'string') continue;
        try {
          const parsed = JSON.parse(session.messagesJson);
          if (Array.isArray(parsed)) {
            await this.saveAgentSession(session.scopeKey, parsed);
          }
        } catch {
          // Skip malformed session history rather than aborting the whole restore.
        }
      }

      db.exec('COMMIT');
      return { importedCount: workflows.length };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
