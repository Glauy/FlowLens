/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  WorkflowRecord,
  WorkflowSummaryRecord,
  ComfyWorkflowTopologyDigest,
  WorkflowNoteRecord,
  WorkflowLayoutRecord,
  WorkflowVersionRecord
} from '../../../types/workflow';
import { buildTopologyDigest } from '../../parser';
import { openDB, getStore, reqToPromise, txToPromise } from './idbCore';

export type SummaryDigestCache = Map<string, { updatedAt: number; digest?: ComfyWorkflowTopologyDigest }>;

export async function getAllWorkflowsIdb(): Promise<WorkflowRecord[]> {
  const { store } = await getStore('workflows', 'readonly');
  const records = await reqToPromise(store.getAll());
  return records.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getAllWorkflowSummariesIdb(
  cache: SummaryDigestCache
): Promise<WorkflowSummaryRecord[]> {
  const { store } = await getStore('workflows', 'readonly');
  const summaries: WorkflowSummaryRecord[] = [];
  await new Promise<void>((resolve, reject) => {
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve();
        return;
      }
      const wf = cursor.value as WorkflowRecord;
      const { rawJson, ...rest } = wf;
      const cached = cache.get(wf.id);
      let digest = cached && cached.updatedAt === wf.updatedAt ? cached.digest : undefined;
      if (!cached || cached.updatedAt !== wf.updatedAt) {
        digest = buildTopologyDigest(rawJson);
        if (cache.size > 1000) {
          cache.clear();
        }
        cache.set(wf.id, { updatedAt: wf.updatedAt, digest });
      }
      summaries.push({
        ...rest,
        ...(digest ? { topologyDigest: digest } : {})
      });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
  return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getWorkflowByIdIdb(id: string): Promise<WorkflowRecord | null> {
  const { store } = await getStore('workflows', 'readonly');
  const record = await reqToPromise(store.get(id));
  return record || null;
}

export async function saveWorkflowIdb(record: WorkflowRecord, cache: SummaryDigestCache): Promise<void> {
  cache.delete(record.id);
  const { store, tx } = await getStore('workflows', 'readwrite');
  store.put(record);
  await txToPromise(tx);
}

export async function deleteWorkflowIdb(id: string, cache: SummaryDigestCache): Promise<void> {
  cache.delete(id);
  const db = await openDB();
  const tx = db.transaction(
    ['workflows', 'workflow_tags', 'workflow_assets', 'workflow_notes', 'workflow_layouts'],
    'readwrite'
  );
  tx.objectStore('workflows').delete(id);
  tx.objectStore('workflow_notes').delete(id);
  tx.objectStore('workflow_layouts').delete(id);

  const tagStore = tx.objectStore('workflow_tags');
  const tagIdx = tagStore.index('workflowId');
  const tagReq = tagIdx.getAllKeys(id);
  tagReq.onsuccess = () => {
    tagReq.result.forEach(k => tagStore.delete(k));
  };

  const assetStore = tx.objectStore('workflow_assets');
  const assetIdx = assetStore.index('workflowId');
  const assetReq = assetIdx.getAllKeys(id);
  assetReq.onsuccess = () => {
    assetReq.result.forEach(k => assetStore.delete(k));
  };

  await txToPromise(tx);
}

export async function toggleFavoriteIdb(id: string, cache: SummaryDigestCache): Promise<boolean> {
  const wf = await getWorkflowByIdIdb(id);
  if (!wf) return false;
  wf.isFavorite = !wf.isFavorite;
  wf.updatedAt = Date.now();
  await saveWorkflowIdb(wf, cache);
  return wf.isFavorite;
}

export async function setWorkflowCoverIdb(
  workflowId: string,
  assetId: string | null,
  previewMode: WorkflowRecord['previewMode'] | undefined,
  cache: SummaryDigestCache
): Promise<void> {
  const wf = await getWorkflowByIdIdb(workflowId);
  if (!wf) return;
  if (assetId) {
    wf.coverAssetId = assetId;
  } else {
    delete wf.coverAssetId;
  }
  if (previewMode !== undefined) {
    if (previewMode === 'inherit') {
      delete wf.previewMode;
    } else {
      wf.previewMode = previewMode;
    }
  }
  wf.updatedAt = Date.now();
  await saveWorkflowIdb(wf, cache);
}

export async function setWorkflowPreviewModeIdb(
  workflowId: string,
  previewMode: NonNullable<WorkflowRecord['previewMode']>,
  cache: SummaryDigestCache
): Promise<void> {
  const wf = await getWorkflowByIdIdb(workflowId);
  if (!wf) return;
  if (previewMode === 'inherit') {
    delete wf.previewMode;
  } else {
    wf.previewMode = previewMode;
  }
  wf.updatedAt = Date.now();
  await saveWorkflowIdb(wf, cache);
}

export async function getWorkflowNoteIdb(workflowId: string): Promise<string> {
  const { store } = await getStore('workflow_notes', 'readonly');
  const record: WorkflowNoteRecord = await reqToPromise(store.get(workflowId));
  return record ? record.markdown : '';
}

export async function saveWorkflowNoteIdb(workflowId: string, markdown: string): Promise<void> {
  const { store, tx } = await getStore('workflow_notes', 'readwrite');
  store.put({
    workflowId,
    markdown,
    updatedAt: Date.now()
  });
  await txToPromise(tx);
}

export async function getWorkflowLayoutIdb(workflowId: string): Promise<WorkflowLayoutRecord | null> {
  const { store } = await getStore('workflow_layouts', 'readonly');
  const record = await reqToPromise(store.get(workflowId));
  return record || null;
}

export async function saveWorkflowLayoutIdb(layout: WorkflowLayoutRecord): Promise<void> {
  const { store, tx } = await getStore('workflow_layouts', 'readwrite');
  store.put(layout);
  await txToPromise(tx);
}

export async function getWorkflowVersionsIdb(workflowId: string): Promise<WorkflowVersionRecord[]> {
  const { store } = await getStore('workflow_versions', 'readonly');
  const idx = store.index('workflowId');
  const rows = (await reqToPromise(idx.getAll(workflowId))) as WorkflowVersionRecord[];
  return (rows || []).sort((a, b) => b.createdAt - a.createdAt).slice(0, 25);
}

export async function saveWorkflowVersionIdb(version: WorkflowVersionRecord): Promise<void> {
  const { store, tx } = await getStore('workflow_versions', 'readwrite');
  store.put({
    ...version,
    label: (version.label || '版本快照').slice(0, 120),
    createdAt: version.createdAt || Date.now()
  });
  const idx = store.index('workflowId');
  const existingReq = idx.getAll(version.workflowId);
  existingReq.onsuccess = () => {
    const all = ((existingReq.result || []) as WorkflowVersionRecord[]).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    for (const stale of all.slice(25)) {
      store.delete(stale.id);
    }
  };
  await txToPromise(tx);
}

export async function deleteWorkflowVersionIdb(versionId: string): Promise<void> {
  const { store, tx } = await getStore('workflow_versions', 'readwrite');
  store.delete(versionId);
  await txToPromise(tx);
}
