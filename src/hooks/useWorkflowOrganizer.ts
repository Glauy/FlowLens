/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection,
  SubgraphDefinition,
  WorkflowLayoutRecord
} from '../types/workflow';
import { loadCanvasSettings } from '../types/canvasSettings';
import { StorageService } from '../lib/storage';
import { runLayout, extractOriginalLayout, normalizeLayoutAlgorithm } from '../lib/layout';
import {
  buildAutoStageSubgraphs,
  createSubgraphFromSelection,
  projectGraphWithSubgraphs,
  projectSubgraphInterior,
  runCompoundLayout,
  SemanticGroupAssignment,
  WorkflowOrganizeCommand
} from '../lib/workflowOrganizer';
import { sanitizeGroupAssignments } from '../lib/backend';

interface LayoutSnapshot {
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs: SubgraphDefinition[];
  layoutType: LayoutAlgorithm;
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
  currentDirection: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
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
  hydrateLayout: (parsedRaw: ComfyWorkflowRaw, savedLayout: WorkflowLayoutRecord | null) => void;
  updateNodePositions: (newPositions: Record<string, { x: number; y: number }>, addToHistory?: boolean) => void;
  updateViewport: (vp: { x: number; y: number; zoom: number }) => void;
  applyLayout: (algorithm: LayoutAlgorithm, direction?: LayoutDirection) => void;
  applyAutoGroupOrganize: (direction?: LayoutDirection) => void;
  resetOriginal: () => void;
  undo: () => void;
  redo: () => void;
  triggerFitToView: () => void;
  executeCommand: (cmd: WorkflowOrganizeCommand) => void;
  mergePositionsForPatchedRaw: (patchedRaw: ComfyWorkflowRaw) => void;
  // Subgraph actions
  collapseStagesToSubgraphs: () => void;
  expandAllSubgraphs: () => void;
  packNodesIntoSubgraph: (selectedIds: string[], title?: string) => boolean;
  toggleSubgraphCollapsed: (subgraphId: string) => void;
  dissolveSubgraph: (subgraphId: string) => void;
  enterSubgraph: (subgraphId: string) => void;
  exitSubgraph: () => void;
}

export function useWorkflowOrganizer(
  workflowId: string,
  raw: ComfyWorkflowRaw | null
): WorkflowOrganizerController {
  const [currentLayout, setCurrentLayout] = useState<LayoutAlgorithm>('smart');
  const [currentDirection, setCurrentDirection] = useState<LayoutDirection>('LR');
  const [nodePositions, setNodePositions] = useState<Record<string, { x: number; y: number }>>({});
  const [groupPositions, setGroupPositions] = useState<Record<string, [number, number, number, number]>>({});
  const [organizedGroups, setOrganizedGroups] = useState<ComfyGroup[] | undefined>(undefined);
  const [subgraphs, setSubgraphs] = useState<SubgraphDefinition[]>([]);
  const [activeSubgraphId, setActiveSubgraphId] = useState<string | null>(null);
  const [interiorPositions, setInteriorPositions] = useState<Record<string, { x: number; y: number }>>({});

  const [viewport, setViewport] = useState<{ x: number; y: number; zoom: number }>({ x: 60, y: 60, zoom: 0.85 });
  const [fitTrigger, setFitTrigger] = useState(0);

  const historyRef = useRef<LayoutSnapshot[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const persistTimerRef = useRef<number | null>(null);
  const pendingLayoutRef = useRef<WorkflowLayoutRecord | null>(null);

  const flushPendingLayout = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (pendingLayoutRef.current) {
      StorageService.saveWorkflowLayout(pendingLayoutRef.current);
      pendingLayoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      flushPendingLayout();
    };
  }, [workflowId, flushPendingLayout]);

  const persistLayout = useCallback(
    (
      positions: Record<string, { x: number; y: number }>,
      groups: Record<string, [number, number, number, number]>,
      customGroups: ComfyGroup[] | undefined,
      savedSubgraphs: SubgraphDefinition[],
      type: LayoutAlgorithm,
      dir: LayoutDirection,
      vp: { x: number; y: number; zoom: number },
      immediate: boolean = false
    ) => {
      const payload: WorkflowLayoutRecord = {
        workflowId,
        layoutType: type,
        direction: dir,
        nodePositions: positions,
        groupPositions: groups,
        organizedGroups: customGroups,
        subgraphs: savedSubgraphs,
        viewport: vp,
        updatedAt: Date.now()
      };
      pendingLayoutRef.current = payload;

      if (immediate) {
        flushPendingLayout();
        return;
      }

      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
      persistTimerRef.current = window.setTimeout(() => {
        flushPendingLayout();
      }, 350);
    },
    [workflowId, flushPendingLayout]
  );

  const pushHistory = useCallback((snapshot: LayoutSnapshot) => {
    const nextHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
    nextHistory.push(JSON.parse(JSON.stringify(snapshot)));
    if (nextHistory.length > 30) nextHistory.shift();
    historyRef.current = nextHistory;
    historyIndexRef.current = nextHistory.length - 1;
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(false);
  }, []);

  const hydrateLayout = useCallback(
    (parsedRaw: ComfyWorkflowRaw, savedLayout: WorkflowLayoutRecord | null) => {
      setActiveSubgraphId(null);
      setInteriorPositions({});

      if (savedLayout && Object.keys(savedLayout.nodePositions || {}).length > 0) {
        const normalizedType = normalizeLayoutAlgorithm(savedLayout.layoutType);
        const restoredSubgraphs = savedLayout.subgraphs || [];
        setNodePositions(savedLayout.nodePositions);
        setGroupPositions(savedLayout.groupPositions || {});
        setOrganizedGroups(savedLayout.organizedGroups);
        setSubgraphs(restoredSubgraphs);
        setCurrentLayout(normalizedType);
        setCurrentDirection(savedLayout.direction || 'LR');
        setViewport(savedLayout.viewport || { x: 60, y: 60, zoom: 0.85 });

        historyRef.current = [
          JSON.parse(
            JSON.stringify({
              nodePositions: savedLayout.nodePositions,
              groupPositions: savedLayout.groupPositions || {},
              organizedGroups: savedLayout.organizedGroups,
              subgraphs: restoredSubgraphs,
              layoutType: normalizedType
            })
          )
        ];
        historyIndexRef.current = 0;
        setCanUndo(false);
        setCanRedo(false);
      } else {
        const res = runLayout('smart', parsedRaw, 'LR', {
          hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts
        });
        setNodePositions(res.nodePositions);
        setGroupPositions(res.groupPositions);
        setOrganizedGroups(res.organizedGroups);
        setSubgraphs([]);
        setCurrentLayout('smart');
        setCurrentDirection('LR');

        historyRef.current = [
          JSON.parse(
            JSON.stringify({
              nodePositions: res.nodePositions,
              groupPositions: res.groupPositions,
              organizedGroups: res.organizedGroups,
              subgraphs: [],
              layoutType: 'smart'
            })
          )
        ];
        historyIndexRef.current = 0;
        setCanUndo(false);
        setCanRedo(false);

        StorageService.saveWorkflowLayout({
          workflowId,
          layoutType: 'smart',
          direction: 'LR',
          nodePositions: res.nodePositions,
          groupPositions: res.groupPositions,
          organizedGroups: res.organizedGroups,
          subgraphs: [],
          viewport: { x: 60, y: 60, zoom: 0.85 },
          updatedAt: Date.now()
        });
      }
    },
    [workflowId]
  );

  // Compute top-level projected graph (collapses active subgraphs into Subgraph cards)
  const topLevelProjection = useMemo(() => {
    if (!raw) return null;
    return projectGraphWithSubgraphs(raw, subgraphs, organizedGroups, nodePositions, groupPositions);
  }, [raw, subgraphs, organizedGroups, nodePositions, groupPositions]);

  // Compute active subgraph interior projection when drilled down
  const drillDownProjection = useMemo(() => {
    if (!raw || !activeSubgraphId) return null;

    const sgDef = subgraphs.find(s => s.id === activeSubgraphId);
    if (sgDef) {
      const interior = projectSubgraphInterior(raw, sgDef, currentDirection);
      return {
        context: {
          id: sgDef.id,
          title: sgDef.title,
          nodeCount: sgDef.nodeIds.length,
          isNative: false,
          definition: sgDef
        } as ActiveSubgraphContext,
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
        const interior = projectSubgraphInterior(raw, syntheticMeta, currentDirection, nativeDef);
        return {
          context: {
            id: activeSubgraphId,
            title: nativeDef.name || `子图 ${nativeDef.id}`,
            nodeCount: nativeDef.nodes?.length || 0,
            isNative: true
          } as ActiveSubgraphContext,
          interior
        };
      }
    }

    return null;
  }, [raw, activeSubgraphId, subgraphs, currentDirection]);

  // Reset interior draggable positions cleanly whenever entering a different subgraph
  useEffect(() => {
    if (drillDownProjection) {
      setInteriorPositions(drillDownProjection.interior.nodePositions);
    } else {
      setInteriorPositions({});
    }
  }, [activeSubgraphId, drillDownProjection]);

  const commitSubgraphState = useCallback(
    (
      nextSubgraphs: SubgraphDefinition[],
      nextOrganizedGroups: ComfyGroup[] | undefined = organizedGroups,
      layoutAlgo: LayoutAlgorithm = currentLayout === 'original' ? 'smart' : currentLayout
    ) => {
      if (!raw) return;
      const projection = projectGraphWithSubgraphs(
        raw,
        nextSubgraphs,
        nextOrganizedGroups,
        nodePositions,
        groupPositions
      );
      const res = runLayout('smart', projection.projectedRaw, currentDirection, {
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
        activeGroups: projection.projectedGroups,
        nodePositions,
        groupPositions
      });

      const mergedPositions = {
        ...nodePositions,
        ...res.nodePositions
      };

      setSubgraphs(nextSubgraphs);
      setOrganizedGroups(nextOrganizedGroups);
      setNodePositions(mergedPositions);
      setGroupPositions(res.groupPositions);
      setCurrentLayout(layoutAlgo);

      pushHistory({
        nodePositions: mergedPositions,
        groupPositions: res.groupPositions,
        organizedGroups: nextOrganizedGroups,
        subgraphs: nextSubgraphs,
        layoutType: layoutAlgo
      });
      persistLayout(
        mergedPositions,
        res.groupPositions,
        nextOrganizedGroups,
        nextSubgraphs,
        layoutAlgo,
        currentDirection,
        viewport,
        true
      );
      setFitTrigger(k => k + 1);
    },
    [
      raw,
      organizedGroups,
      currentLayout,
      nodePositions,
      groupPositions,
      currentDirection,
      viewport,
      pushHistory,
      persistLayout
    ]
  );

  const collapseStagesToSubgraphs = useCallback(() => {
    if (!raw) return;
    const useFunctional =
      currentLayout === 'functional' ||
      Boolean(organizedGroups?.some(g => String(g.id || '').startsWith('func_')));
    const autoSubgraphs = buildAutoStageSubgraphs(raw, useFunctional ? 'functional' : 'semantic');
    if (autoSubgraphs.length === 0) return;
    setActiveSubgraphId(null);
    commitSubgraphState(autoSubgraphs, organizedGroups, 'smart');
  }, [raw, currentLayout, organizedGroups, commitSubgraphState]);

  const expandAllSubgraphs = useCallback(() => {
    if (!raw || subgraphs.length === 0) return;
    setActiveSubgraphId(null);
    const expanded = subgraphs.map(s => ({ ...s, collapsed: false }));
    commitSubgraphState(expanded, organizedGroups, currentLayout);
  }, [raw, subgraphs, organizedGroups, currentLayout, commitSubgraphState]);

  const packNodesIntoSubgraph = useCallback(
    (selectedIds: string[], title?: string): boolean => {
      if (!raw) return false;
      const created = createSubgraphFromSelection(raw, selectedIds, subgraphs, title);
      if (!created) return false;
      setActiveSubgraphId(null);
      commitSubgraphState(created.nextSubgraphs, organizedGroups, 'smart');
      return true;
    },
    [raw, subgraphs, organizedGroups, commitSubgraphState]
  );

  const toggleSubgraphCollapsed = useCallback(
    (subgraphId: string) => {
      const exists = subgraphs.some(s => s.id === subgraphId);
      if (!exists) return;
      if (activeSubgraphId === subgraphId) {
        setActiveSubgraphId(null);
      }
      const next = subgraphs.map(s =>
        s.id === subgraphId ? { ...s, collapsed: !s.collapsed } : s
      );
      commitSubgraphState(next, organizedGroups, currentLayout);
    },
    [subgraphs, activeSubgraphId, organizedGroups, currentLayout, commitSubgraphState]
  );

  const dissolveSubgraph = useCallback(
    (subgraphId: string) => {
      const next = subgraphs.filter(s => s.id !== subgraphId);
      if (next.length === subgraphs.length) return;
      if (activeSubgraphId === subgraphId) {
        setActiveSubgraphId(null);
      }
      commitSubgraphState(next, organizedGroups, currentLayout);
    },
    [subgraphs, activeSubgraphId, organizedGroups, currentLayout, commitSubgraphState]
  );

  const enterSubgraph = useCallback(
    (subgraphId: string) => {
      if (!raw) return;
      const isUserSubgraph = subgraphs.some(s => s.id === subgraphId);
      if (isUserSubgraph) {
        setActiveSubgraphId(subgraphId);
        setFitTrigger(k => k + 1);
        return;
      }

      // Check native ComfyUI definitions.subgraphs by node ID or subgraph type ID
      const node = raw.nodes.find(n => String(n.id) === subgraphId);
      const nativeId = node?.type || subgraphId;
      const nativeMatch = raw.definitions?.subgraphs?.find(s => s.id === nativeId);
      if (nativeMatch) {
        setActiveSubgraphId(`native:${nativeMatch.id}`);
        setFitTrigger(k => k + 1);
      }
    },
    [raw, subgraphs]
  );

  const exitSubgraph = useCallback(() => {
    setActiveSubgraphId(null);
    setFitTrigger(k => k + 1);
  }, []);

  const updateNodePositions = useCallback(
    (newPositions: Record<string, { x: number; y: number }>, addToHistory: boolean = false) => {
      if (activeSubgraphId) {
        setInteriorPositions(newPositions);
        return;
      }
      setNodePositions(newPositions);
      if (addToHistory) {
        setCurrentLayout('custom');
        pushHistory({
          nodePositions: newPositions,
          groupPositions,
          organizedGroups,
          subgraphs,
          layoutType: 'custom'
        });
        persistLayout(
          newPositions,
          groupPositions,
          organizedGroups,
          subgraphs,
          'custom',
          currentDirection,
          viewport
        );
      }
    },
    [activeSubgraphId, groupPositions, organizedGroups, subgraphs, currentDirection, viewport, pushHistory, persistLayout]
  );

  const updateViewport = useCallback(
    (vp: { x: number; y: number; zoom: number }) => {
      setViewport(vp);
      if (!activeSubgraphId) {
        persistLayout(
          nodePositions,
          groupPositions,
          organizedGroups,
          subgraphs,
          currentLayout,
          currentDirection,
          vp
        );
      }
    },
    [activeSubgraphId, nodePositions, groupPositions, organizedGroups, subgraphs, currentLayout, currentDirection, persistLayout]
  );

  const applyLayout = useCallback(
    (algorithm: LayoutAlgorithm, direction?: LayoutDirection) => {
      if (!raw) return;
      const normalized = normalizeLayoutAlgorithm(algorithm);
      const dir = direction || currentDirection;

      // If drilled into a Subgraph, re-layout the subgraph interior directly
      if (activeSubgraphId && drillDownProjection) {
        const res = runLayout('smart', drillDownProjection.interior.interiorRaw, dir, {
          hideUnconnectedPorts: false
        });
        setInteriorPositions(res.nodePositions);
        if (direction) setCurrentDirection(direction);
        setFitTrigger(k => k + 1);
        return;
      }

      if (normalized === 'semantic' || normalized === 'functional') {
        // 规范语义重组 / 功能模块重组：删除原本杂乱旧分组与折叠子图，按目标策略重新组织工作流
        const res = runLayout(normalized, raw, dir, {
          hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts
        });
        const nextGroups = res.organizedGroups;
        const nextSubgraphs: SubgraphDefinition[] = [];

        setSubgraphs(nextSubgraphs);
        setNodePositions(res.nodePositions);
        setGroupPositions(res.groupPositions);
        setOrganizedGroups(nextGroups);
        setCurrentLayout(normalized);
        if (direction) setCurrentDirection(direction);

        pushHistory({
          nodePositions: res.nodePositions,
          groupPositions: res.groupPositions,
          organizedGroups: nextGroups,
          subgraphs: nextSubgraphs,
          layoutType: normalized
        });
        persistLayout(
          res.nodePositions,
          res.groupPositions,
          nextGroups,
          nextSubgraphs,
          normalized,
          dir,
          viewport,
          true
        );
        setFitTrigger(k => k + 1);
        return;
      }

      // smart (拓扑分层整理): 保留当前有效分组与已折叠子图（传入实时坐标与包围盒避免错配或残留空框）
      const projection = projectGraphWithSubgraphs(
        raw,
        subgraphs,
        organizedGroups,
        nodePositions,
        groupPositions
      );
      const res = runLayout('smart', projection.projectedRaw, dir, {
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
        activeGroups: projection.projectedGroups,
        nodePositions,
        groupPositions
      });

      const mergedPositions = {
        ...nodePositions,
        ...res.nodePositions
      };
      const hasCollapsedSubgraphs = subgraphs.some(s => s.collapsed);
      const nextGroups = hasCollapsedSubgraphs ? organizedGroups : res.organizedGroups;

      setNodePositions(mergedPositions);
      setGroupPositions(res.groupPositions);
      setOrganizedGroups(nextGroups);
      setCurrentLayout('smart');
      if (direction) setCurrentDirection(direction);

      pushHistory({
        nodePositions: mergedPositions,
        groupPositions: res.groupPositions,
        organizedGroups: nextGroups,
        subgraphs,
        layoutType: 'smart'
      });
      persistLayout(
        mergedPositions,
        res.groupPositions,
        nextGroups,
        subgraphs,
        'smart',
        dir,
        viewport,
        true
      );
      setFitTrigger(k => k + 1);
    },
    [
      raw,
      currentDirection,
      activeSubgraphId,
      drillDownProjection,
      subgraphs,
      organizedGroups,
      nodePositions,
      groupPositions,
      viewport,
      pushHistory,
      persistLayout
    ]
  );

  const applyAutoGroupOrganize = useCallback(
    (direction?: LayoutDirection) => {
      applyLayout('semantic', direction);
    },
    [applyLayout]
  );

  const applyGroupAssignments = useCallback(
    (assignments: SemanticGroupAssignment[], direction?: LayoutDirection) => {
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
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts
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

      const nextSubgraphs: SubgraphDefinition[] = [];
      setSubgraphs(nextSubgraphs);
      setNodePositions(res.nodePositions);
      setGroupPositions(res.groupPositions);
      setOrganizedGroups(nextGroups);
      setCurrentLayout('semantic');
      if (direction) setCurrentDirection(direction);

      pushHistory({
        nodePositions: res.nodePositions,
        groupPositions: res.groupPositions,
        organizedGroups: nextGroups,
        subgraphs: nextSubgraphs,
        layoutType: 'semantic'
      });
      persistLayout(
        res.nodePositions,
        res.groupPositions,
        nextGroups,
        nextSubgraphs,
        'semantic',
        dir,
        viewport
      );
      setFitTrigger(k => k + 1);
    },
    [raw, currentDirection, viewport, pushHistory, persistLayout]
  );

  const resetOriginal = useCallback(() => {
    if (!raw) return;
    setActiveSubgraphId(null);
    const res = extractOriginalLayout(raw);
    const nextSubgraphs: SubgraphDefinition[] = [];
    setSubgraphs(nextSubgraphs);
    setNodePositions(res.nodePositions);
    setGroupPositions(res.groupPositions);
    setOrganizedGroups(undefined);
    setCurrentLayout('original');

    pushHistory({
      nodePositions: res.nodePositions,
      groupPositions: res.groupPositions,
      organizedGroups: undefined,
      subgraphs: nextSubgraphs,
      layoutType: 'original'
    });
    persistLayout(
      res.nodePositions,
      res.groupPositions,
      undefined,
      nextSubgraphs,
      'original',
      currentDirection,
      viewport,
      true
    );
    setFitTrigger(k => k + 1);
  }, [raw, currentDirection, viewport, pushHistory, persistLayout]);

  const undo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current--;
      const snap = historyRef.current[historyIndexRef.current];
      setActiveSubgraphId(null);
      setNodePositions(snap.nodePositions);
      setGroupPositions(snap.groupPositions);
      setOrganizedGroups(snap.organizedGroups);
      setSubgraphs(snap.subgraphs || []);
      setCurrentLayout(snap.layoutType);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
      persistLayout(
        snap.nodePositions,
        snap.groupPositions,
        snap.organizedGroups,
        snap.subgraphs || [],
        snap.layoutType,
        currentDirection,
        viewport
      );
    }
  }, [currentDirection, viewport, persistLayout]);

  const redo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current++;
      const snap = historyRef.current[historyIndexRef.current];
      setActiveSubgraphId(null);
      setNodePositions(snap.nodePositions);
      setGroupPositions(snap.groupPositions);
      setOrganizedGroups(snap.organizedGroups);
      setSubgraphs(snap.subgraphs || []);
      setCurrentLayout(snap.layoutType);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
      persistLayout(
        snap.nodePositions,
        snap.groupPositions,
        snap.organizedGroups,
        snap.subgraphs || [],
        snap.layoutType,
        currentDirection,
        viewport
      );
    }
  }, [currentDirection, viewport, persistLayout]);

  const triggerFitToView = useCallback(() => {
    setFitTrigger(k => k + 1);
  }, []);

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
          applyGroupAssignments(cmd.assignments, cmd.direction);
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
      const nextPositions: Record<string, { x: number; y: number }> = {};
      for (const n of patchedRaw.nodes || []) {
        const id = String(n.id);
        if (nodePositions[id]) {
          nextPositions[id] = nodePositions[id];
        } else if (Array.isArray(n.pos)) {
          nextPositions[id] = { x: Math.round(n.pos[0] || 0), y: Math.round(n.pos[1] || 0) };
        } else {
          nextPositions[id] = { x: 0, y: 0 };
        }
      }
      setNodePositions(nextPositions);
      pushHistory({
        nodePositions: nextPositions,
        groupPositions,
        organizedGroups,
        subgraphs,
        layoutType: currentLayout
      });
      persistLayout(
        nextPositions,
        groupPositions,
        organizedGroups,
        subgraphs,
        currentLayout,
        currentDirection,
        viewport,
        true
      );
    },
    [
      nodePositions,
      groupPositions,
      organizedGroups,
      subgraphs,
      currentLayout,
      currentDirection,
      viewport,
      pushHistory,
      persistLayout
    ]
  );

  const effectiveRaw = drillDownProjection
    ? drillDownProjection.interior.interiorRaw
    : topLevelProjection?.projectedRaw ?? raw;

  const effectiveNodePositions = drillDownProjection
    ? interiorPositions
    : nodePositions;

  const effectiveGroupPositions = drillDownProjection
    ? drillDownProjection.interior.groupPositions
    : groupPositions;

  const effectiveGroups = drillDownProjection
    ? []
    : topLevelProjection?.projectedGroups;

  return {
    currentLayout,
    currentDirection,
    nodePositions: effectiveNodePositions,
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
    hydrateLayout,
    updateNodePositions,
    updateViewport,
    applyLayout,
    applyAutoGroupOrganize,
    resetOriginal,
    undo,
    redo,
    triggerFitToView,
    executeCommand,
    mergePositionsForPatchedRaw,
    collapseStagesToSubgraphs,
    expandAllSubgraphs,
    packNodesIntoSubgraph,
    toggleSubgraphCollapsed,
    dissolveSubgraph,
    enterSubgraph,
    exitSubgraph
  };
}
