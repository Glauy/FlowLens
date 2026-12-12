/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiFetch } from '../accessToken';
import type { ComfyKnowledgeCatalogResponse } from './comfyKnowledgeProtocol';

const ENV = (import.meta as unknown as { env?: Record<string, string> }).env || {};

function sanitizeApiBase(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1';
}

const API_BASE = sanitizeApiBase(ENV.VITE_PYTHON_API_BASE);

export async function fetchComfyKnowledgeCatalog(options?: {
  refresh?: boolean;
}): Promise<ComfyKnowledgeCatalogResponse> {
  const query = options?.refresh ? '?refresh=1' : '';
  const res = await apiFetch(`${API_BASE}/assistant/knowledge${query}`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    let message = `读取 ComfyUI 能力目录失败 (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Keep the fallback message.
    }
    throw new Error(message);
  }
  return (await res.json()) as ComfyKnowledgeCatalogResponse;
}
