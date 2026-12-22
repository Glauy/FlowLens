/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode, ComfyWorkflowRaw } from '../../types/workflow';
import { SemanticGroupAssignment } from '../workflowOrganizer/organizerTypes';
import { apiFetch } from '../accessToken';

export type LlmProviderId = 'gemini' | 'deepseek' | 'glm' | 'opencode' | 'openai_compatible';

export interface LlmModelOption {
  id: string;
  label: string;
  description?: string;
}

export interface LlmProviderPublicInfo {
  id: LlmProviderId;
  displayName: string;
  protocol: 'gemini-sdk' | 'openai-chat' | 'opencode-gateway';
  defaultModel: string;
  models: LlmModelOption[];
  envKeyName: string;
  configured: boolean;
  isDefault: boolean;
}

export interface LlmProvidersResponse {
  defaultProviderId: LlmProviderId;
  providers: LlmProviderPublicInfo[];
}

export interface OrganizeWorkflowLlmResponse {
  workflowSummary: string;
  groups: Array<SemanticGroupAssignment & { rationale?: string }>;
  providerId: LlmProviderId;
  model: string;
  durationMs: number;
}

const LEGACY_PREF_STORAGE_KEY = 'flowlens_llm_provider_pref';
export const LLM_PREF_EVENT = 'flowlens:llm-pref-change';

export interface LlmProviderPreference {
  providerId?: LlmProviderId;
  model?: string;
}

/**
 * Ephemeral in-memory session selection hydrated strictly from the server
 * (`/api/llm/providers`). The browser never stores LLM provider catalogs or credentials.
 */
let sessionLlmSelection: LlmProviderPreference = {};
let cachedServerCatalog: LlmProvidersResponse | null = null;

function purgeLegacyLocalLlmPreference(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LEGACY_PREF_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function loadLlmProviderPreference(): LlmProviderPreference {
  purgeLegacyLocalLlmPreference();
  return { ...sessionLlmSelection };
}

export function getCachedServerLlmCatalog(): LlmProvidersResponse | null {
  return cachedServerCatalog;
}

export function saveLlmProviderPreference(pref: LlmProviderPreference): void {
  purgeLegacyLocalLlmPreference();
  sessionLlmSelection = { ...pref };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LLM_PREF_EVENT, { detail: { ...sessionLlmSelection } }));
  }
}

function hydrateSelectionFromServer(data: LlmProvidersResponse): void {
  cachedServerCatalog = data;
  if (!Array.isArray(data.providers) || data.providers.length === 0) return;

  const existing = data.providers.find(p => p.id === sessionLlmSelection.providerId);
  const serverDefault =
    data.providers.find(p => p.id === data.defaultProviderId) || data.providers[0];
  // Prefer an explicitly selected provider only when it is actually configured;
  // otherwise fall back to any configured provider before showing an unusable default.
  const target =
    (existing?.configured ? existing : null) ||
    data.providers.find(p => p.configured) ||
    existing ||
    serverDefault;
  if (!target) return;

  const validModel =
    existing && target.models.some(m => m.id === sessionLlmSelection.model)
      ? sessionLlmSelection.model
      : target.defaultModel;

  const changed =
    sessionLlmSelection.providerId !== target.id || sessionLlmSelection.model !== validModel;
  sessionLlmSelection = { providerId: target.id, model: validModel };

  if (changed && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LLM_PREF_EVENT, { detail: { ...sessionLlmSelection } }));
  }
}

function resolveWirelessSetGetKey(node: ComfyNode): { kind: 'set' | 'get'; key: string } | null {
  const type = (node.type || '').toLowerCase();
  const isSet = type === 'setnode' || type === 'easy setnode' || /^set_?node/.test(type);
  const isGet = type === 'getnode' || type === 'easy getnode' || /^get_?node/.test(type);
  if (!isSet && !isGet) return null;

  const val = Array.isArray(node.widgets_values) ? String(node.widgets_values[0] || '').trim() : '';
  const fallback = (node.title || '').replace(/^(Set_|Get_|Set\s+|Get\s+)/i, '').trim();
  const key = (val || fallback).toLowerCase();
  if (!key) return null;
  return { kind: isSet ? 'set' : 'get', key };
}

function summarizeWidgetValues(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const hints: string[] = [];
  for (const val of values) {
    if (typeof val === 'string') {
      const cleaned = val.replace(/\s+/g, ' ').trim();
      if (cleaned && cleaned !== 'randomize' && cleaned !== 'fixed') {
        hints.push(cleaned.length > 140 ? `${cleaned.slice(0, 140)}...` : cleaned);
      }
    } else if (typeof val === 'number' || typeof val === 'boolean') {
      hints.push(String(val));
    }
    if (hints.length >= 6) break;
  }
  return hints;
}

export function serializeWorkflowForLlm(
  raw: ComfyWorkflowRaw,
  meta?: { workflowId?: string; workflowName?: string; modelInfo?: string }
) {
  const nodeIds = new Set((raw.nodes || []).map(n => String(n.id)));
  const nodes = (raw.nodes || []).map(n => ({
    id: String(n.id),
    type: n.type || 'Unknown',
    title: n.title && n.title !== n.type ? n.title : undefined,
    inputs: (n.inputs || []).map(i => `${i.name}:${i.type}`).slice(0, 10),
    outputs: (n.outputs || []).map(o => `${o.name}:${o.type}`).slice(0, 10),
    widgetHints: summarizeWidgetValues(n.widgets_values)
  }));

  const links: Array<{ from: string; to: string; type?: string }> = [];
  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const from = String(link[1]);
    const to = String(link[3]);
    if (from === to || !nodeIds.has(from) || !nodeIds.has(to)) continue;
    links.push({
      from,
      to,
      type: link[5] ? String(link[5]) : undefined
    });
  }

  const setNodes = new Map<string, string[]>();
  const getNodes = new Map<string, string[]>();
  (raw.nodes || []).forEach(n => {
    const sg = resolveWirelessSetGetKey(n);
    if (!sg) return;
    const id = String(n.id);
    const map = sg.kind === 'set' ? setNodes : getNodes;
    if (!map.has(sg.key)) map.set(sg.key, []);
    map.get(sg.key)!.push(id);
  });
  setNodes.forEach((sets, key) => {
    const gets = getNodes.get(key);
    if (!gets) return;
    sets.forEach(sId => {
      gets.forEach(gId => {
        if (sId !== gId) {
          links.push({ from: sId, to: gId, type: `WIRELESS:${key}` });
        }
      });
    });
  });

  return {
    ...(meta?.workflowId ? { workflowId: meta.workflowId } : {}),
    workflowName: meta?.workflowName,
    modelInfo: meta?.modelInfo,
    nodes,
    links
  };
}

export async function fetchLlmProviders(): Promise<LlmProvidersResponse> {
  purgeLegacyLocalLlmPreference();
  const res = await apiFetch('/api/llm/providers', {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    throw new Error(`无法获取服务端模型配置 (${res.status})`);
  }
  const data = (await res.json()) as LlmProvidersResponse;
  hydrateSelectionFromServer(data);
  return data;
}

export async function requestLlmWorkflowOrganize(
  raw: ComfyWorkflowRaw,
  options?: {
    workflowId?: string;
    workflowName?: string;
    modelInfo?: string;
    providerId?: LlmProviderId;
    model?: string;
    signal?: AbortSignal;
  }
): Promise<OrganizeWorkflowLlmResponse> {
  const workflowSummary = serializeWorkflowForLlm(raw, {
    workflowId: options?.workflowId,
    workflowName: options?.workflowName,
    modelInfo: options?.modelInfo
  });

  const res = await apiFetch('/api/llm/organize-workflow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workflow: workflowSummary,
      providerId: options?.providerId,
      model: options?.model
    }),
    signal: options?.signal
  });

  const body = (await res.json().catch(() => ({}))) as Partial<OrganizeWorkflowLlmResponse> & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(body.error || `AI 语义分组请求失败 (${res.status})`);
  }

  return body as OrganizeWorkflowLlmResponse;
}
