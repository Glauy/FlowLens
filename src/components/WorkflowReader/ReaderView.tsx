/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  WorkflowRecord,
  ComfyWorkflowRaw,
  ComfyNode,
  LayoutAlgorithm,
  LayoutDirection,
  TagCategory,
  Tag,
  AssetRecord,
  WorkflowAssetRecord,
  AssetType
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { ReaderHeader } from './ReaderHeader';
import { GraphCanvas } from './GraphCanvas';
import { WorkflowSheet } from './WorkflowSheet';
import { BindAssetModal } from './BindAssetModal';
import { AgentCopilotDrawer } from '../AgentCopilot/AgentCopilotDrawer';
import { useComfySimulation } from '../../hooks/useComfySimulation';
import { useWorkflowOrganizer } from '../../hooks/useWorkflowOrganizer';
import { FocusNodesOptions, useProductAgent } from '../../hooks/useProductAgent';
import { buildGuidedPipelineSteps } from '../../lib/workflowOrganizer';
import { GuidedStepBar, GuidedStepPanel } from './GuidedStepOverlay';

interface ReaderViewProps {
  workflowId: string;
  onBack: () => void;
  onOpenWorkflow?: (workflowId: string, focusNodeIds?: string[]) => void;
  initialFocusNodeIds?: string[] | null;
  onConsumeInitialFocus?: () => void;
}

export interface CanvasControlParamEdit {
  nodeId: string;
  widgetIndex: number;
  value: string | number;
}

function buildRawWithControlEdits(
  baseRaw: ComfyWorkflowRaw,
  edits: CanvasControlParamEdit[]
): ComfyWorkflowRaw {
  const cloned = JSON.parse(JSON.stringify(baseRaw)) as ComfyWorkflowRaw;
  if (edits.length === 0) return cloned;

  const nodeMap = new Map<string, ComfyNode>();
  for (const node of cloned.nodes || []) {
    nodeMap.set(String(node.id), node);
  }

  for (const edit of edits) {
    const targetNode = nodeMap.get(String(edit.nodeId));
    if (!targetNode) continue;
    if (Array.isArray(targetNode.widgets_values)) {
      targetNode.widgets_values[edit.widgetIndex] = edit.value;
    }
  }
  return cloned;
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  workflowId,
  onBack,
  onOpenWorkflow,
  initialFocusNodeIds,
  onConsumeInitialFocus
}) => {
  const [workflow, setWorkflow] = useState<WorkflowRecord | null>(null);
  const [raw, setRaw] = useState<ComfyWorkflowRaw | null>(null);
  const [lastControlEditUndoRaw, setLastControlEditUndoRaw] = useState<ComfyWorkflowRaw | null>(null);

  // Dock Panel State (Zero-overlay, defaults to closed for immersion)
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [dockMode, setDockMode] = useState<'workflow' | 'node'>('workflow');

  // Workflow Layout, Grouping, Undo/Redo & Persistence Hook
  const organizer = useWorkflowOrganizer(workflowId, raw);

  // Selection
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());

  // Right Node Inspector Drawer
  const [inspectingNode, setInspectingNode] = useState<ComfyNode | null>(null);

  // Metadata & Associations
  const [categories, setCategories] = useState<TagCategory[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [workflowTags, setWorkflowTags] = useState<{ tag: Tag; category: TagCategory; isAutoDetected: boolean }[]>([]);
  const [noteText, setNoteText] = useState<string>('');
  const [assets, setAssets] = useState<{ link: WorkflowAssetRecord; asset: AssetRecord }[]>([]);

  // Bind Asset Modal State
  const [isBindModalOpen, setIsBindModalOpen] = useState(false);
  const [bindModalNodeId, setBindModalNodeId] = useState<string | null>(null);
  const [bindModalParamName, setBindModalParamName] = useState<string | null>(null);
  const [bindModalSlotIndex, setBindModalSlotIndex] = useState<number | null>(null);

  // Decoupled Headless ComfyUI Simulation Hook (follows active projected view)
  const effectiveCanvasRaw = organizer.projectedRaw ?? raw;
  const sim = useComfySimulation(effectiveCanvasRaw);

  // Agent Copilot Drawer & Focus Nodes / Spotlight State
  const [isAgentOpen, setIsAgentOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'canvas' | 'guided'>('canvas');
  const [guidedStepIndex, setGuidedStepIndex] = useState(0);
  const [isGuidedPanelOpen, setIsGuidedPanelOpen] = useState(false);
  const [spotlightNodeIds, setSpotlightNodeIds] = useState<string[] | null>(null);
  const [focusNodesRequest, setFocusNodesRequest] = useState<{
    nodeIds: string[];
    seq: number;
    fitGroup?: boolean;
    spotlight?: boolean;
  } | null>(null);

  const handleRefreshActiveWorkflow = useCallback(async () => {
    const [wf, tags, wfTags, note, wfAssets] = await Promise.all([
      StorageService.getWorkflowById(workflowId),
      StorageService.getAllTags(),
      StorageService.getWorkflowTags(workflowId),
      StorageService.getWorkflowNote(workflowId),
      StorageService.getWorkflowAssets(workflowId)
    ]);
    if (wf) setWorkflow(wf);
    setAllTags(tags);
    setWorkflowTags(wfTags);
    setNoteText(note);
    setAssets(wfAssets);
  }, [workflowId]);

  const handleFocusCanvasNodes = useCallback(
    (nodeIds: string[], options?: FocusNodesOptions) => {
      if (options?.spotlight) {
        setSpotlightNodeIds(nodeIds);
      } else if (options?.spotlight === false) {
        setSpotlightNodeIds(null);
      }
      setFocusNodesRequest(prev => ({
        nodeIds,
        seq: (prev?.seq || 0) + 1,
        fitGroup: options?.fitGroup,
        spotlight: options?.spotlight
      }));
    },
    []
  );

  const handlePatchWorkflowRaw = useCallback(
    (patchedRaw: ComfyWorkflowRaw, highlightNodeIds?: string[]) => {
      setRaw(patchedRaw);
      organizer.mergePositionsForPatchedRaw(patchedRaw);
      void handleRefreshActiveWorkflow();
      if (highlightNodeIds && highlightNodeIds.length > 0) {
        window.setTimeout(() => {
          handleFocusCanvasNodes(highlightNodeIds, {
            fitGroup: highlightNodeIds.length > 1,
            spotlight: true
          });
        }, 80);
      }
    },
    [handleFocusCanvasNodes, handleRefreshActiveWorkflow, organizer.mergePositionsForPatchedRaw]
  );

  const handleApplyControlEdits = useCallback(
    async (edits: CanvasControlParamEdit[]) => {
      if (!raw || !workflow || edits.length === 0) return;
      const previousRaw = JSON.parse(JSON.stringify(raw)) as ComfyWorkflowRaw;
      const patchedRaw = buildRawWithControlEdits(raw, edits);
      const { extractMetadata } = await import('../../lib/parser');
      const { meta, modelInfo } = extractMetadata(patchedRaw);
      const nextRawJson = JSON.stringify(patchedRaw, null, 2);

      await StorageService.saveWorkflow({
        ...workflow,
        rawJson: nextRawJson,
        nodeCount: patchedRaw.nodes.length,
        linkCount: patchedRaw.links.length,
        modelInfo: modelInfo !== 'Universal' ? modelInfo : workflow.modelInfo,
        extractedMeta: meta,
        updatedAt: Date.now()
      });

      setLastControlEditUndoRaw(previousRaw);
      const touchedIds = Array.from(new Set(edits.map(e => String(e.nodeId))));
      handlePatchWorkflowRaw(patchedRaw, touchedIds);
    },
    [handlePatchWorkflowRaw, raw, workflow]
  );

  const handleUndoControlEdits = useCallback(async () => {
    if (!lastControlEditUndoRaw || !workflow) return;
    const { extractMetadata } = await import('../../lib/parser');
    const { meta, modelInfo } = extractMetadata(lastControlEditUndoRaw);
    const prevRawJson = JSON.stringify(lastControlEditUndoRaw, null, 2);

    await StorageService.saveWorkflow({
      ...workflow,
      rawJson: prevRawJson,
      nodeCount: lastControlEditUndoRaw.nodes.length,
      linkCount: lastControlEditUndoRaw.links.length,
      modelInfo: modelInfo !== 'Universal' ? modelInfo : workflow.modelInfo,
      extractedMeta: meta,
      updatedAt: Date.now()
    });

    handlePatchWorkflowRaw(lastControlEditUndoRaw);
    setLastControlEditUndoRaw(null);
  }, [handlePatchWorkflowRaw, lastControlEditUndoRaw, workflow]);

  const handleExportControlJson = useCallback(
    async (edits: CanvasControlParamEdit[], mode: 'copy' | 'download') => {
      if (!raw || !workflow) return;
      const patchedRaw = buildRawWithControlEdits(raw, edits);
      const jsonStr = JSON.stringify(patchedRaw, null, 2);
      if (mode === 'copy') {
        await navigator.clipboard.writeText(jsonStr);
        return;
      }
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workflow.name.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')}_tuned_comfy.json`;
      a.click();
      URL.revokeObjectURL(url);
    },
    [raw, workflow]
  );

  const selectedNodesArray = Array.from(selectedNodeIds);
  const selectedNodesSummary = (() => {
    if (selectedNodesArray.length === 0) return null;
    if (selectedNodesArray.length === 1) {
      const node = raw?.nodes.find(n => String(n.id) === selectedNodesArray[0]);
      return `已选中节点：#${selectedNodesArray[0]} ${node?.title || node?.type || ''}`.trim();
    }
    return `已选中 ${selectedNodesArray.length} 个画布节点 (#${selectedNodesArray.slice(0, 3).join(', #')}${selectedNodesArray.length > 3 ? '...' : ''})`;
  })();

  const agent = useProductAgent({
    activeView: 'canvas',
    activeWorkflow: workflow,
    activeRaw: raw,
    selectedNodeIds: selectedNodesArray,
    onOpenWorkflow: (id, focusIds) => {
      onOpenWorkflow?.(id, focusIds);
    },
    onApplyCanvasGroups: assignments => {
      organizer.executeCommand({ type: 'ASSIGN_GROUPS', assignments });
    },
    onUndoCanvasGroups: () => {
      organizer.undo();
    },
    onFocusCanvasNodes: handleFocusCanvasNodes,
    onPatchWorkflowRaw: handlePatchWorkflowRaw,
    onRefreshActiveWorkflow: handleRefreshActiveWorkflow
  });

  const guidedSteps = React.useMemo(
    () => buildGuidedPipelineSteps(raw, organizer.organizedGroups),
    [raw, organizer.organizedGroups]
  );

  // Maps raw node IDs of a pipeline step to visible canvas node IDs (or their collapsed Subgraph card)
  const resolveStepCanvasTargets = useCallback(
    (stepNodeIds: string[]) => {
      const visibleIds = new Set((effectiveCanvasRaw?.nodes || []).map(n => String(n.id)));
      const collapsedNodeToSg = new Map<string, string>();
      organizer.subgraphs.forEach(sg => {
        if (sg.collapsed) {
          sg.nodeIds.forEach(nid => collapsedNodeToSg.set(nid, sg.id));
        }
      });
      const resolved = new Set<string>();
      stepNodeIds.forEach(nid => {
        if (visibleIds.has(nid)) {
          resolved.add(nid);
        } else {
          const sgId = collapsedNodeToSg.get(nid);
          if (sgId && visibleIds.has(sgId)) resolved.add(sgId);
        }
      });
      return Array.from(resolved);
    },
    [effectiveCanvasRaw, organizer.subgraphs]
  );

  const focusGuidedStep = useCallback(
    (stepIdx: number) => {
      const clamped = Math.max(0, Math.min(guidedSteps.length - 1, stepIdx));
      setGuidedStepIndex(clamped);
      const step = guidedSteps[clamped];
      if (!step) return;
      const targets = resolveStepCanvasTargets(step.nodeIds);
      if (targets.length > 0) {
        handleFocusCanvasNodes(targets, { fitGroup: true, spotlight: true });
      }
    },
    [guidedSteps, resolveStepCanvasTargets, handleFocusCanvasNodes]
  );

  const handleChangeViewMode = useCallback(
    (nextMode: 'canvas' | 'guided') => {
      if (nextMode === viewMode) return;
      if (nextMode === 'guided') {
        if (!raw || raw.nodes.length === 0 || guidedSteps.length === 0) return;
        setIsSheetOpen(false);
        if (organizer.activeSubgraphId) {
          organizer.exitSubgraph();
        }
        setViewMode('guided');
        const safeIdx = guidedStepIndex < guidedSteps.length ? guidedStepIndex : 0;
        window.setTimeout(() => focusGuidedStep(safeIdx), 60);
      } else {
        setViewMode('canvas');
        setSpotlightNodeIds(null);
        organizer.triggerFitToView();
      }
    },
    [viewMode, raw, guidedSteps.length, guidedStepIndex, organizer, focusGuidedStep]
  );

  // Keyboard shortcuts: 'I' toggles Sheet, '⌘J / Ctrl+J' toggles Agent Copilot, Arrow Left/Right steps in Guided Mode
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (isBindModalOpen) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setIsAgentOpen(prev => !prev);
        return;
      }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      if (viewMode === 'guided' && !sim.isSimulating) {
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
  }, [dockMode, isBindModalOpen, viewMode, sim.isSimulating, guidedStepIndex, guidedSteps.length, focusGuidedStep]);

  // Load Workflow and associated data
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      const [wf, cats, tags, wfTags, note, wfAssets, savedLayout] = await Promise.all([
        StorageService.getWorkflowById(workflowId),
        StorageService.getAllCategories(),
        StorageService.getAllTags(),
        StorageService.getWorkflowTags(workflowId),
        StorageService.getWorkflowNote(workflowId),
        StorageService.getWorkflowAssets(workflowId),
        StorageService.getWorkflowLayout(workflowId)
      ]);

      if (!isMounted || !wf) return;

      setWorkflow(wf);
      setCategories(cats);
      setAllTags(tags);
      setWorkflowTags(wfTags);
      setNoteText(note);
      setAssets(wfAssets);

      let parsedRaw: ComfyWorkflowRaw;
      try {
        parsedRaw = JSON.parse(wf.rawJson);
      } catch {
        parsedRaw = { nodes: [], links: [] };
      }
      setRaw(parsedRaw);
      setLastControlEditUndoRaw(null);
      organizer.hydrateLayout(parsedRaw, savedLayout);
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [workflowId, organizer.hydrateLayout]);

  // Apply cross-workflow landing spotlight when navigated with focusNodeIds
  useEffect(() => {
    if (!raw || !initialFocusNodeIds || initialFocusNodeIds.length === 0) return;
    const validIds = initialFocusNodeIds.filter(id =>
      raw.nodes.some(n => String(n.id) === String(id))
    );
    const timer = window.setTimeout(() => {
      if (validIds.length > 0) {
        handleFocusCanvasNodes(validIds, {
          fitGroup: validIds.length > 1,
          spotlight: true
        });
      }
      onConsumeInitialFocus?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [raw, initialFocusNodeIds, handleFocusCanvasNodes, onConsumeInitialFocus]);

  const nativeSubgraphIds = React.useMemo(() => {
    const ids = new Set<string>();
    (raw?.definitions?.subgraphs || []).forEach(sg => {
      if (sg.id) ids.add(sg.id);
    });
    return ids;
  }, [raw]);

  // Single click: Selection & Highlight (keeps inspecting node in sync)
  const handleSelectNode = (nId: string | null) => {
    setSelectedNodeId(nId);
    if (nId) {
      setSelectedNodeIds(new Set([nId]));
      const target =
        effectiveCanvasRaw?.nodes.find(n => String(n.id) === nId) ||
        raw?.nodes.find(n => String(n.id) === nId) ||
        null;
      setInspectingNode(target);
    } else {
      setSelectedNodeIds(new Set());
    }
  };

  const handleSelectMultipleNodes = (nodeIds: Set<string>) => {
    setSelectedNodeIds(nodeIds);
    if (nodeIds.size === 1) {
      const singleId = Array.from(nodeIds)[0];
      setSelectedNodeId(singleId);
      const target =
        effectiveCanvasRaw?.nodes.find(n => String(n.id) === singleId) ||
        raw?.nodes.find(n => String(n.id) === singleId) ||
        null;
      setInspectingNode(target);
    } else {
      setSelectedNodeId(null);
    }
  };

  // Double click: Drill into Subgraph if Subgraph node, otherwise open Node Details sheet
  const handleDoubleClickNode = (node: ComfyNode) => {
    const idStr = String(node.id);
    if (node.type === 'Subgraph') {
      const sgId = String(node.properties?.subgraphId || idStr);
      organizer.enterSubgraph(sgId);
      setSelectedNodeId(null);
      setSelectedNodeIds(new Set());
      return;
    }
    if (nativeSubgraphIds.has(node.type)) {
      organizer.enterSubgraph(idStr);
      setSelectedNodeId(null);
      setSelectedNodeIds(new Set());
      return;
    }
    if (node.type === 'SubgraphInput' || node.type === 'SubgraphOutput') {
      return;
    }
    setSelectedNodeId(idStr);
    setSelectedNodeIds(new Set([idStr]));
    setInspectingNode(node);
    setDockMode('node');
    setIsSheetOpen(true);
  };

  const handleToggleFavorite = async () => {
    if (!workflow) return;
    const isFav = await StorageService.toggleFavorite(workflow.id);
    setWorkflow(prev => (prev ? { ...prev, isFavorite: isFav } : null));
  };

  const handleExportWorkflow = () => {
    if (!workflow) return;
    const blob = new Blob([workflow.rawJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflow.name.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')}_comfy.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleTag = async (tag: Tag, isAuto?: boolean) => {
    const existing = workflowTags.find(wt => wt.tag.id === tag.id);
    let nextTags: { tagId: string; isAutoDetected?: boolean }[];

    if (existing) {
      nextTags = workflowTags.filter(wt => wt.tag.id !== tag.id).map(wt => ({
        tagId: wt.tag.id,
        isAutoDetected: wt.isAutoDetected
      }));
    } else {
      nextTags = [
        ...workflowTags.map(wt => ({ tagId: wt.tag.id, isAutoDetected: wt.isAutoDetected })),
        { tagId: tag.id, isAutoDetected: !!isAuto }
      ];
    }

    await StorageService.setWorkflowTags(workflowId, nextTags);
    const updated = await StorageService.getWorkflowTags(workflowId);
    setWorkflowTags(updated);
  };

  const handleCreateTag = async (categoryId: string, tagName: string) => {
    const newTagId = 'tag_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const newTag: Tag = {
      id: newTagId,
      categoryId,
      name: tagName
    };
    await StorageService.saveTag(newTag);
    const all = await StorageService.getAllTags();
    setAllTags(all);
    await handleToggleTag(newTag, false);
  };

  const handleSaveNote = async (note: string) => {
    setNoteText(note);
    await StorageService.saveWorkflowNote(workflowId, note);
  };

  const handleAddAsset = async (file: File, type: AssetType, caption?: string, targetNodeId?: string) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      const assetId = 'asset_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
      const assetRecord: AssetRecord = {
        id: assetId,
        name: file.name,
        type,
        mimeType: file.type || 'image/png',
        dataUrl,
        size: file.size,
        createdAt: Date.now()
      };

      await StorageService.saveAsset(assetRecord);
      await StorageService.linkAssetToWorkflow({
        workflowId,
        assetId,
        assetType: type,
        caption: caption || '',
        order: assets.length + 1,
        nodeId: targetNodeId || undefined
      });

      const updated = await StorageService.getWorkflowAssets(workflowId);
      setAssets(updated);
    };
    reader.readAsDataURL(file);
  };

  const handleOpenBindModal = useCallback((nodeId?: string, paramName?: string, slotIndex?: number) => {
    setBindModalNodeId(nodeId || selectedNodeId || (raw?.nodes[0] ? String(raw.nodes[0].id) : null));
    setBindModalParamName(paramName || null);
    setBindModalSlotIndex(slotIndex !== undefined ? slotIndex : null);
    setIsBindModalOpen(true);
  }, [selectedNodeId, raw]);

  const handleUnbindNodeAsset = useCallback(async (nodeId: string) => {
    await StorageService.unbindNodeAsset(workflowId, nodeId);
    const updated = await StorageService.getWorkflowAssets(workflowId);
    setAssets(updated);
  }, [workflowId]);

  const handleRefreshWorkflowAssets = useCallback(async () => {
    const updated = await StorageService.getWorkflowAssets(workflowId);
    setAssets(updated);
  }, [workflowId]);

  const handleBindAssetToNode = async (assetId: string, nodeId?: string | null) => {
    await StorageService.bindAssetToNode(workflowId, assetId, nodeId || undefined);
    const updated = await StorageService.getWorkflowAssets(workflowId);
    setAssets(updated);
  };

  const handleUnlinkAsset = async (assetId: string) => {
    await StorageService.unlinkAssetFromWorkflow(workflowId, assetId);
    const updated = await StorageService.getWorkflowAssets(workflowId);
    setAssets(updated);
  };

  if (!workflow || !raw) {
    return (
      <div className="h-screen w-screen bg-surface-canvas flex items-center justify-center text-text-muted font-mono text-sm">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-primary-text" />
          <span>正在加载 ComfyUI 画布...</span>
        </div>
      </div>
    );
  }

  const handleRenameWorkflow = async (newName: string) => {
    if (!workflow || !newName.trim() || newName.trim() === workflow.name) return;
    const next = { ...workflow, name: newName.trim(), updatedAt: Date.now() };
    setWorkflow(next);
    await StorageService.saveWorkflow(next);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-canvas overflow-hidden select-none">
      {/* Top Header */}
      <ReaderHeader
        workflowName={workflow.name}
        onRenameWorkflow={handleRenameWorkflow}
        modelInfo={workflow.modelInfo}
        nodeCount={workflow.nodeCount}
        linkCount={workflow.linkCount}
        isFavorite={workflow.isFavorite}
        onToggleFavorite={handleToggleFavorite}
        onBack={onBack}
        currentLayout={organizer.currentLayout}
        currentDirection={organizer.currentDirection}
        onApplyLayout={organizer.applyLayout}
        onAutoGroupOrganize={() => organizer.applyAutoGroupOrganize()}
        onResetOriginal={organizer.resetOriginal}
        onUndo={organizer.undo}
        onRedo={organizer.redo}
        canUndo={organizer.canUndo}
        canRedo={organizer.canRedo}
        onExportWorkflow={handleExportWorkflow}
        isSheetOpen={isSheetOpen && dockMode === 'workflow'}
        onToggleSheet={() => {
          if (isSheetOpen && dockMode === 'workflow') {
            setIsSheetOpen(false);
          } else {
            setIsSheetOpen(true);
            setDockMode('workflow');
          }
        }}
        assetCount={assets.length}
        onOpenBindModal={() => handleOpenBindModal()}
        subgraphs={organizer.subgraphs}
        selectedNodeCount={selectedNodeIds.size}
        onCollapseStagesToSubgraphs={organizer.collapseStagesToSubgraphs}
        onExpandAllSubgraphs={organizer.expandAllSubgraphs}
        onPackSelectedToSubgraph={() => {
          const ok = organizer.packNodesIntoSubgraph(Array.from(selectedNodeIds));
          if (ok) {
            setSelectedNodeId(null);
            setSelectedNodeIds(new Set());
          }
        }}
        onEnterSubgraph={organizer.enterSubgraph}
        onToggleSubgraphCollapsed={organizer.toggleSubgraphCollapsed}
        onDissolveSubgraph={organizer.dissolveSubgraph}
      />

      {/* Main Workspace (Flex Row: Left Canvas 100% interactive + Right Zero-Overlay Dock) */}
      <div className="flex-1 relative flex overflow-hidden w-full h-full">
        {/* Full Canvas (dynamically resizes, zero backdrop dimming!) */}
        <div className="flex-1 relative h-full overflow-hidden">
          <GraphCanvas
            raw={effectiveCanvasRaw ?? raw}
            nodePositions={organizer.nodePositions}
            groupPositions={organizer.groupPositions}
            organizedGroups={organizer.organizedGroups}
            viewport={organizer.viewport}
            onUpdatePositions={organizer.updateNodePositions}
            onUpdateViewport={organizer.updateViewport}
            selectedNodeId={selectedNodeId}
            selectedNodeIds={selectedNodeIds}
            onSelectNode={handleSelectNode}
            onSelectMultipleNodes={handleSelectMultipleNodes}
            onOpenNodeDetail={handleDoubleClickNode}
            undo={organizer.undo}
            redo={organizer.redo}
            canUndo={organizer.canUndo}
            canRedo={organizer.canRedo}
            fitTrigger={organizer.fitTrigger}
            assets={assets.map(a => a.asset)}
            workflowAssetLinks={assets}
            onBindNodeAsset={node => handleOpenBindModal(String(node.id))}
            isSimulating={sim.isSimulating}
            activeSimNodeIds={sim.activeNodeIds}
            completedSimNodeIds={sim.completedNodeIds}
            activeSimLinkIds={sim.activeLinkIds}
            simNodeStatusMap={sim.nodeStatusMap}
            simSamplerProgress={sim.samplerProgress}
            simCurrentStageTitle={sim.currentStageTitle}
            simCurrentStageIndex={sim.currentStageIndex}
            simTotalStages={sim.totalStages}
            simPlaybackState={sim.playbackState}
            simSpeed={sim.speed}
            simAutoPan={sim.autoPan}
            autoPanTrigger={sim.autoPanTrigger}
            onStartSimulation={sim.start}
            onSimPlay={sim.resume}
            onSimPause={sim.pause}
            onSimStepForward={sim.stepForward}
            onSimStepBackward={sim.stepBackward}
            onSimChangeSpeed={sim.setSpeed}
            onSimToggleAutoPan={sim.toggleAutoPan}
            onSimClose={sim.close}
            focusNodesRequest={focusNodesRequest}
            spotlightNodeIds={spotlightNodeIds}
            onClearSpotlight={() => setSpotlightNodeIds(null)}
            onOpenAgent={() => setIsAgentOpen(true)}
            activeSubgraph={organizer.activeSubgraph}
            nativeSubgraphIds={nativeSubgraphIds}
            onEnterSubgraph={organizer.enterSubgraph}
            onExpandSubgraph={organizer.toggleSubgraphCollapsed}
            onExitSubgraph={organizer.exitSubgraph}
            onPackSelectedSubgraph={() => {
              const ok = organizer.packNodesIntoSubgraph(Array.from(selectedNodeIds));
              if (ok) {
                setSelectedNodeId(null);
                setSelectedNodeIds(new Set());
              }
            }}
            viewMode={viewMode}
            onChangeViewMode={handleChangeViewMode}
            isGuidedMode={viewMode === 'guided'}
          />

          {/* Guided Step Reader Mode: Global Pipeline Stepper Bar */}
          {viewMode === 'guided' && (
            <GuidedStepBar
              steps={guidedSteps}
              activeStepIndex={guidedStepIndex}
              onSelectStep={focusGuidedStep}
              onOverviewAll={() => {
                setSpotlightNodeIds(null);
                organizer.triggerFitToView();
              }}
              isPanelOpen={isGuidedPanelOpen}
              onTogglePanel={() => setIsGuidedPanelOpen(prev => !prev)}
            />
          )}

          {/* Unified Floating Collapsible & Draggable Product Agent Copilot */}
          <AgentCopilotDrawer
            isOpen={isAgentOpen}
            presentation="floating"
            onClose={() => setIsAgentOpen(false)}
            onToggle={() => setIsAgentOpen(prev => !prev)}
            scopeLabel={`当前画布：${workflow.name} (${workflow.nodeCount} 节点)`}
            scopeMode="canvas"
            isBlankWorkflow={raw.nodes.length === 0}
            selectedNodesSummary={selectedNodesSummary}
            profiles={agent.profiles}
            activeProfileId={agent.activeProfileId}
            onSelectProfile={agent.setActiveProfileId}
            executionMode={agent.executionMode}
            onChangeExecutionMode={agent.setExecutionMode}
            messages={agent.messages}
            isStreaming={agent.isStreaming}
            onSendMessage={agent.sendMessage}
            onAbort={agent.abortCurrentTask}
            onClear={() => {
              agent.clearMessages();
              setSpotlightNodeIds(null);
            }}
            onApplyAction={agent.applyProposalAction}
            onApplyAllActions={agent.applyAllProposals}
            onUndoAction={agent.undoProposalAction}
            onOpenWorkflow={(id, focusIds) => onOpenWorkflow?.(id, focusIds)}
            onFocusNodes={handleFocusCanvasNodes}
            onClearSpotlight={() => setSpotlightNodeIds(null)}
            onApplyControlEdits={handleApplyControlEdits}
            onUndoControlEdits={handleUndoControlEdits}
            canUndoControlEdits={Boolean(lastControlEditUndoRaw)}
            onExportControlJson={handleExportControlJson}
          />
        </div>

        {/* Right Panel: Optional Guided Step Digest Panel (Guided Mode when expanded) OR Workflow Knowledge Dock */}
        {viewMode === 'guided' ? (
          isGuidedPanelOpen ? (
            <GuidedStepPanel
              steps={guidedSteps}
              activeStepIndex={guidedStepIndex}
              onSelectStep={focusGuidedStep}
              onFocusStepOnCanvas={focusGuidedStep}
              onFocusNodeOnCanvas={nodeId => {
                const targets = resolveStepCanvasTargets([nodeId]);
                if (targets.length > 0) {
                  handleFocusCanvasNodes(targets, { fitGroup: false, spotlight: true });
                }
              }}
              onClosePanel={() => setIsGuidedPanelOpen(false)}
            />
          ) : null
        ) : (
          <WorkflowSheet
            isOpen={isSheetOpen}
            onClose={() => setIsSheetOpen(false)}
            dockMode={dockMode}
            onSwitchDockMode={setDockMode}
            inspectingNode={inspectingNode}
            raw={raw}
            onSelectNodeById={nId => {
              handleSelectNode(nId);
              const target = raw?.nodes.find(n => String(n.id) === nId);
              if (target) setInspectingNode(target);
            }}
            onOpenBindAssetModal={handleOpenBindModal}
            onUnbindNodeAsset={handleUnbindNodeAsset}
            workflow={workflow}
            onUpdateWorkflow={updated => {
              const next = { ...workflow, ...updated };
              setWorkflow(next);
              StorageService.saveWorkflow(next);
            }}
            categories={categories}
            allTags={allTags}
            workflowTags={workflowTags}
            onToggleTag={handleToggleTag}
            onCreateTag={handleCreateTag}
            noteText={noteText}
            onSaveNote={handleSaveNote}
            assets={assets}
            onAddAsset={handleAddAsset}
            onUnlinkAsset={handleUnlinkAsset}
            onBindAssetToNode={handleBindAssetToNode}
            onOpenBindModal={handleOpenBindModal}
          />
        )}

        {/* Dedicated Bind Asset to Node & Parameter Modal */}
        {raw && (
          <BindAssetModal
            isOpen={isBindModalOpen}
            onClose={() => setIsBindModalOpen(false)}
            workflowId={workflowId}
            raw={raw}
            initialNodeId={bindModalNodeId}
            initialParamName={bindModalParamName}
            initialSlotIndex={bindModalSlotIndex}
            workflowAssetLinks={assets}
            onBindingComplete={handleRefreshWorkflowAssets}
          />
        )}
      </div>
    </div>
  );
};
