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
import { useProductAgent } from '../../hooks/useProductAgent';

interface ReaderViewProps {
  workflowId: string;
  onBack: () => void;
  onOpenWorkflow?: (workflowId: string) => void;
}

export const ReaderView: React.FC<ReaderViewProps> = ({ workflowId, onBack, onOpenWorkflow }) => {
  const [workflow, setWorkflow] = useState<WorkflowRecord | null>(null);
  const [raw, setRaw] = useState<ComfyWorkflowRaw | null>(null);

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

  // Decoupled Headless ComfyUI Simulation Hook
  const sim = useComfySimulation(raw);

  // Agent Copilot Drawer & Focus Nodes Request
  const [isAgentOpen, setIsAgentOpen] = useState(false);
  const [focusNodesRequest, setFocusNodesRequest] = useState<{
    nodeIds: string[];
    seq: number;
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

  const handleFocusCanvasNodes = useCallback((nodeIds: string[]) => {
    setFocusNodesRequest(prev => ({
      nodeIds,
      seq: (prev?.seq || 0) + 1
    }));
  }, []);

  const agent = useProductAgent({
    activeView: 'canvas',
    activeWorkflow: workflow,
    activeRaw: raw,
    onOpenWorkflow: id => {
      onOpenWorkflow?.(id);
    },
    onApplyCanvasGroups: assignments => {
      organizer.executeCommand({ type: 'ASSIGN_GROUPS', assignments });
    },
    onFocusCanvasNodes: handleFocusCanvasNodes,
    onRefreshActiveWorkflow: handleRefreshActiveWorkflow
  });

  // Keyboard shortcuts: 'I' toggles Sheet, '⌘J / Ctrl+J' toggles Agent Copilot
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (isBindModalOpen) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setIsAgentOpen(prev => {
          if (!prev) setIsSheetOpen(false);
          return !prev;
        });
        return;
      }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      if (e.key.toLowerCase() === 'i' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsSheetOpen(prev => {
          if (prev && dockMode === 'workflow') return false;
          setDockMode('workflow');
          setIsAgentOpen(false);
          return true;
        });
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [dockMode, isBindModalOpen]);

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
      organizer.hydrateLayout(parsedRaw, savedLayout);
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [workflowId, organizer.hydrateLayout]);

  // Single click: Selection & Highlight (keeps inspecting node in sync)
  const handleSelectNode = (nId: string | null) => {
    setSelectedNodeId(nId);
    if (nId) {
      setSelectedNodeIds(new Set([nId]));
      const target = raw?.nodes.find(n => String(n.id) === nId) || null;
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
      const target = raw?.nodes.find(n => String(n.id) === singleId) || null;
      setInspectingNode(target);
    } else {
      setSelectedNodeId(null);
    }
  };

  // Double click: Open the Dock Panel directly to Node Details!
  const handleDoubleClickNode = (node: ComfyNode) => {
    const idStr = String(node.id);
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
            setIsAgentOpen(false);
          }
        }}
        assetCount={assets.length}
        onOpenBindModal={() => handleOpenBindModal()}
        isAgentOpen={isAgentOpen}
        onToggleAgent={() => {
          setIsAgentOpen(prev => {
            if (!prev) setIsSheetOpen(false);
            return !prev;
          });
        }}
      />

      {/* Main Workspace (Flex Row: Left Canvas 100% interactive + Right Zero-Overlay Dock) */}
      <div className="flex-1 relative flex overflow-hidden w-full h-full">
        {/* Full Canvas (dynamically resizes, zero backdrop dimming!) */}
        <div className="flex-1 relative h-full overflow-hidden">
          <GraphCanvas
            raw={raw}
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
          />
        </div>

        {/* Docked Zero-Overlay Panel (Workflow Knowledge & Node Inspector) */}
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

        {/* Docked Product Agent Copilot Drawer */}
        <AgentCopilotDrawer
          isOpen={isAgentOpen}
          onClose={() => setIsAgentOpen(false)}
          scopeLabel={`当前画布：${workflow.name} (${workflow.nodeCount} 节点)`}
          scopeMode="canvas"
          profiles={agent.profiles}
          activeProfileId={agent.activeProfileId}
          onSelectProfile={agent.setActiveProfileId}
          messages={agent.messages}
          isStreaming={agent.isStreaming}
          onSendMessage={agent.sendMessage}
          onAbort={agent.abortCurrentTask}
          onClear={agent.clearMessages}
          onApplyAction={agent.applyProposalAction}
          onApplyAllActions={agent.applyAllProposals}
          onOpenWorkflow={id => onOpenWorkflow?.(id)}
          onFocusNodes={handleFocusCanvasNodes}
        />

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
