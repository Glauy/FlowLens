/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection,
  LayoutViewAiMeta,
  LayoutViewCleanBaseline,
  LayoutViewId,
  LayoutViewSlot,
  SubgraphDefinition,
  WorkflowLayoutRecord
} from '../types/workflow';
import { loadCanvasSettings } from '../types/canvasSettings';
import { getStoredPreferences } from '../lib/preferences';
import { StorageService } from '../lib/storage';
import {
  computeTopologySignature,
  normalizeLayoutAlgorithm,
  resolveLayoutViewId,
  runLayout
} from '../lib/layout';
import {
  projectGraphWithSubgraphs,
  runCompoundLayout,
  SemanticGroupAssignment,
  WorkflowOrganizeCommand
} from '../lib/workflowOrganizer';
import { sanitizeGroupAssignments } from '../lib/backend';
import { LlmProviderId, requestLlmWorkflowOrganize } from '../lib/llm/workflowLlmClient';
import {
  ActiveSubgraphContext,
  computeDrillDownProjection,
  LayoutSnapshot,
  LayoutViewSummary,
  WorkflowOrganizerController
} from './organizer/organizerTypes';
import {
  ALL_LAYOUT_VIEW_IDS,
  alignSlotToPatchedRaw,
  buildCleanBaseline,
  buildHydratedLayoutState,
  buildSlotFromLayoutResult,
  buildWorkflowLayoutRecord,
  cloneLayoutViewSlot,
  computeFreshSlotForView,
  markNonActiveSlotsStale,
  restoreSlotFromBaseline
} from './organizer/layoutViewStore';
import { useSubgraphActions } from './organizer/useSubgraphActions';
import { useGroupActions } from './organizer/useGroupActions';
import { useOrganizerHistoryAndPersistence } from './organizer/useOrganizerHistoryAndPersistence';

export type { ActiveSubgraphContext, LayoutViewSummary, WorkflowOrganizerController };

export function useWorkflowOrganizer(
  workflowId: string,
  raw: ComfyWorkflowRaw | null
): WorkflowOrganizerController {
  const [activeViewId, setActiveViewId] = useState<LayoutViewId>('smart');
  const [currentDirection, setCurrentDirection] = useState<LayoutDirection>('LR');
  const [nodePositions, setNodePositions] = useState<Record<string, { x: number; y: number }>>({});
  const [nodeSizes, setNodeSizes] = useState<Record<string, [number, number]>>({});
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<string[]>([]);
  const [groupPositions, setGroupPositions] = useState<Record<string, [number, number, number, number]>>({});
  const [organizedGroups, setOrganizedGroups] = useState<ComfyGroup[] | undefined>(undefined);
  const [subgraphs, setSubgraphs] = useState<SubgraphDefinition[]>([]);
  const [isModified, setIsModified] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [activeAiMeta, setActiveAiMeta] = useState<LayoutViewAiMeta | undefined>(undefined);
  const [viewSlots, setViewSlots] = useState<Partial<Record<LayoutViewId, LayoutViewSlot>>>({});

  const viewsRef = useRef<Partial<Record<LayoutViewId, LayoutViewSlot>>>({});
  const activeCleanBaselineRef = useRef<LayoutViewCleanBaseline | undefined>(undefined);
  const topologySignatureRef = useRef<string>('');

  const [activeSubgraphId, setActiveSubgraphId] = useState<string | null>(null);
  const [interiorPositions, setInteriorPositions] = useState<Record<string, { x: number; y: number }>>({});

  const [viewport, setViewport] = useState<{ x: number; y: number; zoom: number }>({
    x: 60,
    y: 60,
    zoom: 0.85
  });
  const [fitTrigger, setFitTrigger] = useState(0);
  const [isLlmOrganizing, setIsLlmOrganizing] = useState(false);
  const [llmOrganizeError, setLlmOrganizeError] = useState<string | null>(null);
  const [llmOrganizeNotice, setLlmOrganizeNotice] = useState<string | null>(null);
  const llmAbortRef = useRef<AbortController | null>(null);

  const bumpFitTrigger = useCallback(() => setFitTrigger(k => k + 1), []);
  const clearLlmFeedback = useCallback(() => {
    setLlmOrganizeError(null);
    setLlmOrganizeNotice(null);
  }, []);

  const getViewsSnapshot = useCallback(() => viewsRef.current, []);

  const updateSlotInViews = useCallback(
    (viewId: LayoutViewId, slot: LayoutViewSlot): Partial<Record<LayoutViewId, LayoutViewSlot>> => {
      const nextViews = {
        ...viewsRef.current,
        [viewId]: cloneLayoutViewSlot(slot)
      };
      viewsRef.current = nextViews;
      setViewSlots(nextViews);
      return nextViews;
    },
    []
  );

  const replaceAllViews = useCallback((nextViews: Partial<Record<LayoutViewId, LayoutViewSlot>>) => {
    viewsRef.current = nextViews;
    setViewSlots(nextViews);
  }, []);

  const applySlotToActiveState = useCallback((slot: LayoutViewSlot) => {
    setActiveViewId(slot.viewId);
    setCurrentDirection(slot.direction);
    setNodePositions(slot.nodePositions);
    setNodeSizes(slot.nodeSizes || {});
    setCollapsedNodeIds(slot.collapsedNodeIds || []);
    setGroupPositions(slot.groupPositions || {});
    setOrganizedGroups(slot.organizedGroups);
    setSubgraphs(slot.subgraphs || []);
    setIsModified(Boolean(slot.isModified));
    setIsStale(Boolean(slot.isStale));
    setActiveAiMeta(slot.aiMeta);
    activeCleanBaselineRef.current = slot.cleanBaseline;
    if (slot.topologySignature) {
      topologySignatureRef.current = slot.topologySignature;
    }
  }, []);

  const applySnapshotToState = useCallback(
    (snap: LayoutSnapshot): LayoutViewSlot => {
      setActiveSubgraphId(null);
      const slot: LayoutViewSlot = {
        viewId: snap.viewId,
        direction: snap.direction,
        nodePositions: snap.nodePositions,
        nodeSizes: snap.nodeSizes,
        collapsedNodeIds: snap.collapsedNodeIds,
        groupPositions: snap.groupPositions,
        organizedGroups: snap.organizedGroups,
        subgraphs: snap.subgraphs || [],
        isModified: snap.isModified,
        isStale: snap.isStale,
        topologySignature: snap.topologySignature,
        aiMeta: snap.aiMeta,
        cleanBaseline: snap.cleanBaseline,
        updatedAt: Date.now()
      };
      applySlotToActiveState(slot);
      updateSlotInViews(snap.viewId, slot);
      return slot;
    },
    [applySlotToActiveState, updateSlotInViews]
  );

  const {
    canUndo,
    canRedo,
    persistActiveSlot,
    persistExistingViews,
    resetHistory,
    pushHistory,
    undo,
    redo
  } = useOrganizerHistoryAndPersistence({
    workflowId,
    viewport,
    applySnapshotToState,
    getViewsSnapshot,
    updateSlotInViews
  });

  useEffect(() => {
    return () => {
      llmAbortRef.current?.abort();
    };
  }, [workflowId]);

  const snapshotFromSlot = useCallback(
    (slot: LayoutViewSlot): LayoutSnapshot => ({
      nodePositions: slot.nodePositions,
      nodeSizes: slot.nodeSizes,
      collapsedNodeIds: slot.collapsedNodeIds,
      groupPositions: slot.groupPositions,
      organizedGroups: slot.organizedGroups,
      subgraphs: slot.subgraphs,
      layoutType: slot.viewId,
      viewId: slot.viewId,
      direction: slot.direction,
      isModified: Boolean(slot.isModified),
      isStale: Boolean(slot.isStale),
      topologySignature: slot.topologySignature,
      aiMeta: slot.aiMeta,
      cleanBaseline: slot.cleanBaseline
    }),
    []
  );

  const buildCurrentSlot = useCallback(
    (overrides?: Partial<LayoutViewSlot>): LayoutViewSlot => ({
      viewId: activeViewId,
      direction: currentDirection,
      nodePositions,
      nodeSizes: Object.keys(nodeSizes).length > 0 ? nodeSizes : undefined,
      collapsedNodeIds: collapsedNodeIds.length > 0 ? collapsedNodeIds : undefined,
      groupPositions,
      organizedGroups,
      subgraphs,
      viewport,
      isModified,
      isStale,
      topologySignature: topologySignatureRef.current || computeTopologySignature(raw),
      aiMeta: activeAiMeta,
      cleanBaseline: activeCleanBaselineRef.current,
      updatedAt: Date.now(),
      ...overrides
    }),
    [
      activeViewId,
      currentDirection,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      groupPositions,
      organizedGroups,
      subgraphs,
      viewport,
      isModified,
      isStale,
      activeAiMeta,
      raw
    ]
  );

  const hydrateLayout = useCallback(
    (parsedRaw: ComfyWorkflowRaw, savedLayout: WorkflowLayoutRecord | null) => {
      setActiveSubgraphId(null);
      setInteriorPositions({});

      const prefs = getStoredPreferences();
      const hydrated = buildHydratedLayoutState(
        parsedRaw,
        savedLayout,
        prefs.defaultLayoutAlgorithm || 'smart',
        prefs.defaultLayoutDirection || 'LR',
        { hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts }
      );

      topologySignatureRef.current = computeTopologySignature(parsedRaw);
      replaceAllViews(hydrated.views);
      applySlotToActiveState(hydrated.activeSlot);
      setViewport(hydrated.viewport);
      resetHistory(snapshotFromSlot(hydrated.activeSlot));

      if (!savedLayout || !savedLayout.views) {
        const record = buildWorkflowLayoutRecord({
          workflowId,
          activeViewId: hydrated.activeViewId,
          activeSlot: hydrated.activeSlot,
          views: hydrated.views,
          viewport: hydrated.viewport
        });
        void StorageService.saveWorkflowLayout(record);
      }
    },
    [workflowId, replaceAllViews, applySlotToActiveState, resetHistory, snapshotFromSlot]
  );

  const topLevelProjection = useMemo(() => {
    if (!raw) return null;
    return projectGraphWithSubgraphs(raw, subgraphs, organizedGroups, nodePositions, groupPositions);
  }, [raw, subgraphs, organizedGroups, nodePositions, groupPositions]);

  const drillDownProjection = useMemo(
    () => computeDrillDownProjection(raw, activeSubgraphId, subgraphs, currentDirection),
    [raw, activeSubgraphId, subgraphs, currentDirection]
  );

  useEffect(() => {
    if (drillDownProjection) {
      setInteriorPositions(drillDownProjection.interior.nodePositions);
    } else {
      setInteriorPositions(prev => (Object.keys(prev).length === 0 ? prev : {}));
    }
  }, [activeSubgraphId, drillDownProjection]);

  const commitActiveSlotMutation = useCallback(
    (params: {
      nextPositions?: Record<string, { x: number; y: number }>;
      nextNodeSizes?: Record<string, [number, number]>;
      nextCollapsedNodeIds?: string[];
      nextGroupPositions: Record<string, [number, number, number, number]>;
      nextOrganizedGroups: ComfyGroup[] | undefined;
      nextSubgraphs?: SubgraphDefinition[];
      isModified: boolean;
    }) => {
      const baseline =
        activeCleanBaselineRef.current ||
        buildCleanBaseline({
          direction: currentDirection,
          nodePositions,
          nodeSizes: Object.keys(nodeSizes).length > 0 ? nodeSizes : undefined,
          collapsedNodeIds: collapsedNodeIds.length > 0 ? collapsedNodeIds : undefined,
          groupPositions,
          organizedGroups,
          subgraphs
        });

      const resolvedSizes = params.nextNodeSizes ?? nodeSizes;
      const resolvedCollapsed = params.nextCollapsedNodeIds ?? collapsedNodeIds;

      const nextSlot = buildCurrentSlot({
        nodePositions: params.nextPositions ?? nodePositions,
        nodeSizes: Object.keys(resolvedSizes).length > 0 ? resolvedSizes : undefined,
        collapsedNodeIds: resolvedCollapsed.length > 0 ? resolvedCollapsed : undefined,
        groupPositions: params.nextGroupPositions,
        organizedGroups: params.nextOrganizedGroups,
        subgraphs: params.nextSubgraphs ?? subgraphs,
        isModified: params.isModified,
        cleanBaseline: baseline,
        updatedAt: Date.now()
      });

      applySlotToActiveState(nextSlot);
      pushHistory(snapshotFromSlot(nextSlot));
      persistActiveSlot(activeViewId, nextSlot, viewport, true);
    },
    [
      activeViewId,
      currentDirection,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      groupPositions,
      organizedGroups,
      subgraphs,
      viewport,
      buildCurrentSlot,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot
    ]
  );

  const subgraphActions = useSubgraphActions({
    raw,
    activeViewId,
    currentDirection,
    nodePositions,
    groupPositions,
    organizedGroups,
    subgraphs,
    activeSubgraphId,
    setActiveSubgraphId,
    bumpFitTrigger,
    commitActiveSlotMutation
  });

  const updateGroupLiveState = useCallback(
    (params: {
      nextGroupPositions: Record<string, [number, number, number, number]>;
      nextPositions?: Record<string, { x: number; y: number }>;
      nextOrganizedGroups?: ComfyGroup[];
    }) => {
      setGroupPositions(params.nextGroupPositions);
      if (params.nextPositions) {
        setNodePositions(params.nextPositions);
      }
      if (params.nextOrganizedGroups !== undefined) {
        setOrganizedGroups(params.nextOrganizedGroups);
      }
    },
    []
  );

  const groupActions = useGroupActions({
    raw,
    nodePositions,
    nodeSizes,
    collapsedNodeIds,
    groupPositions,
    organizedGroups,
    subgraphs,
    activeSubgraphId,
    commitActiveSlotMutation,
    updateGroupLiveState
  });

  const updateNodePositions = useCallback(
    (newPositions: Record<string, { x: number; y: number }>, addToHistory: boolean = false) => {
      if (activeSubgraphId) {
        setInteriorPositions(newPositions);
        return;
      }
      setNodePositions(newPositions);
      if (addToHistory) {
        const baseline =
          activeCleanBaselineRef.current ||
          buildCleanBaseline({
            direction: currentDirection,
            nodePositions,
            nodeSizes: Object.keys(nodeSizes).length > 0 ? nodeSizes : undefined,
            collapsedNodeIds: collapsedNodeIds.length > 0 ? collapsedNodeIds : undefined,
            groupPositions,
            organizedGroups,
            subgraphs
          });
        activeCleanBaselineRef.current = baseline;
        setIsModified(true);

        const nextSlot = buildCurrentSlot({
          nodePositions: newPositions,
          isModified: true,
          cleanBaseline: baseline,
          updatedAt: Date.now()
        });
        pushHistory(snapshotFromSlot(nextSlot));
        persistActiveSlot(activeViewId, nextSlot, viewport, false);
      }
    },
    [
      activeSubgraphId,
      activeViewId,
      currentDirection,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      groupPositions,
      organizedGroups,
      subgraphs,
      viewport,
      buildCurrentSlot,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot
    ]
  );

  const updateNodeSizes = useCallback(
    (newSizes: Record<string, [number, number]>, addToHistory: boolean = false) => {
      if (activeSubgraphId) return;
      setNodeSizes(newSizes);
      if (addToHistory) {
        commitActiveSlotMutation({
          nextNodeSizes: newSizes,
          nextGroupPositions: groupPositions,
          nextOrganizedGroups: organizedGroups,
          isModified: true
        });
      }
    },
    [activeSubgraphId, groupPositions, organizedGroups, commitActiveSlotMutation]
  );

  const resetNodeSize = useCallback(
    (nodeId: string) => {
      if (activeSubgraphId || !nodeSizes[nodeId]) return;
      const nextSizes = { ...nodeSizes };
      delete nextSizes[nodeId];
      commitActiveSlotMutation({
        nextNodeSizes: nextSizes,
        nextGroupPositions: groupPositions,
        nextOrganizedGroups: organizedGroups,
        isModified: true
      });
    },
    [activeSubgraphId, nodeSizes, groupPositions, organizedGroups, commitActiveSlotMutation]
  );

  const toggleNodeCollapsed = useCallback(
    (nodeId: string) => {
      if (activeSubgraphId) return;
      const exists = collapsedNodeIds.includes(nodeId);
      const nextCollapsed = exists
        ? collapsedNodeIds.filter(id => id !== nodeId)
        : [...collapsedNodeIds, nodeId];
      commitActiveSlotMutation({
        nextCollapsedNodeIds: nextCollapsed,
        nextGroupPositions: groupPositions,
        nextOrganizedGroups: organizedGroups,
        isModified: true
      });
    },
    [activeSubgraphId, collapsedNodeIds, groupPositions, organizedGroups, commitActiveSlotMutation]
  );

  const buildCurrentSlotRef = useRef(buildCurrentSlot);
  buildCurrentSlotRef.current = buildCurrentSlot;
  const activeViewIdRef = useRef(activeViewId);
  activeViewIdRef.current = activeViewId;
  const activeSubgraphIdRef = useRef(activeSubgraphId);
  activeSubgraphIdRef.current = activeSubgraphId;

  const updateViewport = useCallback(
    (vp: { x: number; y: number; zoom: number }) => {
      setViewport(vp);
      if (!activeSubgraphIdRef.current) {
        const nextSlot = buildCurrentSlotRef.current({ viewport: vp });
        persistActiveSlot(activeViewIdRef.current, nextSlot, vp, false, undefined, true);
      }
    },
    [persistActiveSlot]
  );

  const recomputeLayoutView = useCallback(
    (viewId: LayoutViewId, direction?: LayoutDirection) => {
      if (!raw) return;
      const dir = direction || currentDirection;
      setActiveSubgraphId(null);

      let nextSlot: LayoutViewSlot;
      if (viewId === 'smart') {
        const currentSmart = viewsRef.current.smart;
        const smartSubgraphs =
          activeViewId === 'smart' ? subgraphs : currentSmart?.subgraphs || [];
        const smartGroups =
          activeViewId === 'smart' ? organizedGroups : currentSmart?.organizedGroups;
        const smartPositions =
          activeViewId === 'smart' ? nodePositions : currentSmart?.nodePositions || {};
        const smartGroupPos =
          activeViewId === 'smart' ? groupPositions : currentSmart?.groupPositions || {};

        const smartSizes =
          activeViewId === 'smart' ? nodeSizes : currentSmart?.nodeSizes || {};
        const smartCollapsed =
          activeViewId === 'smart' ? collapsedNodeIds : currentSmart?.collapsedNodeIds || [];

        const projection = projectGraphWithSubgraphs(
          raw,
          smartSubgraphs,
          smartGroups,
          smartPositions,
          smartGroupPos
        );
        const res = runLayout('smart', projection.projectedRaw, dir, {
          hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
          activeGroups: projection.projectedGroups,
          nodePositions: smartPositions,
          nodeSizes: smartSizes,
          collapsedNodeIds: smartCollapsed,
          groupPositions: smartGroupPos
        });
        const mergedPositions = { ...smartPositions, ...res.nodePositions };
        const hasCollapsed = smartSubgraphs.some(s => s.collapsed);
        nextSlot = buildSlotFromLayoutResult({
          viewId: 'smart',
          direction: dir,
          result: {
            nodePositions: mergedPositions,
            groupPositions: res.groupPositions,
            organizedGroups: hasCollapsed ? smartGroups : res.organizedGroups
          },
          nodeSizes: Object.keys(smartSizes).length > 0 ? smartSizes : undefined,
          collapsedNodeIds: smartCollapsed.length > 0 ? smartCollapsed : undefined,
          subgraphs: smartSubgraphs,
          viewport,
          topologySignature: computeTopologySignature(raw),
          isModified: false,
          isStale: false
        });
      } else if (viewId === 'functional_ai') {
        const aiSlot = viewsRef.current.functional_ai;
        if (!aiSlot) return;
        const projection = projectGraphWithSubgraphs(
          raw,
          aiSlot.subgraphs || [],
          aiSlot.organizedGroups,
          aiSlot.nodePositions,
          aiSlot.groupPositions
        );
        const res = runLayout('smart', projection.projectedRaw, dir, {
          hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
          activeGroups: projection.projectedGroups,
          nodePositions: aiSlot.nodePositions,
          nodeSizes: aiSlot.nodeSizes,
          collapsedNodeIds: aiSlot.collapsedNodeIds,
          groupPositions: aiSlot.groupPositions
        });
        const mergedPositions = { ...aiSlot.nodePositions, ...res.nodePositions };
        const hasCollapsed = (aiSlot.subgraphs || []).some(s => s.collapsed);
        nextSlot = buildSlotFromLayoutResult({
          viewId: 'functional_ai',
          direction: dir,
          result: {
            nodePositions: mergedPositions,
            groupPositions: res.groupPositions,
            organizedGroups: hasCollapsed ? aiSlot.organizedGroups : res.organizedGroups
          },
          nodeSizes: aiSlot.nodeSizes,
          collapsedNodeIds: aiSlot.collapsedNodeIds,
          subgraphs: aiSlot.subgraphs || [],
          viewport,
          topologySignature: computeTopologySignature(raw),
          aiMeta: aiSlot.aiMeta,
          isModified: false,
          isStale: aiSlot.isStale
        });
      } else {
        nextSlot = computeFreshSlotForView(raw, viewId, dir, {
          hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
          viewport
        });
      }

      applySlotToActiveState(nextSlot);
      pushHistory(snapshotFromSlot(nextSlot));
      persistActiveSlot(viewId, nextSlot, viewport, true);
      bumpFitTrigger();
    },
    [
      raw,
      activeViewId,
      currentDirection,
      subgraphs,
      organizedGroups,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      groupPositions,
      viewport,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot,
      bumpFitTrigger
    ]
  );

  const selectOrSwitchLayoutView = useCallback(
    (viewId: LayoutViewId) => {
      if (!raw) return;
      setActiveSubgraphId(null);

      if (viewId === activeViewId) {
        return;
      }

      const cached = viewsRef.current[viewId];
      if (cached) {
        const nextSlot = cloneLayoutViewSlot(cached);
        applySlotToActiveState(nextSlot);
        pushHistory(snapshotFromSlot(nextSlot));
        persistActiveSlot(viewId, nextSlot, viewport, true);
        bumpFitTrigger();
        return;
      }

      if (viewId === 'functional_ai') {
        return;
      }

      const freshSlot = computeFreshSlotForView(raw, viewId, currentDirection, {
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
        viewport
      });
      applySlotToActiveState(freshSlot);
      pushHistory(snapshotFromSlot(freshSlot));
      persistActiveSlot(viewId, freshSlot, viewport, true);
      bumpFitTrigger();
    },
    [
      raw,
      activeViewId,
      currentDirection,
      viewport,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot,
      bumpFitTrigger
    ]
  );

  const restoreActiveViewBaseline = useCallback(
    (targetViewId?: LayoutViewId) => {
      const vid = targetViewId || activeViewId;
      const targetSlot =
        vid === activeViewId ? buildCurrentSlot() : viewsRef.current[vid];
      if (!targetSlot) return;

      const restored = restoreSlotFromBaseline(targetSlot, raw, {
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts
      });

      if (vid === activeViewId) {
        setActiveSubgraphId(null);
        applySlotToActiveState(restored);
        pushHistory(snapshotFromSlot(restored));
        persistActiveSlot(vid, restored, viewport, true);
        bumpFitTrigger();
      } else {
        const nextViews = updateSlotInViews(vid, restored);
        persistExistingViews(activeViewId, nextViews, viewport, true);
      }
    },
    [
      activeViewId,
      raw,
      viewport,
      buildCurrentSlot,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot,
      updateSlotInViews,
      persistExistingViews,
      bumpFitTrigger
    ]
  );

  const changeLayoutDirection = useCallback(
    (direction: LayoutDirection) => {
      if (!raw) return;

      if (activeSubgraphId && drillDownProjection) {
        const res = runLayout('smart', drillDownProjection.interior.interiorRaw, direction, {
          hideUnconnectedPorts: false
        });
        setInteriorPositions(res.nodePositions);
        setCurrentDirection(direction);
        bumpFitTrigger();
        return;
      }

      if (activeViewId === 'original') {
        setCurrentDirection(direction);
        const updated = buildCurrentSlot({ direction });
        persistActiveSlot('original', updated, viewport, true);
        return;
      }

      if (activeViewId === 'functional_ai') {
        // Re-orient existing AI-generated groups locally with zero LLM tokens
        const projection = projectGraphWithSubgraphs(
          raw,
          subgraphs,
          organizedGroups,
          nodePositions,
          groupPositions
        );
        const res = runLayout('smart', projection.projectedRaw, direction, {
          hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
          activeGroups: projection.projectedGroups,
          nodePositions,
          nodeSizes,
          collapsedNodeIds,
          groupPositions
        });
        const mergedPositions = { ...nodePositions, ...res.nodePositions };
        const hasCollapsed = subgraphs.some(s => s.collapsed);
        const nextGroups = hasCollapsed ? organizedGroups : res.organizedGroups;
        const nextSlot = buildSlotFromLayoutResult({
          viewId: 'functional_ai',
          direction,
          result: {
            nodePositions: mergedPositions,
            groupPositions: res.groupPositions,
            organizedGroups: nextGroups
          },
          nodeSizes: Object.keys(nodeSizes).length > 0 ? nodeSizes : undefined,
          collapsedNodeIds: collapsedNodeIds.length > 0 ? collapsedNodeIds : undefined,
          subgraphs,
          viewport,
          topologySignature: topologySignatureRef.current || computeTopologySignature(raw),
          aiMeta: activeAiMeta,
          isModified,
          isStale
        });
        applySlotToActiveState(nextSlot);
        pushHistory(snapshotFromSlot(nextSlot));
        persistActiveSlot('functional_ai', nextSlot, viewport, true);
        bumpFitTrigger();
        return;
      }

      recomputeLayoutView(activeViewId, direction);
    },
    [
      raw,
      activeSubgraphId,
      drillDownProjection,
      activeViewId,
      subgraphs,
      organizedGroups,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      groupPositions,
      viewport,
      activeAiMeta,
      isModified,
      isStale,
      buildCurrentSlot,
      persistActiveSlot,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      recomputeLayoutView,
      bumpFitTrigger
    ]
  );

  const applyLayout = useCallback(
    (algorithm: LayoutAlgorithm, direction?: LayoutDirection) => {
      if (!raw) return;
      if (activeSubgraphId && drillDownProjection) {
        const dir = direction || currentDirection;
        const res = runLayout('smart', drillDownProjection.interior.interiorRaw, dir, {
          hideUnconnectedPorts: false
        });
        setInteriorPositions(res.nodePositions);
        if (direction) setCurrentDirection(direction);
        bumpFitTrigger();
        return;
      }

      const normalized = normalizeLayoutAlgorithm(algorithm);
      const targetViewId = resolveLayoutViewId(normalized, Boolean(viewsRef.current.functional_ai));
      if (direction && direction !== currentDirection) {
        recomputeLayoutView(targetViewId, direction);
        return;
      }
      recomputeLayoutView(targetViewId, currentDirection);
    },
    [raw, activeSubgraphId, drillDownProjection, currentDirection, recomputeLayoutView, bumpFitTrigger]
  );

  const applyAutoGroupOrganize = useCallback(
    (direction?: LayoutDirection) => recomputeLayoutView('semantic', direction),
    [recomputeLayoutView]
  );

  const applyGroupAssignments = useCallback(
    (
      assignments: SemanticGroupAssignment[],
      direction?: LayoutDirection,
      targetViewId: LayoutViewId = 'semantic',
      aiMeta?: LayoutViewAiMeta
    ) => {
      if (!raw) return;
      const { sanitized } = sanitizeGroupAssignments(raw, assignments);
      if (sanitized.length === 0) return;

      setActiveSubgraphId(null);
      const dir = direction || currentDirection;
      const assignedIds = new Set<string>();
      sanitized.forEach(a => a.nodeIds.forEach(id => assignedIds.add(id)));

      const clusters = sanitized.map(a => ({
        id: a.groupId,
        title: a.title,
        color: a.color,
        order: a.order,
        nodeIds: a.nodeIds,
        isSingleton: false
      }));

      raw.nodes.forEach(n => {
        const id = String(n.id);
        if (!assignedIds.has(id)) {
          clusters.push({
            id: `__single_${id}`,
            title: n.title || n.type,
            color: 'var(--color-text-muted)',
            order: 0,
            nodeIds: [id],
            isSingleton: true
          });
        }
      });

      const res = runCompoundLayout(raw, clusters, dir, {
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
        ...(targetViewId === 'functional' || targetViewId === 'functional_ai'
          ? { nodesep: 56, ranksep: 96 }
          : {})
      });

      const nextGroups: ComfyGroup[] = sanitized
        .filter(a => Boolean(res.groupPositions[a.groupId]))
        .map(a => ({
          id: a.groupId,
          title: a.title,
          color: a.color,
          font_size: 14,
          bounding: res.groupPositions[a.groupId]
        }));

      const nextSlot = buildSlotFromLayoutResult({
        viewId: targetViewId,
        direction: dir,
        result: {
          nodePositions: res.nodePositions,
          groupPositions: res.groupPositions,
          organizedGroups: nextGroups
        },
        subgraphs: [],
        viewport,
        topologySignature: computeTopologySignature(raw),
        aiMeta,
        isModified: false,
        isStale: false
      });

      applySlotToActiveState(nextSlot);
      pushHistory(snapshotFromSlot(nextSlot));
      persistActiveSlot(targetViewId, nextSlot, viewport, true);
      bumpFitTrigger();
    },
    [
      raw,
      currentDirection,
      viewport,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot,
      bumpFitTrigger
    ]
  );

  const organizeFunctionalWithLlm = useCallback(
    async (options?: {
      workflowId?: string;
      workflowName?: string;
      modelInfo?: string;
      providerId?: LlmProviderId;
      model?: string;
      direction?: LayoutDirection;
    }): Promise<boolean> => {
      if (!raw || raw.nodes.length === 0) return false;

      llmAbortRef.current?.abort();
      const controller = new AbortController();
      llmAbortRef.current = controller;

      setIsLlmOrganizing(true);
      setLlmOrganizeError(null);
      setLlmOrganizeNotice(null);

      try {
        const res = await requestLlmWorkflowOrganize(raw, {
          workflowId: options?.workflowId ?? workflowId,
          workflowName: options?.workflowName,
          modelInfo: options?.modelInfo,
          providerId: options?.providerId,
          model: options?.model,
          signal: controller.signal
        });
        if (controller.signal.aborted) return false;

        applyGroupAssignments(res.groups, options?.direction, 'functional_ai', {
          providerId: res.providerId,
          model: res.model,
          summary: res.workflowSummary,
          generatedAt: Date.now()
        });
        const sec = (res.durationMs / 1000).toFixed(1);
        setLlmOrganizeNotice(
          `${res.model} 已完成语义重组（${res.groups.length} 个模块，${sec}s）：${res.workflowSummary}`
        );
        return true;
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') return false;
        setLlmOrganizeError(err instanceof Error ? err.message : 'AI 语义分组请求失败');
        return false;
      } finally {
        if (llmAbortRef.current === controller) llmAbortRef.current = null;
        setIsLlmOrganizing(false);
      }
    },
    [raw, applyGroupAssignments]
  );

  const resetOriginal = useCallback(() => {
    selectOrSwitchLayoutView('original');
  }, [selectOrSwitchLayoutView]);

  const captureLayoutSnapshot = useCallback(
    () => snapshotFromSlot(buildCurrentSlot()),
    [snapshotFromSlot, buildCurrentSlot]
  );

  const restoreLayoutSnapshot = useCallback(
    (snapshot: LayoutSnapshot) => {
      const slot = applySnapshotToState(snapshot);
      persistActiveSlot(snapshot.viewId, slot, viewport, true);
      bumpFitTrigger();
    },
    [applySnapshotToState, persistActiveSlot, viewport, bumpFitTrigger]
  );

  const executeCommand = useCallback(
    (cmd: WorkflowOrganizeCommand) => {
      switch (cmd.type) {
        case 'APPLY_LAYOUT':
          applyLayout(cmd.algorithm, cmd.direction);
          break;
        case 'AUTO_GROUP_BY_RULES':
          applyAutoGroupOrganize(cmd.direction);
          break;
        case 'ASSIGN_GROUPS':
          applyGroupAssignments(cmd.assignments, cmd.direction, 'semantic');
          break;
        case 'RESET_ORIGINAL':
          resetOriginal();
          break;
      }
    },
    [applyLayout, applyAutoGroupOrganize, applyGroupAssignments, resetOriginal]
  );

  const mergePositionsForPatchedRaw = useCallback(
    (patchedRaw: ComfyWorkflowRaw) => {
      const nextSig = computeTopologySignature(patchedRaw);
      topologySignatureRef.current = nextSig;

      const alignedActive = alignSlotToPatchedRaw(buildCurrentSlot(), patchedRaw, nextSig);
      const nextViews = markNonActiveSlotsStale(
        {
          ...viewsRef.current,
          [activeViewId]: alignedActive
        },
        activeViewId,
        nextSig
      );

      replaceAllViews(nextViews);
      applySlotToActiveState(alignedActive);
      pushHistory(snapshotFromSlot(alignedActive));
      persistActiveSlot(activeViewId, alignedActive, viewport, true, nextViews);
    },
    [
      activeViewId,
      viewport,
      buildCurrentSlot,
      replaceAllViews,
      applySlotToActiveState,
      pushHistory,
      snapshotFromSlot,
      persistActiveSlot
    ]
  );

  const viewSummaries = useMemo(() => {
    const out = {} as Record<LayoutViewId, LayoutViewSummary>;
    for (const viewId of ALL_LAYOUT_VIEW_IDS) {
      const slot = viewId === activeViewId ? buildCurrentSlot() : viewSlots[viewId];
      out[viewId] = {
        viewId,
        hasSavedSlot: Boolean(viewSlots[viewId]),
        direction: slot?.direction,
        isModified: Boolean(slot?.isModified),
        isStale: Boolean(slot?.isStale),
        hasCleanBaseline: Boolean(slot?.cleanBaseline),
        aiMeta: slot?.aiMeta,
        updatedAt: slot?.updatedAt
      };
    }
    return out;
  }, [activeViewId, viewSlots, buildCurrentSlot]);

  const effectiveRaw = drillDownProjection
    ? drillDownProjection.interior.interiorRaw
    : topLevelProjection?.projectedRaw ?? raw;
  const effectiveNodePositions = drillDownProjection ? interiorPositions : nodePositions;
  const effectiveGroupPositions = drillDownProjection
    ? drillDownProjection.interior.groupPositions
    : groupPositions;
  const effectiveGroups = drillDownProjection ? [] : topLevelProjection?.projectedGroups;

  return {
    currentLayout: activeViewId,
    activeViewId,
    isModified,
    isStale,
    activeAiMeta,
    viewSummaries,
    currentDirection,
    nodePositions: effectiveNodePositions,
    nodeSizes: drillDownProjection ? {} : nodeSizes,
    collapsedNodeIds: drillDownProjection ? [] : collapsedNodeIds,
    groupPositions: effectiveGroupPositions,
    organizedGroups: effectiveGroups,
    subgraphs,
    activeSubgraphId,
    activeSubgraph: drillDownProjection?.context ?? null,
    projectedRaw: effectiveRaw,
    projectedGroups: effectiveGroups,
    viewport,
    canUndo,
    canRedo,
    fitTrigger,
    isLlmOrganizing,
    llmOrganizeError,
    llmOrganizeNotice,
    clearLlmFeedback,
    organizeFunctionalWithLlm,
    hydrateLayout,
    updateNodePositions,
    updateNodeSizes,
    resetNodeSize,
    toggleNodeCollapsed,
    ...groupActions,
    updateViewport,
    selectOrSwitchLayoutView,
    recomputeLayoutView,
    restoreActiveViewBaseline,
    changeLayoutDirection,
    applyLayout,
    applyAutoGroupOrganize,
    resetOriginal,
    undo,
    redo,
    triggerFitToView: bumpFitTrigger,
    executeCommand,
    captureLayoutSnapshot,
    restoreLayoutSnapshot,
    mergePositionsForPatchedRaw,
    ...subgraphActions
  };
}
