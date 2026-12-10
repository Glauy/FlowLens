/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useEffect, useCallback } from 'react';
import type { AssetRecord, ComfyGroup, ComfyNode, ComfyWorkflowRaw } from '../../../types/workflow';
import {
  computeNodeSizeBounds,
  type ConnectedPortsMap,
  type NodeSizeBounds
} from '../../../utils/graphGeometry';
import {
  getMemberNodeIdsInsideGroup,
  materializeEffectiveGroups,
  MIN_GROUP_HEIGHT,
  MIN_GROUP_WIDTH
} from '../../../hooks/organizer/useGroupActions';
import type { WireTooltipState } from './canvasTypes';

interface UseCanvasInteractionsParams {
  containerRef: React.RefObject<HTMLDivElement | null>;
  raw: ComfyWorkflowRaw;
  nodeMap: Map<string, ComfyNode>;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes: Record<string, [number, number]>;
  collapsedNodeIds: string[];
  hideUnconnectedPorts: boolean;
  connectedPortsMap: ConnectedPortsMap;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  viewport: { x: number; y: number; zoom: number };
  selectedNodeIds: Set<string>;
  spotlightSet: Set<string>;
  getNodeSize: (node: ComfyNode) => [number, number];
  onUpdatePositions: (positions: Record<string, { x: number; y: number }>, addToHistory?: boolean) => void;
  onUpdateNodeSizes?: (sizes: Record<string, [number, number]>, addToHistory?: boolean) => void;
  onCreateGroupFromSelection?: (selectedIds: string[], title?: string, color?: string) => string | null;
  onUpdateGroupTransforms?: (
    nextGroupPositions: Record<string, [number, number, number, number]>,
    nextNodePositions?: Record<string, { x: number; y: number }>,
    addToHistory?: boolean
  ) => void;
  onUpdateViewport: (viewport: { x: number; y: number; zoom: number }) => void;
  onSelectNode: (nodeId: string | null, isMulti?: boolean) => void;
  onSelectMultipleNodes: (nodeIds: Set<string>) => void;
  onClearSpotlight?: () => void;
  undo: () => void;
  redo: () => void;
  fitTrigger?: number;
  focusNodesRequest?: {
    nodeIds: string[];
    seq: number;
    fitGroup?: boolean;
    spotlight?: boolean;
  } | null;
  isExecutionActive: boolean;
  activeExecNodeId: string | null;
  autoPanEnabled: boolean;
  onInterruptExecution?: () => void;
  previewAsset: AssetRecord | null;
  isFinderOpen: boolean;
  setIsFinderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isShortcutsOpen: boolean;
  setIsShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isSettingsOpen: boolean;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setFinderHighlightNodeId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useCanvasInteractions({
  containerRef,
  raw,
  nodeMap,
  nodePositions,
  nodeSizes,
  collapsedNodeIds,
  hideUnconnectedPorts,
  connectedPortsMap,
  groupPositions,
  organizedGroups,
  viewport,
  selectedNodeIds,
  spotlightSet,
  getNodeSize,
  onUpdatePositions,
  onUpdateNodeSizes,
  onCreateGroupFromSelection,
  onUpdateGroupTransforms,
  onUpdateViewport,
  onSelectNode,
  onSelectMultipleNodes,
  onClearSpotlight,
  undo,
  redo,
  fitTrigger,
  focusNodesRequest,
  isExecutionActive,
  activeExecNodeId,
  autoPanEnabled,
  onInterruptExecution,
  previewAsset,
  isFinderOpen,
  setIsFinderOpen,
  isShortcutsOpen,
  setIsShortcutsOpen,
  isSettingsOpen,
  setIsSettingsOpen,
  setFinderHighlightNodeId
}: UseCanvasInteractionsParams) {
  const [hoveredLinkId, setHoveredLinkId] = useState<number | null>(null);
  const [wireTooltip, setWireTooltip] = useState<WireTooltipState | null>(null);
  const wireTooltipTimerRef = useRef<number | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupTitle, setEditingGroupTitle] = useState<string>('');

  const cancelWireTooltipClose = useCallback(() => {
    if (wireTooltipTimerRef.current !== null) {
      window.clearTimeout(wireTooltipTimerRef.current);
      wireTooltipTimerRef.current = null;
    }
  }, []);

  const scheduleWireTooltipClose = useCallback((linkId?: number) => {
    cancelWireTooltipClose();
    wireTooltipTimerRef.current = window.setTimeout(() => {
      setHoveredLinkId(prev => (linkId === undefined || prev === linkId ? null : prev));
      setWireTooltip(null);
      wireTooltipTimerRef.current = null;
    }, 140);
  }, [cancelWireTooltipClose]);

  const clearWireProbe = useCallback(() => {
    cancelWireTooltipClose();
    setWireTooltip(null);
    setHoveredLinkId(null);
  }, [cancelWireTooltipClose]);

  useEffect(() => {
    return () => {
      if (wireTooltipTimerRef.current !== null) {
        window.clearTimeout(wireTooltipTimerRef.current);
      }
    };
  }, []);

  const [containerDimensions, setContainerDimensions] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
    height: typeof window !== 'undefined' ? window.innerHeight : 800
  });

  useEffect(() => {
    if (!containerRef.current) return;
    const updateDims = () => {
      if (containerRef.current) {
        const w = containerRef.current.clientWidth || window.innerWidth;
        const h = containerRef.current.clientHeight || window.innerHeight;
        setContainerDimensions(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    updateDims();
    const observer = new ResizeObserver(updateDims);
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [containerRef]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isInput = ['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName);
      if (isInput) return;

      if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') ||
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')
      ) {
        e.preventDefault();
        setIsFinderOpen(prev => !prev);
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setIsShortcutsOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setIsFinderOpen, setIsShortcutsOpen]);

  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; vpX: number; vpY: number }>({ x: 0, y: 0, vpX: 0, vpY: 0 });
  const [isDraggingNode, setIsDraggingNode] = useState(false);
  const dragStartRef = useRef<{
    startX: number;
    startY: number;
    initialPositions: Record<string, { x: number; y: number }>;
    lastPositions?: Record<string, { x: number; y: number }>;
    activeNodeId: string;
    hasMoved: boolean;
  } | null>(null);

  const [isResizingNode, setIsResizingNode] = useState(false);
  const resizeNodeRef = useRef<{
    nodeId: string;
    startX: number;
    startY: number;
    initialSize: [number, number];
    bounds: NodeSizeBounds;
    initialSizes: Record<string, [number, number]>;
    lastSizes?: Record<string, [number, number]>;
    hasMoved: boolean;
  } | null>(null);

  const [isDraggingGroup, setIsDraggingGroup] = useState(false);
  const dragGroupRef = useRef<{
    groupId: string;
    startX: number;
    startY: number;
    initialGroupPositions: Record<string, [number, number, number, number]>;
    initialNodePositions: Record<string, { x: number; y: number }>;
    memberIds: string[];
    lastGroupPositions?: Record<string, [number, number, number, number]>;
    lastNodePositions?: Record<string, { x: number; y: number }>;
    hasMoved: boolean;
  } | null>(null);

  const [isResizingGroup, setIsResizingGroup] = useState(false);
  const resizeGroupRef = useRef<{
    groupId: string;
    startX: number;
    startY: number;
    initialBounds: [number, number, number, number];
    initialGroupPositions: Record<string, [number, number, number, number]>;
    lastGroupPositions?: Record<string, [number, number, number, number]>;
    hasMoved: boolean;
  } | null>(null);

  const [isMarquee, setIsMarquee] = useState(false);
  const marqueeStartRef = useRef<{ screenX: number; screenY: number; worldX: number; worldY: number } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const canvasClickTracker = useRef<{ x: number; y: number; moved: boolean }>({ x: 0, y: 0, moved: false });

  const screenToWorld = useCallback(
    (screenX: number, screenY: number) => {
      if (!containerRef.current) return { x: 0, y: 0 };
      const rect = containerRef.current.getBoundingClientRect();
      return {
        x: (screenX - rect.left - viewport.x) / viewport.zoom,
        y: (screenY - rect.top - viewport.y) / viewport.zoom
      };
    },
    [containerRef, viewport]
  );

  const panToNode = useCallback(
    (nodeId: string) => {
      const node = nodeMap.get(nodeId);
      if (!node || !containerRef.current) return;
      const pos = nodePositions[nodeId] || { x: 0, y: 0 };
      const [w, h] = getNodeSize(node);
      const rect = containerRef.current.getBoundingClientRect();
      const targetZoom = Math.max(viewport.zoom, 0.65);
      onUpdateViewport({
        x: Math.round(rect.width / 2 - (pos.x + w / 2) * targetZoom),
        y: Math.round(rect.height / 2 - (pos.y + h / 2) * targetZoom),
        zoom: targetZoom
      });
    },
    [containerRef, nodeMap, nodePositions, viewport.zoom, onUpdateViewport, getNodeSize]
  );

  const lastAutoPannedNodeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isExecutionActive || !autoPanEnabled || !activeExecNodeId) {
      if (!isExecutionActive) lastAutoPannedNodeRef.current = null;
      return;
    }
    if (lastAutoPannedNodeRef.current === activeExecNodeId) return;
    lastAutoPannedNodeRef.current = activeExecNodeId;
    panToNode(activeExecNodeId);
  }, [isExecutionActive, autoPanEnabled, activeExecNodeId, panToNode]);

  const fitNodesToView = useCallback(
    (nodeIds: string[]) => {
      if (!containerRef.current || nodeIds.length === 0) return;
      const rect = containerRef.current.getBoundingClientRect();
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

      nodeIds.forEach(id => {
        const node = nodeMap.get(id);
        if (!node) return;
        const pos = nodePositions[id] || { x: 0, y: 0 };
        const [w, h] = getNodeSize(node);
        minX = Math.min(minX, pos.x);
        minY = Math.min(minY, pos.y);
        maxX = Math.max(maxX, pos.x + w);
        maxY = Math.max(maxY, pos.y + h);
      });

      if (minX === Infinity) return;
      const spanW = Math.max(260, maxX - minX + 220);
      const spanH = Math.max(180, maxY - minY + 180);
      const zoom = Math.min(Math.max(Math.min(rect.width / spanW, rect.height / spanH), 0.35), 1.05);
      onUpdateViewport({
        x: Math.round(rect.width / 2 - ((minX + maxX) / 2) * zoom),
        y: Math.round(rect.height / 2 - ((minY + maxY) / 2) * zoom),
        zoom
      });
    },
    [containerRef, nodeMap, nodePositions, getNodeSize, onUpdateViewport]
  );

  const fitBoundsToView = useCallback(
    (gx: number, gy: number, gw: number, gh: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const spanW = Math.max(280, gw + 140);
      const spanH = Math.max(200, gh + 120);
      const zoom = Math.min(Math.max(Math.min(rect.width / spanW, rect.height / spanH), 0.42), 1.1);
      onUpdateViewport({
        x: Math.round(rect.width / 2 - (gx + gw / 2) * zoom),
        y: Math.round(rect.height / 2 - (gy + gh / 2) * zoom),
        zoom
      });
    },
    [containerRef, onUpdateViewport]
  );

  useEffect(() => {
    if (!focusNodesRequest || focusNodesRequest.nodeIds.length === 0) return;
    const targetIds = focusNodesRequest.nodeIds.filter(id => nodeMap.has(id));
    if (targetIds.length === 0) return;

    if (targetIds.length === 1) {
      onSelectNode(targetIds[0]);
      panToNode(targetIds[0]);
    } else {
      onSelectMultipleNodes(new Set(targetIds));
      if (focusNodesRequest.fitGroup !== false) fitNodesToView(targetIds);
      else panToNode(targetIds[0]);
    }
    setFinderHighlightNodeId(targetIds[0]);
  }, [focusNodesRequest]);

  const handlePortClick = useCallback(
    (nodeId: string, slotIndex: number, isInput: boolean) => {
      const matched = isInput
        ? raw.links.find(l => String(l[3]) === nodeId && l[4] === slotIndex)
        : raw.links.find(l => String(l[1]) === nodeId && l[2] === slotIndex);
      if (matched) {
        const destId = String(isInput ? matched[1] : matched[3]);
        onSelectNode(destId);
        panToNode(destId);
      }
    },
    [raw.links, onSelectNode, panToNode]
  );

  const handleFitToView = useCallback(() => {
    if (!containerRef.current || raw.nodes.length === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    raw.nodes.forEach(node => {
      const pos = nodePositions[String(node.id)] || { x: 0, y: 0 };
      const [w, h] = getNodeSize(node);
      minX = Math.min(minX, pos.x);
      minY = Math.min(minY, pos.y);
      maxX = Math.max(maxX, pos.x + w);
      maxY = Math.max(maxY, pos.y + h);
    });

    (organizedGroups ?? raw.groups ?? []).forEach((grp, idx) => {
      const bounds = groupPositions[String(grp.id || `group_${idx}`)] || grp.bounding;
      if (bounds) {
        minX = Math.min(minX, bounds[0]);
        minY = Math.min(minY, bounds[1]);
        maxX = Math.max(maxX, bounds[0] + bounds[2]);
        maxY = Math.max(maxY, bounds[1] + bounds[3]);
      }
    });

    if (minX === Infinity) return;
    const zoom = Math.min(
      Math.max(Math.min(rect.width / (maxX - minX + 160), rect.height / (maxY - minY + 140)), 0.25),
      1.25
    );
    onUpdateViewport({
      x: (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom,
      zoom
    });
  }, [containerRef, raw.nodes, raw.groups, organizedGroups, nodePositions, groupPositions, onUpdateViewport, getNodeSize]);

  const handleFitToViewRef = useRef(handleFitToView);
  handleFitToViewRef.current = handleFitToView;

  useEffect(() => {
    if (fitTrigger && fitTrigger > 0) handleFitToViewRef.current();
  }, [fitTrigger]);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const zoomAroundPoint = useCallback(
    (anchorX: number, anchorY: number, nextZoomRaw: number) => {
      const vp = viewportRef.current;
      const newZoom = Math.min(Math.max(nextZoomRaw, 0.15), 3.0);
      if (newZoom === vp.zoom) return;
      const ratio = newZoom / vp.zoom;
      onUpdateViewport({
        x: anchorX - (anchorX - vp.x) * ratio,
        y: anchorY - (anchorY - vp.y) * ratio,
        zoom: newZoom
      });
    },
    [onUpdateViewport]
  );

  const zoomAroundCenter = useCallback(
    (factor: number) => {
      zoomAroundPoint(containerDimensions.width / 2, containerDimensions.height / 2, viewportRef.current.zoom * factor);
    },
    [containerDimensions.width, containerDimensions.height, zoomAroundPoint]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleNativeWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-canvas-overlay="true"]')) return;
      e.preventDefault();
      clearWireProbe();
      const rect = el.getBoundingClientRect();
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
      const sensitivity = e.ctrlKey ? 0.008 : 0.0022;
      zoomAroundPoint(e.clientX - rect.left, e.clientY - rect.top, viewportRef.current.zoom * Math.exp(-clampedDelta * sensitivity));
    };

    el.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleNativeWheel);
  }, [containerRef, zoomAroundPoint, clearWireProbe]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (previewAsset || isShortcutsOpen || isFinderOpen) return;

      if (e.key === 'Escape') {
        if (editingGroupId) {
          setEditingGroupId(null);
          return;
        }
        if (selectedGroupId) {
          setSelectedGroupId(null);
        }
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        if (isExecutionActive && onInterruptExecution) {
          onInterruptExecution();
          return;
        }
        if (wireTooltip) clearWireProbe();
        if (spotlightSet.size > 0) onClearSpotlight?.();
        onSelectNode(null);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) redo();
        else undo();
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        redo();
        e.preventDefault();
        return;
      }
      if (
        e.key.toLowerCase() === 'g' &&
        !e.shiftKey &&
        !e.altKey &&
        selectedNodeIds.size > 0 &&
        !isExecutionActive &&
        onCreateGroupFromSelection
      ) {
        e.preventDefault();
        const createdId = onCreateGroupFromSelection(Array.from(selectedNodeIds));
        if (createdId) {
          onSelectNode(null);
          setSelectedGroupId(createdId);
        }
        return;
      }
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        handleFitToView();
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && selectedNodeIds.size > 0 && !isExecutionActive) {
        e.preventDefault();
        const delta = e.shiftKey ? 50 : 10;
        const dx = e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0;
        const dy = e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0;
        const newPositions = { ...nodePositions };
        selectedNodeIds.forEach(id => {
          if (newPositions[id]) {
            newPositions[id] = { x: newPositions[id].x + dx, y: newPositions[id].y + dy };
          }
        });
        onUpdatePositions(newPositions, true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedNodeIds, nodePositions, onUpdatePositions, undo, redo, onSelectNode, handleFitToView,
    isExecutionActive, onInterruptExecution, previewAsset, isShortcutsOpen, isFinderOpen, isSettingsOpen, wireTooltip,
    clearWireProbe, spotlightSet.size, onClearSpotlight, setIsSettingsOpen, onCreateGroupFromSelection,
    editingGroupId, selectedGroupId
  ]);

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    clearWireProbe();
    setEditingGroupId(null);
    if (e.button === 0 && e.shiftKey) {
      onSelectNode(null);
      setSelectedGroupId(null);
      setIsMarquee(true);
      const world = screenToWorld(e.clientX, e.clientY);
      marqueeStartRef.current = { screenX: e.clientX, screenY: e.clientY, worldX: world.x, worldY: world.y };
      setMarqueeRect({ x: world.x, y: world.y, w: 0, h: 0 });
      return;
    }
    if (e.button === 0 || e.button === 1 || e.altKey) {
      setIsPanning(true);
      canvasClickTracker.current = { x: e.clientX, y: e.clientY, moved: false };
      panStartRef.current = { x: e.clientX, y: e.clientY, vpX: viewport.x, vpY: viewport.y };
    }
  };

  const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
    clearWireProbe();
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedGroupId(null);
    setEditingGroupId(null);

    let targetIds = selectedNodeIds;
    if (!selectedNodeIds.has(nodeId)) {
      targetIds = e.shiftKey ? new Set([...selectedNodeIds, nodeId]) : new Set([nodeId]);
      onSelectMultipleNodes(targetIds);
    }

    setIsDraggingNode(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialPositions: { ...nodePositions },
      activeNodeId: nodeId,
      hasMoved: false
    };
  };

  const handleNodeResizeMouseDown = useCallback(
    (e: React.MouseEvent, nodeId: string) => {
      if (e.button !== 0 || !onUpdateNodeSizes) return;
      clearWireProbe();
      e.stopPropagation();
      const node = nodeMap.get(nodeId);
      if (!node || node.type === 'Reroute') return;

      setSelectedGroupId(null);
      onSelectNode(nodeId);
      const initialSize = getNodeSize(node);
      const bounds = computeNodeSizeBounds(node, {
        hideUnconnectedPorts,
        connectedPorts: connectedPortsMap.get(nodeId)
      });

      setIsResizingNode(true);
      resizeNodeRef.current = {
        nodeId,
        startX: e.clientX,
        startY: e.clientY,
        initialSize,
        bounds,
        initialSizes: { ...nodeSizes },
        hasMoved: false
      };
    },
    [clearWireProbe, nodeMap, onSelectNode, getNodeSize, hideUnconnectedPorts, connectedPortsMap, nodeSizes, onUpdateNodeSizes]
  );

  const handleGroupHeaderMouseDown = useCallback(
    (e: React.MouseEvent, groupId: string) => {
      if (e.button !== 0) return;
      clearWireProbe();
      e.stopPropagation();
      onSelectNode(null);
      setSelectedGroupId(groupId);
      setEditingGroupId(null);

      if (!onUpdateGroupTransforms) return;

      const effective = materializeEffectiveGroups(raw, organizedGroups, groupPositions);
      const initialGroupPositions: Record<string, [number, number, number, number]> = {
        ...groupPositions
      };
      effective.forEach((g, idx) => {
        const key = String(g.id || `group_${idx}`);
        initialGroupPositions[key] = g.bounding;
      });

      const targetBounds = initialGroupPositions[groupId];
      if (!targetBounds) return;

      const memberIds = getMemberNodeIdsInsideGroup(
        raw,
        targetBounds,
        nodePositions,
        nodeSizes,
        collapsedNodeIds
      );

      setIsDraggingGroup(true);
      dragGroupRef.current = {
        groupId,
        startX: e.clientX,
        startY: e.clientY,
        initialGroupPositions,
        initialNodePositions: { ...nodePositions },
        memberIds,
        hasMoved: false
      };
    },
    [
      clearWireProbe,
      onSelectNode,
      onUpdateGroupTransforms,
      raw,
      organizedGroups,
      groupPositions,
      nodePositions,
      nodeSizes,
      collapsedNodeIds
    ]
  );

  const handleGroupHeaderDoubleClick = useCallback((groupId: string, currentTitle: string) => {
    setSelectedGroupId(groupId);
    setEditingGroupId(groupId);
    setEditingGroupTitle(currentTitle);
  }, []);

  const handleGroupResizeMouseDown = useCallback(
    (e: React.MouseEvent, groupId: string) => {
      if (e.button !== 0 || !onUpdateGroupTransforms) return;
      clearWireProbe();
      e.stopPropagation();
      onSelectNode(null);
      setSelectedGroupId(groupId);
      setEditingGroupId(null);

      const effective = materializeEffectiveGroups(raw, organizedGroups, groupPositions);
      const initialGroupPositions: Record<string, [number, number, number, number]> = {
        ...groupPositions
      };
      effective.forEach((g, idx) => {
        const key = String(g.id || `group_${idx}`);
        initialGroupPositions[key] = g.bounding;
      });
      const initialBounds = initialGroupPositions[groupId];
      if (!initialBounds) return;

      setIsResizingGroup(true);
      resizeGroupRef.current = {
        groupId,
        startX: e.clientX,
        startY: e.clientY,
        initialBounds,
        initialGroupPositions,
        hasMoved: false
      };
    },
    [clearWireProbe, onSelectNode, onUpdateGroupTransforms, raw, organizedGroups, groupPositions]
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isPanning) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        if (Math.hypot(dx, dy) > 4) canvasClickTracker.current.moved = true;
        onUpdateViewport({ ...viewport, x: panStartRef.current.vpX + dx, y: panStartRef.current.vpY + dy });
        return;
      }
      if (isResizingNode && resizeNodeRef.current && onUpdateNodeSizes) {
        const state = resizeNodeRef.current;
        const rawDx = e.clientX - state.startX;
        const rawDy = e.clientY - state.startY;
        if (!state.hasMoved && Math.hypot(rawDx, rawDy) < 2) return;
        state.hasMoved = true;

        const nextW = Math.round(
          Math.min(state.bounds.maxWidth, Math.max(state.bounds.minWidth, state.initialSize[0] + rawDx / viewport.zoom))
        );
        const nextH = Math.round(
          Math.min(state.bounds.maxHeight, Math.max(state.bounds.minHeight, state.initialSize[1] + rawDy / viewport.zoom))
        );
        const nextSizes: Record<string, [number, number]> = {
          ...state.initialSizes,
          [state.nodeId]: [nextW, nextH]
        };
        state.lastSizes = nextSizes;
        onUpdateNodeSizes(nextSizes, false);
        return;
      }
      if (isDraggingGroup && dragGroupRef.current && onUpdateGroupTransforms) {
        const state = dragGroupRef.current;
        const rawDx = e.clientX - state.startX;
        const rawDy = e.clientY - state.startY;
        if (!state.hasMoved && Math.hypot(rawDx, rawDy) < 3) return;
        state.hasMoved = true;

        const dx = Math.round(rawDx / viewport.zoom);
        const dy = Math.round(rawDy / viewport.zoom);
        const initBounds = state.initialGroupPositions[state.groupId];
        if (!initBounds) return;

        const nextGroupPositions: Record<string, [number, number, number, number]> = {
          ...state.initialGroupPositions,
          [state.groupId]: [initBounds[0] + dx, initBounds[1] + dy, initBounds[2], initBounds[3]]
        };

        let nextNodePositions: Record<string, { x: number; y: number }> | undefined;
        if (!e.altKey && state.memberIds.length > 0) {
          nextNodePositions = { ...state.initialNodePositions };
          for (const nid of state.memberIds) {
            const initPos = state.initialNodePositions[nid];
            if (initPos) {
              nextNodePositions[nid] = { x: initPos.x + dx, y: initPos.y + dy };
            }
          }
        } else {
          nextNodePositions = state.initialNodePositions;
        }

        state.lastGroupPositions = nextGroupPositions;
        state.lastNodePositions = nextNodePositions;
        onUpdateGroupTransforms(nextGroupPositions, nextNodePositions, false);
        return;
      }
      if (isResizingGroup && resizeGroupRef.current && onUpdateGroupTransforms) {
        const state = resizeGroupRef.current;
        const rawDx = e.clientX - state.startX;
        const rawDy = e.clientY - state.startY;
        if (!state.hasMoved && Math.hypot(rawDx, rawDy) < 2) return;
        state.hasMoved = true;

        const [gx, gy, gw, gh] = state.initialBounds;
        const nextW = Math.max(MIN_GROUP_WIDTH, Math.round(gw + rawDx / viewport.zoom));
        const nextH = Math.max(MIN_GROUP_HEIGHT, Math.round(gh + rawDy / viewport.zoom));
        const nextGroupPositions: Record<string, [number, number, number, number]> = {
          ...state.initialGroupPositions,
          [state.groupId]: [gx, gy, nextW, nextH]
        };
        state.lastGroupPositions = nextGroupPositions;
        onUpdateGroupTransforms(nextGroupPositions, undefined, false);
        return;
      }
      if (isDraggingNode && dragStartRef.current) {
        const rawDx = e.clientX - dragStartRef.current.startX;
        const rawDy = e.clientY - dragStartRef.current.startY;
        if (!dragStartRef.current.hasMoved && Math.hypot(rawDx, rawDy) < 3) return;
        dragStartRef.current.hasMoved = true;
        const dx = rawDx / viewport.zoom;
        const dy = rawDy / viewport.zoom;
        const newPos = { ...dragStartRef.current.initialPositions };
        selectedNodeIds.forEach(id => {
          const init = dragStartRef.current!.initialPositions[id];
          if (init) newPos[id] = { x: Math.round(init.x + dx), y: Math.round(init.y + dy) };
        });
        dragStartRef.current.lastPositions = newPos;
        onUpdatePositions(newPos, false);
        return;
      }
      if (isMarquee && marqueeStartRef.current) {
        const currWorld = screenToWorld(e.clientX, e.clientY);
        const start = marqueeStartRef.current;
        const x = Math.min(start.worldX, currWorld.x);
        const y = Math.min(start.worldY, currWorld.y);
        const w = Math.abs(currWorld.x - start.worldX);
        const h = Math.abs(currWorld.y - start.worldY);
        setMarqueeRect({ x, y, w, h });

        const enclosedIds = new Set<string>();
        raw.nodes.forEach(node => {
          const id = String(node.id);
          const pos = nodePositions[id] || { x: 0, y: 0 };
          const [nw, nh] = getNodeSize(node);
          if (pos.x < x + w && pos.x + nw > x && pos.y < y + h && pos.y + nh > y) enclosedIds.add(id);
        });
        onSelectMultipleNodes(enclosedIds);
      }
    };

    const handleMouseUp = () => {
      if (isPanning) {
        setIsPanning(false);
        if (!canvasClickTracker.current.moved) {
          onSelectNode(null);
          setSelectedGroupId(null);
          if (spotlightSet.size > 0) onClearSpotlight?.();
        }
      }
      if (isResizingNode) {
        setIsResizingNode(false);
        if (resizeNodeRef.current?.hasMoved && resizeNodeRef.current.lastSizes && onUpdateNodeSizes) {
          onUpdateNodeSizes(resizeNodeRef.current.lastSizes, true);
        }
        resizeNodeRef.current = null;
      }
      if (isDraggingGroup) {
        setIsDraggingGroup(false);
        if (dragGroupRef.current?.hasMoved && dragGroupRef.current.lastGroupPositions && onUpdateGroupTransforms) {
          onUpdateGroupTransforms(
            dragGroupRef.current.lastGroupPositions,
            dragGroupRef.current.lastNodePositions,
            true
          );
        }
        dragGroupRef.current = null;
      }
      if (isResizingGroup) {
        setIsResizingGroup(false);
        if (resizeGroupRef.current?.hasMoved && resizeGroupRef.current.lastGroupPositions && onUpdateGroupTransforms) {
          onUpdateGroupTransforms(resizeGroupRef.current.lastGroupPositions, undefined, true);
        }
        resizeGroupRef.current = null;
      }
      if (isDraggingNode) {
        setIsDraggingNode(false);
        if (dragStartRef.current?.hasMoved) {
          onUpdatePositions(dragStartRef.current.lastPositions || nodePositions, true);
        }
        dragStartRef.current = null;
      }
      if (isMarquee) {
        setIsMarquee(false);
        marqueeStartRef.current = null;
        setMarqueeRect(null);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [
    isPanning, isResizingNode, isDraggingGroup, isResizingGroup, isDraggingNode, isMarquee,
    viewport, nodePositions, selectedNodeIds, raw.nodes, screenToWorld,
    onUpdateViewport, onUpdatePositions, onUpdateNodeSizes, onUpdateGroupTransforms,
    onSelectMultipleNodes, getNodeSize, onSelectNode, onClearSpotlight, spotlightSet.size
  ]);

  return {
    containerDimensions,
    isPanning,
    marqueeRect,
    hoveredLinkId,
    setHoveredLinkId,
    wireTooltip,
    setWireTooltip,
    wireTooltipTimerRef,
    cancelWireTooltipClose,
    scheduleWireTooltipClose,
    clearWireProbe,
    selectedGroupId,
    setSelectedGroupId,
    editingGroupId,
    setEditingGroupId,
    editingGroupTitle,
    setEditingGroupTitle,
    panToNode,
    fitBoundsToView,
    handlePortClick,
    handleFitToView,
    zoomAroundCenter,
    handleCanvasMouseDown,
    handleNodeMouseDown,
    handleNodeResizeMouseDown,
    handleGroupHeaderMouseDown,
    handleGroupHeaderDoubleClick,
    handleGroupResizeMouseDown
  };
}
