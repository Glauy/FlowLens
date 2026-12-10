/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  WorkflowRecord,
  AssetRecord,
  AssetSummaryRecord,
  WorkflowAssetRecord,
  AssetUsage
} from '../../../types/workflow';
import { WorkflowLinkedAsset } from '../types';
import { openDB, getStore, reqToPromise, txToPromise } from './idbCore';
import { getAllWorkflowsIdb } from './workflowIdbStore';

export async function getAllAssetsIdb(): Promise<AssetRecord[]> {
  const { store } = await getStore('assets', 'readonly');
  return reqToPromise(store.getAll());
}

export async function getAllAssetSummariesIdb(): Promise<AssetSummaryRecord[]> {
  const { store } = await getStore('assets', 'readonly');
  const summaries: AssetSummaryRecord[] = [];
  await new Promise<void>((resolve, reject) => {
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve();
        return;
      }
      const asset = cursor.value as AssetRecord;
      const { dataUrl, ...rest } = asset;
      const isLargeInline = dataUrl.startsWith('data:') && dataUrl.length > 512;
      summaries.push({
        ...rest,
        ...(isLargeInline ? {} : { dataUrl }),
        hasInlineData: dataUrl.startsWith('data:')
      });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
  return summaries.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getAssetByIdIdb(assetId: string): Promise<AssetRecord | null> {
  const { store } = await getStore('assets', 'readonly');
  const asset = await reqToPromise(store.get(assetId));
  return asset || null;
}

export async function saveAssetIdb(asset: AssetRecord): Promise<void> {
  const { store, tx } = await getStore('assets', 'readwrite');
  store.put(asset);
  await txToPromise(tx);
}

export async function updateAssetIdb(asset: AssetRecord): Promise<void> {
  const { store, tx } = await getStore('assets', 'readwrite');
  store.put(asset);
  await txToPromise(tx);
}

export async function deleteAssetIdb(assetId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['assets', 'workflow_assets', 'workflows'], 'readwrite');
  const assetStore = tx.objectStore('assets');
  const linkStore = tx.objectStore('workflow_assets');
  const wfStore = tx.objectStore('workflows');

  assetStore.delete(assetId);

  const idx = linkStore.index('assetId');
  const keysReq = idx.getAllKeys(assetId);
  keysReq.onsuccess = () => {
    keysReq.result.forEach(k => linkStore.delete(k));
  };

  const wfReq = wfStore.getAll();
  wfReq.onsuccess = () => {
    const allWfs = wfReq.result as WorkflowRecord[];
    allWfs.forEach(wf => {
      if (wf.coverAssetId === assetId) {
        delete wf.coverAssetId;
        wf.updatedAt = Date.now();
        wfStore.put(wf);
      }
    });
  };

  await txToPromise(tx);
}

export async function batchDeleteAssetsIdb(assetIds: string[]): Promise<void> {
  for (const id of assetIds) {
    await deleteAssetIdb(id);
  }
}

export async function getWorkflowAssetsIdb(workflowId: string): Promise<WorkflowLinkedAsset[]> {
  const { store: linkStore } = await getStore('workflow_assets', 'readonly');
  const idx = linkStore.index('workflowId');
  const links: WorkflowAssetRecord[] = await reqToPromise(idx.getAll(workflowId));

  if (links.length === 0) return [];

  const allAssets = await getAllAssetsIdb();
  const assetMap = new Map(allAssets.map(a => [a.id, a]));
  const results: WorkflowLinkedAsset[] = [];

  for (const link of links.sort((a, b) => a.order - b.order)) {
    const asset = assetMap.get(link.assetId);
    if (asset) {
      results.push({ link, asset });
    }
  }

  return results;
}

export async function linkAssetToWorkflowIdb(link: WorkflowAssetRecord): Promise<void> {
  const { store, tx } = await getStore('workflow_assets', 'readwrite');
  if (link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '') {
    const idx = store.index('workflowId');
    const req = idx.getAll(link.workflowId);
    req.onsuccess = () => {
      const existing: WorkflowAssetRecord[] = req.result || [];
      for (const item of existing) {
        if (item.assetId !== link.assetId && String(item.nodeId) === String(link.nodeId)) {
          item.nodeId = undefined;
          item.paramName = undefined;
          item.slotIndex = undefined;
          store.put(item);
        }
      }
      store.put(link);
    };
  } else {
    store.put(link);
  }
  await txToPromise(tx);
}

export async function bindAssetToNodeIdb(
  workflowId: string,
  assetId: string,
  nodeId?: number | string | null,
  paramName?: string,
  slotIndex?: number
): Promise<void> {
  const asset = await getAssetByIdIdb(assetId);
  const { store, tx } = await getStore('workflow_assets', 'readwrite');
  const idx = store.index('workflowId');
  const req = idx.getAll(workflowId);

  req.onsuccess = () => {
    const existing: WorkflowAssetRecord[] = req.result || [];
    let target = existing.find(l => l.assetId === assetId);

    if (nodeId !== undefined && nodeId !== null && String(nodeId).trim() !== '') {
      for (const item of existing) {
        if (item.assetId !== assetId && String(item.nodeId) === String(nodeId)) {
          item.nodeId = undefined;
          item.paramName = undefined;
          item.slotIndex = undefined;
          store.put(item);
        }
      }

      if (!target) {
        target = {
          workflowId,
          assetId,
          assetType: asset?.type || 'input',
          caption: asset?.name || '',
          order: existing.length + 1,
          nodeId,
          paramName,
          slotIndex
        };
      } else {
        target.nodeId = nodeId;
        target.paramName = paramName;
        target.slotIndex = slotIndex;
      }
    } else if (target) {
      target.nodeId = undefined;
      target.paramName = undefined;
      target.slotIndex = undefined;
    }

    if (target) {
      store.put(target);
    }
  };

  await txToPromise(tx);
}

export async function unbindNodeAssetIdb(workflowId: string, nodeId: number | string): Promise<void> {
  const { store, tx } = await getStore('workflow_assets', 'readwrite');
  const idx = store.index('workflowId');
  const req = idx.getAll(workflowId);

  req.onsuccess = () => {
    const existing: WorkflowAssetRecord[] = req.result || [];
    for (const item of existing) {
      if (String(item.nodeId) === String(nodeId)) {
        item.nodeId = undefined;
        item.paramName = undefined;
        item.slotIndex = undefined;
        store.put(item);
      }
    }
  };

  await txToPromise(tx);
}

export async function unlinkAssetFromWorkflowIdb(workflowId: string, assetId: string): Promise<void> {
  const { store, tx } = await getStore('workflow_assets', 'readwrite');
  store.delete([workflowId, assetId] as unknown as IDBValidKey);
  await txToPromise(tx);
}

export async function getAllWorkflowAssetLinksIdb(): Promise<WorkflowAssetRecord[]> {
  const { store } = await getStore('workflow_assets', 'readonly');
  return reqToPromise(store.getAll());
}

export async function getAssetUsagesMapIdb(): Promise<Map<string, AssetUsage[]>> {
  const [allWfs, allLinks] = await Promise.all([getAllWorkflowsIdb(), getAllWorkflowAssetLinksIdb()]);

  const wfMap = new Map(allWfs.map(w => [w.id, w]));
  const usagesMap = new Map<string, AssetUsage[]>();

  for (const link of allLinks) {
    const wf = wfMap.get(link.workflowId);
    if (!wf) continue;

    if (!usagesMap.has(link.assetId)) {
      usagesMap.set(link.assetId, []);
    }

    const list = usagesMap.get(link.assetId)!;
    const isCover = wf.coverAssetId === link.assetId;
    if (!list.some(u => u.workflowId === wf.id)) {
      list.push({
        workflowId: wf.id,
        workflowName: wf.name,
        modelInfo: wf.modelInfo,
        isCover,
        assetType: link.assetType,
        caption: link.caption
      });
    }
  }

  for (const wf of allWfs) {
    if (wf.coverAssetId) {
      if (!usagesMap.has(wf.coverAssetId)) {
        usagesMap.set(wf.coverAssetId, []);
      }
      const list = usagesMap.get(wf.coverAssetId)!;
      const existing = list.find(u => u.workflowId === wf.id);
      if (existing) {
        existing.isCover = true;
      } else {
        list.push({
          workflowId: wf.id,
          workflowName: wf.name,
          modelInfo: wf.modelInfo,
          isCover: true,
          assetType: 'cover'
        });
      }
    }
  }

  return usagesMap;
}
