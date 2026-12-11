/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Tag, TagCategory } from '../../../src/types/workflow.ts';
import type { ServerWorkflowTagRow } from '../types.ts';
import type { SqliteDatabaseLike } from './schema.ts';

export class SqliteTaxonomyStore {
  private readonly ensureDb: () => Promise<SqliteDatabaseLike>;

  constructor(ensureDb: () => Promise<SqliteDatabaseLike>) {
    this.ensureDb = ensureDb;
  }

  async getAllCategories(): Promise<TagCategory[]> {
    const db = await this.ensureDb();
    const rows = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
    return rows.map(r => ({
      id: String(r.id),
      key: String(r.key) as TagCategory['key'],
      name: String(r.name),
      description: String(r.description || ''),
      color: String(r.color || '#6b7280'),
      icon: r.icon ? String(r.icon) : undefined,
      isSystem: Boolean(r.is_system),
      order: Number(r.sort_order ?? 99)
    }));
  }

  async saveCategory(cat: TagCategory): Promise<void> {
    const db = await this.ensureDb();
    // `categories.key` is UNIQUE for stable taxonomy lookups, while older IDB data
    // may contain multiple custom dimensions all keyed "custom". Resolve collisions
    // deterministically instead of aborting a whole backup restore.
    let resolvedKey = String(cat.key);
    let suffix = 0;
    while (
      db
        .prepare('SELECT id FROM categories WHERE key = ? AND id != ?')
        .get(resolvedKey, cat.id)
    ) {
      suffix += 1;
      resolvedKey = `${cat.key}_${cat.id}${suffix > 1 ? `_${suffix}` : ''}`;
    }
    db.prepare(
      `INSERT INTO categories (id, key, name, description, color, icon, is_system, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         key = excluded.key,
         name = excluded.name,
         description = excluded.description,
         color = excluded.color,
         icon = excluded.icon,
         is_system = excluded.is_system,
         sort_order = excluded.sort_order`
    ).run(
      cat.id,
      resolvedKey,
      cat.name,
      cat.description || '',
      cat.color || '#6b7280',
      cat.icon || null,
      cat.isSystem ? 1 : 0,
      cat.order ?? 99
    );
  }

  async getAllTags(): Promise<Tag[]> {
    const db = await this.ensureDb();
    const rows = db.prepare('SELECT * FROM tags').all();
    return rows.map(r => ({
      id: String(r.id),
      categoryId: String(r.category_id),
      name: String(r.name),
      description: r.description ? String(r.description) : undefined,
      isAutoDetected: Boolean(r.is_auto_detected),
      isFeatured: Boolean(r.is_featured)
    }));
  }

  async saveTag(tag: Tag): Promise<void> {
    const db = await this.ensureDb();
    db.prepare(
      `INSERT INTO tags (id, category_id, name, description, is_auto_detected, is_featured)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         category_id = excluded.category_id,
         name = excluded.name,
         description = excluded.description,
         is_auto_detected = excluded.is_auto_detected,
         is_featured = excluded.is_featured`
    ).run(
      tag.id,
      tag.categoryId,
      tag.name,
      tag.description || null,
      tag.isAutoDetected ? 1 : 0,
      tag.isFeatured ? 1 : 0
    );
  }

  async deleteTag(tagId: string): Promise<void> {
    const db = await this.ensureDb();
    db.prepare('DELETE FROM tags WHERE id = ?').run(tagId);
  }

  async getWorkflowTags(workflowId: string): Promise<ServerWorkflowTagRow[]> {
    const [cats, tags] = await Promise.all([this.getAllCategories(), this.getAllTags()]);
    const catMap = new Map(cats.map(c => [c.id, c]));
    const tagMap = new Map(tags.map(t => [t.id, t]));

    const db = await this.ensureDb();
    const links = db
      .prepare('SELECT tag_id, is_auto_detected FROM workflow_tags WHERE workflow_id = ?')
      .all(workflowId);

    const out: ServerWorkflowTagRow[] = [];
    for (const l of links) {
      const tag = tagMap.get(String(l.tag_id));
      if (!tag) continue;
      const category = catMap.get(tag.categoryId) || {
        id: tag.categoryId,
        key: 'custom',
        name: '其他',
        description: '',
        color: '#6b7280',
        isSystem: false
      };
      out.push({ tag, category, isAutoDetected: Boolean(l.is_auto_detected) });
    }
    return out;
  }

  async setWorkflowTags(
    workflowId: string,
    tags: { tagId: string; isAutoDetected?: boolean }[]
  ): Promise<void> {
    const db = await this.ensureDb();
    db.exec('SAVEPOINT sp_set_wf_tags');
    try {
      db.prepare('DELETE FROM workflow_tags WHERE workflow_id = ?').run(workflowId);
      const insertStmt = db.prepare(
        'INSERT OR IGNORE INTO workflow_tags (workflow_id, tag_id, is_auto_detected) VALUES (?, ?, ?)'
      );
      for (const t of tags) {
        insertStmt.run(workflowId, t.tagId, t.isAutoDetected ? 1 : 0);
      }
      db.exec('RELEASE SAVEPOINT sp_set_wf_tags');
    } catch (err) {
      db.exec('ROLLBACK TO SAVEPOINT sp_set_wf_tags');
      db.exec('RELEASE SAVEPOINT sp_set_wf_tags');
      throw err;
    }
  }
}
