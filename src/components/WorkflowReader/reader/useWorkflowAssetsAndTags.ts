/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type {
  AssetRecord,
  AssetType,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  WorkflowRecord
} from '../../../types/workflow';
import { StorageService } from '../../../lib/storage';
import type { CapturedComfyOutputAsset } from '../LocalComfyVerifyCard';

interface UseWorkflowAssetsAndTagsParams {
  workflowId: string;
  workflow: WorkflowRecord | null;
  setWorkflow: Dispatch<SetStateAction<WorkflowRecord | null>>;
  setAllTags: Dispatch<SetStateAction<Tag[]>>;
  workflowTags: { tag: Tag; category: TagCategory; isAutoDetected: boolean }[];
  setWorkflowTags: Dispatch<SetStateAction<{ tag: Tag; category: TagCategory; isAutoDetected: boolean }[]>>;
  setNoteText: Dispatch<SetStateAction<string>>;
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  setAssets: Dispatch<SetStateAction<{ link: WorkflowAssetRecord; asset: AssetRecord }[]>>;
}

export function useWorkflowAssetsAndTags({
  workflowId,
  workflow,
  setWorkflow,
  setAllTags,
  workflowTags,
  setWorkflowTags,
  setNoteText,
  assets,
  setAssets
}: UseWorkflowAssetsAndTagsParams) {
  const handleToggleTag = async (tag: Tag, isAuto?: boolean) => {
    const existing = workflowTags.find(wt => wt.tag.id === tag.id);
    const nextTags = existing
      ? workflowTags
          .filter(wt => wt.tag.id !== tag.id)
          .map(wt => ({ tagId: wt.tag.id, isAutoDetected: wt.isAutoDetected }))
      : [
          ...workflowTags.map(wt => ({ tagId: wt.tag.id, isAutoDetected: wt.isAutoDetected })),
          { tagId: tag.id, isAutoDetected: !!isAuto }
        ];

    await StorageService.setWorkflowTags(workflowId, nextTags);
    const updated = await StorageService.getWorkflowTags(workflowId);
    setWorkflowTags(updated);
  };

  const handleCreateTag = async (categoryId: string, tagName: string) => {
    const newTag: Tag = {
      id: 'tag_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6),
      categoryId,
      name: tagName
    };
    await StorageService.saveTag(newTag);
    const all = await StorageService.getAllTags();
    setAllTags(all);
    await handleToggleTag(newTag, false);
  };

  const handleSaveNote = async (note: string) => {
    setNoteText(note);
    await StorageService.saveWorkflowNote(workflowId, note);
  };

  const handleAddAsset = async (file: File, type: AssetType, caption?: string, targetNodeId?: string) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const assetId = 'asset_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
      const assetRecord: AssetRecord = {
        id: assetId,
        name: file.name,
        type,
        mimeType: file.type || 'image/png',
        dataUrl: reader.result as string,
        size: file.size,
        createdAt: Date.now()
      };
      await StorageService.saveAsset(assetRecord);
      await StorageService.linkAssetToWorkflow({
        workflowId,
        assetId,
        assetType: type,
        caption: caption || '',
        order: assets.length + 1,
        nodeId: targetNodeId || undefined
      });
      setAssets(await StorageService.getWorkflowAssets(workflowId));
    };
    reader.readAsDataURL(file);
  };

  const handleUnbindNodeAsset = useCallback(
    async (nodeId: string) => {
      await StorageService.unbindNodeAsset(workflowId, nodeId);
      setAssets(await StorageService.getWorkflowAssets(workflowId));
    },
    [setAssets, workflowId]
  );

  const handleRefreshWorkflowAssets = useCallback(async () => {
    setAssets(await StorageService.getWorkflowAssets(workflowId));
  }, [setAssets, workflowId]);

  const handleBindAssetToNode = async (assetId: string, nodeId?: string | null) => {
    await StorageService.bindAssetToNode(workflowId, assetId, nodeId || undefined);
    setAssets(await StorageService.getWorkflowAssets(workflowId));
  };

  const handleUnlinkAsset = async (assetId: string) => {
    await StorageService.unlinkAssetFromWorkflow(workflowId, assetId);
    setAssets(await StorageService.getWorkflowAssets(workflowId));
  };

  const handleCapturedComfyOutputs = useCallback(
    async (captured: CapturedComfyOutputAsset[]) => {
      if (!workflow || captured.length === 0) return;
      let firstAssetId: string | null = null;
      const baseOrder = assets.length;

      for (let i = 0; i < captured.length; i++) {
        const item = captured[i];
        const assetId = `asset_comfy_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`;
        const assetType: AssetRecord['type'] =
          item.kind === 'audio'
            ? 'audio'
            : item.kind === 'video'
              ? item.mimeType.startsWith('image/')
                ? 'output'
                : 'video'
              : item.kind === 'text'
                ? 'text'
                : item.kind === 'image'
                  ? 'output'
                  : 'attachment';
        if (assetType === 'output' && !firstAssetId) firstAssetId = assetId;
        await StorageService.saveAsset({
          id: assetId,
          name: item.filename,
          type: assetType,
          mimeType: item.mimeType || 'application/octet-stream',
          dataUrl: item.dataUrl,
          size: item.size,
          createdAt: Date.now()
        });
        await StorageService.linkAssetToWorkflow({
          workflowId,
          assetId,
          assetType,
          caption: item.mode === 'sim' ? '模拟输出归档' : '本机 ComfyUI 真实输出',
          order: baseOrder + i + 1
        });
      }

      if (!workflow.coverAssetId && firstAssetId) {
        await StorageService.setWorkflowCover(workflow.id, firstAssetId);
        setWorkflow(prev => (prev ? { ...prev, coverAssetId: firstAssetId ?? undefined, updatedAt: Date.now() } : prev));
      }
      setAssets(await StorageService.getWorkflowAssets(workflowId));
    },
    [assets.length, setAssets, setWorkflow, workflow, workflowId]
  );

  return {
    handleToggleTag,
    handleCreateTag,
    handleSaveNote,
    handleAddAsset,
    handleUnbindNodeAsset,
    handleRefreshWorkflowAssets,
    handleBindAssetToNode,
    handleUnlinkAsset,
    handleCapturedComfyOutputs
  };
}
