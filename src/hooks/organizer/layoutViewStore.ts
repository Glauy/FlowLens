/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection,
  LayoutViewAiMeta,
  LayoutViewCleanBaseline,
  LayoutViewId,
  LayoutViewSlot,
  SubgraphDefinition,
  WorkflowLayoutRecord
} from '../../types/workflow';
import {
  computeTopologySignature,
  LayoutResult,
  resolveLayoutViewId,
  runLayout
} from '../../lib/layout';

export const ALL_LAYOUT_VIEW_IDS: LayoutViewId[] = [
  'original',
  'smart',
  'semantic',
  'functional',
  'functional_ai'
];

export interface HydratedLayoutState {
  activeViewId: LayoutViewId;
  activeSlot: LayoutViewSlot;
  views: Partial<Record<LayoutViewId, LayoutViewSlot>>;
  viewport: { x: number; y: number; zoom: number };
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneLayoutViewSlot(slot: LayoutViewSlot): LayoutViewSlot {
  return cloneValue(slot);
}

export function buildCleanBaseline(params: {
  direction: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: LayoutViewSlot['organizedGroups'];
  subgraphs: SubgraphDefinition[];
}): LayoutViewCleanBaseline {
  return cloneValue({
    direction: params.direction,
    nodePositions: params.nodePositions,
    nodeSizes: params.nodeSizes,
    collapsedNodeIds: params.collapsedNodeIds,
    groupPositions: params.groupPositions,
    organizedGroups: params.organizedGroups,
    subgraphs: params.subgraphs
  });
}

export function buildSlotFromLayoutResult(params: {
  viewId: LayoutViewId;
  direction: LayoutDirection;
  result: LayoutResult;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  subgraphs?: SubgraphDefinition[];
  viewport?: { x: number; y: number; zoom: number };
  topologySignature?: string;
  aiMeta?: LayoutViewAiMeta;
  isModified?: boolean;
  isStale?: boolean;
  cleanBaseline?: LayoutViewCleanBaseline;
}): LayoutViewSlot {
  const subgraphs = params.subgraphs || [];
  const nodeSizes = params.nodeSizes ? cloneValue(params.nodeSizes) : undefined;
  const collapsedNodeIds = params.collapsedNodeIds ? [...params.collapsedNodeIds] : undefined;
  const cleanBaseline =
    params.cleanBaseline ||
    buildCleanBaseline({
      direction: params.direction,
      nodePositions: params.result.nodePositions,
      nodeSizes,
      collapsedNodeIds,
      groupPositions: params.result.groupPositions,
      organizedGroups: params.result.organizedGroups,
      subgraphs
    });

  return {
    viewId: params.viewId,
    direction: params.direction,
    nodePositions: cloneValue(params.result.nodePositions),
    nodeSizes,
    collapsedNodeIds,
    groupPositions: cloneValue(params.result.groupPositions),
    organizedGroups: params.result.organizedGroups ? cloneValue(params.result.organizedGroups) : undefined,
    subgraphs: cloneValue(subgraphs),
    viewport: params.viewport ? { ...params.viewport } : undefined,
    isModified: Boolean(params.isModified),
    isStale: Boolean(params.isStale),
    topologySignature: params.topologySignature,
    aiMeta: params.aiMeta ? { ...params.aiMeta } : undefined,
    cleanBaseline,
    updatedAt: Date.now()
  };
}

export function computeFreshSlotForView(
  raw: ComfyWorkflowRaw,
  viewId: LayoutViewId,
  direction: LayoutDirection,
  options?: {
    hideUnconnectedPorts?: boolean;
    viewport?: { x: number; y: number; zoom: number };
  }
): LayoutViewSlot {
  const result = runLayout(viewId, raw, direction, {
    hideUnconnectedPorts: options?.hideUnconnectedPorts
  });
  return buildSlotFromLayoutResult({
    viewId,
    direction,
    result,
    subgraphs: [],
    viewport: options?.viewport,
    topologySignature: computeTopologySignature(raw),
    isModified: false,
    isStale: false
  });
}

export function alignSlotToPatchedRaw(
  slot: LayoutViewSlot,
  patchedRaw: ComfyWorkflowRaw,
  nextSignature: string
): LayoutViewSlot {
  const prevPositions = slot.nodePositions || {};
  const validNodeIds = new Set<string>();
  const nextPositions: Record<string, { x: number; y: number }> = {};

  for (const node of patchedRaw.nodes || []) {
    const id = String(node.id);
    validNodeIds.add(id);
    if (prevPositions[id]) {
      nextPositions[id] = { ...prevPositions[id] };
    } else if (Array.isArray(node.pos)) {
      nextPositions[id] = {
        x: Math.round(Number(node.pos[0]) || 0),
        y: Math.round(Number(node.pos[1]) || 0)
      };
    } else {
      nextPositions[id] = { x: 0, y: 0 };
    }
  }

  const nextSubgraphs: SubgraphDefinition[] = (slot.subgraphs || [])
    .map(sg => ({
      ...sg,
      nodeIds: sg.nodeIds.filter(id => validNodeIds.has(String(id)))
    }))
    .filter(sg => sg.nodeIds.length > 0);

  const nextSizes: Record<string, [number, number]> = {};
  if (slot.nodeSizes) {
    for (const [k, v] of Object.entries(slot.nodeSizes)) {
      if (validNodeIds.has(String(k)) && Array.isArray(v) && v.length >= 2) {
        nextSizes[String(k)] = [Number(v[0]) || 220, Number(v[1]) || 120];
      }
    }
  }

  const nextCollapsed = (slot.collapsedNodeIds || []).filter(id => validNodeIds.has(String(id)));

  const topologyChanged = Boolean(slot.topologySignature && slot.topologySignature !== nextSignature);
  const groupedMorphology =
    slot.viewId === 'functional_ai' || slot.viewId === 'semantic' || slot.viewId === 'functional';

  return {
    ...slot,
    nodePositions: nextPositions,
    nodeSizes: Object.keys(nextSizes).length > 0 ? nextSizes : undefined,
    collapsedNodeIds: nextCollapsed.length > 0 ? nextCollapsed : undefined,
    subgraphs: nextSubgraphs,
    isStale: slot.isStale || (topologyChanged && groupedMorphology),
    topologySignature: topologyChanged && groupedMorphology ? slot.topologySignature : nextSignature,
    updatedAt: Date.now()
  };
}

export function markNonActiveSlotsStale(
  views: Partial<Record<LayoutViewId, LayoutViewSlot>>,
  activeViewId: LayoutViewId,
  nextSignature: string
): Partial<Record<LayoutViewId, LayoutViewSlot>> {
  const nextViews: Partial<Record<LayoutViewId, LayoutViewSlot>> = {};
  for (const key of ALL_LAYOUT_VIEW_IDS) {
    const slot = views[key];
    if (!slot) continue;
    if (key === activeViewId) {
      nextViews[key] = slot;
      continue;
    }
    const changed = slot.topologySignature ? slot.topologySignature !== nextSignature : true;
    nextViews[key] = changed ? { ...slot, isStale: true } : slot;
  }
  return nextViews;
}

export function buildHydratedLayoutState(
  raw: ComfyWorkflowRaw,
  savedLayout: WorkflowLayoutRecord | null,
  defaultAlg: Extract<LayoutAlgorithm, 'smart' | 'semantic' | 'functional' | 'original'>,
  defaultDir: LayoutDirection,
  options?: { hideUnconnectedPorts?: boolean }
): HydratedLayoutState {
  const nextSignature = computeTopologySignature(raw);
  const defaultViewport = savedLayout?.viewport || { x: 60, y: 60, zoom: 0.85 };

  if (savedLayout && Object.keys(savedLayout.nodePositions || {}).length > 0) {
    const inferredViewId: LayoutViewId =
      savedLayout.activeViewId ||
      resolveLayoutViewId(savedLayout.layoutType, Boolean(savedLayout.aiMeta));
    const inferredModified =
      savedLayout.isModified ?? (savedLayout.layoutType === 'custom' ? true : false);
    const dir = savedLayout.direction || defaultDir;

    const views: Partial<Record<LayoutViewId, LayoutViewSlot>> = {};
    if (savedLayout.views) {
      for (const key of ALL_LAYOUT_VIEW_IDS) {
        const slot = savedLayout.views[key];
        if (!slot) continue;
        views[key] = cloneLayoutViewSlot({
          ...slot,
          viewId: key,
          direction: slot.direction || dir,
          groupPositions: slot.groupPositions || {},
          subgraphs: slot.subgraphs || []
        });
      }
    }

    if (!views[inferredViewId]) {
      const legacyBaseline: LayoutViewCleanBaseline | undefined = inferredModified
        ? buildCleanBaseline({
            direction: dir,
            nodePositions: runLayout(inferredViewId, raw, dir, {
              hideUnconnectedPorts: options?.hideUnconnectedPorts
            }).nodePositions,
            groupPositions: savedLayout.groupPositions || {},
            organizedGroups: savedLayout.organizedGroups,
            subgraphs: []
          })
        : undefined;

      views[inferredViewId] = buildSlotFromLayoutResult({
        viewId: inferredViewId,
        direction: dir,
        result: {
          nodePositions: savedLayout.nodePositions,
          groupPositions: savedLayout.groupPositions || {},
          organizedGroups: savedLayout.organizedGroups
        },
        subgraphs: savedLayout.subgraphs || [],
        nodeSizes: savedLayout.nodeSizes,
        collapsedNodeIds: savedLayout.collapsedNodeIds,
        viewport: defaultViewport,
        topologySignature: nextSignature,
        aiMeta: savedLayout.aiMeta,
        isModified: inferredModified,
        isStale: false,
        cleanBaseline: legacyBaseline
      });
    }

    const activeSlot = alignSlotToPatchedRaw(
      cloneLayoutViewSlot(views[inferredViewId]!),
      raw,
      nextSignature
    );
    views[inferredViewId] = activeSlot;
    const syncedViews = markNonActiveSlotsStale(views, inferredViewId, nextSignature);

    return {
      activeViewId: inferredViewId,
      activeSlot,
      views: syncedViews,
      viewport: activeSlot.viewport || defaultViewport
    };
  }

  const initialViewId = resolveLayoutViewId(defaultAlg);
  const initialSlot = computeFreshSlotForView(raw, initialViewId, defaultDir, {
    hideUnconnectedPorts: options?.hideUnconnectedPorts,
    viewport: defaultViewport
  });

  return {
    activeViewId: initialViewId,
    activeSlot: initialSlot,
    views: { [initialViewId]: cloneLayoutViewSlot(initialSlot) },
    viewport: defaultViewport
  };
}

export function restoreSlotFromBaseline(
  slot: LayoutViewSlot,
  raw: ComfyWorkflowRaw | null,
  options?: { hideUnconnectedPorts?: boolean }
): LayoutViewSlot {
  if (slot.viewId === 'original' && raw) {
    return computeFreshSlotForView(raw, 'original', slot.direction, {
      hideUnconnectedPorts: options?.hideUnconnectedPorts,
      viewport: slot.viewport
    });
  }

  if (slot.cleanBaseline) {
    return {
      ...slot,
      direction: slot.cleanBaseline.direction,
      nodePositions: cloneValue(slot.cleanBaseline.nodePositions),
      nodeSizes: slot.cleanBaseline.nodeSizes ? cloneValue(slot.cleanBaseline.nodeSizes) : undefined,
      collapsedNodeIds: slot.cleanBaseline.collapsedNodeIds ? [...slot.cleanBaseline.collapsedNodeIds] : undefined,
      groupPositions: cloneValue(slot.cleanBaseline.groupPositions),
      organizedGroups: slot.cleanBaseline.organizedGroups
        ? cloneValue(slot.cleanBaseline.organizedGroups)
        : undefined,
      subgraphs: cloneValue(slot.cleanBaseline.subgraphs),
      isModified: false,
      updatedAt: Date.now()
    };
  }

  if (raw && slot.viewId !== 'functional_ai') {
    return computeFreshSlotForView(raw, slot.viewId, slot.direction, {
      hideUnconnectedPorts: options?.hideUnconnectedPorts,
      viewport: slot.viewport
    });
  }

  return { ...slot, isModified: false, updatedAt: Date.now() };
}

export function buildWorkflowLayoutRecord(params: {
  workflowId: string;
  activeViewId: LayoutViewId;
  activeSlot: LayoutViewSlot;
  views: Partial<Record<LayoutViewId, LayoutViewSlot>>;
  viewport: { x: number; y: number; zoom: number };
}): WorkflowLayoutRecord {
  const nextViews: Partial<Record<LayoutViewId, LayoutViewSlot>> = {
    ...params.views,
    [params.activeViewId]: {
      ...params.activeSlot,
      viewId: params.activeViewId,
      viewport: params.viewport
    }
  };

  return {
    workflowId: params.workflowId,
    layoutType: params.activeViewId,
    activeViewId: params.activeViewId,
    isModified: Boolean(params.activeSlot.isModified),
    aiMeta: params.activeSlot.aiMeta ? { ...params.activeSlot.aiMeta } : undefined,
    direction: params.activeSlot.direction,
    nodePositions: params.activeSlot.nodePositions,
    nodeSizes: params.activeSlot.nodeSizes,
    collapsedNodeIds: params.activeSlot.collapsedNodeIds,
    groupPositions: params.activeSlot.groupPositions,
    organizedGroups: params.activeSlot.organizedGroups,
    subgraphs: params.activeSlot.subgraphs,
    viewport: params.viewport,
    views: nextViews,
    updatedAt: Date.now()
  };
}
