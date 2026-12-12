/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { AssetRecord, ComfyNode } from '../../types/workflow';
import { NodeView } from './NodeView';
import { AlignmentToolbar } from './AlignmentToolbar';
import {
  CanvasSettings,
  CANVAS_SETTINGS_EVENT,
  DEFAULT_CANVAS_SETTINGS,
  loadCanvasSettings,
  saveCanvasSettings
} from '../../types/canvasSettings';
import { buildConnectedPortsMap, getEffectiveNodeDimensions } from '../../utils/graphGeometry';
import { CanvasSettingsPopover } from './CanvasSettingsPopover';
import { MediaViewerModal } from '../MediaViewer';
import { CanvasMinimap } from './CanvasMinimap';
import { CanvasNodeFinder } from './CanvasNodeFinder';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import {
  computeVisibleWorldBounds,
  filterVisibleCanvasLinks,
  filterVisibleCanvasNodes,
  getCanvasLodTier
} from './canvasViewportUtils';
import {
  alignSelectedNodes,
  computeNodeGraphNeighborhood,
  distributeSelectedNodes,
  GraphCanvasProps
} from './canvas/canvasTypes';
import { useCanvasInteractions } from './canvas/useCanvasInteractions';
import { CanvasSvgLayer } from './canvas/CanvasSvgLayer';
import { CanvasOverlayHud } from './canvas/CanvasOverlayHud';
import { CanvasBottomToolbar } from './canvas/CanvasBottomToolbar';
import { CanvasExecutionBar } from './canvas/CanvasExecutionBar';
import { GroupInspectorToolbar } from './canvas/GroupInspectorToolbar';
import { materializeEffectiveGroups } from '../../hooks/organizer/useGroupActions';

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  raw,
  nodePositions,
  nodeSizes = {},
  collapsedNodeIds = [],
  groupPositions,
  organizedGroups,
  viewport,
  onUpdatePositions,
  onUpdateNodeSizes,
  onResetNodeSize,
  onToggleNodeCollapsed,
  onCreateGroupFromSelection,
  onUpdateGroupTransforms,
  onUpdateGroupMeta,
  onFitGroupToMembers,
  onDissolveGroup,
  onUpdateViewport,
  selectedNodeId,
  selectedNodeIds,
  onSelectNode,
  onSelectMultipleNodes,
  onOpenNodeDetail,
  undo,
  redo,
  canUndo,
  canRedo,
  fitTrigger,
  assets = [],
  workflowAssetLinks = [],
  onBindNodeAsset,
  comfyRunner,
  comfyUiUrl,
  onOpenComfySettings,
  focusNodesRequest,
  spotlightNodeIds = null,
  onClearSpotlight,
  onOpenAgent,
  activeSubgraph = null,
  nativeSubgraphIds,
  onEnterSubgraph,
  onExpandSubgraph,
  onExitSubgraph,
  onPackSelectedSubgraph,
  viewMode = 'canvas',
  onChangeViewMode,
  isGuidedMode = false,
  liveExecutionState: externalLiveExecutionState = null
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [previewAsset, setPreviewAsset] = useState<AssetRecord | null>(null);
  const [isFinderOpen, setIsFinderOpen] = useState(false);
  const [finderHighlightNodeId, setFinderHighlightNodeId] = useState<string | null>(null);
  const [isMinimapOpen, setIsMinimapOpen] = useState(true);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [canvasSettings, setCanvasSettings] = useState<CanvasSettings>(loadCanvasSettings);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<CanvasSettings>).detail;
      if (detail) setCanvasSettings(detail);
    };
    window.addEventListener(CANVAS_SETTINGS_EVENT, handleSync);
    return () => window.removeEventListener(CANVAS_SETTINGS_EVENT, handleSync);
  }, []);

  const nodeMap = useMemo(() => {
    const map = new Map<string, ComfyNode>();
    raw.nodes.forEach(n => map.set(String(n.id), n));
    return map;
  }, [raw.nodes]);

  const connectedPortsMap = useMemo(() => buildConnectedPortsMap(raw), [raw]);
  const spotlightSet = useMemo(() => new Set((spotlightNodeIds || []).map(String)), [spotlightNodeIds]);
  const collapsedSet = useMemo(() => new Set(collapsedNodeIds), [collapsedNodeIds]);

  const getNodeSize = useCallback(
    (node: ComfyNode) => {
      const id = String(node.id);
      return getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
        connectedPorts: connectedPortsMap.get(id),
        overrideSize: nodeSizes[id],
        collapsed: collapsedSet.has(id)
      });
    },
    [canvasSettings.hideUnconnectedPorts, connectedPortsMap, nodeSizes, collapsedSet]
  );

  const liveExecutionState = comfyRunner?.liveExecutionState ?? externalLiveExecutionState;
  const isExecutionActive = Boolean(
    liveExecutionState &&
      ['uploading', 'submitting', 'queued', 'running', 'capturing'].includes(liveExecutionState.phase)
  );
  const completedNodeSet = useMemo(
    () => new Set(liveExecutionState?.completedNodeIds ?? []),
    [liveExecutionState?.completedNodeIds]
  );
  const cachedNodeSet = useMemo(
    () => new Set(liveExecutionState?.cachedNodeIds ?? []),
    [liveExecutionState?.cachedNodeIds]
  );
  const prunedNodeSet = useMemo(
    () => new Set(liveExecutionState?.prunedNodeIds ?? []),
    [liveExecutionState?.prunedNodeIds]
  );
  const activeExecNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (liveExecutionState?.activeNodeId) {
      set.add(liveExecutionState.activeNodeId);
    }
    return set;
  }, [liveExecutionState?.activeNodeId]);

  const activeExecLinkIds = useMemo(() => {
    const set = new Set<number>();
    if (!liveExecutionState) return set;
    const activeId = liveExecutionState.activeNodeId;
    raw.links.forEach(([lId, originId, , targetId]) => {
      const o = String(originId);
      const t = String(targetId);
      if (activeId && t === activeId) {
        set.add(lId);
      } else if (
        completedNodeSet.has(o) &&
        (t === activeId || completedNodeSet.has(t) || cachedNodeSet.has(t))
      ) {
        set.add(lId);
      }
    });
    return set;
  }, [liveExecutionState, raw.links, completedNodeSet, cachedNodeSet]);

  const interactions = useCanvasInteractions({
    containerRef,
    raw,
    nodeMap,
    nodePositions,
    nodeSizes,
    collapsedNodeIds,
    hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
    connectedPortsMap,
    groupPositions,
    organizedGroups,
    viewport,
    selectedNodeIds,
    spotlightSet,
    getNodeSize,
    onUpdatePositions,
    onUpdateNodeSizes,
    onCreateGroupFromSelection: !activeSubgraph && !isGuidedMode ? onCreateGroupFromSelection : undefined,
    onUpdateGroupTransforms: !activeSubgraph && !isGuidedMode ? onUpdateGroupTransforms : undefined,
    onUpdateViewport,
    onSelectNode,
    onSelectMultipleNodes,
    onClearSpotlight,
    undo,
    redo,
    fitTrigger,
    focusNodesRequest,
    isExecutionActive,
    activeExecNodeId: liveExecutionState?.activeNodeId ?? null,
    autoPanEnabled: comfyRunner?.autoPan ?? true,
    onInterruptExecution: comfyRunner?.handleStopRun,
    previewAsset,
    isFinderOpen,
    setIsFinderOpen,
    isShortcutsOpen,
    setIsShortcutsOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    setFinderHighlightNodeId
  });

  const effectiveGroupsList = useMemo(
    () => materializeEffectiveGroups(raw, organizedGroups, groupPositions),
    [raw, organizedGroups, groupPositions]
  );

  const selectedGroup = useMemo(() => {
    if (!interactions.selectedGroupId) return null;
    return effectiveGroupsList.find(g => String(g.id) === interactions.selectedGroupId) || null;
  }, [effectiveGroupsList, interactions.selectedGroupId]);

  const editingGroup = useMemo(() => {
    if (!interactions.editingGroupId) return null;
    return effectiveGroupsList.find(g => String(g.id) === interactions.editingGroupId) || null;
  }, [effectiveGroupsList, interactions.editingGroupId]);

  const handleUpdateSettings = (updated: Partial<CanvasSettings>) => {
    if (updated.showSimulationEntry === false && isExecutionActive) {
      comfyRunner?.handleStopRun();
    }
    setCanvasSettings(prev => {
      const next = { ...prev, ...updated };
      saveCanvasSettings(next);
      return next;
    });
  };

  const handleResetSettings = () => {
    if (isExecutionActive && !DEFAULT_CANVAS_SETTINGS.showSimulationEntry) {
      comfyRunner?.handleStopRun();
    }
    setCanvasSettings(DEFAULT_CANVAS_SETTINGS);
    saveCanvasSettings(DEFAULT_CANVAS_SETTINGS);
  };

  const { upstreamNodeIds, downstreamNodeIds, activeLinkIds, relevantNodeIds } = useMemo(
    () => computeNodeGraphNeighborhood(selectedNodeId, raw.links),
    [selectedNodeId, raw.links]
  );

  const hoveredLink = useMemo(() => {
    if (!interactions.hoveredLinkId) return null;
    return raw.links.find(l => l[0] === interactions.hoveredLinkId) || null;
  }, [interactions.hoveredLinkId, raw.links]);

  const sortedLinks = useMemo(() => {
    if (canvasSettings.hideAllEdges) return [];
    return [...raw.links].sort((a, b) => {
      const aActive = isExecutionActive ? activeExecLinkIds.has(a[0]) : activeLinkIds.has(a[0]);
      const bActive = isExecutionActive ? activeExecLinkIds.has(b[0]) : activeLinkIds.has(b[0]);
      if (aActive && !bActive) return 1;
      if (!aActive && bActive) return -1;
      return 0;
    });
  }, [raw.links, isExecutionActive, activeExecLinkIds, activeLinkIds, canvasSettings.hideAllEdges]);

  const visibleWorldBounds = useMemo(
    () =>
      computeVisibleWorldBounds({
        x: viewport.x,
        y: viewport.y,
        zoom: viewport.zoom,
        width: interactions.containerDimensions.width,
        height: interactions.containerDimensions.height
      }),
    [viewport.x, viewport.y, viewport.zoom, interactions.containerDimensions.width, interactions.containerDimensions.height]
  );

  const visibleNodes = useMemo(() => {
    const pinnedIds = new Set<string>(selectedNodeIds);
    if (selectedNodeId) pinnedIds.add(selectedNodeId);
    if (finderHighlightNodeId) pinnedIds.add(finderHighlightNodeId);
    spotlightSet.forEach(id => pinnedIds.add(id));
    if (liveExecutionState?.activeNodeId) pinnedIds.add(liveExecutionState.activeNodeId);
    if (hoveredLink) {
      pinnedIds.add(String(hoveredLink[1]));
      pinnedIds.add(String(hoveredLink[3]));
    }
    return filterVisibleCanvasNodes({
      nodes: raw.nodes,
      nodePositions,
      getNodeSize,
      worldBounds: visibleWorldBounds,
      alwaysVisibleNodeIds: pinnedIds
    });
  }, [
    raw.nodes, nodePositions, getNodeSize, visibleWorldBounds, selectedNodeIds, selectedNodeId,
    finderHighlightNodeId, spotlightSet, liveExecutionState?.activeNodeId, hoveredLink
  ]);

  const visibleLinks = useMemo(() => {
    if (sortedLinks.length === 0) return [];
    const visibleNodeIdSet = new Set(visibleNodes.map(n => String(n.id)));
    const pinnedLinkIds = new Set<number>(isExecutionActive ? activeExecLinkIds : activeLinkIds);
    if (interactions.hoveredLinkId !== null) pinnedLinkIds.add(interactions.hoveredLinkId);

    return filterVisibleCanvasLinks({
      links: sortedLinks,
      visibleNodeIdSet,
      nodeMap,
      nodePositions,
      getNodeSize,
      worldBounds: visibleWorldBounds,
      alwaysVisibleLinkIds: pinnedLinkIds
    });
  }, [
    sortedLinks, visibleNodes, isExecutionActive, activeExecLinkIds, activeLinkIds,
    interactions.hoveredLinkId, nodeMap, nodePositions, getNodeSize, visibleWorldBounds
  ]);

  const handleAlign = (type: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY') => {
    const next = alignSelectedNodes(type, selectedNodeIds, nodePositions, nodeMap, getNodeSize);
    if (next) onUpdatePositions(next, true);
  };

  const handleDistribute = (axis: 'horizontal' | 'vertical') => {
    const next = distributeSelectedNodes(axis, selectedNodeIds, nodePositions, nodeMap);
    if (next) onUpdatePositions(next, true);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-[var(--canvas-bg)] overflow-hidden select-none ${
        interactions.isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      onMouseDown={interactions.handleCanvasMouseDown}
      onMouseLeave={interactions.clearWireProbe}
      onMouseMove={e => {
        if ((interactions.hoveredLinkId !== null || interactions.wireTooltip !== null) && interactions.wireTooltipTimerRef.current === null) {
          const targetEl = e.target as Element | null;
          if (!targetEl?.closest('[data-wire-hit], [data-wire-tooltip]')) {
            interactions.scheduleWireTooltipClose();
          }
        }
      }}
    >
      {canvasSettings.showGrid && (() => {
        const gridStride = viewport.zoom < 0.22 ? 120 : viewport.zoom < 0.45 ? 60 : 30;
        const stepPx = gridStride * viewport.zoom;
        return (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(circle, var(--canvas-grid) 1px, transparent 1px)',
              backgroundSize: `${stepPx}px ${stepPx}px`,
              backgroundPosition: `${viewport.x}px ${viewport.y}px`,
              opacity: viewport.zoom < 0.22 ? 0.55 : 0.9
            }}
          />
        );
      })()}

      {!isGuidedMode && (
        <AlignmentToolbar
          selectedCount={selectedNodeIds.size}
          onAlignLeft={() => handleAlign('left')}
          onAlignRight={() => handleAlign('right')}
          onAlignTop={() => handleAlign('top')}
          onAlignBottom={() => handleAlign('bottom')}
          onAlignCenterX={() => handleAlign('centerX')}
          onAlignCenterY={() => handleAlign('centerY')}
          onDistributeHorizontal={() => handleDistribute('horizontal')}
          onDistributeVertical={() => handleDistribute('vertical')}
          onCreateGroup={
            !activeSubgraph && onCreateGroupFromSelection
              ? () => {
                  const createdId = onCreateGroupFromSelection(Array.from(selectedNodeIds));
                  if (createdId) {
                    onSelectNode(null);
                    interactions.setSelectedGroupId(createdId);
                  }
                }
              : undefined
          }
          onPackSubgraph={!activeSubgraph ? onPackSelectedSubgraph : undefined}
          hasTopExecutionBar={
            Boolean(comfyRunner) &&
            canvasSettings.showSimulationEntry &&
            canvasSettings.executionBarPosition === 'top'
          }
        />
      )}

      {!isGuidedMode && !activeSubgraph && selectedGroup && selectedNodeIds.size === 0 && (
        <GroupInspectorToolbar
          group={selectedGroup}
          groupId={String(selectedGroup.id)}
          hasTopExecutionBar={
            Boolean(comfyRunner) &&
            canvasSettings.showSimulationEntry &&
            canvasSettings.executionBarPosition === 'top'
          }
          onStartRename={(gId, title) => {
            interactions.setEditingGroupId(gId);
            interactions.setEditingGroupTitle(title);
          }}
          onChangeColor={(gId, color) => onUpdateGroupMeta?.(gId, { color })}
          onFitToMembers={gId => onFitGroupToMembers?.(gId)}
          onDissolveGroup={gId => {
            onDissolveGroup?.(gId);
            interactions.setSelectedGroupId(null);
          }}
        />
      )}

      <CanvasOverlayHud
        raw={raw}
        organizedGroups={organizedGroups}
        groupPositions={groupPositions}
        viewport={viewport}
        containerDimensions={interactions.containerDimensions}
        viewMode={viewMode}
        onChangeViewMode={onChangeViewMode}
        activeSubgraph={activeSubgraph}
        onExitSubgraph={onExitSubgraph}
        onExpandSubgraph={onExpandSubgraph}
        isGuidedMode={isGuidedMode}
        spotlightSet={spotlightSet}
        onClearSpotlight={onClearSpotlight}
        onOpenAgent={onOpenAgent}
        liveExecutionState={liveExecutionState}
        hideLiveExecBanner={!isGuidedMode && canvasSettings.showSimulationEntry && Boolean(comfyRunner)}
        wireTooltip={interactions.wireTooltip}
        cancelWireTooltipClose={interactions.cancelWireTooltipClose}
        scheduleWireTooltipClose={interactions.scheduleWireTooltipClose}
        setWireTooltip={interactions.setWireTooltip}
        setHoveredLinkId={interactions.setHoveredLinkId}
        onSelectNode={onSelectNode}
        panToNode={interactions.panToNode}
        fitBoundsToView={interactions.fitBoundsToView}
        hasTopExecutionBar={
          !isGuidedMode &&
          Boolean(comfyRunner) &&
          canvasSettings.showSimulationEntry &&
          canvasSettings.executionBarPosition === 'top'
        }
      />

      <div
        className="absolute origin-top-left"
        style={{
          transform: `translate(${Math.round(viewport.x)}px, ${Math.round(viewport.y)}px) scale(${viewport.zoom})`,
          '--canvas-lod-border-w': `${(viewport.zoom < 0.72 ? Math.min(3.5, 0.72 / Math.max(viewport.zoom, 0.16)) : 1).toFixed(2)}px`,
          '--canvas-lod-hdr-h': `${(2.5 * (viewport.zoom < 0.72 ? Math.min(3.4, 0.72 / Math.max(viewport.zoom, 0.16)) : 1)).toFixed(2)}px`,
          '--canvas-lod-hdr-mix': viewport.zoom < 0.5 ? '10%' : '7%',
          '--canvas-lod-title-size': `${Math.min(24, Math.max(15, 9.5 / Math.max(viewport.zoom, 0.38))).toFixed(1)}px`
        } as React.CSSProperties}
      >
        <CanvasSvgLayer
          containerRef={containerRef}
          raw={raw}
          organizedGroups={organizedGroups}
          groupPositions={groupPositions}
          viewportZoom={viewport.zoom}
          canvasSettings={canvasSettings}
          visibleLinks={visibleLinks}
          nodeMap={nodeMap}
          nodePositions={nodePositions}
          nodeSizes={nodeSizes}
          collapsedNodeSet={collapsedSet}
          connectedPortsMap={connectedPortsMap}
          isExecutionActive={isExecutionActive}
          activeExecLinkIds={activeExecLinkIds}
          activeLinkIds={activeLinkIds}
          selectedNodeId={selectedNodeId}
          selectedGroupId={interactions.selectedGroupId}
          canEditGroups={!isGuidedMode && !activeSubgraph}
          hoveredLinkId={interactions.hoveredLinkId}
          hoveredLink={hoveredLink}
          spotlightSet={spotlightSet}
          cancelWireTooltipClose={interactions.cancelWireTooltipClose}
          scheduleWireTooltipClose={interactions.scheduleWireTooltipClose}
          clearWireProbe={interactions.clearWireProbe}
          setHoveredLinkId={interactions.setHoveredLinkId}
          setWireTooltip={interactions.setWireTooltip}
          onSelectNode={onSelectNode}
          panToNode={interactions.panToNode}
          onGroupHeaderMouseDown={interactions.handleGroupHeaderMouseDown}
          onGroupHeaderDoubleClick={interactions.handleGroupHeaderDoubleClick}
          onGroupResizeMouseDown={interactions.handleGroupResizeMouseDown}
        />

        {editingGroup && (() => {
          const gId = String(editingGroup.id);
          const [gx, gy, gw] = groupPositions[gId] || editingGroup.bounding;
          return (
            <input
              autoFocus
              type="text"
              value={interactions.editingGroupTitle}
              onChange={e => interactions.setEditingGroupTitle(e.target.value)}
              onMouseDown={e => e.stopPropagation()}
              onClick={e => e.stopPropagation()}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  onUpdateGroupMeta?.(gId, { title: interactions.editingGroupTitle });
                  interactions.setEditingGroupId(null);
                } else if (e.key === 'Escape') {
                  interactions.setEditingGroupId(null);
                }
              }}
              onBlur={() => {
                onUpdateGroupMeta?.(gId, { title: interactions.editingGroupTitle });
                interactions.setEditingGroupId(null);
              }}
              style={{
                left: gx + 24,
                top: gy + 5,
                width: Math.max(140, Math.min(340, gw - 36))
              }}
              className="absolute z-40 h-6 px-2 rounded-sm bg-surface-dialog border border-primary-border text-[13px] font-semibold text-text-strong shadow-popover outline-none"
            />
          );
        })()}

        {(() => {
          const lodTier = getCanvasLodTier(viewport.zoom);
          const canResizeNodes = !isGuidedMode && !activeSubgraph && lodTier !== 'overview';
          return visibleNodes.map(node => {
            const idStr = String(node.id);
            const pos = nodePositions[idStr] || { x: 0, y: 0 };
            const effectiveSize = getNodeSize(node);
            const [, estimatedHeight] = effectiveSize;
            const isDimmed =
              spotlightSet.size > 0
                ? !spotlightSet.has(idStr)
                : Boolean(selectedNodeId && canvasSettings.focusMode && !relevantNodeIds.has(idStr));
            const isLiveRunning = liveExecutionState?.activeNodeId === idStr;
            const isLiveCompleted = completedNodeSet.has(idStr) || cachedNodeSet.has(idStr);
            const isLivePruned = prunedNodeSet.has(idStr);
            const simStatus = liveExecutionState
              ? isLiveRunning
                ? 'running'
                : isLivePruned
                ? 'pruned'
                : isLiveCompleted
                ? 'completed'
                : isExecutionActive
                ? 'queued'
                : 'idle'
              : 'idle';

            return (
              <NodeView
                key={idStr}
                node={node}
                position={pos}
                overrideSize={nodeSizes[idStr]}
                effectiveSize={effectiveSize}
                estimatedHeight={estimatedHeight}
                lodTier={lodTier}
                isCollapsed={collapsedSet.has(idStr)}
                canResize={canResizeNodes && node.type !== 'Reroute'}
                isSelected={selectedNodeIds.has(idStr)}
                isUpstream={upstreamNodeIds.has(idStr)}
                isDownstream={downstreamNodeIds.has(idStr)}
                isDimmed={isDimmed}
                isWireHovered={Boolean(hoveredLink && (String(hoveredLink[1]) === idStr || String(hoveredLink[3]) === idStr))}
                isFinderHighlighted={finderHighlightNodeId === idStr}
                hideUnconnectedPorts={canvasSettings.hideUnconnectedPorts}
                connectedPorts={connectedPortsMap.get(idStr)}
                simStatus={simStatus}
                simProgress={isLiveRunning ? (liveExecutionState?.samplerProgress ?? 0) : 0}
                simStageLabel={
                  isLiveRunning
                    ? liveExecutionState?.mode === 'sim'
                      ? '模拟计算中'
                      : liveExecutionState?.statusText || '正在计算'
                    : undefined
                }
                assets={assets}
                workflowAssetLinks={workflowAssetLinks}
                runOutputs={comfyRunner?.capturedOutputs}
                onSelect={(nId, isShift) => {
                  if (isShift) {
                    const next = new Set(selectedNodeIds);
                    if (next.has(nId)) next.delete(nId);
                    else next.add(nId);
                    onSelectMultipleNodes(next);
                  } else {
                    onSelectNode(nId);
                  }
                }}
                onMouseDown={interactions.handleNodeMouseDown}
                onDoubleClick={() => onOpenNodeDetail(node)}
                onResizeStart={canResizeNodes ? interactions.handleNodeResizeMouseDown : undefined}
                onResetSize={canResizeNodes ? onResetNodeSize : undefined}
                onToggleCollapse={!isGuidedMode && !activeSubgraph ? onToggleNodeCollapsed : undefined}
                onBindAsset={onBindNodeAsset}
                onPreviewAsset={asset => setPreviewAsset(asset)}
                onPortClick={interactions.handlePortClick}
                isNativeSubgraph={Boolean(nativeSubgraphIds?.has(node.type))}
                onEnterSubgraph={onEnterSubgraph}
                onExpandSubgraph={onExpandSubgraph}
                nodeColorStyle={canvasSettings.nodeColorStyle}
                nodeColorConfig={canvasSettings.nodeColorConfig}
              />
            );
          });
        })()}

        {interactions.marqueeRect && (
          <div
            className="absolute border border-primary-border bg-primary-soft rounded-sm pointer-events-none"
            style={{
              left: interactions.marqueeRect.x,
              top: interactions.marqueeRect.y,
              width: interactions.marqueeRect.w,
              height: interactions.marqueeRect.h
            }}
          />
        )}
      </div>

      <CanvasBottomToolbar
        viewportZoom={viewport.zoom}
        canvasSettings={canvasSettings}
        isSettingsOpen={isSettingsOpen}
        isFinderOpen={isFinderOpen}
        isShortcutsOpen={isShortcutsOpen}
        setIsSettingsOpen={setIsSettingsOpen}
        setIsFinderOpen={setIsFinderOpen}
        setIsShortcutsOpen={setIsShortcutsOpen}
        zoomAroundCenter={interactions.zoomAroundCenter}
        handleFitToView={interactions.handleFitToView}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
      />

      {!isGuidedMode && canvasSettings.showSimulationEntry && comfyRunner && (
        <CanvasExecutionBar
          runner={comfyRunner}
          nodeCount={raw.nodes.length}
          comfyUiUrl={comfyUiUrl}
          position={canvasSettings.executionBarPosition}
          onChangePosition={pos => handleUpdateSettings({ executionBarPosition: pos })}
          onOpenSettings={onOpenComfySettings}
          onPreviewAsset={setPreviewAsset}
        />
      )}

      <CanvasSettingsPopover
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={canvasSettings}
        onUpdateSettings={handleUpdateSettings}
        onResetDefaults={handleResetSettings}
      />

      <MediaViewerModal
        isOpen={Boolean(previewAsset)}
        asset={previewAsset}
        onClose={() => setPreviewAsset(null)}
      />

      {isFinderOpen && (
        <CanvasNodeFinder
          isOpen={isFinderOpen}
          onClose={() => setIsFinderOpen(false)}
          raw={raw}
          nodePositions={nodePositions}
          nodeSizes={nodeSizes}
          collapsedNodeIds={collapsedNodeIds}
          viewport={viewport}
          containerDimensions={interactions.containerDimensions}
          onUpdateViewport={onUpdateViewport}
          onSelectNode={onSelectNode}
          onHighlightNode={setFinderHighlightNodeId}
          hideUnconnectedPorts={canvasSettings.hideUnconnectedPorts}
          connectedPortsMap={connectedPortsMap}
          nodeColorConfig={canvasSettings.nodeColorConfig}
        />
      )}

      {canvasSettings.showMinimap && (
        <CanvasMinimap
          raw={raw}
          nodePositions={nodePositions}
          nodeSizes={nodeSizes}
          collapsedNodeIds={collapsedNodeIds}
          groupPositions={groupPositions}
          organizedGroups={organizedGroups}
          viewport={viewport}
          containerDimensions={interactions.containerDimensions}
          onUpdateViewport={onUpdateViewport}
          selectedNodeId={selectedNodeId}
          activeSimNodeIds={activeExecNodeIds}
          hideUnconnectedPorts={canvasSettings.hideUnconnectedPorts}
          connectedPortsMap={connectedPortsMap}
          isOpen={isMinimapOpen}
          onToggleOpen={() => setIsMinimapOpen(prev => !prev)}
          nodeColorConfig={canvasSettings.nodeColorConfig}
        />
      )}

      <KeyboardShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
    </div>
  );
};
