/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ComfyWorkflowRaw,
  WorkflowRecord
} from '../types/workflow';
import {
  AgentPlanStep,
  AgentRichArtifact,
  BackendAgentProfile,
  BackendAssistStage,
  CompactWorkflowRef,
  pythonBackendClient,
  sanitizeRichArtifact,
  serializeWorkflowSnapshot,
  validateAndSanitizeProposal,
  WorkflowAssistTaskType,
  WorkflowProposalAction,
  WorkspaceCatalogSummary
} from '../lib/backend';
import { StorageService } from '../lib/storage';
import { extractMetadata, parseComfyUIWorkflow } from '../lib/parser';
import { computeSmartLayout } from '../lib/layout';
import { SemanticGroupAssignment } from '../lib/workflowOrganizer';

export type ActionExecStatus = 'pending' | 'applying' | 'applied' | 'undone' | 'error';
export type AgentExecutionMode = 'confirm' | 'auto';

export interface AgentToolTrace {
  toolName: string;
  detail: string;
}

export type UndoSnapshot =
  | { type: 'DELETE_WORKFLOW'; workflowId: string }
  | { type: 'RESTORE_NOTE'; workflowId: string; previousMarkdown: string }
  | {
      type: 'RESTORE_TAGS';
      workflowId: string;
      previousTags: { tagId: string; isAutoDetected: boolean }[];
    }
  | {
      type: 'UNLINK_ASSET';
      workflowId: string;
      assetId: string;
      previousCoverId?: string;
    }
  | {
      type: 'RESTORE_WORKFLOW_RAW';
      workflowId: string;
      previousRawJson: string;
      previousNodeCount: number;
      previousLinkCount: number;
      previousModelInfo: string;
    }
  | { type: 'UNDO_CANVAS_GROUPS' };

export interface AgentProposalState {
  summary?: string;
  actions: WorkflowProposalAction[];
  statuses: ActionExecStatus[];
  results: (string | undefined)[];
  createdWorkflowIds: (string | undefined)[];
  undoSnapshots: (UndoSnapshot | undefined)[];
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  stage?: BackendAssistStage;
  stageMessage?: string;
  planSteps?: AgentPlanStep[];
  toolTraces?: AgentToolTrace[];
  artifacts?: AgentRichArtifact[];
  proposal?: AgentProposalState;
  error?: string;
  profileName?: string;
  createdAt: number;
}

export interface FocusNodesOptions {
  fitGroup?: boolean;
  spotlight?: boolean;
}

export interface UseProductAgentOptions {
  activeView: 'library' | 'assets' | 'starred' | 'canvas';
  activeWorkflow?: WorkflowRecord | null;
  activeRaw?: ComfyWorkflowRaw | null;
  selectedNodeIds?: string[];
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
  onDataMutated?: () => void;
  onApplyCanvasGroups?: (assignments: SemanticGroupAssignment[]) => void;
  onUndoCanvasGroups?: () => void;
  onFocusCanvasNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onPatchWorkflowRaw?: (patchedRaw: ComfyWorkflowRaw, highlightNodeIds?: string[]) => void;
  onRefreshActiveWorkflow?: () => void | Promise<void>;
}

interface ChainedExecContext {
  lastCreatedWorkflowId?: string;
  lastCreatedWorkflowName?: string;
  lastCreatedRaw?: ComfyWorkflowRaw;
}

export function useProductAgent({
  activeView,
  activeWorkflow,
  activeRaw,
  selectedNodeIds = [],
  onOpenWorkflow,
  onDataMutated,
  onApplyCanvasGroups,
  onUndoCanvasGroups,
  onFocusCanvasNodes,
  onPatchWorkflowRaw,
  onRefreshActiveWorkflow
}: UseProductAgentOptions) {
  const [profiles, setProfiles] = useState<BackendAgentProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('opencode-product-copilot');
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>('confirm');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<AgentMessage[]>(messages);
  messagesRef.current = messages;

  const executionModeRef = useRef<AgentExecutionMode>(executionMode);
  executionModeRef.current = executionMode;

  useEffect(() => {
    let mounted = true;
    pythonBackendClient
      .listAssistantProfiles()
      .then(list => {
        if (!mounted || list.length === 0) return;
        setProfiles(list);
        const def = list.find(p => p.isDefault) || list[0];
        setActiveProfileId(def.id);
      })
      .catch(() => {
        // Fallback silently if remote backend unreachable at boot
      });
    return () => {
      mounted = false;
    };
  }, []);

  const abortCurrentTask = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const buildWorkspaceCatalog = useCallback(async (): Promise<WorkspaceCatalogSummary> => {
    await StorageService.initialize();
    const [workflows, assets, categories, allLinks] = await Promise.all([
      StorageService.getAllWorkflows(),
      StorageService.getAllAssets(),
      StorageService.getAllCategories(),
      StorageService.getAllWorkflowAssetLinks()
    ]);

    const wfRefs: CompactWorkflowRef[] = await Promise.all(
      workflows.map(async wf => {
        const [wfTags, note] = await Promise.all([
          StorageService.getWorkflowTags(wf.id),
          StorageService.getWorkflowNote(wf.id)
        ]);
        let inputNodes: { id: string; type: string; title?: string }[] = [];
        try {
          const parsed = JSON.parse(wf.rawJson) as ComfyWorkflowRaw;
          inputNodes = (parsed.nodes || [])
            .filter(n =>
              /loadimage|loadaudio|loadvideo|vhs_load|previewimage/.test(
                (n.type || '').toLowerCase()
              )
            )
            .map(n => ({ id: String(n.id), type: n.type, title: n.title }));
        } catch {
          inputNodes = [];
        }

        const hasCustomNote =
          Boolean(note) &&
          note.trim().length >= 80 &&
          !note.includes('在此记录您的第一印象');

        return {
          id: wf.id,
          name: wf.name,
          modelInfo: wf.modelInfo,
          description: wf.description,
          nodeCount: wf.nodeCount,
          linkCount: wf.linkCount,
          isFavorite: wf.isFavorite,
          tags: wfTags.map(t => t.tag.name),
          linkedAssetIds: allLinks.filter(l => l.workflowId === wf.id).map(l => l.assetId),
          hasCustomNote,
          inputNodes
        };
      })
    );

    return {
      activeView,
      activeWorkflowId: activeWorkflow?.id,
      workflows: wfRefs,
      assets: assets.map(a => ({
        id: a.id,
        name: a.name,
        type: a.type,
        mimeType: a.mimeType
      })),
      availableCategories: categories.map(c => ({
        id: c.id,
        key: c.key,
        name: c.name
      }))
    };
  }, [activeView, activeWorkflow?.id]);

  const executeSingleAction = useCallback(
    async (
      action: WorkflowProposalAction,
      chainCtx?: ChainedExecContext
    ): Promise<{
      summaryText: string;
      createdWorkflowId?: string;
      createdRaw?: ComfyWorkflowRaw;
      undoSnapshot?: UndoSnapshot;
    }> => {
      switch (action.type) {
        case 'CREATE_WORKFLOW': {
          const jsonStr = JSON.stringify(action.rawWorkflow, null, 2);
          const { raw, record, suggestedTags } = parseComfyUIWorkflow(jsonStr);
          record.name = action.name;
          record.description = action.description;
          record.modelInfo = action.modelInfo || record.modelInfo;
          record.source = '智能助手创建';

          await StorageService.saveWorkflow(record);
          const smart = computeSmartLayout(raw, 'LR');
          await StorageService.saveWorkflowLayout({
            workflowId: record.id,
            layoutType: 'smart',
            direction: 'LR',
            nodePositions: smart.nodePositions,
            groupPositions: smart.groupPositions,
            viewport: { x: 40, y: 40, zoom: 0.85 },
            updatedAt: Date.now()
          });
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
              item =>
                item.categoryId === cat.id && item.name.toLowerCase() === t.name.toLowerCase()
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
          const targetId = action.workflowId || activeWorkflow?.id;
          if (!targetId) throw new Error('未指定目标工作流');

          const existingNote = await StorageService.getWorkflowNote(targetId);
          const nextMarkdown =
            action.mode === 'replace' || !existingNote.trim()
              ? action.markdown
              : `${existingNote.trim()}\n\n---\n\n${action.markdown}`;

          await StorageService.saveWorkflowNote(targetId, nextMarkdown);
          onDataMutated?.();
          if (targetId === activeWorkflow?.id) {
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
          const targetId = action.workflowId || activeWorkflow?.id;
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
          if (targetId === activeWorkflow?.id) {
            await onRefreshActiveWorkflow?.();
          }
          return {
            summaryText:
              addedCount > 0
                ? `已新增 ${addedCount} 个标签到《${action.workflowName || '目标工作流'}》`
                : '推荐标签已全部存在，无需重复添加',
            undoSnapshot:
              addedCount > 0
                ? { type: 'RESTORE_TAGS', workflowId: targetId, previousTags }
                : undefined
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
          if (resolvedWfId === activeWorkflow?.id) {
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
          const targetId = action.workflowId || activeWorkflow?.id;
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
            nodeCount: action.patchedRaw.nodes?.length || 0,
            linkCount: action.patchedRaw.links?.length || 0,
            modelInfo: detectedModel !== 'Universal' ? detectedModel : existingWf.modelInfo,
            extractedMeta: meta,
            updatedAt: Date.now()
          });

          if (targetId === activeWorkflow?.id && onPatchWorkflowRaw) {
            onPatchWorkflowRaw(action.patchedRaw, action.highlightedNodeIds);
          } else {
            // Merge new node positions into saved layout so opening the workflow shows them cleanly
            const savedLayout = await StorageService.getWorkflowLayout(targetId);
            if (savedLayout) {
              const mergedPos = { ...savedLayout.nodePositions };
              for (const n of action.patchedRaw.nodes || []) {
                const idStr = String(n.id);
                if (!mergedPos[idStr] && Array.isArray(n.pos)) {
                  mergedPos[idStr] = { x: Math.round(n.pos[0] || 0), y: Math.round(n.pos[1] || 0) };
                }
              }
              await StorageService.saveWorkflowLayout({
                ...savedLayout,
                nodePositions: mergedPos,
                updatedAt: Date.now()
              });
            }
          }

          onDataMutated?.();
          if (targetId === activeWorkflow?.id) {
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
    },
    [
      activeWorkflow?.id,
      onApplyCanvasGroups,
      onDataMutated,
      onFocusCanvasNodes,
      onOpenWorkflow,
      onPatchWorkflowRaw,
      onRefreshActiveWorkflow,
      onUndoCanvasGroups
    ]
  );

  const applyProposalAction = useCallback(
    async (
      messageId: string,
      actionIndex: number,
      chainCtx?: ChainedExecContext
    ): Promise<ChainedExecContext> => {
      const targetMsg = messagesRef.current.find(m => m.id === messageId);
      const action = targetMsg?.proposal?.actions[actionIndex];
      if (!action) return chainCtx || {};

      // Derive fallback chain context from any previously created workflow in this proposal
      const mergedChain: ChainedExecContext = { ...(chainCtx || {}) };
      if (!mergedChain.lastCreatedWorkflowId && targetMsg.proposal) {
        for (let i = 0; i < actionIndex; i++) {
          const prevCreated = targetMsg.proposal.createdWorkflowIds[i];
          const prevAct = targetMsg.proposal.actions[i];
          if (prevCreated && prevAct.type === 'CREATE_WORKFLOW') {
            mergedChain.lastCreatedWorkflowId = prevCreated;
            mergedChain.lastCreatedWorkflowName = prevAct.name;
          }
        }
      }

      setMessages(prev =>
        prev.map(m => {
          if (m.id !== messageId || !m.proposal) return m;
          const statuses = [...m.proposal.statuses];
          statuses[actionIndex] = 'applying';
          return { ...m, proposal: { ...m.proposal, statuses } };
        })
      );

      try {
        const res = await executeSingleAction(action, mergedChain);
        const nextChain: ChainedExecContext = { ...mergedChain };
        if (res.createdWorkflowId && action.type === 'CREATE_WORKFLOW') {
          nextChain.lastCreatedWorkflowId = res.createdWorkflowId;
          nextChain.lastCreatedWorkflowName = action.name;
          nextChain.lastCreatedRaw = res.createdRaw;
        }

        setMessages(prev =>
          prev.map(m => {
            if (m.id !== messageId || !m.proposal) return m;
            const statuses = [...m.proposal.statuses];
            const results = [...m.proposal.results];
            const createdWorkflowIds = [...m.proposal.createdWorkflowIds];
            const undoSnapshots = [...m.proposal.undoSnapshots];
            statuses[actionIndex] = 'applied';
            results[actionIndex] = res.summaryText;
            createdWorkflowIds[actionIndex] = res.createdWorkflowId;
            undoSnapshots[actionIndex] = res.undoSnapshot;
            return {
              ...m,
              proposal: {
                ...m.proposal,
                statuses,
                results,
                createdWorkflowIds,
                undoSnapshots
              }
            };
          })
        );
        return nextChain;
      } catch (err: unknown) {
        const errText = err instanceof Error ? err.message : '执行失败';
        setMessages(prev =>
          prev.map(m => {
            if (m.id !== messageId || !m.proposal) return m;
            const statuses = [...m.proposal.statuses];
            const results = [...m.proposal.results];
            statuses[actionIndex] = 'error';
            results[actionIndex] = errText;
            return { ...m, proposal: { ...m.proposal, statuses, results } };
          })
        );
        return mergedChain;
      }
    },
    [executeSingleAction]
  );

  const applyAllProposals = useCallback(
    async (messageId: string) => {
      const targetMsg = messagesRef.current.find(m => m.id === messageId);
      if (!targetMsg?.proposal) return;
      let chainCtx: ChainedExecContext = {};
      for (let i = 0; i < targetMsg.proposal.actions.length; i++) {
        const latestMsg = messagesRef.current.find(m => m.id === messageId);
        const currStatus = latestMsg?.proposal?.statuses[i];
        if (currStatus === 'pending' || currStatus === 'undone') {
          chainCtx = await applyProposalAction(messageId, i, chainCtx);
        }
      }
    },
    [applyProposalAction]
  );

  const undoProposalAction = useCallback(
    async (messageId: string, actionIndex: number) => {
      const targetMsg = messagesRef.current.find(m => m.id === messageId);
      const snap = targetMsg?.proposal?.undoSnapshots[actionIndex];
      if (!snap) return;

      let undoNote = '已撤销该操作';
      switch (snap.type) {
        case 'DELETE_WORKFLOW':
          await StorageService.deleteWorkflow(snap.workflowId);
          onDataMutated?.();
          undoNote = '已撤销创建并清理该工作流';
          break;
        case 'RESTORE_NOTE':
          await StorageService.saveWorkflowNote(snap.workflowId, snap.previousMarkdown);
          onDataMutated?.();
          if (snap.workflowId === activeWorkflow?.id) await onRefreshActiveWorkflow?.();
          undoNote = '已恢复修改前的备忘录内容';
          break;
        case 'RESTORE_TAGS':
          await StorageService.setWorkflowTags(snap.workflowId, snap.previousTags);
          onDataMutated?.();
          if (snap.workflowId === activeWorkflow?.id) await onRefreshActiveWorkflow?.();
          undoNote = '已恢复修改前的标签列表';
          break;
        case 'UNLINK_ASSET':
          await StorageService.unlinkAssetFromWorkflow(snap.workflowId, snap.assetId);
          if (snap.previousCoverId !== undefined) {
            await StorageService.setWorkflowCover(snap.workflowId, snap.previousCoverId || null);
          }
          onDataMutated?.();
          if (snap.workflowId === activeWorkflow?.id) await onRefreshActiveWorkflow?.();
          undoNote = '已解除该素材绑定';
          break;
        case 'UNDO_CANVAS_GROUPS':
          onUndoCanvasGroups?.();
          undoNote = '已撤回画布语义分组排版';
          break;
        case 'RESTORE_WORKFLOW_RAW': {
          const wf = await StorageService.getWorkflowById(snap.workflowId);
          if (wf) {
            const parsedPrev = JSON.parse(snap.previousRawJson) as ComfyWorkflowRaw;
            const { meta } = extractMetadata(parsedPrev);
            await StorageService.saveWorkflow({
              ...wf,
              rawJson: snap.previousRawJson,
              nodeCount: snap.previousNodeCount,
              linkCount: snap.previousLinkCount,
              modelInfo: snap.previousModelInfo,
              extractedMeta: meta,
              updatedAt: Date.now()
            });
            if (snap.workflowId === activeWorkflow?.id && onPatchWorkflowRaw) {
              onPatchWorkflowRaw(parsedPrev);
              await onRefreshActiveWorkflow?.();
            }
            onDataMutated?.();
          }
          undoNote = '已撤回工作流画布改写并恢复原始节点链路';
          break;
        }
      }

      setMessages(prev =>
        prev.map(m => {
          if (m.id !== messageId || !m.proposal) return m;
          const statuses = [...m.proposal.statuses];
          const results = [...m.proposal.results];
          statuses[actionIndex] = 'undone';
          results[actionIndex] = undoNote;
          return { ...m, proposal: { ...m.proposal, statuses, results } };
        })
      );
    },
    [activeWorkflow?.id, onDataMutated, onPatchWorkflowRaw, onRefreshActiveWorkflow, onUndoCanvasGroups]
  );

  const sendMessage = useCallback(
    async (userIntent: string, taskType: WorkflowAssistTaskType = 'product_command') => {
      const trimmed = userIntent.trim();
      if (!trimmed) return;

      abortCurrentTask();
      const controller = new AbortController();
      abortRef.current = controller;

      const userMsg: AgentMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        text: trimmed,
        createdAt: Date.now()
      };

      const profileObj = profiles.find(p => p.id === activeProfileId);
      const assistantMsgId = `msg_a_${Date.now() + 1}`;
      const initialAssistantMsg: AgentMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        stage: 'queued',
        stageMessage: '正在通过 Python 网关调度任务...',
        planSteps: [],
        toolTraces: [],
        profileName: profileObj?.displayName || activeProfileId,
        createdAt: Date.now()
      };

      setMessages(prev => [...prev, userMsg, initialAssistantMsg]);
      setIsStreaming(true);

      let shouldAutoApply = false;

      try {
        const workspaceCatalog = await buildWorkspaceCatalog();
        const snapshot =
          activeRaw && activeWorkflow
            ? serializeWorkflowSnapshot(activeRaw, {
                workflowId: activeWorkflow.id,
                workflowName: activeWorkflow.name,
                modelInfo: activeWorkflow.modelInfo
              })
            : undefined;

        const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        for await (const ev of pythonBackendClient.streamAssistTask(
          {
            requestId,
            workflowId: activeWorkflow?.id,
            taskType,
            profileId: activeProfileId,
            selectedNodeIds,
            snapshot,
            workspaceCatalog,
            userIntent: trimmed
          },
          controller.signal
        )) {
          if (controller.signal.aborted) break;

          setMessages(prev =>
            prev.map(m => {
              if (m.id !== assistantMsgId) return m;
              switch (ev.event) {
                case 'stage':
                  return { ...m, stage: ev.stage, stageMessage: ev.message };
                case 'plan':
                  return { ...m, planSteps: ev.steps };
                case 'plan_step_update':
                  return {
                    ...m,
                    planSteps: (m.planSteps || []).map(step =>
                      step.id === ev.stepId
                        ? { ...step, status: ev.status, detail: ev.detail ?? step.detail }
                        : step
                    )
                  };
                case 'tool_call':
                  return {
                    ...m,
                    toolTraces: [
                      ...(m.toolTraces || []),
                      { toolName: ev.toolName, detail: ev.detail }
                    ]
                  };
                case 'delta_text':
                  return { ...m, text: m.text + ev.text };
                case 'artifact': {
                  const targetMatchesActive =
                    activeRaw &&
                    'workflowId' in ev.artifact &&
                    ev.artifact.workflowId === activeWorkflow?.id;
                  const cleanArtifact = sanitizeRichArtifact(
                    targetMatchesActive ? activeRaw : null,
                    ev.artifact
                  );
                  return {
                    ...m,
                    artifacts: [...(m.artifacts || []), cleanArtifact]
                  };
                }
                case 'proposal': {
                  const targetIsActive =
                    activeRaw &&
                    ev.actions.some(
                      a => !('workflowId' in a) || !a.workflowId || a.workflowId === activeWorkflow?.id
                    );
                  const { validActions } = validateAndSanitizeProposal(
                    targetIsActive ? activeRaw : null,
                    ev.actions
                  );
                  if (executionModeRef.current === 'auto' && validActions.length > 0) {
                    shouldAutoApply = true;
                  }
                  return {
                    ...m,
                    proposal: {
                      summary: ev.summary,
                      actions: validActions,
                      statuses: validActions.map(() => 'pending'),
                      results: validActions.map(() => undefined),
                      createdWorkflowIds: validActions.map(() => undefined),
                      undoSnapshots: validActions.map(() => undefined)
                    }
                  };
                }
                case 'error':
                  return { ...m, error: ev.message };
                case 'done':
                  return { ...m, stage: 'completed', stageMessage: undefined };
                default:
                  return m;
              }
            })
          );
        }

        if (shouldAutoApply && !controller.signal.aborted) {
          await applyAllProposals(assistantMsgId);
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') {
          setMessages(prev =>
            prev.map(m =>
              m.id === assistantMsgId
                ? { ...m, stage: 'completed', stageMessage: '已中断执行' }
                : m
            )
          );
        } else {
          const errMsg = err instanceof Error ? err.message : '后端通信失败';
          setMessages(prev =>
            prev.map(m =>
              m.id === assistantMsgId
                ? { ...m, stage: 'completed', error: errMsg }
                : m
            )
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [
      abortCurrentTask,
      activeProfileId,
      activeRaw,
      activeWorkflow,
      applyAllProposals,
      buildWorkspaceCatalog,
      profiles,
      selectedNodeIds
    ]
  );

  const clearMessages = useCallback(() => {
    abortCurrentTask();
    setMessages([]);
  }, [abortCurrentTask]);

  return {
    profiles,
    activeProfileId,
    setActiveProfileId,
    executionMode,
    setExecutionMode,
    messages,
    isStreaming,
    sendMessage,
    abortCurrentTask,
    applyProposalAction,
    applyAllProposals,
    undoProposalAction,
    clearMessages
  };
}
