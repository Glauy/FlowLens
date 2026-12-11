/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SemanticGroupAssignment } from '../../lib/workflowOrganizer';

const STORAGE_KEY = 'flowlens_pending_canvas_groups_v1';
const MAX_PENDING_AGE_MS = 10 * 60 * 1000;

interface PendingCanvasGroupEntry {
  createdAt: number;
  assignments: SemanticGroupAssignment[];
}

type PendingCanvasGroupStore = Record<string, PendingCanvasGroupEntry>;

function readStore(): PendingCanvasGroupStore {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PendingCanvasGroupStore;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: PendingCanvasGroupStore): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Session storage may be unavailable; calling tab simply keeps its in-memory behavior.
  }
}

/**
 * Defers a library-scope `ASSIGN_GROUPS` proposal until the target workflow canvas
 * finishes loading, closing the "apply from library -> canvas never changed" dead end.
 */
export function queuePendingCanvasGroups(
  workflowId: string,
  assignments: SemanticGroupAssignment[]
): void {
  if (!workflowId || assignments.length === 0) return;
  const store = readStore();
  store[workflowId] = { createdAt: Date.now(), assignments };
  writeStore(store);
}

export function consumePendingCanvasGroups(
  workflowId: string
): SemanticGroupAssignment[] | null {
  if (!workflowId) return null;
  const store = readStore();
  const entry = store[workflowId];
  if (!entry) return null;
  delete store[workflowId];
  writeStore(store);
  if (!Array.isArray(entry.assignments) || entry.assignments.length === 0) return null;
  if (Date.now() - entry.createdAt > MAX_PENDING_AGE_MS) return null;
  return entry.assignments;
}
