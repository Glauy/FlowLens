/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  WorkflowRecord,
  ComfyWorkflowRaw,
  ComfyNode,
  TagCategory,
  Tag,
  AssetRecord,
  WorkflowAssetRecord
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { computeFingerprint, normalizeComfyWorkflowRawJson } from '../../lib/parser';
import { ErrorBoundary } from '../Common/ErrorBoundary';
import { ReaderHeader } from './ReaderHeader';
import { GraphCanvas } from './GraphCanvas';
import { WorkflowSheet } from './WorkflowSheet';
import { BindAssetModal } from './BindAssetModal';
import { AgentCopilotDrawer } from '../AgentCopilot/AgentCopilotDrawer';
import { useLocalComfyRunner } from './verify/useLocalComfyRunner';
import { useWorkflowOrganizer } from '../../hooks/useWorkflowOrganizer';
import { useProductAgent } from '../../hooks/useProductAgent';
import type { WorkflowAssistTaskType } from '../../lib/backend';
import { GuidedStepBar, GuidedStepPanel } from './GuidedStepOverlay';
import {
  getStoredPreferences,
  openWorkspaceSettings,
  updateStoredPreferences,
  usePreferences
} from '../../lib/preferences';
import { useWorkflowControlEdits } from './reader/useWorkflowControlEdits';
import { useWorkflowAssetsAndTags } from './reader/useWorkflowAssetsAndTags';
import { useReaderKeyboardAndNavigation } from './reader/useReaderKeyboardAndNavigation';
import { consumePendingCanvasGroups } from '../../hooks/agent/pendingCanvasGroups';

export type { CanvasControlParamEdit } from './reader/useWorkflowControlEdits';

interface ReaderViewProps {
  workflowId: string;
  onBack: () => void;
  onOpenWorkflow?: (workflowId: string, focusNodeIds?: string[]) => void;
  initialFocusNodeIds?: string[] | null;
  onConsumeInitialFocus?: () => void;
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [dockMode, setDockMode] = useState<'workflow' | 'node'>('workflow');
  const organizer = useWorkflowOrganizer(workflowId, raw);
  const groupUndoSnapshotRef = useRef<ReturnType<typeof organizer.captureLayoutSnapshot> | null>(
    null
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [inspectingNode, setInspectingNode] = useState<ComfyNode | null>(null);

  const [categories, setCategories] = useState<TagCategory[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [workflowTags, setWorkflowTags] = useState<{ tag: Tag; category: TagCategory; isAutoDetected: boolean }[]>([]);
  const [noteText, setNoteText] = useState<string>('');
  const [assets, setAssets] = useState<{ link: WorkflowAssetRecord; asset: AssetRecord }[]>([]);

  const [isBindModalOpen, setIsBindModalOpen] = useState(false);
  const [bindModalNodeId, setBindModalNodeId] = useState<string | null>(null);
  const [bindModalParamName, setBindModalParamName] = useState<string | null>(null);
  const [bindModalSlotIndex, setBindModalSlotIndex] = useState<number | null>(null);

  const { preferences } = usePreferences();
  const [isAgentOpen, setIsAgentOpen] = useState(false);
  useEffect(() => {
    if (!preferences.enableAssistant && isAgentOpen) setIsAgentOpen(false);
  }, [preferences.enableAssistant, isAgentOpen]);

  const assetAndTagHandlers = useWorkflowAssetsAndTags({
    workflowId,
    workflow,
    setWorkflow,
    setAllTags,
    workflowTags,
    setWorkflowTags,
    setNoteText,
    assets,
    setAssets
  });

  const effectiveCanvasRaw = organizer.projectedRaw ?? raw;
  const comfyRunner = useLocalComfyRunner({
    // Execution must always target the source graph. `effectiveCanvasRaw` may replace
    // collapsed stages with synthetic Subgraph nodes, which are not runnable by ComfyUI.
    raw: raw ?? { nodes: [], links: [] },
    comfyUiUrl: preferences.comfyUiUrl,
    workflowAssets: assets,
    onOutputsCaptured: assetAndTagHandlers.handleCapturedComfyOutputs
  });

  const nav = useReaderKeyboardAndNavigation({
    raw,
    effectiveCanvasRaw,
    organizer,
    isExecuting: comfyRunner.isRunning,
    isBindModalOpen,
    enableAssistant: preferences.enableAssistant,
    dockMode,
    setDockMode,
    setIsSheetOpen,
    setIsAgentOpen
  });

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

  const controlEdits = useWorkflowControlEdits({
    workflow,
    raw,
    effectiveCanvasRaw,
    setRaw,
    mergePositionsForPatchedRaw: organizer.mergePositionsForPatchedRaw,
    handleRefreshActiveWorkflow,
    handleFocusCanvasNodes: nav.handleFocusCanvasNodes
  });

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
    onOpenWorkflow: (id, focusIds) => onOpenWorkflow?.(id, focusIds),
    onApplyCanvasGroups: assignments => {
      // Capture the exact pre-grouping layout so undoing this proposal cannot
      // accidentally revert a later drag/parameter/layout command.
      groupUndoSnapshotRef.current = organizer.captureLayoutSnapshot();
      organizer.executeCommand({ type: 'ASSIGN_GROUPS', assignments });
    },
    onUndoCanvasGroups: () => {
      const snapshot = groupUndoSnapshotRef.current;
      if (snapshot) {
        groupUndoSnapshotRef.current = null;
        organizer.restoreLayoutSnapshot(snapshot);
        return;
      }
      organizer.undo();
    },
    onFocusCanvasNodes: nav.handleFocusCanvasNodes,
    onPatchWorkflowRaw: controlEdits.handlePatchWorkflowRaw,
    onRefreshActiveWorkflow: handleRefreshActiveWorkflow
  });

  useEffect(() => {
    if (!organizer.llmOrganizeNotice) return;
    const timer = window.setTimeout(() => organizer.clearLlmFeedback(), 6000);
    return () => window.clearTimeout(timer);
  }, [organizer.llmOrganizeNotice, organizer.clearLlmFeedback]);

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        setLoadError(null);
        await StorageService.initialize();
        const [wf, cats, tags, wfTags, note, wfAssets, savedLayout] = await Promise.all([
          StorageService.getWorkflowById(workflowId),
          StorageService.getAllCategories(),
          StorageService.getAllTags(),
          StorageService.getWorkflowTags(workflowId),
          StorageService.getWorkflowNote(workflowId),
          StorageService.getWorkflowAssets(workflowId),
          StorageService.getWorkflowLayout(workflowId)
        ]);
        if (!isMounted) return;
        if (!wf) {
          setLoadError(`未找到工作流「${workflowId}」。它可能已被删除，或当前存储后端与创建时不一致。`);
          return;
        }
        let parsedRaw: ComfyWorkflowRaw;
        try {
          const normalized = normalizeComfyWorkflowRawJson(wf.rawJson);
          parsedRaw = normalized.raw;
          if (normalized.repaired) {
            // Heal legacy records that persisted an API-format prompt instead of the UI graph.
            const healed: WorkflowRecord = {
              ...wf,
              rawJson: normalized.rawJson,
              fingerprint: computeFingerprint(parsedRaw),
              nodeCount: parsedRaw.nodes.length,
              linkCount: parsedRaw.links.length,
              updatedAt: Date.now()
            };
            void StorageService.saveWorkflow(healed);
          }
        } catch {
          parsedRaw = { nodes: [], links: [] };
        }
        setWorkflow(wf);
        setCategories(cats);
        setAllTags(tags);
        setWorkflowTags(wfTags);
        setNoteText(note);
        setAssets(wfAssets);
        setRaw(parsedRaw);
        controlEdits.setLastControlEditUndoRaw(null);
        groupUndoSnapshotRef.current = null;
        organizer.hydrateLayout(parsedRaw, savedLayout);
        if (getStoredPreferences().defaultReaderMode === 'guided' && parsedRaw.nodes.length === 0) {
          nav.setViewMode('canvas');
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : '读取工作流失败，请检查存储服务是否可用后重试。'
        );
      }
    }
    void loadData();
    return () => {
      isMounted = false;
    };
  }, [workflowId, organizer.hydrateLayout, reloadToken]);

  useEffect(() => {
    if (!raw || !initialFocusNodeIds || initialFocusNodeIds.length === 0) return;
    const validIds = initialFocusNodeIds.filter(id => raw.nodes.some(n => String(n.id) === String(id)));
    const timer = window.setTimeout(() => {
      if (validIds.length > 0) {
        nav.handleFocusCanvasNodes(validIds, { fitGroup: validIds.length > 1, spotlight: true });
      }
      onConsumeInitialFocus?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [raw, initialFocusNodeIds, nav.handleFocusCanvasNodes, onConsumeInitialFocus]);

  useEffect(() => {
    if (!workflow || !raw) return;
    const pendingAssignments = consumePendingCanvasGroups(workflow.id);
    if (!pendingAssignments) return;
    const timer = window.setTimeout(() => {
      groupUndoSnapshotRef.current = organizer.captureLayoutSnapshot();
      organizer.executeCommand({ type: 'ASSIGN_GROUPS', assignments: pendingAssignments });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [workflow, raw, organizer.executeCommand]);

  useEffect(() => {
    const sourceNodes = effectiveCanvasRaw?.nodes ?? raw?.nodes;
    if (!sourceNodes) return;
    setInspectingNode(prev => {
      if (!prev) return null;
      const latest = sourceNodes.find(n => String(n.id) === String(prev.id));
      return latest && latest !== prev ? latest : prev;
    });
  }, [effectiveCanvasRaw, raw]);

  const nativeSubgraphIds = React.useMemo(() => {
    const ids = new Set<string>();
    (raw?.definitions?.subgraphs || []).forEach(sg => {
      if (sg.id) ids.add(sg.id);
    });
    return ids;
  }, [raw]);

  const handleSelectNode = useCallback(
    (nId: string | null) => {
      setSelectedNodeId(nId);
      if (nId) {
        setSelectedNodeIds(prev => (prev.size === 1 && prev.has(nId) ? prev : new Set([nId])));
        setInspectingNode(
          effectiveCanvasRaw?.nodes.find(n => String(n.id) === nId) ||
            raw?.nodes.find(n => String(n.id) === nId) ||
            null
        );
      } else {
        setSelectedNodeIds(prev => (prev.size === 0 ? prev : new Set()));
      }
    },
    [effectiveCanvasRaw, raw]
  );

  const handleSelectMultipleNodes = useCallback(
    (nodeIds: Set<string>) => {
      setSelectedNodeIds(nodeIds);
      if (nodeIds.size === 1) {
        const singleId = Array.from(nodeIds)[0];
        setSelectedNodeId(singleId);
        setInspectingNode(
          effectiveCanvasRaw?.nodes.find(n => String(n.id) === singleId) ||
            raw?.nodes.find(n => String(n.id) === singleId) ||
            null
        );
      } else {
        setSelectedNodeId(null);
      }
    },
    [effectiveCanvasRaw, raw]
  );

  const handleDoubleClickNode = (node: ComfyNode) => {
    const idStr = String(node.id);
    if (node.type === 'Subgraph') {
      organizer.enterSubgraph(String(node.properties?.subgraphId || idStr));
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
    if (node.type === 'SubgraphInput' || node.type === 'SubgraphOutput') return;
    setSelectedNodeId(idStr);
    setSelectedNodeIds(new Set([idStr]));
    setInspectingNode(node);
    setDockMode('node');
    setIsSheetOpen(true);
  };

  const handleOpenBindModal = useCallback(
    (nodeId?: string, paramName?: string, slotIndex?: number) => {
      setBindModalNodeId(nodeId || selectedNodeId || (raw?.nodes[0] ? String(raw.nodes[0].id) : null));
      setBindModalParamName(paramName || null);
      setBindModalSlotIndex(slotIndex !== undefined ? slotIndex : null);
      setIsBindModalOpen(true);
    },
    [selectedNodeId, raw]
  );

  if (!workflow || !raw) {
    if (loadError) {
      return (
        <div className="h-screen w-screen bg-surface-canvas flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-surface-card border border-border-base rounded-xl shadow-card p-6 text-center">
            <AlertTriangle className="w-8 h-8 text-status-danger-text mx-auto mb-3" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-strong">无法打开工作流</h2>
            <p className="text-xs text-text-muted mt-2 leading-relaxed break-words">{loadError}</p>
            <div className="flex items-center justify-center gap-2 mt-5">
              <button
                type="button"
                onClick={() => setReloadToken(k => k + 1)}
                className="h-8 px-3.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重试
              </button>
              <button
                type="button"
                onClick={onBack}
                className="h-8 px-3.5 bg-surface-card hover:bg-state-hover border border-border-base text-text-base rounded-md text-xs font-medium transition-colors cursor-pointer"
              >
                返回工作流库
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="h-screen w-screen bg-surface-canvas flex items-center justify-center text-text-muted font-mono text-sm">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-primary-text" />
          <span>正在加载 ComfyUI 画布...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-canvas overflow-hidden select-none">
      <ReaderHeader
        workflowName={workflow.name}
        onRenameWorkflow={async newName => {
          if (!workflow || !newName.trim() || newName.trim() === workflow.name) return;
          const next = { ...workflow, name: newName.trim(), updatedAt: Date.now() };
          setWorkflow(next);
          await StorageService.saveWorkflow(next);
        }}
        modelInfo={workflow.modelInfo}
        nodeCount={workflow.nodeCount}
        linkCount={workflow.linkCount}
        isFavorite={workflow.isFavorite}
        onToggleFavorite={async () => {
          const isFav = await StorageService.toggleFavorite(workflow.id);
          setWorkflow(prev => (prev ? { ...prev, isFavorite: isFav } : null));
        }}
        onBack={onBack}
        activeViewId={organizer.activeViewId}
        isLayoutModified={organizer.isModified}
        isLayoutStale={organizer.isStale}
        viewSummaries={organizer.viewSummaries}
        currentDirection={organizer.currentDirection}
        onSelectLayoutView={organizer.selectOrSwitchLayoutView}
        onRecomputeLayoutView={organizer.recomputeLayoutView}
        onRestoreViewBaseline={organizer.restoreActiveViewBaseline}
        onChangeDirection={organizer.changeLayoutDirection}
        onUndo={organizer.undo}
        onRedo={organizer.redo}
        canUndo={organizer.canUndo}
        canRedo={organizer.canRedo}
        onExportWorkflow={controlEdits.handleExportWorkflow}
        onExportApiPrompt={controlEdits.handleExportApiPrompt}
        onExportBundle={() => void controlEdits.handleExportBundle()}
        isExportingBundle={controlEdits.isExportingBundle}
        isSheetOpen={isSheetOpen && dockMode === 'workflow'}
        onToggleSheet={() => {
          if (isSheetOpen && dockMode === 'workflow') setIsSheetOpen(false);
          else {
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
          if (organizer.packNodesIntoSubgraph(Array.from(selectedNodeIds))) {
            setSelectedNodeId(null);
            setSelectedNodeIds(new Set());
          }
        }}
        onEnterSubgraph={organizer.enterSubgraph}
        onToggleSubgraphCollapsed={organizer.toggleSubgraphCollapsed}
        onDissolveSubgraph={organizer.dissolveSubgraph}
        isLlmOrganizing={organizer.isLlmOrganizing}
        onOrganizeWithLlm={(providerId, model) => {
          void organizer.organizeFunctionalWithLlm({
            workflowName: workflow.name,
            modelInfo: workflow.modelInfo,
            providerId,
            model
          });
        }}
      />

      <div className="flex-1 relative flex overflow-hidden w-full h-full">
        <div className="flex-1 relative h-full overflow-hidden">
          {(organizer.llmOrganizeError || organizer.llmOrganizeNotice) && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 max-w-xl w-[calc(100%-2rem)] pointer-events-auto">
              <div
                className={`flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg border shadow-popover text-xs backdrop-blur-md ${
                  organizer.llmOrganizeError
                    ? 'bg-surface-popover/95 border-status-danger-border text-status-danger-text'
                    : 'bg-surface-popover/95 border-primary-border text-text-strong'
                }`}
              >
                <span className="leading-snug flex-1">
                  {organizer.llmOrganizeError || organizer.llmOrganizeNotice}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {organizer.llmOrganizeError && (
                    <button
                      onClick={() => {
                        organizer.clearLlmFeedback();
                        organizer.selectOrSwitchLayoutView('functional');
                      }}
                      className="px-2 py-1 rounded-sm bg-primary-soft text-primary-text border border-primary-border font-medium cursor-pointer hover:opacity-90"
                    >
                      改用本地功能重组
                    </button>
                  )}
                  <button
                    onClick={organizer.clearLlmFeedback}
                    className="px-1.5 py-0.5 text-text-muted hover:text-text-strong cursor-pointer font-mono"
                    title="关闭提示"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          )}

          <ErrorBoundary scopeLabel="工作流画布" onBackToLibrary={onBack}>
            <GraphCanvas
              raw={effectiveCanvasRaw ?? raw}
              nodePositions={organizer.nodePositions}
              nodeSizes={organizer.nodeSizes}
              collapsedNodeIds={organizer.collapsedNodeIds}
              groupPositions={organizer.groupPositions}
              organizedGroups={organizer.organizedGroups}
              viewport={organizer.viewport}
              onUpdatePositions={organizer.updateNodePositions}
              onUpdateNodeSizes={organizer.updateNodeSizes}
              onResetNodeSize={organizer.resetNodeSize}
              onToggleNodeCollapsed={organizer.toggleNodeCollapsed}
              onCreateGroupFromSelection={organizer.createGroupFromNodes}
              onUpdateGroupTransforms={organizer.updateGroupTransforms}
              onUpdateGroupMeta={organizer.updateGroupMeta}
              onFitGroupToMembers={organizer.fitGroupToMembers}
              onDissolveGroup={organizer.dissolveGroup}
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
              comfyRunner={comfyRunner}
              comfyUiUrl={preferences.comfyUiUrl}
              onOpenComfySettings={() => openWorkspaceSettings('assistant')}
              focusNodesRequest={nav.focusNodesRequest}
              spotlightNodeIds={nav.spotlightNodeIds}
              onClearSpotlight={() => nav.setSpotlightNodeIds(null)}
              onOpenAgent={() => {
                updateStoredPreferences({ enableAssistant: true });
                setIsAgentOpen(true);
              }}
              activeSubgraph={organizer.activeSubgraph}
              nativeSubgraphIds={nativeSubgraphIds}
              onEnterSubgraph={organizer.enterSubgraph}
              onExpandSubgraph={organizer.toggleSubgraphCollapsed}
              onExitSubgraph={organizer.exitSubgraph}
              onPackSelectedSubgraph={() => {
                if (organizer.packNodesIntoSubgraph(Array.from(selectedNodeIds))) {
                  setSelectedNodeId(null);
                  setSelectedNodeIds(new Set());
                }
              }}
              viewMode={nav.viewMode}
              onChangeViewMode={nav.handleChangeViewMode}
              isGuidedMode={nav.viewMode === 'guided'}
              liveExecutionState={comfyRunner.liveExecutionState}
            />
          </ErrorBoundary>

          {nav.viewMode === 'guided' && (
            <GuidedStepBar
              steps={nav.guidedSteps}
              activeStepIndex={nav.guidedStepIndex}
              onSelectStep={nav.focusGuidedStep}
              onOverviewAll={() => {
                nav.setSpotlightNodeIds(null);
                organizer.triggerFitToView();
              }}
              isPanelOpen={nav.isGuidedPanelOpen}
              onTogglePanel={() => nav.setIsGuidedPanelOpen(prev => !prev)}
            />
          )}

          <ErrorBoundary compact scopeLabel="AI 产品副驾">
            <AgentCopilotDrawer
              enabled={preferences.enableAssistant}
              isOpen={isAgentOpen}
              presentation="floating"
              defaultCorner="top-right"
              onClose={() => setIsAgentOpen(false)}
              onToggle={() => setIsAgentOpen(prev => !prev)}
              scopeLabel={`当前画布：${workflow.name} (${workflow.nodeCount} 节点)`}
              scopeMode="canvas"
              isBlankWorkflow={raw.nodes.length === 0}
              selectedNodesSummary={selectedNodesSummary}
              availableImageAssets={assets
                .map(a => a.asset)
                .filter(a => a.mimeType?.startsWith('image/') && Boolean(a.dataUrl))
                .map(a => ({ id: a.id, name: a.name, mimeType: a.mimeType, dataUrl: a.dataUrl }))}
              profiles={agent.profiles}
              onRefreshProfiles={agent.refreshProfiles}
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
                nav.setSpotlightNodeIds(null);
              }}
              onApplyAction={agent.applyProposalAction}
              onApplyAllActions={agent.applyAllProposals}
              onUndoAction={agent.undoProposalAction}
              onOpenWorkflow={(id, focusIds) => onOpenWorkflow?.(id, focusIds)}
              onFocusNodes={nav.handleFocusCanvasNodes}
              onClearSpotlight={() => nav.setSpotlightNodeIds(null)}
              onApplyControlEdits={controlEdits.handleApplyControlEdits}
              onUndoControlEdits={controlEdits.handleUndoControlEdits}
              canUndoControlEdits={Boolean(controlEdits.lastControlEditUndoRaw)}
              onExportControlJson={controlEdits.handleExportControlJson}
              onOpenSettings={() => openWorkspaceSettings('assistant')}
            />
          </ErrorBoundary>
        </div>

        {nav.viewMode === 'guided' ? (
          nav.isGuidedPanelOpen ? (
            <GuidedStepPanel
              steps={nav.guidedSteps}
              activeStepIndex={nav.guidedStepIndex}
              onSelectStep={nav.focusGuidedStep}
              onFocusStepOnCanvas={nav.focusGuidedStep}
              onFocusNodeOnCanvas={nodeId => {
                const targets = nav.resolveStepCanvasTargets([nodeId]);
                if (targets.length > 0) {
                  nav.handleFocusCanvasNodes(targets, { fitGroup: false, spotlight: true });
                }
              }}
              onClosePanel={() => nav.setIsGuidedPanelOpen(false)}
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
            onUnbindNodeAsset={assetAndTagHandlers.handleUnbindNodeAsset}
            onUpdateNodeColor={controlEdits.handleUpdateNodeColor}
            workflow={workflow}
            onUpdateWorkflow={updated => {
              // Read the latest record before merging. Binding assets / applying edits writes
              // rawJson directly; saving the Reader's stale snapshot would silently revert it.
              void (async () => {
                const latest = await StorageService.getWorkflowById(workflow.id);
                if (!latest) return;
                const next = { ...latest, ...updated, updatedAt: Date.now() };
                setWorkflow(next);
                await StorageService.saveWorkflow(next);
              })();
            }}
            categories={categories}
            allTags={allTags}
            workflowTags={workflowTags}
            onToggleTag={assetAndTagHandlers.handleToggleTag}
            onCreateTag={assetAndTagHandlers.handleCreateTag}
            noteText={noteText}
            onSaveNote={assetAndTagHandlers.handleSaveNote}
            assets={assets}
            onAddAsset={assetAndTagHandlers.handleAddAsset}
            onUnlinkAsset={assetAndTagHandlers.handleUnlinkAsset}
            onRefreshAssets={assetAndTagHandlers.handleRefreshWorkflowAssets}
            onBindAssetToNode={assetAndTagHandlers.handleBindAssetToNode}
            onOpenBindModal={handleOpenBindModal}
            onAskAgent={(intent, taskType: WorkflowAssistTaskType = 'product_command', overrideNodeIds) => {
              updateStoredPreferences({ enableAssistant: true });
              setIsAgentOpen(true);
              void agent.sendMessage(intent, taskType, { overrideSelectedNodeIds: overrideNodeIds });
            }}
            versionsRefreshKey={controlEdits.versionsRefreshKey}
            onRollbackToVersion={controlEdits.handleRollbackToVersion}
            onCapturedComfyOutputs={assetAndTagHandlers.handleCapturedComfyOutputs}
            comfyRunner={comfyRunner}
          />
        )}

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
            onBindingComplete={assetAndTagHandlers.handleRefreshWorkflowAssets}
          />
        )}
      </div>
    </div>
  );
};
