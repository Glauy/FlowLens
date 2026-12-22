/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  BackendAgentProfile,
  pythonBackendClient,
  serializeWorkflowSnapshot,
  WorkflowAssistTaskType
} from '../lib/backend';
import { StorageService } from '../lib/storage';
import { getStoredPreferences } from '../lib/preferences';
import {
  hydrateScopeMessagesFromWorkspace,
  loadScopeMessages,
  loadWorkflowTextAssetExcerpts,
  persistScopeMessages,
  syncScopeMessagesToWorkspace
} from './agent/agentSessionStore';
import {
  ActionExecStatus,
  AgentExecutionMode,
  AgentMessage,
  AgentProposalState,
  AgentToolTrace,
  ChainedExecContext,
  FocusNodesOptions,
  SendMessageOptions,
  UndoSnapshot,
  UseProductAgentOptions
} from './agent/agentTypes';
import { patchAgentTask } from '../lib/backend/agentTaskClient';
import { buildPeerWorkflowsPayload, buildWorkspaceCatalogPayload } from './agent/agentContextBuilder';
import { executeSingleProposalAction, undoProposalSnapshot } from './agent/agentActionExecutor';
import {
  applyAgentStreamEventToMessage,
  buildConversationHistoryPayload
} from './agent/agentStreamReducer';

export type {
  ActionExecStatus,
  AgentExecutionMode,
  AgentToolTrace,
  UndoSnapshot,
  AgentProposalState,
  AgentMessage,
  FocusNodesOptions,
  SendMessageOptions,
  UseProductAgentOptions
};

function syncTaskProposalOutcome(
  taskId: string | undefined,
  actionIndex: number,
  type: string,
  status: 'applied' | 'undone' | 'error',
  message?: string
): void {
  if (!taskId) return;
  void patchAgentTask(taskId, {
    proposalResult: {
      actionIndex,
      type,
      status,
      ...(message ? { message } : {})
    }
  }).catch(() => {
    // Task state sync is best-effort; proposal execution already succeeded.
  });
}

export function useProductAgent({
  activeView,
  activeWorkflow,
  activeRaw,
  selectedNodeIds = [],
  onOpenWorkflow,
  onDataMutated,
  onApplyCanvasGroups,
  onDeferCanvasGroups,
  onUndoCanvasGroups,
  onFocusCanvasNodes,
  onPatchWorkflowRaw,
  onRefreshActiveWorkflow
}: UseProductAgentOptions) {
  const scopeKey = activeWorkflow?.id ? `workflow:${activeWorkflow.id}` : 'library';
  const [profiles, setProfiles] = useState<BackendAgentProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>(
    () => getStoredPreferences().defaultAssistantProfileId || 'pi-comfy-copilot'
  );
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(
    () => getStoredPreferences().defaultExecutionMode || 'confirm'
  );
  const [messages, setMessages] = useState<AgentMessage[]>(() => loadScopeMessages(scopeKey));
  const [isStreaming, setIsStreaming] = useState(false);
  const [hydratedScopeKey, setHydratedScopeKey] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scopeKeyRef = useRef<string>(scopeKey);
  const messagesRef = useRef<AgentMessage[]>(messages);
  messagesRef.current = messages;

  const executionModeRef = useRef<AgentExecutionMode>(executionMode);
  executionModeRef.current = executionMode;

  useEffect(() => {
    if (scopeKeyRef.current !== scopeKey) {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
        setIsStreaming(false);
      }
      scopeKeyRef.current = scopeKey;
      setMessages(loadScopeMessages(scopeKey));
    }

    let cancelled = false;
    setHydratedScopeKey(null);
    void hydrateScopeMessagesFromWorkspace(scopeKey)
      .then(remoteMessages => {
        if (cancelled || scopeKeyRef.current !== scopeKey || !remoteMessages) return;
        setMessages(prev => (prev.length === 0 ? remoteMessages : prev));
      })
      .finally(() => {
        if (cancelled || scopeKeyRef.current !== scopeKey) return;
        // Only after the remote probe finishes may local state be mirrored back,
        // otherwise an empty local cache would erase server-stored history.
        setHydratedScopeKey(scopeKey);
      });
    return () => {
      cancelled = true;
    };
  }, [scopeKey]);

  useEffect(() => {
    if (isStreaming || hydratedScopeKey !== scopeKey) return;
    persistScopeMessages(scopeKey, messages);
    void syncScopeMessagesToWorkspace(scopeKey, messages);
  }, [scopeKey, messages, isStreaming, hydratedScopeKey]);

  useEffect(() => {
    const syncPrefs = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          defaultAssistantProfileId?: string;
          defaultExecutionMode?: AgentExecutionMode;
        }>
      ).detail;
      if (detail?.defaultAssistantProfileId) {
        setActiveProfileId(detail.defaultAssistantProfileId);
      }
      if (detail?.defaultExecutionMode) {
        setExecutionMode(detail.defaultExecutionMode);
      }
    };
    window.addEventListener('flowlens:preferences-change', syncPrefs);
    return () => window.removeEventListener('flowlens:preferences-change', syncPrefs);
  }, []);

  const refreshProfiles = useCallback(async () => {
    try {
      const list = await pythonBackendClient.listAssistantProfiles();
      if (list.length === 0) return;
      setProfiles(list);
      const storedProfile = getStoredPreferences().defaultAssistantProfileId;
      setActiveProfileId(prev => {
        if (prev && list.some(p => p.id === prev)) return prev;
        const matched = list.find(p => p.id === storedProfile);
        const def = matched || list.find(p => p.isDefault) || list[0];
        return def.id;
      });
    } catch {
      // Handled by caller or automatic boot retry
    }
  }, []);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    const load = async (attempt: number) => {
      try {
        const list = await pythonBackendClient.listAssistantProfiles();
        if (!active) return;
        if (list.length > 0) {
          setProfiles(list);
          const storedProfile = getStoredPreferences().defaultAssistantProfileId;
          const matched = list.find(p => p.id === storedProfile);
          const def = matched || list.find(p => p.isDefault) || list[0];
          setActiveProfileId(def.id);
          return;
        }
      } catch {
        // Retry once if server is still warming up right after a restart
      }
      if (active && attempt < 2) {
        retryTimer = window.setTimeout(() => {
          void load(attempt + 1);
        }, 1200);
      }
    };
    void load(0);
    return () => {
      active = false;
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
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

  const applyProposalAction = useCallback(
    async (
      messageId: string,
      actionIndex: number,
      chainCtx?: ChainedExecContext
    ): Promise<ChainedExecContext> => {
      const targetMsg = messagesRef.current.find(m => m.id === messageId);
      const action = targetMsg?.proposal?.actions[actionIndex];
      if (!action) return chainCtx || {};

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
        const res = await executeSingleProposalAction(
          action,
          {
            activeWorkflowId: activeWorkflow?.id,
            onOpenWorkflow,
            onDataMutated,
            onApplyCanvasGroups,
            onDeferCanvasGroups,
            onUndoCanvasGroups,
            onFocusCanvasNodes,
            onPatchWorkflowRaw,
            onRefreshActiveWorkflow
          },
          mergedChain
        );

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
        syncTaskProposalOutcome(
          targetMsg.taskId,
          actionIndex,
          action.type,
          'applied',
          res.summaryText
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
        syncTaskProposalOutcome(
          targetMsg.taskId,
          actionIndex,
          action.type,
          'error',
          errText
        );
        return mergedChain;
      }
    },
    [
      activeWorkflow?.id,
      onApplyCanvasGroups,
      onDeferCanvasGroups,
      onDataMutated,
      onFocusCanvasNodes,
      onOpenWorkflow,
      onPatchWorkflowRaw,
      onRefreshActiveWorkflow,
      onUndoCanvasGroups
    ]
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

      let undoNote: string;
      try {
        undoNote = await undoProposalSnapshot(snap, {
          activeWorkflowId: activeWorkflow?.id,
          onDataMutated,
          onPatchWorkflowRaw,
          onRefreshActiveWorkflow,
          onUndoCanvasGroups
        });
      } catch (err: unknown) {
        const errText = err instanceof Error ? err.message : '撤销失败，请重试';
        setMessages(prev =>
          prev.map(m => {
            if (m.id !== messageId || !m.proposal) return m;
            const results = [...m.proposal.results];
            results[actionIndex] = `撤销失败：${errText}`;
            return { ...m, proposal: { ...m.proposal, results } };
          })
        );
        return;
      }

      setMessages(prev =>
        prev.map(m => {
          if (m.id !== messageId || !m.proposal) return m;
          const statuses = [...m.proposal.statuses];
          const results = [...m.proposal.results];
          const createdWorkflowIds = [...m.proposal.createdWorkflowIds];
          statuses[actionIndex] = 'undone';
          results[actionIndex] = undoNote;
          if (snap.type === 'DELETE_WORKFLOW') {
            // The workflow no longer exists; never let downstream $LAST_CREATED_WORKFLOW
            // chains resolve to this deleted ID.
            createdWorkflowIds[actionIndex] = undefined;
          }
          return { ...m, proposal: { ...m.proposal, statuses, results, createdWorkflowIds } };
        })
      );
      const actionType = targetMsg?.proposal?.actions[actionIndex]?.type;
      if (actionType) {
        syncTaskProposalOutcome(
          targetMsg?.taskId,
          actionIndex,
          actionType,
          'undone',
          undoNote
        );
      }
    },
    [activeWorkflow?.id, onDataMutated, onPatchWorkflowRaw, onRefreshActiveWorkflow, onUndoCanvasGroups]
  );

  const sendMessage = useCallback(
    async (
      userIntent: string,
      taskType: WorkflowAssistTaskType = 'product_command',
      options?: SendMessageOptions
    ) => {
      const trimmed = userIntent.trim();
      const attachedImages = (options?.imageAttachments || []).slice(0, 3);
      const effectiveIntent =
        trimmed ||
        (attachedImages.length > 0
          ? '请结合当前工作流排查附带图片中的出图瑕疵或报错原因，定位问题节点并给出可一键应用的修复建议。'
          : '');
      if (!effectiveIntent) return;

      abortCurrentTask();
      const controller = new AbortController();
      abortRef.current = controller;
      const requestScopeKey = scopeKeyRef.current;

      const conversationHistory = buildConversationHistoryPayload(messagesRef.current);

      const userMsg: AgentMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        text: effectiveIntent,
        ...(attachedImages.length > 0 ? { imageAttachments: attachedImages } : {}),
        createdAt: Date.now()
      };

      const profileObj = profiles.find(p => p.id === activeProfileId);
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const assistantMsgId = `msg_a_${Date.now() + 1}`;
      const initialAssistantMsg: AgentMessage = {
        id: assistantMsgId,
        role: 'assistant',
        taskId: requestId,
        text: '',
        stage: 'queued',
        stageMessage: '正在调度服务端智能助手...',
        planSteps: [],
        toolTraces: [],
        profileName:
          profileObj?.displayName ||
          (activeProfileId === 'fast-structured-agent'
            ? '快速结构化分析助手'
            : 'Pi 工作流工程副驾'),
        createdAt: Date.now()
      };

      setMessages(prev => [...prev, userMsg, initialAssistantMsg]);
      setIsStreaming(true);

      let shouldAutoApply = false;

      try {
        const [workspaceCatalog, peerWorkflows, workflowNote, workflowTextAssets] = await Promise.all([
          buildWorkspaceCatalogPayload(activeView, activeWorkflow?.id),
          buildPeerWorkflowsPayload(
            taskType,
            effectiveIntent,
            Boolean(activeWorkflow),
            options?.targetWorkflowIds
          ),
          activeWorkflow ? StorageService.getWorkflowNote(activeWorkflow.id) : Promise.resolve(undefined),
          activeWorkflow ? loadWorkflowTextAssetExcerpts(activeWorkflow.id) : Promise.resolve([])
        ]);
        const snapshot =
          activeRaw && activeWorkflow
            ? serializeWorkflowSnapshot(activeRaw, {
                workflowId: activeWorkflow.id,
                workflowName: activeWorkflow.name,
                modelInfo: activeWorkflow.modelInfo
              })
            : undefined;

        const effectiveSelectedNodeIds =
          options?.overrideSelectedNodeIds && options.overrideSelectedNodeIds.length > 0
            ? options.overrideSelectedNodeIds
            : selectedNodeIds;

        for await (const ev of pythonBackendClient.streamAssistTask(
          {
            requestId,
            workflowId: activeWorkflow?.id,
            taskType,
            profileId: activeProfileId,
            selectedNodeIds: effectiveSelectedNodeIds,
            snapshot,
            activeRawWorkflow: activeRaw || undefined,
            peerWorkflows,
            workspaceCatalog,
            userIntent: effectiveIntent,
            ...(attachedImages.length > 0 ? { imageAttachments: attachedImages } : {}),
            ...(conversationHistory.length > 0 ? { conversationHistory } : {}),
            ...(workflowNote && workflowNote.trim() ? { workflowNote } : {}),
            ...(workflowTextAssets.length > 0 ? { workflowTextAssets } : {}),
            ...(getStoredPreferences().comfyUiUrl.trim()
              ? { comfyUiUrl: getStoredPreferences().comfyUiUrl.trim() }
              : {}),
            ...(options?.targetWorkflowIds && options.targetWorkflowIds.length > 0
              ? { targetWorkflowIds: options.targetWorkflowIds }
              : {}),
            ...(options?.workflowOverride
              ? { workflowOverride: options.workflowOverride }
              : {})
          },
          controller.signal
        )) {
          if (controller.signal.aborted || scopeKeyRef.current !== requestScopeKey) break;

          setMessages(prev =>
            prev.map(m =>
              m.id !== assistantMsgId
                ? m
                : applyAgentStreamEventToMessage(m, ev, {
                    activeRaw: activeRaw ?? null,
                    activeWorkflowId: activeWorkflow?.id,
                    executionMode: executionModeRef.current,
                    onFlagAutoApply: () => {
                      shouldAutoApply = true;
                    }
                  })
            )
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
              m.id === assistantMsgId ? { ...m, stage: 'completed', error: errMsg } : m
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
    [abortCurrentTask, activeProfileId, activeRaw, activeView, activeWorkflow, applyAllProposals, profiles, selectedNodeIds]
  );

  const clearMessages = useCallback(() => {
    abortCurrentTask();
    setMessages([]);
    persistScopeMessages(scopeKeyRef.current, []);
  }, [abortCurrentTask]);

  return {
    profiles,
    refreshProfiles,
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
