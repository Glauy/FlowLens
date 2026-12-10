/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TagCategory, Tag, WorkflowTagRecord } from '../../../types/workflow';
import { WorkflowTagWithCategory } from '../types';
import { openDB, getStore, reqToPromise, txToPromise } from './idbCore';

export async function getAllCategoriesIdb(): Promise<TagCategory[]> {
  const { store } = await getStore('categories', 'readonly');
  const records = (await reqToPromise(store.getAll())) as TagCategory[];
  return records.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

export async function saveCategoryIdb(cat: TagCategory): Promise<void> {
  const { store, tx } = await getStore('categories', 'readwrite');
  store.put(cat);
  await txToPromise(tx);
}

export async function getAllTagsIdb(): Promise<Tag[]> {
  const { store } = await getStore('tags', 'readonly');
  const tags = (await reqToPromise(store.getAll())) as Tag[];
  const seen = new Set<string>();
  const uniqueTags: Tag[] = [];
  for (const t of tags) {
    const key = `${t.categoryId}::${t.name.trim().toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueTags.push(t);
    }
  }
  return uniqueTags;
}

export async function saveTagIdb(tag: Tag): Promise<void> {
  const { store, tx } = await getStore('tags', 'readwrite');
  store.put(tag);
  await txToPromise(tx);
}

export async function deleteTagIdb(tagId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['tags', 'workflow_tags'], 'readwrite');
  tx.objectStore('tags').delete(tagId);

  const wfTagStore = tx.objectStore('workflow_tags');
  const idx = wfTagStore.index('tagId');
  const req = idx.getAllKeys(tagId);
  req.onsuccess = () => {
    req.result.forEach(k => wfTagStore.delete(k));
  };
  await txToPromise(tx);
}

export async function getWorkflowTagsIdb(workflowId: string): Promise<WorkflowTagWithCategory[]> {
  const [allCats, allTags] = await Promise.all([getAllCategoriesIdb(), getAllTagsIdb()]);

  const catMap = new Map(allCats.map(c => [c.id, c]));
  const tagMap = new Map(allTags.map(t => [t.id, t]));

  const { store } = await getStore('workflow_tags', 'readonly');
  const idx = store.index('workflowId');
  const links: WorkflowTagRecord[] = await reqToPromise(idx.getAll(workflowId));

  const result: WorkflowTagWithCategory[] = [];
  links.forEach(l => {
    const tag = tagMap.get(l.tagId);
    if (tag) {
      const cat = catMap.get(tag.categoryId) || {
        id: tag.categoryId,
        key: 'custom',
        name: '其他',
        description: '',
        color: '#6b7280',
        isSystem: false
      };
      result.push({ tag, category: cat, isAutoDetected: l.isAutoDetected });
    }
  });

  return result;
}

export async function setWorkflowTagsIdb(
  workflowId: string,
  tags: { tagId: string; isAutoDetected?: boolean }[]
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction('workflow_tags', 'readwrite');
  const store = tx.objectStore('workflow_tags');
  const idx = store.index('workflowId');

  const req = idx.getAllKeys(workflowId);
  req.onsuccess = () => {
    const existingKeys = req.result || [];
    existingKeys.forEach(k => store.delete(k));

    tags.forEach(t => {
      store.put({
        workflowId,
        tagId: t.tagId,
        isAutoDetected: !!t.isAutoDetected
      });
    });
  };

  await txToPromise(tx);
}
