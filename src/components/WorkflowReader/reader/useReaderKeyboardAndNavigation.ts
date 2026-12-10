/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import type { ComfyWorkflowRaw } from '../../../types/workflow';
import { getStoredPreferences } from '../../../lib/preferences';
import { buildGuidedPipelineSteps } from '../../../lib/workflowOrganizer';
import type { FocusNodesOptions } from '../../../hooks/useProductAgent';
import type { WorkflowOrganizerController } from '../../../hooks/useWorkflowOrganizer';

interface UseReaderNavigationOptions {
  raw: ComfyWorkflowRaw | null;
  effectiveCanvasRaw: ComfyWorkflowRaw | null;
  organizer: WorkflowOrganizerController;
  isExecuting: boolean;
  isBindModalOpen: boolean;
  enableAssistant: boolean;
  dockMode: 'workflow' | 'node';
  setDockMode: (mode: 'workflow' | 'node') => void;
  setIsSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAgentOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useReaderKeyboardAndNavigation({
  raw,
  effectiveCanvasRaw,
  organizer,
  isExecuting,
  isBindModalOpen,
  enableAssistant,
  dockMode,
  setDockMode,
  setIsSheetOpen,
  setIsAgentOpen
}: UseReaderNavigationOptions) {
  const [viewMode, setViewMode] = useState<'canvas' | 'guided'>(
    () => getStoredPreferences().defaultReaderMode
  );
  const [guidedStepIndex, setGuidedStepIndex] = useState(0);
  const [isGuidedPanelOpen, setIsGuidedPanelOpen] = useState(false);
  const [spotlightNodeIds, setSpotlightNodeIds] = useState<string[] | null>(null);
  const [focusNodesRequest, setFocusNodesRequest] = useState<{
    nodeIds: string[];
    seq: number;
    fitGroup?: boolean;
    spotlight?: boolean;
  } | null>(null);

  const resolveStepCanvasTargets = useCallback(
    (stepNodeIds: string[]) => {
      const visibleIds = new Set((effectiveCanvasRaw?.nodes || []).map(n => String(n.id)));
      const collapsedNodeToSg = new Map<string, string>();
      organizer.subgraphs.forEach(sg => {
        if (sg.collapsed) sg.nodeIds.forEach(nid => collapsedNodeToSg.set(String(nid), sg.id));
      });
      const resolved = new Set<string>();
      stepNodeIds.forEach(rawId => {
        const nid = String(rawId);
        if (visibleIds.has(nid)) resolved.add(nid);
        else {
          const sgId = collapsedNodeToSg.get(nid);
          resolved.add(sgId && visibleIds.has(sgId) ? sgId : nid);
        }
      });
      return Array.from(resolved);
    },
    [effectiveCanvasRaw, organizer.subgraphs]
  );

  const handleFocusCanvasNodes = useCallback(
    (nodeIds: string[], options?: FocusNodesOptions) => {
      const resolvedIds = resolveStepCanvasTargets(nodeIds);
      if (resolvedIds.length === 0) return;

      if (options?.spotlight) setSpotlightNodeIds(resolvedIds);
      else if (options?.spotlight === false) setSpotlightNodeIds(null);
      setFocusNodesRequest(prev => ({
        nodeIds: resolvedIds,
        seq: (prev?.seq || 0) + 1,
        fitGroup: options?.fitGroup,
        spotlight: options?.spotlight
      }));
    },
    [resolveStepCanvasTargets]
  );

  const guidedSteps = useMemo(
    () => buildGuidedPipelineSteps(raw, organizer.organizedGroups, organizer.nodePositions),
    [raw, organizer.organizedGroups, organizer.nodePositions]
  );

  const focusGuidedStep = useCallback(
    (stepIdx: number) => {
      const clamped = Math.max(0, Math.min(guidedSteps.length - 1, stepIdx));
      setGuidedStepIndex(clamped);
      const step = guidedSteps[clamped];
      if (!step) return;
      const targets = resolveStepCanvasTargets(step.nodeIds);
      if (targets.length > 0) handleFocusCanvasNodes(targets, { fitGroup: true, spotlight: true });
    },
    [guidedSteps, resolveStepCanvasTargets, handleFocusCanvasNodes]
  );

  const handleChangeViewMode = useCallback(
    (nextMode: 'canvas' | 'guided') => {
      if (nextMode === viewMode) return;
      if (nextMode === 'guided') {
        if (!raw || raw.nodes.length === 0 || guidedSteps.length === 0) return;
        setIsSheetOpen(false);
        if (organizer.activeSubgraphId) organizer.exitSubgraph();
        setViewMode('guided');
        const safeIdx = guidedStepIndex < guidedSteps.length ? guidedStepIndex : 0;
        window.setTimeout(() => focusGuidedStep(safeIdx), 60);
      } else {
        setViewMode('canvas');
        setSpotlightNodeIds(null);
        organizer.triggerFitToView();
      }
    },
    [viewMode, raw, guidedSteps.length, guidedStepIndex, organizer, focusGuidedStep, setIsSheetOpen]
  );

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (isBindModalOpen) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        if (!enableAssistant) return;
        e.preventDefault();
        setIsAgentOpen(prev => !prev);
        return;
      }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (viewMode === 'guided' && !isExecuting) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (guidedStepIndex < guidedSteps.length - 1) focusGuidedStep(guidedStepIndex + 1);
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (guidedStepIndex > 0) focusGuidedStep(guidedStepIndex - 1);
          return;
        }
      }
      if (e.key.toLowerCase() === 'i' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsSheetOpen(prev => {
          if (prev && dockMode === 'workflow') return false;
          setDockMode('workflow');
          return true;
        });
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    enableAssistant,
    dockMode,
    isBindModalOpen,
    viewMode,
    isExecuting,
    guidedStepIndex,
    guidedSteps.length,
    focusGuidedStep,
    setDockMode,
    setIsAgentOpen,
    setIsSheetOpen
  ]);

  return {
    viewMode,
    setViewMode,
    guidedStepIndex,
    isGuidedPanelOpen,
    setIsGuidedPanelOpen,
    spotlightNodeIds,
    setSpotlightNodeIds,
    focusNodesRequest,
    guidedSteps,
    resolveStepCanvasTargets,
    handleFocusCanvasNodes,
    focusGuidedStep,
    handleChangeViewMode
  };
}
