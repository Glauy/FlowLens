/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  WorkflowRecord,
  TagCategory,
  Tag,
  AssetRecord,
  WorkflowAssetRecord,
  ComfyWorkflowRaw
} from '../../../types/workflow';
import { DEFAULT_CATEGORIES, DEFAULT_TAGS } from '../../../data/defaultTaxonomy';
import { computeSmartLayout } from '../../layout';
import { extractMetadata } from '../../parser';
import { openDB, reqToPromise, txToPromise } from './idbCore';

const IDB_SAMPLE_SYNC_FLAG = 'flowlens_idb_sample_sync_v1';

async function loadSampleWorkflows() {
  const mod = await import('../../sampleData');
  return mod.SAMPLE_WORKFLOWS_DATA;
}

export function hasCompletedSampleSync(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(IDB_SAMPLE_SYNC_FLAG) === '1';
  } catch {
    return false;
  }
}

export function markCompletedSampleSync(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(IDB_SAMPLE_SYNC_FLAG, '1');
    }
  } catch {
    // Ignore storage quota / restricted context errors
  }
}

function inferSampleAssetMime(dataUrl: string): string {
  if (dataUrl.endsWith('.wav')) return 'audio/wav';
  if (dataUrl.endsWith('.mp3')) return 'audio/mpeg';
  if (dataUrl.endsWith('.mp4') || dataUrl.endsWith('.webm')) return 'video/mp4';
  if (dataUrl.endsWith('.txt')) return 'text/plain';
  if (dataUrl.endsWith('.json')) return 'application/json';
  if (dataUrl.endsWith('.png')) return 'image/png';
  if (dataUrl.startsWith('data:image/svg+xml')) return 'image/svg+xml';
  if (dataUrl.startsWith('data:audio/')) return 'audio/wav';
  return 'image/jpeg';
}

export async function syncWorkflowsModelInfo(): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(['workflows', 'workflow_tags', 'tags'], 'readwrite');
    const wfStore = tx.objectStore('workflows');
    const wfTagStore = tx.objectStore('workflow_tags');
    const tagStore = tx.objectStore('tags');

    const workflows = (await reqToPromise(wfStore.getAll())) as WorkflowRecord[];
    const allTags = (await reqToPromise(tagStore.getAll())) as Tag[];

    for (const wf of workflows) {
      if (!wf.rawJson) continue;
      try {
        const raw = JSON.parse(wf.rawJson) as ComfyWorkflowRaw;
        const { modelInfo: detectedModel, meta: detectedMeta } = extractMetadata(raw);

        if (
          detectedModel !== 'Universal' &&
          (wf.modelInfo === 'Universal' || !wf.modelInfo || detectedModel !== wf.modelInfo)
        ) {
          wf.modelInfo = detectedModel;
          wf.extractedMeta = detectedMeta;
          wfStore.put(wf);

          const targetTag =
            allTags.find(
              t => t.categoryId === 'cat_model' && t.name.toLowerCase() === detectedModel.toLowerCase()
            ) ||
            allTags.find(
              t => t.categoryId === 'cat_model' && detectedModel.toLowerCase().includes(t.name.toLowerCase())
            );
          if (targetTag) {
            wfTagStore.put({ workflowId: wf.id, tagId: targetTag.id });
          }
        }
        if (wf.id === 'wf_index_tts_clone' && wf.coverAssetId === 'asset_wf_index_tts_clone_0') {
          delete wf.coverAssetId;
          wfStore.put(wf);
        }
      } catch {
        // Skip invalid JSON
      }
    }
  } catch (err) {
    console.warn('syncWorkflowsModelInfo failed', err);
  }
}

export async function syncMissingSampleWorkflows(): Promise<void> {
  try {
    const sampleWorkflows = await loadSampleWorkflows();
    const db = await openDB();
    const tx = db.transaction(
      ['workflows', 'workflow_tags', 'tags', 'assets', 'workflow_assets', 'workflow_notes', 'workflow_layouts'],
      'readwrite'
    );
    const wfStore = tx.objectStore('workflows');
    const wfTagStore = tx.objectStore('workflow_tags');
    const tagStore = tx.objectStore('tags');
    const assetStore = tx.objectStore('assets');
    const wfAssetStore = tx.objectStore('workflow_assets');
    const noteStore = tx.objectStore('workflow_notes');
    const layoutStore = tx.objectStore('workflow_layouts');

    const allWfs = (await reqToPromise(wfStore.getAll())) as WorkflowRecord[];
    const existingIds = new Set(allWfs.map(w => w.id));

    for (const sample of sampleWorkflows) {
      if (existingIds.has(sample.id)) continue;

      const coverIdx = sample.assets?.findIndex(a => a.type === 'cover') ?? -1;
      if (coverIdx !== -1) {
        sample.record.coverAssetId = `asset_${sample.id}_${coverIdx}`;
      } else {
        delete sample.record.coverAssetId;
      }
      wfStore.put(sample.record);
      noteStore.put({
        workflowId: sample.id,
        markdown: sample.note,
        updatedAt: sample.record.updatedAt
      });
      const smart = computeSmartLayout(sample.raw, 'LR');
      layoutStore.put({
        workflowId: sample.id,
        layoutType: 'smart',
        direction: 'LR',
        nodePositions: smart.nodePositions,
        groupPositions: smart.groupPositions,
        organizedGroups: smart.organizedGroups,
        viewport: { x: 40, y: 40, zoom: 0.8 },
        updatedAt: sample.record.updatedAt
      });
      for (const tInfo of sample.tags) {
        const cat = DEFAULT_CATEGORIES.find(c => c.key === tInfo.categoryKey);
        if (cat) {
          let foundTag = DEFAULT_TAGS.find(t => t.name === tInfo.tagName && t.categoryId === cat.id);
          if (!foundTag) {
            const newTagId = 'tag_' + Math.random().toString(36).substring(2, 8);
            foundTag = { id: newTagId, categoryId: cat.id, name: tInfo.tagName };
            tagStore.put(foundTag);
          }
          wfTagStore.put({
            workflowId: sample.id,
            tagId: foundTag.id,
            isAutoDetected: false
          });
        }
      }
      let assetIdx = 0;
      for (const assetInfo of sample.assets) {
        const assetId = `asset_${sample.id}_${assetIdx++}`;
        const assetRecord: AssetRecord = {
          id: assetId,
          name: assetInfo.name,
          type: assetInfo.type,
          mimeType: inferSampleAssetMime(assetInfo.dataUrl),
          dataUrl: assetInfo.dataUrl,
          size: assetInfo.dataUrl.length,
          createdAt: Date.now()
        };
        assetStore.put(assetRecord);

        if (assetInfo.type !== 'cover') {
          wfAssetStore.put({
            workflowId: sample.id,
            assetId,
            assetType: assetInfo.type,
            caption: assetInfo.caption,
            order: assetIdx
          });
        }
      }
    }
    await txToPromise(tx);
  } catch (err) {
    console.warn('syncMissingSampleWorkflows failed', err);
  }
}

export async function syncDefaultTaxonomy(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['categories', 'tags'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const tagStore = tx.objectStore('tags');

  const existingCats = (await reqToPromise(catStore.getAll())) as TagCategory[];
  const existingCatMap = new Map<string, TagCategory>(existingCats.map(c => [c.id, c]));

  for (const defCat of DEFAULT_CATEGORIES) {
    const existing = existingCatMap.get(defCat.id);
    if (existing) {
      catStore.put({
        ...existing,
        order: defCat.order,
        name: defCat.name,
        color: defCat.color,
        description: defCat.description,
        icon: defCat.icon,
        isSystem: true
      });
    } else {
      catStore.put(defCat);
    }
  }

  const existingTags = (await reqToPromise(tagStore.getAll())) as Tag[];
  const existingTagMap = new Map<string, Tag>(existingTags.map(t => [t.id, t]));
  const existingTagNameCatSet = new Set(existingTags.map(t => `${t.categoryId}::${t.name.toLowerCase()}`));

  for (const defTag of DEFAULT_TAGS) {
    const existing = existingTagMap.get(defTag.id);
    const nameKey = `${defTag.categoryId}::${defTag.name.toLowerCase()}`;
    if (!existing && !existingTagNameCatSet.has(nameKey)) {
      tagStore.put(defTag);
    } else if (existing) {
      if (existing.isFeatured !== defTag.isFeatured || existing.description !== defTag.description) {
        tagStore.put({
          ...existing,
          isFeatured: defTag.isFeatured,
          description: defTag.description
        });
      }
    }
  }

  await txToPromise(tx);
}

export async function seedInitialData(): Promise<void> {
  const sampleWorkflows = await loadSampleWorkflows();
  const db = await openDB();
  const tx = db.transaction(
    [
      'categories',
      'tags',
      'workflows',
      'workflow_tags',
      'assets',
      'workflow_assets',
      'workflow_notes',
      'workflow_layouts'
    ],
    'readwrite'
  );

  const catStore = tx.objectStore('categories');
  DEFAULT_CATEGORIES.forEach(c => catStore.put(c));

  const tagStore = tx.objectStore('tags');
  DEFAULT_TAGS.forEach(t => tagStore.put(t));

  const wfStore = tx.objectStore('workflows');
  const wfTagStore = tx.objectStore('workflow_tags');
  const assetStore = tx.objectStore('assets');
  const wfAssetStore = tx.objectStore('workflow_assets');
  const noteStore = tx.objectStore('workflow_notes');
  const layoutStore = tx.objectStore('workflow_layouts');

  for (const sample of sampleWorkflows) {
    const coverIdx = sample.assets?.findIndex(a => a.type === 'cover') ?? -1;
    if (coverIdx !== -1) {
      sample.record.coverAssetId = `asset_${sample.id}_${coverIdx}`;
    } else {
      delete sample.record.coverAssetId;
    }

    wfStore.put(sample.record);
    noteStore.put({
      workflowId: sample.id,
      markdown: sample.note,
      updatedAt: sample.record.updatedAt
    });

    const smart = computeSmartLayout(sample.raw, 'LR');
    layoutStore.put({
      workflowId: sample.id,
      layoutType: 'smart',
      direction: 'LR',
      nodePositions: smart.nodePositions,
      groupPositions: smart.groupPositions,
      organizedGroups: smart.organizedGroups,
      viewport: { x: 40, y: 40, zoom: 0.8 },
      updatedAt: sample.record.updatedAt
    });

    for (const tInfo of sample.tags) {
      const cat = DEFAULT_CATEGORIES.find(c => c.key === tInfo.categoryKey);
      if (cat) {
        let foundTag = DEFAULT_TAGS.find(t => t.name === tInfo.tagName && t.categoryId === cat.id);
        if (!foundTag) {
          const newTagId = 'tag_' + Math.random().toString(36).substring(2, 8);
          foundTag = { id: newTagId, categoryId: cat.id, name: tInfo.tagName };
          tagStore.put(foundTag);
        }
        wfTagStore.put({
          workflowId: sample.id,
          tagId: foundTag.id,
          isAutoDetected: false
        });
      }
    }

    let assetIdx = 0;
    for (const assetInfo of sample.assets) {
      const assetId = `asset_${sample.id}_${assetIdx++}`;
      const assetRecord: AssetRecord = {
        id: assetId,
        name: assetInfo.name,
        type: assetInfo.type,
        mimeType: inferSampleAssetMime(assetInfo.dataUrl),
        dataUrl: assetInfo.dataUrl,
        size: assetInfo.dataUrl.length,
        createdAt: Date.now()
      };
      assetStore.put(assetRecord);

      if (assetInfo.type !== 'cover') {
        wfAssetStore.put({
          workflowId: sample.id,
          assetId,
          assetType: assetInfo.type,
          caption: assetInfo.caption,
          order: assetIdx
        });
      }
    }
  }

  const globalPoseAssets: AssetRecord[] = [
    {
      id: 'asset_pose_model',
      name: '真人参考图 (Lookbook Photo)',
      type: 'reference',
      mimeType: 'image/jpeg',
      dataUrl: '/sample-assets/pose_model_photo.jpg',
      size: 142000,
      createdAt: Date.now()
    },
    {
      id: 'asset_pose_sketch',
      name: '姿势线稿图 (Pose Lineart Sketch)',
      type: 'input',
      mimeType: 'image/jpeg',
      dataUrl: '/sample-assets/pose_sketch_lineart.jpg',
      size: 98000,
      createdAt: Date.now()
    }
  ];
  globalPoseAssets.forEach(pa => assetStore.put(pa));

  await txToPromise(tx);
}

export async function cleanupLegacyCoverWorkflowAssets(): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(['workflow_assets'], 'readwrite');
    const store = tx.objectStore('workflow_assets');
    const allLinks = (await reqToPromise(store.getAll())) as WorkflowAssetRecord[];

    for (const link of allLinks) {
      if (link.assetType === 'cover') {
        store.delete([link.workflowId, link.assetId] as unknown as IDBValidKey);
      }
    }
    await txToPromise(tx);
  } catch (err) {
    console.warn('cleanupLegacyCoverWorkflowAssets failed', err);
  }
}

export async function ensureSampleAssets(): Promise<void> {
  try {
    const sampleWorkflows = await loadSampleWorkflows();
    const db = await openDB();
    const tx = db.transaction(['assets'], 'readwrite');
    const assetStore = tx.objectStore('assets');

    for (const sample of sampleWorkflows) {
      let assetIdx = 0;
      for (const assetInfo of sample.assets) {
        const assetId = `asset_${sample.id}_${assetIdx++}`;
        const existing = await reqToPromise(assetStore.get(assetId));
        if (!existing) {
          const assetRecord: AssetRecord = {
            id: assetId,
            name: assetInfo.name,
            type: assetInfo.type,
            mimeType: inferSampleAssetMime(assetInfo.dataUrl),
            dataUrl: assetInfo.dataUrl,
            size: assetInfo.dataUrl.length,
            createdAt: Date.now()
          };
          assetStore.put(assetRecord);
        }
      }
    }

    const globalSampleAssets: AssetRecord[] = [
      {
        id: 'asset_pose_model',
        name: '真人参考图 (Lookbook Photo)',
        type: 'reference',
        mimeType: 'image/jpeg',
        dataUrl: '/sample-assets/pose_model_photo.jpg',
        size: 142000,
        createdAt: Date.now()
      },
      {
        id: 'asset_pose_sketch',
        name: '姿势线稿图 (Pose Lineart Sketch)',
        type: 'input',
        mimeType: 'image/jpeg',
        dataUrl: '/sample-assets/pose_sketch_lineart.jpg',
        size: 98000,
        createdAt: Date.now()
      },
      {
        id: 'asset_wan21_demo_video',
        name: 'Wan 2.1 赛博雨夜飞艇运镜 (Demo Video)',
        type: 'video',
        mimeType: 'video/mp4',
        dataUrl: '/sample-assets/wan2_cinematic_hovercraft.mp4',
        size: 826000,
        createdAt: Date.now() - 1000 * 60 * 60 * 8
      },
      {
        id: 'asset_hunyuan_demo_video',
        name: 'HunyuanVideo 冰岛海岸航拍 (Demo Video)',
        type: 'video',
        mimeType: 'video/mp4',
        dataUrl: '/sample-assets/hunyuan_ocean_waves.mp4',
        size: 596000,
        createdAt: Date.now() - 1000 * 60 * 60 * 16
      }
    ];

    for (const pa of globalSampleAssets) {
      const existing = await reqToPromise(assetStore.get(pa.id));
      if (!existing) {
        assetStore.put(pa);
      }
    }

    await txToPromise(tx);
  } catch (err) {
    console.warn('ensureSampleAssets failed', err);
  }
}
