/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AssetRecord,
  AssetType,
  WorkflowPreviewMode,
  WorkflowRecord,
  WorkflowVersionSource
} from '../types/workflow';
import { normalizeComfyWorkflowRawJson, parseComfyUIWorkflow } from './parser';
import { StorageService } from './storage';

export const FLOWLENS_BUNDLE_FORMAT = 'flowlens-workflow-bundle' as const;
export const FLOWLENS_BUNDLE_VERSION = 1 as const;
export const FLOWLENS_BATCH_BUNDLE_FORMAT = 'flowlens-workflow-batch' as const;
export const FLOWLENS_BATCH_BUNDLE_VERSION = 1 as const;
export const MAX_BATCH_BUNDLE_WORKFLOWS = 50;
export const MAX_BUNDLE_ASSETS = 24;
export const MAX_BUNDLE_VERSIONS = 12;
export const MAX_BUNDLE_ASSET_DATA_CHARS = 16 * 1024 * 1024; // ~12MB binary encoded as base64

export interface PortableBundleAsset {
  originalId: string;
  name: string;
  type: AssetType;
  mimeType: string;
  dataUrl: string;
  size?: number;
  width?: number;
  height?: number;
}

export interface PortableBundleWorkflowAsset {
  originalAssetId: string;
  assetType: AssetType;
  caption?: string;
  order?: number;
  nodeId?: string;
}

export interface PortableBundleVersion {
  label: string;
  source: WorkflowVersionSource;
  rawJson: string;
  nodeCount: number;
  linkCount: number;
  createdAt: number;
}

export interface FlowLensPortableBundle {
  format: typeof FLOWLENS_BUNDLE_FORMAT;
  bundleVersion: typeof FLOWLENS_BUNDLE_VERSION;
  exportedAt: number;
  workflow: {
    name: string;
    description: string;
    source: string;
    modelInfo: string;
    previewMode?: WorkflowPreviewMode;
    rawJson: string;
    coverOriginalAssetId?: string;
  };
  noteMarkdown: string;
  tags: Array<{
    categoryKey: string;
    name: string;
    isAutoDetected?: boolean;
  }>;
  assets: PortableBundleAsset[];
  workflowAssets: PortableBundleWorkflowAsset[];
  versions: PortableBundleVersion[];
}

export interface FlowLensBatchBundle {
  format: typeof FLOWLENS_BATCH_BUNDLE_FORMAT;
  batchVersion: typeof FLOWLENS_BATCH_BUNDLE_VERSION;
  exportedAt: number;
  bundles: FlowLensPortableBundle[];
}

const ALLOWED_DATA_URL_PREFIXES = [
  'data:image/png',
  'data:image/jpeg',
  'data:image/jpg',
  'data:image/webp',
  'data:image/gif',
  'data:image/avif',
  'data:audio/',
  'data:video/',
  'data:text/plain',
  'data:application/json',
  'data:application/octet-stream'
];

function isSafeBundledAssetUrl(url: string): boolean {
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_BUNDLE_ASSET_DATA_CHARS) {
    return false;
  }
  const lower = url.trim().toLowerCase();
  if (lower.startsWith('data:')) {
    return ALLOWED_DATA_URL_PREFIXES.some(prefix => lower.startsWith(prefix));
  }
  // Allow only clean relative static asset paths (no traversal, no external/script schemes)
  if (url.startsWith('/assets/') && !url.includes('..') && !url.includes('\\')) {
    return true;
  }
  return false;
}

export function isFlowLensPortableBundle(data: unknown): boolean {
  return Boolean(
    data &&
      typeof data === 'object' &&
      (data as Record<string, unknown>).format === FLOWLENS_BUNDLE_FORMAT
  );
}

export function isFlowLensBatchBundle(data: unknown): boolean {
  return Boolean(
    data &&
      typeof data === 'object' &&
      (data as Record<string, unknown>).format === FLOWLENS_BATCH_BUNDLE_FORMAT
  );
}

/**
 * Builds the multi-workflow archive used by the library's batch export.
 * Each entry is a complete portable bundle so notes, tags, assets and version
 * snapshots round-trip exactly like a single-workflow `.flowlens.json` file.
 */
export function buildFlowLensBatchBundle(bundles: FlowLensPortableBundle[]): FlowLensBatchBundle {
  return {
    format: FLOWLENS_BATCH_BUNDLE_FORMAT,
    batchVersion: FLOWLENS_BATCH_BUNDLE_VERSION,
    exportedAt: Date.now(),
    bundles
  };
}

export function validateFlowLensBatchBundle(
  data: unknown
): { valid: true; bundle: FlowLensBatchBundle } | { valid: false; error: string } {
  if (!isFlowLensBatchBundle(data)) {
    return { valid: false, error: '不是有效的 FlowLens 批量归档包。' };
  }
  const obj = data as Record<string, unknown>;
  if (obj.batchVersion !== FLOWLENS_BATCH_BUNDLE_VERSION) {
    return {
      valid: false,
      error: `不支持的批量归档版本 (${String(obj.batchVersion)})，请升级应用后重试。`
    };
  }
  if (!Array.isArray(obj.bundles) || obj.bundles.length === 0) {
    return { valid: false, error: '批量归档包中没有可恢复的工作流。' };
  }
  if (obj.bundles.length > MAX_BATCH_BUNDLE_WORKFLOWS) {
    return {
      valid: false,
      error: `批量归档包含 ${obj.bundles.length} 个工作流，超出上限 (${MAX_BATCH_BUNDLE_WORKFLOWS})。`
    };
  }
  const bundles: FlowLensPortableBundle[] = [];
  for (let i = 0; i < obj.bundles.length; i++) {
    const result = validatePortableBundle(obj.bundles[i]);
    if (!result.valid) {
      return { valid: false, error: `第 ${i + 1} 个工作流归档无效：${result.error}` };
    }
    bundles.push(result.bundle);
  }
  return {
    valid: true,
    bundle: {
      format: FLOWLENS_BATCH_BUNDLE_FORMAT,
      batchVersion: FLOWLENS_BATCH_BUNDLE_VERSION,
      exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
      bundles
    }
  };
}

export function validatePortableBundle(
  data: unknown
): { valid: true; bundle: FlowLensPortableBundle } | { valid: false; error: string } {
  if (!data || typeof data !== 'object') {
    return { valid: false, error: '归档文件格式无效，缺少根对象。' };
  }
  const obj = data as Record<string, unknown>;
  if (obj.format !== FLOWLENS_BUNDLE_FORMAT) {
    return { valid: false, error: '不是有效的 FlowLens 工作流归档包（.flowlens.json）。' };
  }
  if (obj.bundleVersion !== FLOWLENS_BUNDLE_VERSION) {
    return {
      valid: false,
      error: `不支持的归档包版本 (${String(obj.bundleVersion)})，请升级应用后重试。`
    };
  }

  const wf = obj.workflow as Record<string, unknown> | undefined;
  if (!wf || typeof wf !== 'object') {
    return { valid: false, error: '归档包缺少工作流主体数据。' };
  }
  if (typeof wf.name !== 'string' || !wf.name.trim() || wf.name.length > 200) {
    return { valid: false, error: '归档包中的工作流名称缺失或过长。' };
  }
  if (typeof wf.rawJson !== 'string' || !wf.rawJson.trim()) {
    return { valid: false, error: '归档包缺少工作流 JSON 定义。' };
  }
  try {
    parseComfyUIWorkflow(wf.rawJson, wf.name);
  } catch {
    return { valid: false, error: '归档包内的 ComfyUI 工作流 JSON 无法解析。' };
  }

  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  if (rawAssets.length > MAX_BUNDLE_ASSETS) {
    return {
      valid: false,
      error: `归档包包含 ${rawAssets.length} 个素材，超出单包上限 (${MAX_BUNDLE_ASSETS})。`
    };
  }
  for (let i = 0; i < rawAssets.length; i++) {
    const item = rawAssets[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `归档包第 ${i + 1} 个素材记录格式损坏。` };
    }
    if (typeof item.originalId !== 'string' || typeof item.name !== 'string') {
      return { valid: false, error: `归档包第 ${i + 1} 个素材缺少标识或文件名。` };
    }
    if (!isSafeBundledAssetUrl(String(item.dataUrl || ''))) {
      return {
        valid: false,
        error: `素材「${item.name}」的内容地址不受支持或超出体积限制，已拒绝导入。`
      };
    }
  }

  const rawVersions = Array.isArray(obj.versions) ? obj.versions : [];
  if (rawVersions.length > MAX_BUNDLE_VERSIONS) {
    return {
      valid: false,
      error: `归档包包含过多历史快照（上限 ${MAX_BUNDLE_VERSIONS} 份）。`
    };
  }
  for (const ver of rawVersions) {
    const v = ver as Record<string, unknown>;
    if (!v || typeof v.rawJson !== 'string') {
      return { valid: false, error: '归档包中的历史快照数据不完整。' };
    }
    try {
      JSON.parse(v.rawJson);
    } catch {
      return { valid: false, error: '归档包中的历史快照 JSON 损坏。' };
    }
  }

  return {
    valid: true,
    bundle: {
      format: FLOWLENS_BUNDLE_FORMAT,
      bundleVersion: FLOWLENS_BUNDLE_VERSION,
      exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
      workflow: {
        name: wf.name.trim(),
        description: typeof wf.description === 'string' ? wf.description : '',
        source: typeof wf.source === 'string' ? wf.source : '归档导入',
        modelInfo: typeof wf.modelInfo === 'string' ? wf.modelInfo : 'Universal',
        previewMode:
          wf.previewMode === 'cover' || wf.previewMode === 'topology' || wf.previewMode === 'inherit'
            ? wf.previewMode
            : undefined,
        rawJson: wf.rawJson,
        coverOriginalAssetId:
          typeof wf.coverOriginalAssetId === 'string' ? wf.coverOriginalAssetId : undefined
      },
      noteMarkdown: typeof obj.noteMarkdown === 'string' ? obj.noteMarkdown : '',
      tags: Array.isArray(obj.tags)
        ? (obj.tags as Array<Record<string, unknown>>)
            .filter(t => t && typeof t.categoryKey === 'string' && typeof t.name === 'string')
            .map(t => ({
              categoryKey: String(t.categoryKey),
              name: String(t.name).slice(0, 80),
              isAutoDetected: Boolean(t.isAutoDetected)
            }))
        : [],
      assets: rawAssets as PortableBundleAsset[],
      workflowAssets: Array.isArray(obj.workflowAssets)
        ? (obj.workflowAssets as PortableBundleWorkflowAsset[])
        : [],
      versions: rawVersions as PortableBundleVersion[]
    }
  };
}

async function resolveAssetToInlineDataUrl(asset: AssetRecord): Promise<string> {
  if (asset.dataUrl.startsWith('data:')) {
    return asset.dataUrl;
  }
  // Convert local SQLite storage URL or relative asset URL to base64 data URL for offline portability
  if (asset.dataUrl.startsWith('/api/v1/storage/assets/') || asset.dataUrl.startsWith('/assets/')) {
    try {
      const resp = await fetch(asset.dataUrl);
      if (!resp.ok) return asset.dataUrl;
      const blob = await resp.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || asset.dataUrl));
        reader.onerror = () => reject(new Error('读取素材二进制失败'));
        reader.readAsDataURL(blob);
      });
    } catch {
      return asset.dataUrl;
    }
  }
  return asset.dataUrl;
}

export async function exportWorkflowPortableBundle(workflowId: string): Promise<{
  filename: string;
  jsonText: string;
  assetCount: number;
  versionCount: number;
}> {
  const workflow = await StorageService.getWorkflowById(workflowId);
  if (!workflow) {
    throw new Error('找不到要打包的工作流');
  }

  const [noteMarkdown, workflowTags, linkedAssets, versions] = await Promise.all([
    StorageService.getWorkflowNote(workflowId),
    StorageService.getWorkflowTags(workflowId),
    StorageService.getWorkflowAssets(workflowId),
    StorageService.getWorkflowVersions(workflowId)
  ]);

  const assetMap = new Map<string, AssetRecord>();
  for (const item of linkedAssets) {
    assetMap.set(item.asset.id, item.asset);
  }
  if (workflow.coverAssetId && !assetMap.has(workflow.coverAssetId)) {
    const cover = await StorageService.getAssetById(workflow.coverAssetId);
    if (cover) assetMap.set(cover.id, cover);
  }

  const bundledAssets: PortableBundleAsset[] = [];
  for (const asset of Array.from(assetMap.values()).slice(0, MAX_BUNDLE_ASSETS)) {
    const inlineDataUrl = await resolveAssetToInlineDataUrl(asset);
    if (!isSafeBundledAssetUrl(inlineDataUrl)) continue;
    bundledAssets.push({
      originalId: asset.id,
      name: asset.name,
      type: asset.type,
      mimeType: asset.mimeType,
      dataUrl: inlineDataUrl,
      size: asset.size,
      width: asset.width,
      height: asset.height
    });
  }

  const bundledAssetIds = new Set(bundledAssets.map(a => a.originalId));
  const bundledVersions: PortableBundleVersion[] = versions
    .slice(0, Math.min(10, MAX_BUNDLE_VERSIONS))
    .map(v => ({
      label: v.label,
      source: v.source,
      rawJson: v.rawJson,
      nodeCount: v.nodeCount,
      linkCount: v.linkCount,
      createdAt: v.createdAt
    }));

  const bundle: FlowLensPortableBundle = {
    format: FLOWLENS_BUNDLE_FORMAT,
    bundleVersion: FLOWLENS_BUNDLE_VERSION,
    exportedAt: Date.now(),
    workflow: {
      name: workflow.name,
      description: workflow.description || '',
      source: workflow.source || 'FlowLens 归档',
      modelInfo: workflow.modelInfo,
      previewMode: workflow.previewMode,
      rawJson: workflow.rawJson,
      coverOriginalAssetId:
        workflow.coverAssetId && bundledAssetIds.has(workflow.coverAssetId)
          ? workflow.coverAssetId
          : undefined
    },
    noteMarkdown: noteMarkdown || '',
    tags: workflowTags.map(wt => ({
      categoryKey: wt.category.key,
      name: wt.tag.name,
      isAutoDetected: wt.isAutoDetected
    })),
    assets: bundledAssets,
    workflowAssets: linkedAssets
      .filter(item => bundledAssetIds.has(item.asset.id))
      .map(item => ({
        originalAssetId: item.asset.id,
        assetType: item.link.assetType,
        caption: item.link.caption,
        order: item.link.order,
        nodeId:
          item.link.nodeId !== undefined && item.link.nodeId !== null
            ? String(item.link.nodeId)
            : undefined
      })),
    versions: bundledVersions
  };

  const safeBase = workflow.name.replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_') || 'workflow';
  return {
    filename: `${safeBase}.flowlens.json`,
    jsonText: JSON.stringify(bundle, null, 2),
    assetCount: bundledAssets.length,
    versionCount: bundledVersions.length
  };
}

async function importValidatedPortableBundle(bundle: FlowLensPortableBundle): Promise<{
  id: string;
  name: string;
  restoredAssetCount: number;
  restoredVersionCount: number;
  restoredTagCount: number;
}> {
  const { record } = parseComfyUIWorkflow(bundle.workflow.rawJson, bundle.workflow.name);
  const now = Date.now();
  const newWorkflowId = `wf_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  // 1. Save bundled assets with fresh IDs to avoid collisions
  const assetIdMap = new Map<string, string>();
  for (const item of bundle.assets) {
    const newAssetId = `asset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const assetRecord: AssetRecord = {
      id: newAssetId,
      name: item.name,
      type: item.type || 'showcase',
      mimeType: item.mimeType || 'image/png',
      dataUrl: item.dataUrl,
      size: typeof item.size === 'number' ? item.size : item.dataUrl.length,
      width: item.width,
      height: item.height,
      createdAt: now
    };
    await StorageService.saveAsset(assetRecord);
    assetIdMap.set(item.originalId, newAssetId);
  }

  const mappedCoverAssetId = bundle.workflow.coverOriginalAssetId
    ? assetIdMap.get(bundle.workflow.coverOriginalAssetId)
    : undefined;

  // 2. Save workflow record
  const finalWorkflow: WorkflowRecord = {
    ...record,
    id: newWorkflowId,
    name: bundle.workflow.name,
    description: bundle.workflow.description || record.description,
    source: '归档包导入 (.flowlens.json)',
    modelInfo: bundle.workflow.modelInfo || record.modelInfo,
    coverAssetId: mappedCoverAssetId,
    previewMode: bundle.workflow.previewMode,
    createdAt: now,
    updatedAt: now
  };

  await StorageService.saveWorkflow(finalWorkflow);
  await StorageService.saveWorkflowLayout({
    workflowId: newWorkflowId,
    layoutType: 'smart',
    direction: 'LR',
    nodePositions: {},
    groupPositions: {},
    viewport: { x: 40, y: 40, zoom: 0.8 },
    updatedAt: now
  });

  // 3. Restore Markdown note
  if (bundle.noteMarkdown.trim()) {
    await StorageService.saveWorkflowNote(newWorkflowId, bundle.noteMarkdown);
  }

  // 4. Restore linked assets
  let orderCounter = 1;
  for (const link of bundle.workflowAssets) {
    const newAssetId = assetIdMap.get(link.originalAssetId);
    if (!newAssetId) continue;
    await StorageService.linkAssetToWorkflow({
      workflowId: newWorkflowId,
      assetId: newAssetId,
      assetType: link.assetType || 'showcase',
      caption: link.caption || '',
      order: link.order ?? orderCounter++,
      nodeId: link.nodeId
    });
  }

  // 5. Restore tags
  const [allCats, allTags] = await Promise.all([
    StorageService.getAllCategories(),
    StorageService.getAllTags()
  ]);
  const tagLinks: Array<{ tagId: string; isAutoDetected: boolean }> = [];
  const seenTagIds = new Set<string>();

  for (const tagItem of bundle.tags) {
    const cat = allCats.find(c => c.key === tagItem.categoryKey);
    if (!cat) continue;
    let tag = allTags.find(
      t => t.categoryId === cat.id && t.name.toLowerCase() === tagItem.name.toLowerCase()
    );
    if (!tag) {
      tag = {
        id: `tag_${Math.random().toString(36).slice(2, 9)}`,
        categoryId: cat.id,
        name: tagItem.name,
        isAutoDetected: Boolean(tagItem.isAutoDetected)
      };
      await StorageService.saveTag(tag);
      allTags.push(tag);
    }
    if (!seenTagIds.has(tag.id)) {
      seenTagIds.add(tag.id);
      tagLinks.push({ tagId: tag.id, isAutoDetected: Boolean(tagItem.isAutoDetected) });
    }
  }
  if (tagLinks.length > 0) {
    await StorageService.setWorkflowTags(newWorkflowId, tagLinks);
  }

  // 6. Restore historical snapshots
  let restoredVersionCount = 0;
  for (const ver of bundle.versions) {
    let versionRawJson = ver.rawJson;
    try {
      const parsedVersion = JSON.parse(ver.rawJson);
      if (!Array.isArray(parsedVersion?.nodes)) {
        versionRawJson = normalizeComfyWorkflowRawJson(ver.rawJson).rawJson;
      }
    } catch {
      // Keep the original snapshot string when it cannot be parsed; validation already
      // guaranteed it is valid JSON, so this only guards unexpected legacy shapes.
    }
    await StorageService.saveWorkflowVersion({
      id: `ver_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      workflowId: newWorkflowId,
      label: ver.label || '归档快照',
      source: ver.source || 'import',
      rawJson: versionRawJson,
      nodeCount: ver.nodeCount || 0,
      linkCount: ver.linkCount || 0,
      createdAt: ver.createdAt || now
    });
    restoredVersionCount += 1;
  }

  return {
    id: newWorkflowId,
    name: finalWorkflow.name,
    restoredAssetCount: assetIdMap.size,
    restoredVersionCount,
    restoredTagCount: tagLinks.length
  };
}

export async function importWorkflowPortableBundle(jsonText: string): Promise<{
  id: string;
  name: string;
  restoredAssetCount: number;
  restoredVersionCount: number;
  restoredTagCount: number;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('归档文件不是有效的 JSON');
  }

  const validation = validatePortableBundle(parsed);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  return importValidatedPortableBundle(validation.bundle);
}

export async function importFlowLensBatchBundle(jsonText: string): Promise<{
  workflows: Array<{ id: string; name: string }>;
  restoredAssetCount: number;
  restoredVersionCount: number;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('批量归档文件不是有效的 JSON');
  }
  const validation = validateFlowLensBatchBundle(parsed);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const workflows: Array<{ id: string; name: string }> = [];
  let restoredAssetCount = 0;
  let restoredVersionCount = 0;
  for (const bundle of validation.bundle.bundles) {
    const result = await importValidatedPortableBundle(bundle);
    workflows.push({ id: result.id, name: result.name });
    restoredAssetCount += result.restoredAssetCount;
    restoredVersionCount += result.restoredVersionCount;
  }
  return { workflows, restoredAssetCount, restoredVersionCount };
}

export async function exportWorkflowBatchBundle(workflowIds: string[]): Promise<{
  filename: string;
  jsonText: string;
  workflowCount: number;
}> {
  const ids = workflowIds.slice(0, MAX_BATCH_BUNDLE_WORKFLOWS);
  const bundles: FlowLensPortableBundle[] = [];
  for (const id of ids) {
    const exported = await exportWorkflowPortableBundle(id);
    const parsed = JSON.parse(exported.jsonText) as FlowLensPortableBundle;
    if (isFlowLensPortableBundle(parsed)) bundles.push(parsed);
  }
  if (bundles.length === 0) {
    throw new Error('没有可导出的工作流');
  }
  return {
    filename: `FlowLens_Batch_${bundles.length}_Workflows.flowlens.json`,
    jsonText: JSON.stringify(buildFlowLensBatchBundle(bundles), null, 2),
    workflowCount: bundles.length
  };
}
