/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../types/workflow';
import type { WorkflowTextAssetExcerpt } from '../../lib/backend';
import { StorageService } from '../../lib/storage';
import { apiFetch } from '../../lib/accessToken';
import type { AgentMessage } from '../useProductAgent';

const SESSION_STORAGE_KEY = 'flowlens_agent_sessions_v1';
const MAX_PERSISTED_SCOPES = 20;
const MAX_MESSAGES_PER_SCOPE = 30;
const MAX_TEXT_ASSET_EXCERPTS = 6;
const MAX_TEXT_ASSET_CHARS = 4000;

interface StoredScopeSession {
  updatedAt: number;
  messages: AgentMessage[];
}

function readAllStoredSessions(): Record<string, StoredScopeSession> {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredScopeSession>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function loadScopeMessages(scopeKey: string): AgentMessage[] {
  const all = readAllStoredSessions();
  const entry = all[scopeKey];
  if (!entry || !Array.isArray(entry.messages)) return [];
  return entry.messages.map(m => ({
    ...m,
    stage: m.stage && m.stage !== 'completed' ? 'completed' : m.stage,
    stageMessage: undefined
  }));
}

export function sanitizeMessageForStorage(msg: AgentMessage): AgentMessage {
  return {
    id: msg.id,
    role: msg.role,
    ...(msg.taskId ? { taskId: msg.taskId } : {}),
    text: (msg.text || '').slice(0, 6000),
    ...(msg.imageAttachments && msg.imageAttachments.length > 0
      ? {
          imageAttachments: msg.imageAttachments.slice(0, 3).map(img => ({
            id: img.id,
            name: img.name,
            mimeType: img.mimeType,
            source: img.source,
            // Avoid blowing localStorage quota with multi-hundred-KB base64 blobs
            dataUrl: img.dataUrl.length <= 45_000 ? img.dataUrl : ''
          }))
        }
      : {}),
    stage: 'completed',
    planSteps: msg.planSteps,
    toolTraces: msg.toolTraces?.slice(0, 12),
    artifacts: msg.artifacts?.slice(0, 4),
    // Strip heavy undoSnapshots & raw graph blobs from long-term localStorage to stay well below quota
    proposal: msg.proposal
      ? {
          summary: msg.proposal.summary,
          actions: msg.proposal.actions.map(act => {
            if (act.type === 'MODIFY_WORKFLOW_GRAPH') {
              return {
                ...act,
                patchedRaw: { nodes: [], links: [] } as unknown as ComfyWorkflowRaw
              };
            }
            if (act.type === 'CREATE_WORKFLOW') {
              return {
                ...act,
                rawWorkflow: { nodes: [], links: [] } as unknown as ComfyWorkflowRaw
              };
            }
            return act;
          }),
          statuses: msg.proposal.statuses.map((st, idx) => {
            const act = msg.proposal!.actions[idx];
            const isHeavyGraphAct =
              act.type === 'MODIFY_WORKFLOW_GRAPH' || act.type === 'CREATE_WORKFLOW';
            if (isHeavyGraphAct && (st === 'pending' || st === 'applying')) {
              return 'undone';
            }
            return st === 'applying' ? 'pending' : st;
          }),
          results: msg.proposal.results.map((res, idx) => {
            const st = msg.proposal!.statuses[idx];
            const act = msg.proposal!.actions[idx];
            const isHeavyGraphAct =
              act.type === 'MODIFY_WORKFLOW_GRAPH' || act.type === 'CREATE_WORKFLOW';
            if (isHeavyGraphAct && (st === 'pending' || st === 'applying')) {
              return '历史会话快照未缓存原始画布数据，如需应用请重新发起指令';
            }
            return res;
          }),
          createdWorkflowIds: msg.proposal.createdWorkflowIds,
          undoSnapshots: msg.proposal.actions.map(() => undefined)
        }
      : undefined,
    error: msg.error,
    errorCandidates: msg.errorCandidates,
    errorTaskCandidates: msg.errorTaskCandidates,
    errorTask: msg.errorTask,
    errorModelId: msg.errorModelId,
    errorModelName: msg.errorModelName,
    profileName: msg.profileName,
    createdAt: msg.createdAt
  };
}

export function persistScopeMessages(scopeKey: string, list: AgentMessage[]): void {
  try {
    const all = readAllStoredSessions();
    if (list.length === 0) {
      delete all[scopeKey];
    } else {
      all[scopeKey] = {
        updatedAt: Date.now(),
        messages: list.slice(-MAX_MESSAGES_PER_SCOPE).map(sanitizeMessageForStorage)
      };
    }

    // Evict oldest scopes beyond MAX_PERSISTED_SCOPES
    const entries = Object.entries(all).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    const trimmed = Object.fromEntries(entries.slice(0, MAX_PERSISTED_SCOPES));
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Loads persisted Agent conversation messages from the server SQLite workspace.
 * Returns null when the workspace is unavailable; localStorage remains the cache.
 */
export async function hydrateScopeMessagesFromWorkspace(
  scopeKey: string
): Promise<AgentMessage[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const res = await apiFetch(`/api/v1/storage/agent-sessions/${encodeURIComponent(scopeKey)}`, {
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { messages?: AgentMessage[] };
    if (!Array.isArray(data.messages) || data.messages.length === 0) return null;
    return data.messages.map(m => ({
      ...m,
      stage: m.stage && m.stage !== 'completed' ? 'completed' : m.stage,
      stageMessage: undefined
    }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mirrors sanitized conversation updates into the server SQLite workspace,
 * keeping browser localStorage as the instant local cache.
 */
export async function syncScopeMessagesToWorkspace(
  scopeKey: string,
  list: AgentMessage[]
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const sanitized = list.slice(-MAX_MESSAGES_PER_SCOPE).map(sanitizeMessageForStorage);
    await apiFetch(`/api/v1/storage/agent-sessions/${encodeURIComponent(scopeKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: sanitized }),
      signal: controller.signal
    });
  } catch {
    // Non-fatal; localStorage remains intact and the next sync retries.
  } finally {
    clearTimeout(timer);
  }
}

function decodeTextDataUrl(dataUrl: string): string | null {
  const b64Match = /^data:[^;]+;base64,(.+)$/i.exec(dataUrl.trim());
  if (b64Match) {
    try {
      const binary = atob(b64Match[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      return null;
    }
  }
  const plainMatch = /^data:text\/[^,]*,(.*)$/i.exec(dataUrl.trim());
  if (plainMatch) {
    try {
      return decodeURIComponent(plainMatch[1]);
    } catch {
      return plainMatch[1];
    }
  }
  return null;
}

/**
 * Loads lightweight text excerpts (.txt / .md / .csv / .yaml) linked to the active workflow
 * so the Agent's `read_workflow_text_assets` tool can inspect prompt libraries and parameter notes.
 */
export async function loadWorkflowTextAssetExcerpts(
  workflowId: string
): Promise<WorkflowTextAssetExcerpt[]> {
  try {
    const rows = await StorageService.getWorkflowAssets(workflowId);
    const excerpts: WorkflowTextAssetExcerpt[] = [];
    for (const row of rows) {
      if (excerpts.length >= MAX_TEXT_ASSET_EXCERPTS) break;
      const nameLower = row.asset.name.toLowerCase();
      const mimeLower = (row.asset.mimeType || '').toLowerCase();
      const isText =
        mimeLower.startsWith('text/') ||
        nameLower.endsWith('.txt') ||
        nameLower.endsWith('.md') ||
        nameLower.endsWith('.csv') ||
        nameLower.endsWith('.yaml') ||
        nameLower.endsWith('.yml');
      if (!isText) continue;

      let content: string | null = null;
      if (row.asset.dataUrl?.startsWith('data:')) {
        content = decodeTextDataUrl(row.asset.dataUrl);
      } else if (row.asset.dataUrl?.startsWith('/api/')) {
        try {
          const res = await fetch(row.asset.dataUrl);
          if (res.ok) {
            content = await res.text();
          }
        } catch {
          // Non-fatal fallback (server tool can also read directly from SQLite disk)
        }
      }

      if (content && content.trim()) {
        excerpts.push({
          id: row.asset.id,
          name: row.asset.name,
          assetType: row.link.assetType,
          mimeType: row.asset.mimeType,
          content: content.trim().slice(0, MAX_TEXT_ASSET_CHARS)
        });
      }
    }
    return excerpts;
  } catch {
    return [];
  }
}
