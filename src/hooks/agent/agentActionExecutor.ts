/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../types/workflow';
import { WorkflowProposalAction } from '../../lib/backend';
import { StorageService } from '../../lib/storage';
import { computeFingerprint, extractMetadata, parseComfyUIWorkflow } from '../../lib/parser';
import { computeSmartLayout, computeTopologySignature, resolveLayoutViewId } from '../../lib/layout';
import { SemanticGroupAssignment } from '../../lib/workflowOrganizer';
import {
  alignSlotToPatchedRaw,
  buildHydratedLayoutState,
  buildSlotFromLayoutResult,
  buildWorkflowLayoutRecord,
  markNonActiveSlotsStale
} from '../organizer/layoutViewStore';
import { ChainedExecContext, FocusNodesOptions, UndoSnapshot } from './agentTypes';

export interface AgentActionCallbacks {
  activeWorkflowId?: string;
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
  onDataMutated?: () => void;
  onApplyCanvasGroups?: (assignments: SemanticGroupAssignment[]) => void;
  onDeferCanvasGroups?: (workflowId: string, assignments: SemanticGroupAssignment[]) => void;
  onUndoCanvasGroups?: () => void;
  onFocusCanvasNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onPatchWorkflowRaw?: (patchedRaw: ComfyWorkflowRaw, highlightNodeIds?: string[]) => void;
  onRefreshActiveWorkflow?: () => void | Promise<void>;
}

export async function executeSingleProposalAction(
  action: WorkflowProposalAction,
  callbacks: AgentActionCallbacks,
  chainCtx?: ChainedExecContext
): Promise<{
  summaryText: string;
  createdWorkflowId?: string;
  createdRaw?: ComfyWorkflowRaw;
  undoSnapshot?: UndoSnapshot;
}> {
  const {
    activeWorkflowId,
    onOpenWorkflow,
    onDataMutated,
    onApplyCanvasGroups,
    onDeferCanvasGroups,
    onUndoCanvasGroups,
    onFocusCanvasNodes,
    onPatchWorkflowRaw,
    onRefreshActiveWorkflow
  } = callbacks;

  switch (action.type) {
    case 'CREATE_WORKFLOW': {
      if (!Array.isArray(action.rawWorkflow?.nodes) || action.rawWorkflow.nodes.length === 0) {
        throw new Error('该历史提案的工作流快照已过期，请重新生成');
      }
      const jsonStr = JSON.stringify(action.rawWorkflow, null, 2);
      const { raw, record, suggestedTags } = parseComfyUIWorkflow(jsonStr);
      record.name = action.name;
      record.description = action.description;
      record.modelInfo = action.modelInfo || record.modelInfo;
      record.source = '智能助手创建';

      await StorageService.saveWorkflow(record);
      const smart = computeSmartLayout(raw, 'LR');
      const smartSlot = buildSlotFromLayoutResult({
        viewId: 'smart',
        direction: 'LR',
        result: smart,
        subgraphs: [],
        viewport: { x: 40, y: 40, zoom: 0.85 },
        topologySignature: computeTopologySignature(raw)
      });
      await StorageService.saveWorkflowLayout(
        buildWorkflowLayoutRecord({
          workflowId: record.id,
          activeViewId: 'smart',
          activeSlot: smartSlot,
          views: { smart: smartSlot },
          viewport: { x: 40, y: 40, zoom: 0.85 }
        })
      );
      await StorageService.saveWorkflowNote(record.id, action.noteMarkdown);

      const [allCats, allTags] = await Promise.all([
        StorageService.getAllCategories(),
        StorageService.getAllTags()
      ]);
      const mergedTags = [
        ...(action.tags || []),
        ...suggestedTags.map(s => ({ category: s.categoryKey, name: s.tagName }))
      ];
      const seenTagIds = new Set<string>();
      const linksToSave: { tagId: string; isAutoDetected: boolean }[] = [];

      for (const t of mergedTags) {
        const cat = allCats.find(c => c.key === t.category);
        if (!cat) continue;
        let found = allTags.find(
          item => item.categoryId === cat.id && item.name.toLowerCase() === t.name.toLowerCase()
        );
        if (!found) {
          found = {
            id: `tag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            categoryId: cat.id,
            name: t.name,
            isAutoDetected: true
          };
          await StorageService.saveTag(found);
          allTags.push(found);
        }
        if (!seenTagIds.has(found.id)) {
          seenTagIds.add(found.id);
          linksToSave.push({ tagId: found.id, isAutoDetected: true });
        }
      }
      if (linksToSave.length > 0) {
        await StorageService.setWorkflowTags(record.id, linksToSave);
      }

      onDataMutated?.();
      return {
        summaryText: `已创建工作流《${record.name}》(${raw.nodes.length} 节点)`,
        createdWorkflowId: record.id,
        createdRaw: raw,
        undoSnapshot: { type: 'DELETE_WORKFLOW', workflowId: record.id }
      };
    }

    case 'DRAFT_NOTE': {
      const targetId = action.workflowId || activeWorkflowId;
      if (!targetId) throw new Error('未指定目标工作流');

      const existingNote = await StorageService.getWorkflowNote(targetId);
      const nextMarkdown =
        action.mode === 'replace' || !existingNote.trim()
          ? action.markdown
          : `${existingNote.trim()}\n\n---\n\n${action.markdown}`;

      await StorageService.saveWorkflowNote(targetId, nextMarkdown);
      onDataMutated?.();
      if (targetId === activeWorkflowId) {
        await onRefreshActiveWorkflow?.();
      }
      return {
        summaryText: `已保存分析报告至《${action.workflowName || '当前工作流'}》备忘录`,
        undoSnapshot: {
          type: 'RESTORE_NOTE',
          workflowId: targetId,
          previousMarkdown: existingNote
        }
      };
    }

    case 'SUGGEST_TAGS': {
      const targetId = action.workflowId || activeWorkflowId;
      if (!targetId) throw new Error('未指定目标工作流');

      const [allCats, allTags, existingWfTags] = await Promise.all([
        StorageService.getAllCategories(),
        StorageService.getAllTags(),
        StorageService.getWorkflowTags(targetId)
      ]);

      const previousTags = existingWfTags.map(wt => ({
        tagId: wt.tag.id,
        isAutoDetected: wt.isAutoDetected
      }));
      const tagLinks = [...previousTags];
      const existingSet = new Set(tagLinks.map(t => t.tagId));
      let addedCount = 0;

      for (const st of action.tags) {
        const cat = allCats.find(c => c.key === st.category) || allCats[0];
        if (!cat) continue;
        let found = allTags.find(
          t => t.categoryId === cat.id && t.name.toLowerCase() === st.name.toLowerCase()
        );
        if (!found) {
          found = {
            id: `tag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            categoryId: cat.id,
            name: st.name,
            isAutoDetected: true
          };
          await StorageService.saveTag(found);
          allTags.push(found);
        }
        if (!existingSet.has(found.id)) {
          existingSet.add(found.id);
          tagLinks.push({ tagId: found.id, isAutoDetected: true });
          addedCount++;
        }
      }

      await StorageService.setWorkflowTags(targetId, tagLinks);
      onDataMutated?.();
      if (targetId === activeWorkflowId) {
        await onRefreshActiveWorkflow?.();
      }
      return {
        summaryText:
          addedCount > 0
            ? `已新增 ${addedCount} 个标签到《${action.workflowName || '目标工作流'}》`
            : '推荐标签已全部存在，无需重复添加',
        undoSnapshot:
          addedCount > 0 ? { type: 'RESTORE_TAGS', workflowId: targetId, previousTags } : undefined
      };
    }

    case 'LINK_ASSET': {
      const resolvedWfId =
        action.workflowId === '$LAST_CREATED_WORKFLOW'
          ? chainCtx?.lastCreatedWorkflowId
          : action.workflowId;

      if (!resolvedWfId) {
        throw new Error('请先执行前序「创建工作流」步骤');
      }

      const wfBefore = await StorageService.getWorkflowById(resolvedWfId);
      const previousCoverId = wfBefore?.coverAssetId;

      if (action.setAsCover) {
        await StorageService.setWorkflowCover(resolvedWfId, action.assetId);
      }

      let targetNodeId = action.nodeId;
      if (!targetNodeId && chainCtx?.lastCreatedRaw) {
        const fallbackNode = chainCtx.lastCreatedRaw.nodes.find(n =>
          /loadimage|loadaudio|vhs_load|loadvideo/.test((n.type || '').toLowerCase())
        );
        if (fallbackNode) targetNodeId = String(fallbackNode.id);
      }

      if (targetNodeId) {
        await StorageService.bindAssetToNode(
          resolvedWfId,
          action.assetId,
          targetNodeId,
          action.paramName
        );
      } else if (!action.setAsCover) {
        const existing = await StorageService.getWorkflowAssets(resolvedWfId);
        await StorageService.linkAssetToWorkflow({
          workflowId: resolvedWfId,
          assetId: action.assetId,
          assetType: action.assetType,
          caption: action.caption || '',
          order: existing.length + 1
        });
      }

      onDataMutated?.();
      if (resolvedWfId === activeWorkflowId) {
        await onRefreshActiveWorkflow?.();
      }
      const resolvedName = chainCtx?.lastCreatedWorkflowName || action.workflowName;
      return {
        summaryText: targetNodeId
          ? `已将「${action.assetName}」绑定到《${resolvedName}》节点 #${targetNodeId}`
          : `已将「${action.assetName}」关联到《${resolvedName}》`,
        undoSnapshot: {
          type: 'UNLINK_ASSET',
          workflowId: resolvedWfId,
          assetId: action.assetId,
          previousCoverId
        }
      };
    }

    case 'ASSIGN_GROUPS': {
      if (!onApplyCanvasGroups) {
        if (action.workflowId && onDeferCanvasGroups) {
          onDeferCanvasGroups(action.workflowId, action.assignments);
          onOpenWorkflow(action.workflowId);
          return {
            summaryText: '已跳转至工作流画布，分组将在画布加载后自动应用'
          };
        }
        if (action.workflowId) {
          onOpenWorkflow(action.workflowId);
          return { summaryText: '已跳转至工作流画布，请在画布中应用分组' };
        }
        throw new Error('当前不在画布视图中');
      }
      onApplyCanvasGroups(action.assignments);
      return {
        summaryText: `已在画布生成 ${action.assignments.length} 个语义阶段分组并防重叠重排`,
        undoSnapshot: onUndoCanvasGroups ? { type: 'UNDO_CANVAS_GROUPS' } : undefined
      };
    }

    case 'FOCUS_NODES': {
      if (onFocusCanvasNodes && action.nodeIds.length > 0) {
        onFocusCanvasNodes(action.nodeIds, {
          fitGroup: action.fitGroup ?? action.nodeIds.length > 1,
          spotlight: action.spotlight
        });
        return { summaryText: `已在画布定位并聚焦节点 #${action.nodeIds.join(', #')}` };
      }
      if (action.workflowId) {
        onOpenWorkflow(action.workflowId);
      }
      return { summaryText: '已定位目标节点' };
    }

    case 'MODIFY_WORKFLOW_GRAPH': {
      if (!Array.isArray(action.patchedRaw?.nodes) || action.patchedRaw.nodes.length === 0) {
        throw new Error('该历史提案的画布改写快照已过期，请重新发起指令');
      }
      const targetId = action.workflowId || activeWorkflowId;
      if (!targetId) throw new Error('未指定目标工作流');

      const existingWf = await StorageService.getWorkflowById(targetId);
      if (!existingWf) throw new Error('找不到目标工作流记录');

      const previousRawJson = existingWf.rawJson;
      const previousNodeCount = existingWf.nodeCount;
      const previousLinkCount = existingWf.linkCount;
      const previousModelInfo = existingWf.modelInfo;

      const { meta, modelInfo: detectedModel } = extractMetadata(action.patchedRaw);
      const nextRawJson = JSON.stringify(action.patchedRaw, null, 2);

      await StorageService.saveWorkflow({
        ...existingWf,
        rawJson: nextRawJson,
        fingerprint: computeFingerprint(action.patchedRaw),
        nodeCount: action.patchedRaw.nodes?.length || 0,
        linkCount: action.patchedRaw.links?.length || 0,
        modelInfo: detectedModel !== 'Universal' ? detectedModel : existingWf.modelInfo,
        extractedMeta: meta,
        updatedAt: Date.now()
      });

      if (targetId === activeWorkflowId && onPatchWorkflowRaw) {
        onPatchWorkflowRaw(action.patchedRaw, action.highlightedNodeIds);
      } else {
        const savedLayout = await StorageService.getWorkflowLayout(targetId);
        if (savedLayout) {
          const nextSig = computeTopologySignature(action.patchedRaw);
          const hydrated = buildHydratedLayoutState(
            action.patchedRaw,
            savedLayout,
            'smart',
            savedLayout.direction || 'LR'
          );
          const activeId = hydrated.activeViewId || resolveLayoutViewId(savedLayout.layoutType, Boolean(savedLayout.aiMeta));
          const alignedActive = alignSlotToPatchedRaw(hydrated.activeSlot, action.patchedRaw, nextSig);
          const nextViews = markNonActiveSlotsStale(
            { ...hydrated.views, [activeId]: alignedActive },
            activeId,
            nextSig
          );
          await StorageService.saveWorkflowLayout(
            buildWorkflowLayoutRecord({
              workflowId: targetId,
              activeViewId: activeId,
              activeSlot: alignedActive,
              views: nextViews,
              viewport: hydrated.viewport
            })
          );
        }
      }

      onDataMutated?.();
      if (targetId === activeWorkflowId) {
        await onRefreshActiveWorkflow?.();
      }

      return {
        summaryText: `已完成《${action.workflowName}》画布改写（${previousNodeCount} → ${action.patchedRaw.nodes.length} 节点）`,
        undoSnapshot: {
          type: 'RESTORE_WORKFLOW_RAW',
          workflowId: targetId,
          previousRawJson,
          previousNodeCount,
          previousLinkCount,
          previousModelInfo
        }
      };
    }

    case 'OPEN_WORKFLOW': {
      const resolvedId =
        action.workflowId === '$LAST_CREATED_WORKFLOW'
          ? chainCtx?.lastCreatedWorkflowId
          : action.workflowId;
      if (!resolvedId) {
        throw new Error('请先执行前序「创建工作流」步骤');
      }
      onOpenWorkflow(resolvedId, action.focusNodeIds);
      return {
        summaryText: `已打开工作流《${chainCtx?.lastCreatedWorkflowName || action.workflowName}》`
      };
    }
  }
}

export async function undoProposalSnapshot(
  snap: UndoSnapshot,
  callbacks: Pick<
    AgentActionCallbacks,
    'activeWorkflowId' | 'onDataMutated' | 'onPatchWorkflowRaw' | 'onRefreshActiveWorkflow' | 'onUndoCanvasGroups'
  >
): Promise<string> {
  const { activeWorkflowId, onDataMutated, onPatchWorkflowRaw, onRefreshActiveWorkflow, onUndoCanvasGroups } =
    callbacks;

  switch (snap.type) {
    case 'DELETE_WORKFLOW':
      await StorageService.deleteWorkflow(snap.workflowId);
      onDataMutated?.();
      return '已撤销创建并清理该工作流';
    case 'RESTORE_NOTE':
      await StorageService.saveWorkflowNote(snap.workflowId, snap.previousMarkdown);
      onDataMutated?.();
      if (snap.workflowId === activeWorkflowId) await onRefreshActiveWorkflow?.();
      return '已恢复修改前的备忘录内容';
    case 'RESTORE_TAGS':
      await StorageService.setWorkflowTags(snap.workflowId, snap.previousTags);
      onDataMutated?.();
      if (snap.workflowId === activeWorkflowId) await onRefreshActiveWorkflow?.();
      return '已恢复修改前的标签列表';
    case 'UNLINK_ASSET':
      await StorageService.unlinkAssetFromWorkflow(snap.workflowId, snap.assetId);
      if (snap.previousCoverId !== undefined) {
        await StorageService.setWorkflowCover(snap.workflowId, snap.previousCoverId || null);
      }
      onDataMutated?.();
      if (snap.workflowId === activeWorkflowId) await onRefreshActiveWorkflow?.();
      return '已解除该素材绑定';
    case 'UNDO_CANVAS_GROUPS':
      onUndoCanvasGroups?.();
      return '已撤回画布语义分组排版';
    case 'RESTORE_WORKFLOW_RAW': {
      const wf = await StorageService.getWorkflowById(snap.workflowId);
      if (wf) {
        const parsedPrev = JSON.parse(snap.previousRawJson) as ComfyWorkflowRaw;
        const { meta } = extractMetadata(parsedPrev);
        await StorageService.saveWorkflow({
          ...wf,
          rawJson: snap.previousRawJson,
          fingerprint: computeFingerprint(parsedPrev),
          nodeCount: snap.previousNodeCount,
          linkCount: snap.previousLinkCount,
          modelInfo: snap.previousModelInfo,
          extractedMeta: meta,
          updatedAt: Date.now()
        });
        if (snap.workflowId === activeWorkflowId && onPatchWorkflowRaw) {
          onPatchWorkflowRaw(parsedPrev);
          await onRefreshActiveWorkflow?.();
        }
        onDataMutated?.();
      }
      return '已撤回工作流画布改写并恢复原始节点链路';
    }
  }
}
