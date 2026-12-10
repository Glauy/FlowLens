/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';
import { LayoutAlgorithm, LayoutDirection, WorkflowPreviewMode } from '../types/workflow';
import { AgentExecutionMode } from '../hooks/useProductAgent';

export type DefaultCardDisplay = 'cover-first' | 'topology-only';

export function resolveEffectiveCardDisplay(
  workflowPreviewMode: WorkflowPreviewMode | undefined,
  globalDefault: DefaultCardDisplay,
  hasValidCover: boolean
): 'cover' | 'topology' {
  const wfPref = workflowPreviewMode || 'inherit';
  const wantsCover =
    wfPref === 'cover'
      ? true
      : wfPref === 'topology'
      ? false
      : globalDefault === 'cover-first';
  return wantsCover && hasValidCover ? 'cover' : 'topology';
}
export type LibraryViewMode = 'grid' | 'list';
export type LibrarySortField = 'updatedAt' | 'createdAt' | 'name' | 'nodeCount';
export type LibrarySortOrder = 'asc' | 'desc';
export type ReaderOpenMode = 'canvas' | 'guided';
export type SettingsTabId = 'appearance' | 'node_colors' | 'library' | 'canvas' | 'assistant' | 'data';

export interface WorkspacePreferences {
  /** Global card thumbnail strategy when a workflow hasn't overridden `previewMode` */
  defaultCardDisplay: DefaultCardDisplay;
  /** Default view when opening workflow library */
  defaultLibraryView: LibraryViewMode;
  /** Default sort column & order */
  defaultSortField: LibrarySortField;
  defaultSortOrder: LibrarySortOrder;
  /** Default opening mode in ReaderView */
  defaultReaderMode: ReaderOpenMode;
  /** Default layout algorithm when opening a workflow with no saved layout */
  defaultLayoutAlgorithm: Extract<LayoutAlgorithm, 'smart' | 'semantic' | 'functional' | 'original'>;
  defaultLayoutDirection: LayoutDirection;
  /** Whether the floating AI Copilot widget is enabled globally */
  enableAssistant: boolean;
  /** Assistant defaults */
  defaultAssistantProfileId: string;
  defaultExecutionMode: AgentExecutionMode;
  /** Optional local/LAN ComfyUI server URL (e.g. http://127.0.0.1:8188) for live /object_info checks */
  comfyUiUrl: string;
}

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  defaultCardDisplay: 'cover-first',
  defaultLibraryView: 'grid',
  defaultSortField: 'updatedAt',
  defaultSortOrder: 'desc',
  defaultReaderMode: 'canvas',
  defaultLayoutAlgorithm: 'smart',
  defaultLayoutDirection: 'LR',
  enableAssistant: false,
  defaultAssistantProfileId: 'pi-comfy-copilot',
  defaultExecutionMode: 'confirm',
  comfyUiUrl: ''
};

const PREFS_STORAGE_KEY = 'flowlens_workspace_preferences';
const PREFS_EVENT = 'flowlens:preferences-change';
const OPEN_SETTINGS_EVENT = 'flowlens:open-settings';

export function getStoredPreferences(): WorkspacePreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSPACE_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    const normalizedProfile =
      parsed.defaultAssistantProfileId === 'opencode-product-copilot' ||
      parsed.defaultAssistantProfileId === 'rule-engine-fallback'
        ? 'pi-comfy-copilot'
        : parsed.defaultAssistantProfileId;
    return {
      ...DEFAULT_WORKSPACE_PREFERENCES,
      ...parsed,
      ...(normalizedProfile ? { defaultAssistantProfileId: normalizedProfile } : {})
    };
  } catch {
    return { ...DEFAULT_WORKSPACE_PREFERENCES };
  }
}

export function updateStoredPreferences(
  patch: Partial<WorkspacePreferences>
): WorkspacePreferences {
  const next: WorkspacePreferences = {
    ...getStoredPreferences(),
    ...patch
  };
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: next }));
  }
  return next;
}

export function resetStoredPreferences(): WorkspacePreferences {
  const next = { ...DEFAULT_WORKSPACE_PREFERENCES };
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: next }));
  }
  return next;
}

export function openWorkspaceSettings(tab: SettingsTabId = 'appearance'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab } }));
}

export function useWorkspaceSettingsOpener(
  onOpen: (tab: SettingsTabId) => void
): void {
  useEffect(() => {
    const handler = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: SettingsTabId }>).detail?.tab || 'appearance';
      onOpen(tab);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, handler);
  }, [onOpen]);
}

export function usePreferences() {
  const [preferences, setPreferencesState] = useState<WorkspacePreferences>(
    getStoredPreferences
  );

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<WorkspacePreferences>).detail;
      if (detail) {
        setPreferencesState(detail);
      } else {
        setPreferencesState(getStoredPreferences());
      }
    };
    window.addEventListener(PREFS_EVENT, handler);
    return () => window.removeEventListener(PREFS_EVENT, handler);
  }, []);

  const updatePreferences = useCallback((patch: Partial<WorkspacePreferences>) => {
    updateStoredPreferences(patch);
  }, []);

  const resetPreferences = useCallback(() => {
    resetStoredPreferences();
  }, []);

  return {
    preferences,
    updatePreferences,
    resetPreferences
  };
}
