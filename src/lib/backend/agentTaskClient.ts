/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentTaskListResponse,
  AgentTaskProposalOutcomeStatus,
  AgentTaskRecord
} from './agentTaskProtocol';
import { apiFetch } from '../accessToken';

const ENV = (import.meta as unknown as { env?: Record<string, string> }).env || {};

function sanitizeApiBase(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1';
}

const API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);

export async function fetchAgentTasks(
  limit = 50,
  signal?: AbortSignal
): Promise<AgentTaskRecord[]> {
  const res = await apiFetch(
    `${API_BASE}/assistant/tasks?limit=${encodeURIComponent(String(limit))}`,
    {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal
    }
  );
  if (!res.ok) {
    throw new Error(`读取 Agent 任务状态失败 (HTTP ${res.status})`);
  }
  const payload = (await res.json()) as AgentTaskListResponse;
  return Array.isArray(payload.tasks) ? payload.tasks : [];
}

export async function fetchAgentTask(
  taskId: string,
  signal?: AbortSignal
): Promise<AgentTaskRecord | null> {
  const res = await apiFetch(
    `${API_BASE}/assistant/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`读取 Agent 任务详情失败 (HTTP ${res.status})`);
  }
  return (await res.json()) as AgentTaskRecord;
}

export interface PatchAgentTaskInput {
  proposalResult: {
    actionIndex: number;
    type: string;
    status: AgentTaskProposalOutcomeStatus;
    message?: string;
  };
}

export async function patchAgentTask(
  taskId: string,
  patch: PatchAgentTaskInput,
  signal?: AbortSignal
): Promise<AgentTaskRecord> {
  const res = await apiFetch(
    `${API_BASE}/assistant/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(patch),
      signal
    }
  );
  if (!res.ok) {
    let detail = `更新 Agent 任务状态失败 (HTTP ${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload.error) detail = payload.error;
    } catch {
      // Ignore malformed error body.
    }
    throw new Error(detail);
  }
  return (await res.json()) as AgentTaskRecord;
}
