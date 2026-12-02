/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection,
  WorkflowLayoutRecord
} from '../types/workflow';
import { loadCanvasSettings } from '../types/canvasSettings';
import { StorageService } from '../lib/storage';
import { runLayout, extractOriginalLayout } from '../lib/layout';
import {
  runCompoundLayout,
  SemanticGroupAssignment,
  WorkflowOrganizeCommand
} from '../lib/workflowOrganizer';
import { sanitizeGroupAssignments } from '../lib/backend';

interface LayoutSnapshot {
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  layoutType: LayoutAlgorithm;
}

export interface WorkflowOrganizerController {
  currentLayout: LayoutAlgorithm;
  currentDirection: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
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
      if (savedLayout && Object.keys(savedLayout.nodePositions || {}).length > 0) {
        setNodePositions(savedLayout.nodePositions);
        setGroupPositions(savedLayout.groupPositions || {});
        setOrganizedGroups(savedLayout.organizedGroups);
        setCurrentLayout(savedLayout.layoutType);
        setCurrentDirection(savedLayout.direction || 'LR');
        setViewport(savedLayout.viewport || { x: 60, y: 60, zoom: 0.85 });

        historyRef.current = [
          JSON.parse(
            JSON.stringify({
              nodePositions: savedLayout.nodePositions,
              groupPositions: savedLayout.groupPositions || {},
              organizedGroups: savedLayout.organizedGroups,
              layoutType: savedLayout.layoutType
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
        setCurrentLayout('smart');
        setCurrentDirection('LR');

        historyRef.current = [
          JSON.parse(
            JSON.stringify({
              nodePositions: res.nodePositions,
              groupPositions: res.groupPositions,
              organizedGroups: res.organizedGroups,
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
          viewport: { x: 60, y: 60, zoom: 0.85 },
          updatedAt: Date.now()
        });
      }
    },
    [workflowId]
  );

  const updateNodePositions = useCallback(
    (newPositions: Record<string, { x: number; y: number }>, addToHistory: boolean = false) => {
      setNodePositions(newPositions);
      if (addToHistory) {
        setCurrentLayout('custom');
        pushHistory({
          nodePositions: newPositions,
          groupPositions,
          organizedGroups,
          layoutType: 'custom'
        });
        persistLayout(newPositions, groupPositions, organizedGroups, 'custom', currentDirection, viewport);
      }
    },
    [groupPositions, organizedGroups, currentDirection, viewport, pushHistory, persistLayout]
  );

  const updateViewport = useCallback(
    (vp: { x: number; y: number; zoom: number }) => {
      setViewport(vp);
      persistLayout(nodePositions, groupPositions, organizedGroups, currentLayout, currentDirection, vp);
    },
    [nodePositions, groupPositions, organizedGroups, currentLayout, currentDirection, persistLayout]
  );

  const applyLayout = useCallback(
    (algorithm: LayoutAlgorithm, direction?: LayoutDirection) => {
      if (!raw) return;
      const dir = direction || currentDirection;
      const res = runLayout(algorithm, raw, dir, {
        hideUnconnectedPorts: loadCanvasSettings().hideUnconnectedPorts,
        activeGroups: algorithm === 'semantic' ? undefined : organizedGroups
      });

      const nextGroups = algorithm === 'semantic' ? res.organizedGroups : organizedGroups;

      setNodePositions(res.nodePositions);
      setGroupPositions(res.groupPositions);
      setOrganizedGroups(nextGroups);
      setCurrentLayout(algorithm);
      if (direction) setCurrentDirection(direction);

      pushHistory({
        nodePositions: res.nodePositions,
        groupPositions: res.groupPositions,
        organizedGroups: nextGroups,
        layoutType: algorithm
      });
      persistLayout(res.nodePositions, res.groupPositions, nextGroups, algorithm, dir, viewport);
      setFitTrigger(k => k + 1);
    },
    [raw, currentDirection, organizedGroups, viewport, pushHistory, persistLayout]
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

      setNodePositions(res.nodePositions);
      setGroupPositions(res.groupPositions);
      setOrganizedGroups(nextGroups);
      setCurrentLayout('semantic');
      if (direction) setCurrentDirection(direction);

      pushHistory({
        nodePositions: res.nodePositions,
        groupPositions: res.groupPositions,
        organizedGroups: nextGroups,
        layoutType: 'semantic'
      });
      persistLayout(res.nodePositions, res.groupPositions, nextGroups, 'semantic', dir, viewport);
      setFitTrigger(k => k + 1);
    },
    [raw, currentDirection, viewport, pushHistory, persistLayout]
  );

  const resetOriginal = useCallback(() => {
    if (!raw) return;
    const res = extractOriginalLayout(raw);
    setNodePositions(res.nodePositions);
    setGroupPositions(res.groupPositions);
    setOrganizedGroups(undefined);
    setCurrentLayout('original');

    pushHistory({
      nodePositions: res.nodePositions,
      groupPositions: res.groupPositions,
      organizedGroups: undefined,
      layoutType: 'original'
    });
    persistLayout(res.nodePositions, res.groupPositions, undefined, 'original', currentDirection, viewport);
    setFitTrigger(k => k + 1);
  }, [raw, currentDirection, viewport, pushHistory, persistLayout]);

  const undo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current--;
      const snap = historyRef.current[historyIndexRef.current];
      setNodePositions(snap.nodePositions);
      setGroupPositions(snap.groupPositions);
      setOrganizedGroups(snap.organizedGroups);
      setCurrentLayout(snap.layoutType);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
      persistLayout(
        snap.nodePositions,
        snap.groupPositions,
        snap.organizedGroups,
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
      setNodePositions(snap.nodePositions);
      setGroupPositions(snap.groupPositions);
      setOrganizedGroups(snap.organizedGroups);
      setCurrentLayout(snap.layoutType);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
      persistLayout(
        snap.nodePositions,
        snap.groupPositions,
        snap.organizedGroups,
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
        layoutType: currentLayout
      });
      persistLayout(
        nextPositions,
        groupPositions,
        organizedGroups,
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
      currentLayout,
      currentDirection,
      viewport,
      pushHistory,
      persistLayout
    ]
  );

  return {
    currentLayout,
    currentDirection,
    nodePositions,
    groupPositions,
    organizedGroups,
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
    mergePositionsForPatchedRaw
  };
}
