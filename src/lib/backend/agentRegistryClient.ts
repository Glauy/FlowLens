/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentObservabilityConfig,
  AgentObservabilityState,
  AgentRegistryReleaseState,
  AgentRegistrySnapshot,
  AgentSkillRecord,
  PromptTemplateId,
  PromptTemplateRecord
} from './agentRegistryProtocol';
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

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    return body.error || body.message || `${fallback} (${res.status})`;
  } catch {
    return `${fallback} (${res.status})`;
  }
}

export async function fetchAgentRegistry(signal?: AbortSignal): Promise<AgentRegistrySnapshot> {
  const res = await apiFetch(`${API_BASE}/assistant/registry`, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '无法加载 Agent 治理注册中心'));
  }
  return (await res.json()) as AgentRegistrySnapshot;
}

export async function savePromptPolicy(
  id: PromptTemplateId,
  policy: string
): Promise<PromptTemplateRecord> {
  const res = await apiFetch(`${API_BASE}/assistant/prompts/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ policy })
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '保存系统提示词策略失败'));
  }
  return (await res.json()) as PromptTemplateRecord;
}

export async function resetPromptTemplate(id: PromptTemplateId): Promise<PromptTemplateRecord> {
  const res = await apiFetch(`${API_BASE}/assistant/prompts/${encodeURIComponent(id)}/reset`, {
    method: 'POST',
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '恢复默认提示词策略失败'));
  }
  return (await res.json()) as PromptTemplateRecord;
}

export async function saveAgentSkill(
  id: string,
  patch: { enabled?: boolean; triggers?: string[]; instructions?: string }
): Promise<AgentSkillRecord> {
  const res = await apiFetch(`${API_BASE}/assistant/skills/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(patch)
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '保存领域 Skill 失败'));
  }
  return (await res.json()) as AgentSkillRecord;
}

export async function resetAgentSkill(id: string): Promise<AgentSkillRecord> {
  const res = await apiFetch(`${API_BASE}/assistant/skills/${encodeURIComponent(id)}/reset`, {
    method: 'POST',
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '恢复默认 Skill 失败'));
  }
  return (await res.json()) as AgentSkillRecord;
}

export async function fetchAgentReleases(
  signal?: AbortSignal
): Promise<AgentRegistryReleaseState> {
  const res = await apiFetch(`${API_BASE}/assistant/releases`, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '无法读取发布版本'));
  }
  return (await res.json()) as AgentRegistryReleaseState;
}

export async function publishAgentRelease(
  label?: string
): Promise<AgentRegistryReleaseState> {
  const res = await apiFetch(`${API_BASE}/assistant/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ...(label && label.trim() ? { label: label.trim() } : {}) })
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '发布注册中心失败'));
  }
  return (await res.json()) as AgentRegistryReleaseState;
}

export async function rollbackAgentRelease(
  releaseId: string
): Promise<AgentRegistryReleaseState & { rolledBackTo?: string }> {
  const res = await apiFetch(
    `${API_BASE}/assistant/releases/${encodeURIComponent(releaseId)}/rollback`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' }
    }
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '回滚注册中心失败'));
  }
  return (await res.json()) as AgentRegistryReleaseState & { rolledBackTo?: string };
}

export async function fetchAgentObservability(
  signal?: AbortSignal
): Promise<AgentObservabilityState> {
  const res = await apiFetch(`${API_BASE}/assistant/observability`, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '无法读取观测配置'));
  }
  return (await res.json()) as AgentObservabilityState;
}

export async function updateAgentObservability(
  config: Partial<AgentObservabilityConfig>
): Promise<AgentObservabilityState> {
  const res = await apiFetch(`${API_BASE}/assistant/observability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ config })
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '保存观测配置失败'));
  }
  return (await res.json()) as AgentObservabilityState;
}
