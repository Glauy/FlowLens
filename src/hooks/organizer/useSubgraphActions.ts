/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import type {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutDirection,
  LayoutViewId,
  SubgraphDefinition
} from '../../types/workflow';
import { loadCanvasSettings } from '../../types/canvasSettings';
import { runLayout } from '../../lib/layout';
import {
  buildAutoStageSubgraphs,
  createSubgraphFromSelection,
  projectGraphWithSubgraphs
} from '../../lib/workflowOrganizer';

interface CommitViewMutationParams {
  nextPositions: Record<string, { x: number; y: number }>;
  nextGroupPositions: Record<string, [number, number, number, number]>;
  nextOrganizedGroups: ComfyGroup[] | undefined;
  nextSubgraphs: SubgraphDefinition[];
  isModified: boolean;
}

interface UseSubgraphActionsParams {
  raw: ComfyWorkflowRaw | null;
  activeViewId: LayoutViewId;
  currentDirection: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups: ComfyGroup[] | undefined;
  subgraphs: SubgraphDefinition[];
  activeSubgraphId: string | null;
  setActiveSubgraphId: (id: string | null) => void;
  bumpFitTrigger: () => void;
  commitActiveSlotMutation: (params: CommitViewMutationParams) => void;
}

export function useSubgraphActions({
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
}: UseSubgraphActionsParams) {
  const commitSubgraphState = useCallback(
    (
      nextSubgraphs: SubgraphDefinition[],
      nextOrganizedGroups: ComfyGroup[] | undefined = organizedGroups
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

      const mergedPositions = { ...nodePositions, ...res.nodePositions };

      commitActiveSlotMutation({
        nextPositions: mergedPositions,
        nextGroupPositions: res.groupPositions,
        nextOrganizedGroups,
        nextSubgraphs,
        isModified: true
      });
      bumpFitTrigger();
    },
    [
      raw,
      organizedGroups,
      nodePositions,
      groupPositions,
      currentDirection,
      commitActiveSlotMutation,
      bumpFitTrigger
    ]
  );

  const collapseStagesToSubgraphs = useCallback(() => {
    if (!raw) return;
    const useFunctional =
      activeViewId === 'functional' ||
      activeViewId === 'functional_ai' ||
      Boolean(organizedGroups?.some(g => String(g.id || '').startsWith('func_')));
    const autoSubgraphs = buildAutoStageSubgraphs(
      raw,
      useFunctional ? 'functional' : 'semantic',
      organizedGroups,
      nodePositions
    );
    if (autoSubgraphs.length === 0) return;
    setActiveSubgraphId(null);
    commitSubgraphState(autoSubgraphs, organizedGroups);
  }, [raw, activeViewId, organizedGroups, nodePositions, setActiveSubgraphId, commitSubgraphState]);

  const expandAllSubgraphs = useCallback(() => {
    if (!raw || subgraphs.length === 0) return;
    setActiveSubgraphId(null);
    const expanded = subgraphs.map(s => ({ ...s, collapsed: false }));
    commitSubgraphState(expanded, organizedGroups);
  }, [raw, subgraphs, organizedGroups, setActiveSubgraphId, commitSubgraphState]);

  const packNodesIntoSubgraph = useCallback(
    (selectedIds: string[], title?: string): boolean => {
      if (!raw) return false;
      const created = createSubgraphFromSelection(raw, selectedIds, subgraphs, title);
      if (!created) return false;
      setActiveSubgraphId(null);
      commitSubgraphState(created.nextSubgraphs, organizedGroups);
      return true;
    },
    [raw, subgraphs, organizedGroups, setActiveSubgraphId, commitSubgraphState]
  );

  const toggleSubgraphCollapsed = useCallback(
    (subgraphId: string) => {
      if (!subgraphs.some(s => s.id === subgraphId)) return;
      if (activeSubgraphId === subgraphId) setActiveSubgraphId(null);
      const next = subgraphs.map(s =>
        s.id === subgraphId ? { ...s, collapsed: !s.collapsed } : s
      );
      commitSubgraphState(next, organizedGroups);
    },
    [subgraphs, activeSubgraphId, organizedGroups, setActiveSubgraphId, commitSubgraphState]
  );

  const dissolveSubgraph = useCallback(
    (subgraphId: string) => {
      const next = subgraphs.filter(s => s.id !== subgraphId);
      if (next.length === subgraphs.length) return;
      if (activeSubgraphId === subgraphId) setActiveSubgraphId(null);
      commitSubgraphState(next, organizedGroups);
    },
    [subgraphs, activeSubgraphId, organizedGroups, setActiveSubgraphId, commitSubgraphState]
  );

  const enterSubgraph = useCallback(
    (subgraphId: string) => {
      if (!raw) return;
      if (subgraphs.some(s => s.id === subgraphId)) {
        setActiveSubgraphId(subgraphId);
        bumpFitTrigger();
        return;
      }

      const node = raw.nodes.find(n => String(n.id) === subgraphId);
      const nativeId = node?.type || subgraphId;
      const nativeMatch = raw.definitions?.subgraphs?.find(s => s.id === nativeId);
      if (nativeMatch) {
        setActiveSubgraphId(`native:${nativeMatch.id}`);
        bumpFitTrigger();
      }
    },
    [raw, subgraphs, setActiveSubgraphId, bumpFitTrigger]
  );

  const exitSubgraph = useCallback(() => {
    setActiveSubgraphId(null);
    bumpFitTrigger();
  }, [setActiveSubgraphId, bumpFitTrigger]);

  return {
    collapseStagesToSubgraphs,
    expandAllSubgraphs,
    packNodesIntoSubgraph,
    toggleSubgraphCollapsed,
    dissolveSubgraph,
    enterSubgraph,
    exitSubgraph
  };
}
