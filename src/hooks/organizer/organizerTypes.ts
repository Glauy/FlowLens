/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection,
  LayoutViewAiMeta,
  LayoutViewCleanBaseline,
  LayoutViewId,
  SubgraphDefinition,
  WorkflowLayoutRecord
} from '../../types/workflow';
import {
  projectSubgraphInterior,
  SubgraphInteriorResult,
  WorkflowOrganizeCommand
} from '../../lib/workflowOrganizer';
import { LlmProviderId } from '../../lib/llm/workflowLlmClient';

export interface LayoutSnapshot {
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs: SubgraphDefinition[];
  layoutType: LayoutAlgorithm;
  viewId: LayoutViewId;
  direction: LayoutDirection;
  isModified: boolean;
  isStale?: boolean;
  topologySignature?: string;
  aiMeta?: LayoutViewAiMeta;
  cleanBaseline?: LayoutViewCleanBaseline;
}

export interface LayoutViewSummary {
  viewId: LayoutViewId;
  hasSavedSlot: boolean;
  direction?: LayoutDirection;
  isModified: boolean;
  isStale: boolean;
  hasCleanBaseline: boolean;
  aiMeta?: LayoutViewAiMeta;
  updatedAt?: number;
}

export interface ActiveSubgraphContext {
  id: string;
  title: string;
  nodeCount: number;
  isNative: boolean;
  definition?: SubgraphDefinition;
}

export interface WorkflowOrganizerController {
  currentLayout: LayoutAlgorithm;
  activeViewId: LayoutViewId;
  isModified: boolean;
  isStale: boolean;
  activeAiMeta?: LayoutViewAiMeta;
  viewSummaries: Record<LayoutViewId, LayoutViewSummary>;
  currentDirection: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes: Record<string, [number, number]>;
  collapsedNodeIds: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs: SubgraphDefinition[];
  activeSubgraphId: string | null;
  activeSubgraph: ActiveSubgraphContext | null;
  projectedRaw: ComfyWorkflowRaw | null;
  projectedGroups: ComfyGroup[] | undefined;
  viewport: { x: number; y: number; zoom: number };
  canUndo: boolean;
  canRedo: boolean;
  fitTrigger: number;
  isLlmOrganizing: boolean;
  llmOrganizeError: string | null;
  llmOrganizeNotice: string | null;
  clearLlmFeedback: () => void;
  organizeFunctionalWithLlm: (options?: {
    workflowName?: string;
    modelInfo?: string;
    providerId?: LlmProviderId;
    model?: string;
    direction?: LayoutDirection;
  }) => Promise<boolean>;
  hydrateLayout: (parsedRaw: ComfyWorkflowRaw, savedLayout: WorkflowLayoutRecord | null) => void;
  updateNodePositions: (newPositions: Record<string, { x: number; y: number }>, addToHistory?: boolean) => void;
  updateNodeSizes: (newSizes: Record<string, [number, number]>, addToHistory?: boolean) => void;
  resetNodeSize: (nodeId: string) => void;
  toggleNodeCollapsed: (nodeId: string) => void;
  createGroupFromNodes: (selectedIds: string[], title?: string, color?: string) => string | null;
  updateGroupTransforms: (
    nextGroupPositions: Record<string, [number, number, number, number]>,
    nextNodePositions?: Record<string, { x: number; y: number }>,
    addToHistory?: boolean
  ) => void;
  updateGroupMeta: (groupId: string, patch: { title?: string; color?: string }) => void;
  fitGroupToMembers: (groupId: string) => void;
  dissolveGroup: (groupId: string) => void;
  updateViewport: (vp: { x: number; y: number; zoom: number }) => void;
  selectOrSwitchLayoutView: (viewId: LayoutViewId) => void;
  recomputeLayoutView: (viewId: LayoutViewId, direction?: LayoutDirection) => void;
  restoreActiveViewBaseline: (viewId?: LayoutViewId) => void;
  changeLayoutDirection: (direction: LayoutDirection) => void;
  applyLayout: (algorithm: LayoutAlgorithm, direction?: LayoutDirection) => void;
  applyAutoGroupOrganize: (direction?: LayoutDirection) => void;
  resetOriginal: () => void;
  undo: () => void;
  redo: () => void;
  triggerFitToView: () => void;
  executeCommand: (cmd: WorkflowOrganizeCommand) => void;
  /** Exact snapshot before an AI grouping action, for targeted undo. */
  captureLayoutSnapshot: () => LayoutSnapshot;
  restoreLayoutSnapshot: (snapshot: LayoutSnapshot) => void;
  mergePositionsForPatchedRaw: (patchedRaw: ComfyWorkflowRaw) => void;
  collapseStagesToSubgraphs: () => void;
  expandAllSubgraphs: () => void;
  packNodesIntoSubgraph: (selectedIds: string[], title?: string) => boolean;
  toggleSubgraphCollapsed: (subgraphId: string) => void;
  dissolveSubgraph: (subgraphId: string) => void;
  enterSubgraph: (subgraphId: string) => void;
  exitSubgraph: () => void;
}

export function cloneLayoutSnapshot(snapshot: LayoutSnapshot): LayoutSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as LayoutSnapshot;
}

export function computeDrillDownProjection(
  raw: ComfyWorkflowRaw | null,
  activeSubgraphId: string | null,
  subgraphs: SubgraphDefinition[],
  direction: LayoutDirection
): { context: ActiveSubgraphContext; interior: SubgraphInteriorResult } | null {
  if (!raw || !activeSubgraphId) return null;

  const sgDef = subgraphs.find(s => s.id === activeSubgraphId);
  if (sgDef) {
    const interior = projectSubgraphInterior(raw, sgDef, direction);
    return {
      context: {
        id: sgDef.id,
        title: sgDef.title,
        nodeCount: sgDef.nodeIds.length,
        isNative: false,
        definition: sgDef
      },
      interior
    };
  }

  if (activeSubgraphId.startsWith('native:')) {
    const nativeId = activeSubgraphId.slice('native:'.length);
    const nativeDef = raw.definitions?.subgraphs?.find(s => s.id === nativeId);
    if (nativeDef) {
      const syntheticMeta: SubgraphDefinition = {
        id: activeSubgraphId,
        title: nativeDef.name || nativeDef.id,
        color: 'var(--color-primary-text)',
        nodeIds: (nativeDef.nodes || []).map(n => String(n.id)),
        collapsed: true,
        source: 'native'
      };
      const interior = projectSubgraphInterior(raw, syntheticMeta, direction, nativeDef);
      return {
        context: {
          id: activeSubgraphId,
          title: nativeDef.name || `子图 ${nativeDef.id}`,
          nodeCount: nativeDef.nodes?.length || 0,
          isNative: true
        },
        interior
      };
    }
  }

  return null;
}
