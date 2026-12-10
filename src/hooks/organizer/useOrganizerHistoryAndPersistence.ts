/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import type {
  LayoutViewId,
  LayoutViewSlot,
  WorkflowLayoutRecord
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { cloneLayoutSnapshot, type LayoutSnapshot } from './organizerTypes';
import { buildWorkflowLayoutRecord } from './layoutViewStore';

interface UseOrganizerHistoryAndPersistenceOptions {
  workflowId: string;
  viewport: { x: number; y: number; zoom: number };
  applySnapshotToState: (snap: LayoutSnapshot) => void;
  getViewsSnapshot: () => Partial<Record<LayoutViewId, LayoutViewSlot>>;
  updateSlotInViews: (viewId: LayoutViewId, slot: LayoutViewSlot) => Partial<Record<LayoutViewId, LayoutViewSlot>>;
}

export function useOrganizerHistoryAndPersistence({
  workflowId,
  viewport,
  applySnapshotToState,
  getViewsSnapshot,
  updateSlotInViews
}: UseOrganizerHistoryAndPersistenceOptions) {
  const historyRef = useRef<LayoutSnapshot[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const persistTimerRef = useRef<number | null>(null);
  const pendingLayoutRef = useRef<WorkflowLayoutRecord | null>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const flushPendingLayout = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (pendingLayoutRef.current) {
      void StorageService.saveWorkflowLayout(pendingLayoutRef.current);
      pendingLayoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      flushPendingLayout();
    };
  }, [workflowId, flushPendingLayout]);

  const queuePersistRecord = useCallback(
    (record: WorkflowLayoutRecord, immediate: boolean = false) => {
      pendingLayoutRef.current = record;

      if (immediate) {
        flushPendingLayout();
        return;
      }

      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
      persistTimerRef.current = window.setTimeout(flushPendingLayout, 350);
    },
    [flushPendingLayout]
  );

  const persistActiveSlot = useCallback(
    (
      activeViewId: LayoutViewId,
      activeSlot: LayoutViewSlot,
      vp: { x: number; y: number; zoom: number },
      immediate: boolean = false,
      overrideViews?: Partial<Record<LayoutViewId, LayoutViewSlot>>,
      silentStateSync: boolean = false
    ) => {
      let nextViews: Partial<Record<LayoutViewId, LayoutViewSlot>>;
      if (overrideViews) {
        nextViews = overrideViews;
      } else if (silentStateSync) {
        const current = getViewsSnapshot();
        const cloned = { ...activeSlot, viewId: activeViewId, viewport: vp };
        current[activeViewId] = cloned;
        nextViews = current;
      } else {
        nextViews = updateSlotInViews(activeViewId, activeSlot);
      }
      const record = buildWorkflowLayoutRecord({
        workflowId,
        activeViewId,
        activeSlot,
        views: nextViews,
        viewport: vp
      });
      queuePersistRecord(record, immediate);
    },
    [workflowId, getViewsSnapshot, updateSlotInViews, queuePersistRecord]
  );

  const persistExistingViews = useCallback(
    (
      activeViewId: LayoutViewId,
      views: Partial<Record<LayoutViewId, LayoutViewSlot>>,
      vp: { x: number; y: number; zoom: number },
      immediate: boolean = true
    ) => {
      const activeSlot = views[activeViewId] || getViewsSnapshot()[activeViewId];
      if (!activeSlot) return;
      const record = buildWorkflowLayoutRecord({
        workflowId,
        activeViewId,
        activeSlot,
        views,
        viewport: vp
      });
      queuePersistRecord(record, immediate);
    },
    [workflowId, getViewsSnapshot, queuePersistRecord]
  );

  const resetHistory = useCallback((initialSnapshot: LayoutSnapshot) => {
    historyRef.current = [cloneLayoutSnapshot(initialSnapshot)];
    historyIndexRef.current = 0;
    setCanUndo(false);
    setCanRedo(false);
  }, []);

  const pushHistory = useCallback((snapshot: LayoutSnapshot) => {
    const nextHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
    nextHistory.push(cloneLayoutSnapshot(snapshot));
    if (nextHistory.length > 30) nextHistory.shift();
    historyRef.current = nextHistory;
    historyIndexRef.current = nextHistory.length - 1;
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(false);
  }, []);

  const restoreHistoryIndex = useCallback(
    (nextIndex: number) => {
      historyIndexRef.current = nextIndex;
      const snap = cloneLayoutSnapshot(historyRef.current[nextIndex]);
      const currentVp = viewportRef.current;
      applySnapshotToState(snap);
      setCanUndo(nextIndex > 0);
      setCanRedo(nextIndex < historyRef.current.length - 1);

      const activeSlot: LayoutViewSlot = {
        viewId: snap.viewId,
        direction: snap.direction,
        nodePositions: snap.nodePositions,
        nodeSizes: snap.nodeSizes,
        collapsedNodeIds: snap.collapsedNodeIds,
        groupPositions: snap.groupPositions,
        organizedGroups: snap.organizedGroups,
        subgraphs: snap.subgraphs || [],
        viewport: currentVp,
        isModified: snap.isModified,
        isStale: snap.isStale,
        topologySignature: snap.topologySignature,
        aiMeta: snap.aiMeta,
        cleanBaseline: snap.cleanBaseline,
        updatedAt: Date.now()
      };
      persistActiveSlot(snap.viewId, activeSlot, currentVp, false);
    },
    [applySnapshotToState, persistActiveSlot]
  );

  const undo = useCallback(() => {
    if (historyIndexRef.current > 0) restoreHistoryIndex(historyIndexRef.current - 1);
  }, [restoreHistoryIndex]);

  const redo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      restoreHistoryIndex(historyIndexRef.current + 1);
    }
  }, [restoreHistoryIndex]);

  return {
    canUndo,
    canRedo,
    flushPendingLayout,
    persistActiveSlot,
    persistExistingViews,
    resetHistory,
    pushHistory,
    undo,
    redo
  };
}
