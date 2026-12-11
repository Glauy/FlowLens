/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  computeFingerprint,
  findSimilarWorkflows,
  parseComfyUIWorkflow,
  SimilarWorkflowMatch
} from '../../../lib/parser';
import { extractComfyWorkflowFromImage } from '../../../lib/parser/comfyImageExtractor';
import {
  importFlowLensBatchBundle,
  importWorkflowPortableBundle,
  isFlowLensBatchBundle,
  isFlowLensPortableBundle
} from '../../../lib/workflowBundle';
import { StorageService } from '../../../lib/storage';
import type {
  AssetRecord,
  ComfyWorkflowRaw,
  WorkflowRecord,
  WorkflowSummaryRecord
} from '../../../types/workflow';

export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;

export interface ImportedWorkflowSummary {
  id: string;
  name: string;
  similarMatches: SimilarWorkflowMatch[];
}

export interface ImportResultBanner {
  type: 'success' | 'error' | 'warning';
  text: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片内容失败'));
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(dataUrl: string): Promise<{ width?: number; height?: number }> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({});
    img.src = dataUrl;
  });
}

export async function createBlankWorkflowRecord(
  name: string,
  description: string
): Promise<WorkflowRecord> {
  const blankRaw: ComfyWorkflowRaw = {
    last_node_id: 0,
    last_link_id: 0,
    nodes: [],
    links: [],
    groups: [],
    config: {},
    extra: {},
    version: 0.4
  };
  const rawJson = JSON.stringify(blankRaw, null, 2);
  const now = Date.now();
  const id = 'wf_' + now.toString(36) + '_' + Math.random().toString(36).substring(2, 7);

  const record: WorkflowRecord = {
    id,
    name,
    description,
    source: '空白新建',
    createdAt: now,
    updatedAt: now,
    isFavorite: false,
    fingerprint: `${computeFingerprint(blankRaw)}_${now.toString(36)}`,
    nodeCount: 0,
    linkCount: 0,
    modelInfo: 'Universal',
    extractedMeta: {
      checkpoints: [],
      loras: [],
      controlnets: [],
      samplers: [],
      vaes: [],
      upscalers: [],
      customNodeTypes: [],
      hasInpaint: false,
      hasVideo: false,
      hasFaceRestore: false,
      hasAudio: false,
      hasTTS: false,
      hasMusic: false
    },
    rawJson
  };

  await StorageService.saveWorkflow(record);
  await StorageService.saveWorkflowLayout({
    workflowId: record.id,
    layoutType: 'smart',
    direction: 'LR',
    nodePositions: {},
    groupPositions: {},
    viewport: { x: 80, y: 80, zoom: 0.9 },
    updatedAt: now
  });
  await StorageService.saveWorkflowNote(
    record.id,
    `### 空白工作流画布\n\n- 创建方式: 空白画布新建\n- 当前节点数: 0\n\n可按 \`⌘J\` 打开右侧「智能副驾」，直接用自然语言描述目标效果，在当前画布生成节点与连线。`
  );

  return record;
}

export async function ingestWorkflowContent(
  content: string,
  existingWorkflows: (WorkflowRecord | WorkflowSummaryRecord)[],
  existingByFingerprint: Map<string, WorkflowRecord | WorkflowSummaryRecord>,
  fileName?: string,
  sourceImageFile?: File
): Promise<{
  id: string;
  name: string;
  modelInfo: string;
  nodeCount: number;
  updated: boolean;
  similarMatches: SimilarWorkflowMatch[];
}> {
  const { raw, record, suggestedTags } = parseComfyUIWorkflow(content, fileName);
  const existing = raw.nodes.length > 0 ? existingByFingerprint.get(record.fingerprint) : undefined;
  const similarMatches = existing
    ? []
    : findSimilarWorkflows(raw, existingWorkflows, {
        excludeFingerprint: record.fingerprint,
        threshold: 0.72
      });

  const finalRecord: WorkflowRecord = existing
    ? {
        ...record,
        id: existing.id,
        createdAt: existing.createdAt,
        isFavorite: existing.isFavorite,
        coverAssetId: existing.coverAssetId,
        previewMode: existing.previewMode,
        updatedAt: Date.now()
      }
    : record;

  await StorageService.saveWorkflow(finalRecord);

  if (!existing) {
    await StorageService.saveWorkflowLayout({
      workflowId: finalRecord.id,
      layoutType: 'smart',
      direction: 'LR',
      nodePositions: {},
      groupPositions: {},
      viewport: { x: 40, y: 40, zoom: 0.8 },
      updatedAt: Date.now()
    });
  }

  const existingNote = existing ? await StorageService.getWorkflowNote(finalRecord.id) : '';
  if (!existingNote.trim()) {
    await StorageService.saveWorkflowNote(
      finalRecord.id,
      raw.nodes.length === 0
        ? `### 空白工作流画布\n\n- 来源: ${finalRecord.source || '空白新建'}\n- 当前节点数: 0\n\n可按 \`⌘J\` 打开右侧「智能副驾」，直接用自然语言描述目标效果，在当前画布生成节点与连线。`
        : `### 工作流导入备忘\n\n- 来源: ${finalRecord.source || '本地导入'}\n- 包含节点数: ${raw.nodes.length}\n- 识别模型: ${finalRecord.modelInfo}\n\n在此记录您的第一印象与使用心得...`
    );
  }

  if (sourceImageFile) {
    const dataUrl = await readFileAsDataUrl(sourceImageFile);
    const dims = await getImageDimensions(dataUrl);
    const assetId = `asset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const assetRecord: AssetRecord = {
      id: assetId,
      name: sourceImageFile.name,
      type: 'output',
      mimeType: sourceImageFile.type || 'image/png',
      dataUrl,
      size: sourceImageFile.size,
      width: dims.width,
      height: dims.height,
      createdAt: Date.now()
    };
    await StorageService.saveAsset(assetRecord);
    const existingAssets = await StorageService.getWorkflowAssets(finalRecord.id);
    await StorageService.linkAssetToWorkflow({
      workflowId: finalRecord.id,
      assetId,
      assetType: 'output',
      caption: 'ComfyUI 成果图（含内嵌工作流元数据）',
      order: existingAssets.length + 1
    });
    if (!finalRecord.coverAssetId) {
      await StorageService.setWorkflowCover(finalRecord.id, assetId, 'cover');
    }
  }

  const [allCats, allTags, currentWfTags] = await Promise.all([
    StorageService.getAllCategories(),
    StorageService.getAllTags(),
    existing ? StorageService.getWorkflowTags(finalRecord.id) : Promise.resolve([])
  ]);

  const tagsToLink: { tagId: string; isAutoDetected: boolean }[] = currentWfTags.map(wt => ({
    tagId: wt.tag.id,
    isAutoDetected: wt.isAutoDetected
  }));
  const seenTagIds = new Set(tagsToLink.map(t => t.tagId));

  for (const st of suggestedTags) {
    const cat = allCats.find(c => c.key === st.categoryKey);
    if (cat) {
      let foundTag = allTags.find(
        t => t.name.toLowerCase() === st.tagName.toLowerCase() && t.categoryId === cat.id
      );
      if (!foundTag) {
        const newId = 'tag_' + Math.random().toString(36).substring(2, 8);
        foundTag = { id: newId, categoryId: cat.id, name: st.tagName, isAutoDetected: true };
        await StorageService.saveTag(foundTag);
        allTags.push(foundTag);
      }
      if (!seenTagIds.has(foundTag.id)) {
        seenTagIds.add(foundTag.id);
        tagsToLink.push({ tagId: foundTag.id, isAutoDetected: true });
      }
    }
  }

  if (tagsToLink.length > 0) {
    await StorageService.setWorkflowTags(finalRecord.id, tagsToLink);
  }

  existingByFingerprint.set(finalRecord.fingerprint, finalRecord);
  return {
    id: finalRecord.id,
    name: finalRecord.name,
    modelInfo: finalRecord.modelInfo,
    nodeCount: raw.nodes.length,
    updated: Boolean(existing),
    similarMatches
  };
}

export async function importPastedWorkflowText(
  jsonText: string,
  existingWorkflows: (WorkflowRecord | WorkflowSummaryRecord)[],
  existingByFingerprint: Map<string, WorkflowRecord | WorkflowSummaryRecord>
): Promise<{ summary: ImportedWorkflowSummary; banner: ImportResultBanner }> {
  let parsedJson: unknown = null;
  try {
    parsedJson = JSON.parse(jsonText);
  } catch {
    parsedJson = null;
  }

  if (isFlowLensBatchBundle(parsedJson)) {
    const restored = await importFlowLensBatchBundle(jsonText);
    return {
      summary: {
        id: restored.workflows[0]?.id || '',
        name: restored.workflows[0]?.name || '批量归档',
        similarMatches: []
      },
      banner: {
        type: 'success',
        text: `已还原批量归档：${restored.workflows.length} 个工作流（含 ${restored.restoredAssetCount} 个素材、${restored.restoredVersionCount} 份历史快照）`
      }
    };
  }

  if (isFlowLensPortableBundle(parsedJson)) {
    const restored = await importWorkflowPortableBundle(jsonText);
    return {
      summary: { id: restored.id, name: restored.name, similarMatches: [] },
      banner: {
        type: 'success',
        text: `已还原归档包「${restored.name}」（恢复 ${restored.restoredAssetCount} 个素材、${restored.restoredVersionCount} 份历史快照与 ${restored.restoredTagCount} 个标签）`
      }
    };
  }

  const res = await ingestWorkflowContent(jsonText, existingWorkflows, existingByFingerprint);
  return {
    summary: { id: res.id, name: res.name, similarMatches: res.similarMatches },
    banner: {
      type: res.updated || res.similarMatches.length > 0 ? 'warning' : 'success',
      text: res.updated
        ? `检测到结构相同的工作流，已保留原有笔记并更新「${res.name}」(${res.modelInfo} · ${res.nodeCount} 节点)`
        : `已收录工作流「${res.name}」(${res.modelInfo} · ${res.nodeCount} 节点)`
    }
  };
}

export async function processImportFilesBatch(
  files: FileList,
  existingWorkflows: (WorkflowRecord | WorkflowSummaryRecord)[],
  existingByFingerprint: Map<string, WorkflowRecord | WorkflowSummaryRecord>
): Promise<{
  banner: ImportResultBanner;
  singleImported: ImportedWorkflowSummary | null;
  shouldScheduleClose: boolean;
  shouldRefreshList: boolean;
}> {
  const fileArr = Array.from(files);
  const createdIds: string[] = [];
  let updatedCount = 0;
  let imageExtractedCount = 0;
  let bundleRestoredCount = 0;
  let bundleRestoredAssets = 0;
  let bundleRestoredVersions = 0;
  let batchRestoredWorkflowCount = 0;
  const errors: string[] = [];
  let lastImportedInfo: ImportedWorkflowSummary | null = null;

  for (const file of fileArr) {
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      errors.push(`${file.name}: 超过 20MB 上限`);
      continue;
    }

    try {
      const lowerName = file.name.toLowerCase();
      const isImage =
        file.type === 'image/png' ||
        file.type === 'image/webp' ||
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.webp');

      if (isImage) {
        const buffer = await file.arrayBuffer();
        const extracted = extractComfyWorkflowFromImage(buffer);
        if (!extracted) {
          errors.push(`${file.name}: 未检测到 ComfyUI 工作流元数据（可能已被二次压缩）`);
          continue;
        }
        const baseName = file.name.replace(/\.(png|webp)$/i, '.json');
        const res = await ingestWorkflowContent(
          extracted.workflowJson,
          existingWorkflows,
          existingByFingerprint,
          baseName,
          file
        );
        lastImportedInfo = { id: res.id, name: res.name, similarMatches: res.similarMatches };
        imageExtractedCount += 1;
        if (res.updated) updatedCount += 1;
        else createdIds.push(res.id);
      } else {
        const text = await file.text();
        let parsedJson: unknown = null;
        try {
          parsedJson = JSON.parse(text);
        } catch {
          parsedJson = null;
        }

        if (isFlowLensBatchBundle(parsedJson)) {
          const restored = await importFlowLensBatchBundle(text);
          const first = restored.workflows[0];
          lastImportedInfo = {
            id: first?.id || '',
            name: first?.name || '批量归档',
            similarMatches: []
          };
          restored.workflows.forEach(item => createdIds.push(item.id));
          batchRestoredWorkflowCount += restored.workflows.length;
          bundleRestoredAssets += restored.restoredAssetCount;
          bundleRestoredVersions += restored.restoredVersionCount;
        } else if (isFlowLensPortableBundle(parsedJson)) {
          const restored = await importWorkflowPortableBundle(text);
          lastImportedInfo = { id: restored.id, name: restored.name, similarMatches: [] };
          createdIds.push(restored.id);
          bundleRestoredCount += 1;
          bundleRestoredAssets += restored.restoredAssetCount;
          bundleRestoredVersions += restored.restoredVersionCount;
        } else {
          const res = await ingestWorkflowContent(
            text,
            existingWorkflows,
            existingByFingerprint,
            file.name
          );
          lastImportedInfo = { id: res.id, name: res.name, similarMatches: res.similarMatches };
          if (res.updated) updatedCount += 1;
          else createdIds.push(res.id);
        }
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '文件解析失败';
      errors.push(`${file.name}: ${msg}`);
    }
  }

  const totalSuccess = createdIds.length + updatedCount;
  if (totalSuccess > 0 && errors.length === 0) {
    const suffixParts: string[] = [];
    if (imageExtractedCount > 0) {
      suffixParts.push(`${imageExtractedCount} 份从成果图反向提取并设为封面`);
    }
    if (bundleRestoredCount > 0) {
      suffixParts.push(
        `还原 ${bundleRestoredCount} 份归档包（含 ${bundleRestoredAssets} 个素材与 ${bundleRestoredVersions} 份快照）`
      );
    }
    if (batchRestoredWorkflowCount > 0) {
      suffixParts.push(
        `还原 ${batchRestoredWorkflowCount} 个批量归档工作流（含 ${bundleRestoredAssets} 个素材与 ${bundleRestoredVersions} 份快照）`
      );
    }
    const suffix = suffixParts.length > 0 ? `（${suffixParts.join('；')}）` : '';
    const hasSimilar = Boolean(lastImportedInfo && lastImportedInfo.similarMatches.length > 0);
    const banner: ImportResultBanner = {
      type: (updatedCount > 0 && createdIds.length === 0) || hasSimilar ? 'warning' : 'success',
      text:
        fileArr.length === 1
          ? batchRestoredWorkflowCount > 0
            ? `已还原批量归档：${batchRestoredWorkflowCount} 个工作流${suffix}`
            : updatedCount > 0
            ? `检测到结构相同的工作流，已保留原有笔记并完成更新${suffix}`
            : `已成功收录 1 份工作流「${lastImportedInfo?.name || ''}」${suffix}`
          : `批量处理完成：新增 ${createdIds.length} 份，更新 ${updatedCount} 份${suffix}`
    };
    const isSingle = fileArr.length === 1 && lastImportedInfo !== null;
    return {
      banner,
      singleImported: isSingle ? lastImportedInfo : null,
      shouldScheduleClose: !isSingle,
      shouldRefreshList: isSingle
    };
  }

  if (totalSuccess > 0 && errors.length > 0) {
    return {
      banner: {
        type: 'warning',
        text: `部分导入成功（成功 ${totalSuccess} 份，失败 ${errors.length} 份）：${errors[0]}`
      },
      singleImported: null,
      shouldScheduleClose: false,
      shouldRefreshList: true
    };
  }

  return {
    banner: {
      type: 'error',
      text: errors[0] || '未找到可导入的有效工作流文件'
    },
    singleImported: null,
    shouldScheduleClose: false,
    shouldRefreshList: false
  };
}
