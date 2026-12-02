/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ComfyWorkflowRaw,
  Tag,
  WorkflowRecord
} from '../types/workflow';
import {
  BackendAgentProfile,
  BackendAssistStage,
  CompactWorkflowRef,
  pythonBackendClient,
  serializeWorkflowSnapshot,
  validateAndSanitizeProposal,
  WorkflowAssistTaskType,
  WorkflowProposalAction,
  WorkspaceCatalogSummary
} from '../lib/backend';
import { StorageService } from '../lib/storage';
import { parseComfyUIWorkflow } from '../lib/parser';
import { computeSmartLayout } from '../lib/layout';
import { SemanticGroupAssignment } from '../lib/workflowOrganizer';

export type ActionExecStatus = 'pending' | 'applying' | 'applied' | 'error';

export interface AgentToolTrace {
  toolName: string;
  detail: string;
}

export interface AgentProposalState {
  summary?: string;
  actions: WorkflowProposalAction[];
  statuses: ActionExecStatus[];
  results: (string | undefined)[];
  createdWorkflowIds: (string | undefined)[];
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  stage?: BackendAssistStage;
  stageMessage?: string;
  toolTraces?: AgentToolTrace[];
  proposal?: AgentProposalState;
  error?: string;
  profileName?: string;
  createdAt: number;
}

export interface UseProductAgentOptions {
  activeView: 'library' | 'assets' | 'starred' | 'canvas';
  activeWorkflow?: WorkflowRecord | null;
  activeRaw?: ComfyWorkflowRaw | null;
  onOpenWorkflow: (workflowId: string) => void;
  onDataMutated?: () => void;
  onApplyCanvasGroups?: (assignments: SemanticGroupAssignment[]) => void;
  onFocusCanvasNodes?: (nodeIds: string[]) => void;
  onRefreshActiveWorkflow?: () => void | Promise<void>;
}

export function useProductAgent({
  activeView,
  activeWorkflow,
  activeRaw,
  onOpenWorkflow,
  onDataMutated,
  onApplyCanvasGroups,
  onFocusCanvasNodes,
  onRefreshActiveWorkflow
}: UseProductAgentOptions) {
  const [profiles, setProfiles] = useState<BackendAgentProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('opencode-product-copilot');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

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
        const wfTags = await StorageService.getWorkflowTags(wf.id);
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
        toolTraces: [],
        profileName: profileObj?.displayName || activeProfileId,
        createdAt: Date.now()
      };

      setMessages(prev => [...prev, userMsg, initialAssistantMsg]);
      setIsStreaming(true);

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
                  return {
                    ...m,
                    proposal: {
                      summary: ev.summary,
                      actions: validActions,
                      statuses: validActions.map(() => 'pending'),
                      results: validActions.map(() => undefined),
                      createdWorkflowIds: validActions.map(() => undefined)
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
    [abortCurrentTask, activeProfileId, activeRaw, activeWorkflow, buildWorkspaceCatalog, profiles]
  );

  const executeSingleAction = useCallback(
    async (
      action: WorkflowProposalAction
    ): Promise<{ summaryText: string; createdWorkflowId?: string }> => {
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
          const mergedTags = [...(action.tags || []), ...suggestedTags.map(s => ({ category: s.categoryKey, name: s.tagName }))];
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
            createdWorkflowId: record.id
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
          return { summaryText: `已保存分析报告至《${action.workflowName || '当前工作流'}》备忘录` };
        }

        case 'SUGGEST_TAGS': {
          const targetId = action.workflowId || activeWorkflow?.id;
          if (!targetId) throw new Error('未指定目标工作流');

          const [allCats, allTags, existingWfTags] = await Promise.all([
            StorageService.getAllCategories(),
            StorageService.getAllTags(),
            StorageService.getWorkflowTags(targetId)
          ]);

          const tagLinks = existingWfTags.map(wt => ({
            tagId: wt.tag.id,
            isAutoDetected: wt.isAutoDetected
          }));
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
                : '推荐标签已全部存在，无需重复添加'
          };
        }

        case 'LINK_ASSET': {
          if (action.setAsCover) {
            await StorageService.setWorkflowCover(action.workflowId, action.assetId);
          }
          if (action.nodeId) {
            await StorageService.bindAssetToNode(
              action.workflowId,
              action.assetId,
              action.nodeId,
              action.paramName
            );
          } else if (!action.setAsCover) {
            const existing = await StorageService.getWorkflowAssets(action.workflowId);
            await StorageService.linkAssetToWorkflow({
              workflowId: action.workflowId,
              assetId: action.assetId,
              assetType: action.assetType,
              caption: action.caption || '',
              order: existing.length + 1
            });
          }

          onDataMutated?.();
          if (action.workflowId === activeWorkflow?.id) {
            await onRefreshActiveWorkflow?.();
          }
          return {
            summaryText: action.nodeId
              ? `已将「${action.assetName}」绑定到《${action.workflowName}》的 #${action.nodeId} 节点`
              : `已将「${action.assetName}」关联到《${action.workflowName}》`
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
          return { summaryText: `已在画布生成 ${action.assignments.length} 个语义阶段分组并防重叠重排` };
        }

        case 'FOCUS_NODES': {
          if (onFocusCanvasNodes && action.nodeIds.length > 0) {
            onFocusCanvasNodes(action.nodeIds);
            return { summaryText: `已在画布居中高亮节点 #${action.nodeIds.join(', #')}` };
          }
          if (action.workflowId) {
            onOpenWorkflow(action.workflowId);
          }
          return { summaryText: '已定位目标节点' };
        }

        case 'OPEN_WORKFLOW': {
          onOpenWorkflow(action.workflowId);
          return { summaryText: `已打开工作流《${action.workflowName}》` };
        }
      }
    },
    [
      activeWorkflow?.id,
      onApplyCanvasGroups,
      onDataMutated,
      onFocusCanvasNodes,
      onOpenWorkflow,
      onRefreshActiveWorkflow
    ]
  );

  const applyProposalAction = useCallback(
    async (messageId: string, actionIndex: number) => {
      const targetMsg = messages.find(m => m.id === messageId);
      const action = targetMsg?.proposal?.actions[actionIndex];
      if (!action) return;

      setMessages(prev =>
        prev.map(m => {
          if (m.id !== messageId || !m.proposal) return m;
          const statuses = [...m.proposal.statuses];
          statuses[actionIndex] = 'applying';
          return { ...m, proposal: { ...m.proposal, statuses } };
        })
      );

      try {
        const res = await executeSingleAction(action);
        setMessages(prev =>
          prev.map(m => {
            if (m.id !== messageId || !m.proposal) return m;
            const statuses = [...m.proposal.statuses];
            const results = [...m.proposal.results];
            const createdWorkflowIds = [...m.proposal.createdWorkflowIds];
            statuses[actionIndex] = 'applied';
            results[actionIndex] = res.summaryText;
            createdWorkflowIds[actionIndex] = res.createdWorkflowId;
            return {
              ...m,
              proposal: { ...m.proposal, statuses, results, createdWorkflowIds }
            };
          })
        );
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
      }
    },
    [executeSingleAction, messages]
  );

  const applyAllProposals = useCallback(
    async (messageId: string) => {
      const targetMsg = messages.find(m => m.id === messageId);
      if (!targetMsg?.proposal) return;
      for (let i = 0; i < targetMsg.proposal.actions.length; i++) {
        if (targetMsg.proposal.statuses[i] === 'pending') {
          await applyProposalAction(messageId, i);
        }
      }
    },
    [applyProposalAction, messages]
  );

  const clearMessages = useCallback(() => {
    abortCurrentTask();
    setMessages([]);
  }, [abortCurrentTask]);

  return {
    profiles,
    activeProfileId,
    setActiveProfileId,
    messages,
    isStreaming,
    sendMessage,
    abortCurrentTask,
    applyProposalAction,
    applyAllProposals,
    clearMessages
  };
}
