/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CATEGORIES, DEFAULT_TAGS } from '../../../src/data/defaultTaxonomy.ts';

export interface SqliteStatementLike {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

export interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close?: () => void;
}

export const SQLITE_SCHEMA_DDL = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  fingerprint TEXT NOT NULL DEFAULT '',
  model_info TEXT NOT NULL DEFAULT 'Universal',
  node_count INTEGER NOT NULL DEFAULT 0,
  link_count INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  cover_asset_id TEXT,
  preview_mode TEXT,
  source TEXT,
  raw_json_path TEXT,
  raw_json TEXT NOT NULL,
  extracted_meta_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#6b7280',
  icon TEXT,
  is_system INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 99
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_auto_detected INTEGER NOT NULL DEFAULT 0,
  is_featured INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tags_category ON tags(category_id);

CREATE TABLE IF NOT EXISTS workflow_tags (
  workflow_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  is_auto_detected INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workflow_id, tag_id),
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT,
  data_url TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_assets (
  workflow_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  caption TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  node_id TEXT,
  param_name TEXT,
  slot_index INTEGER,
  PRIMARY KEY (workflow_id, asset_id),
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wf_assets_asset ON workflow_assets(asset_id);

CREATE TABLE IF NOT EXISTS workflow_notes (
  workflow_id TEXT PRIMARY KEY,
  markdown_path TEXT,
  markdown TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workflow_layouts (
  workflow_id TEXT PRIMARY KEY,
  layout_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS agent_sessions (
  scope_key TEXT PRIMARY KEY,
  messages_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_versions (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  label TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  node_count INTEGER NOT NULL DEFAULT 0,
  link_count INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wf_versions_wf ON workflow_versions(workflow_id, created_at DESC);
`;

export async function openWorkspaceSqliteDb(
  workspaceDir: string,
  sqlitePath: string
): Promise<SqliteDatabaseLike> {
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(path.join(workspaceDir, 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(workspaceDir, 'notes'), { recursive: true });
  fs.mkdirSync(path.join(workspaceDir, 'assets'), { recursive: true });

  const sqliteMod = (await import('node:sqlite' as string)) as {
    DatabaseSync: new (filePath: string) => SqliteDatabaseLike;
  };
  const db = new sqliteMod.DatabaseSync(sqlitePath);
  db.exec(SQLITE_SCHEMA_DDL);
  return db;
}

export function seedDefaultTaxonomyIfEmpty(db: SqliteDatabaseLike): void {
  const catCount = Number(
    (db.prepare('SELECT COUNT(*) as cnt FROM categories').get() as { cnt?: number } | undefined)?.cnt || 0
  );
  if (catCount !== 0) return;

  const insertCat = db.prepare(
    'INSERT OR IGNORE INTO categories (id, key, name, description, color, icon, is_system, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const c of DEFAULT_CATEGORIES) {
    insertCat.run(
      c.id,
      c.key,
      c.name,
      c.description || '',
      c.color || '#6b7280',
      c.icon || null,
      c.isSystem ? 1 : 0,
      c.order ?? 99
    );
  }

  const insertTag = db.prepare(
    'INSERT OR IGNORE INTO tags (id, category_id, name, description, is_auto_detected, is_featured) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const t of DEFAULT_TAGS) {
    insertTag.run(
      t.id,
      t.categoryId,
      t.name,
      t.description || null,
      t.isAutoDetected ? 1 : 0,
      t.isFeatured ? 1 : 0
    );
  }
}
