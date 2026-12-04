/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  ComfyWorkflowRaw,
  ComfyNode,
  ComfyGroup
} from '../../types/workflow';
import { NodeView } from './NodeView';
import { AlignmentToolbar } from './AlignmentToolbar';
import { getSlotColor } from '../../utils/theme';
import {
  CanvasSettings,
  DEFAULT_CANVAS_SETTINGS,
  loadCanvasSettings,
  saveCanvasSettings
} from '../../types/canvasSettings';
import {
  buildConnectedPortsMap,
  getEffectiveNodeDimensions,
  getSlotCoordinates,
  createWirePath
} from '../../utils/graphGeometry';
import { CanvasSettingsPopover } from './CanvasSettingsPopover';
import { MediaViewerModal } from '../MediaViewer';
import { CanvasMinimap } from './CanvasMinimap';
import { CanvasNodeFinder } from './CanvasNodeFinder';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import {
  SlidersHorizontal,
  EyeOff,
  X,
  Download,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Crosshair,
  Search,
  Map as MapIcon,
  HelpCircle,
  Sparkles,
  ChevronRight,
  ArrowLeft,
  Package,
  Expand,
  ListOrdered
} from 'lucide-react';
import { AssetRecord, WorkflowAssetRecord } from '../../types/workflow';
import type { ActiveSubgraphContext } from '../../hooks/useWorkflowOrganizer';

interface GraphCanvasProps {
  raw: ComfyWorkflowRaw;
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  viewport: { x: number; y: number; zoom: number };
  onUpdatePositions: (positions: Record<string, { x: number; y: number }>, addToHistory?: boolean) => void;
  onUpdateViewport: (viewport: { x: number; y: number; zoom: number }) => void;
  selectedNodeId: string | null;
  selectedNodeIds: Set<string>;
  onSelectNode: (nodeId: string | null, isMulti?: boolean) => void;
  onSelectMultipleNodes: (nodeIds: Set<string>) => void;
  onOpenNodeDetail: (node: ComfyNode) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  fitTrigger?: number;
  assets?: AssetRecord[];
  workflowAssetLinks?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onBindNodeAsset?: (node: ComfyNode) => void;
  isSimulating?: boolean;
  activeSimNodeIds?: Set<string>;
  completedSimNodeIds?: Set<string>;
  activeSimLinkIds?: Set<number>;
  simNodeStatusMap?: Map<string, any>;
  simSamplerProgress?: number;
  simCurrentStageTitle?: string;
  simCurrentStageIndex?: number;
  simTotalStages?: number;
  simPlaybackState?: 'idle' | 'running' | 'paused' | 'completed';
  simSpeed?: number;
  simAutoPan?: boolean;
  autoPanTrigger?: number;
  onStartSimulation?: () => void;
  onSimPlay?: () => void;
  onSimPause?: () => void;
  onSimStepForward?: () => void;
  onSimStepBackward?: () => void;
  onSimChangeSpeed?: (speed: any) => void;
  onSimToggleAutoPan?: () => void;
  onSimClose?: () => void;
  focusNodesRequest?: {
    nodeIds: string[];
    seq: number;
    fitGroup?: boolean;
    spotlight?: boolean;
  } | null;
  spotlightNodeIds?: string[] | null;
  onClearSpotlight?: () => void;
  onOpenAgent?: () => void;
  // Subgraph interactions
  activeSubgraph?: ActiveSubgraphContext | null;
  nativeSubgraphIds?: Set<string>;
  onEnterSubgraph?: (subgraphId: string) => void;
  onExpandSubgraph?: (subgraphId: string) => void;
  onExitSubgraph?: () => void;
  onPackSelectedSubgraph?: () => void;
  viewMode?: 'canvas' | 'guided';
  onChangeViewMode?: (mode: 'canvas' | 'guided') => void;
  isGuidedMode?: boolean;
}

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  raw,
  nodePositions,
  groupPositions,
  organizedGroups,
  viewport,
  onUpdatePositions,
  onUpdateViewport,
  selectedNodeId,
  selectedNodeIds,
  onSelectNode,
  onSelectMultipleNodes,
  onOpenNodeDetail,
  undo,
  redo,
  fitTrigger,
  assets = [],
  workflowAssetLinks = [],
  onBindNodeAsset,
  isSimulating = false,
  activeSimNodeIds = new Set(),
  completedSimNodeIds = new Set(),
  activeSimLinkIds = new Set(),
  simNodeStatusMap,
  simSamplerProgress = 0,
  simCurrentStageTitle,
  simCurrentStageIndex = 0,
  simTotalStages = 1,
  simPlaybackState = 'idle',
  simSpeed = 1,
  simAutoPan = true,
  autoPanTrigger,
  onStartSimulation,
  onSimPlay,
  onSimPause,
  onSimStepForward,
  onSimStepBackward,
  onSimChangeSpeed,
  onSimToggleAutoPan,
  onSimClose,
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
  isGuidedMode = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Lightbox Media Preview State
  const [previewAsset, setPreviewAsset] = useState<AssetRecord | null>(null);

  // In-Canvas Fast Node Finder State (⌘F / Ctrl+F)
  const [isFinderOpen, setIsFinderOpen] = useState(false);
  const [finderHighlightNodeId, setFinderHighlightNodeId] = useState<string | null>(null);

  // Minimap Open State
  const [isMinimapOpen, setIsMinimapOpen] = useState(true);

  // Keyboard Shortcuts Modal State
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  // Interactive Wire Hover Probe State
  const [hoveredLinkId, setHoveredLinkId] = useState<number | null>(null);
  const [wireTooltip, setWireTooltip] = useState<{
    x: number;
    y: number;
    link: [number, number | string, number, number | string, number, string];
    originNode: ComfyNode;
    targetNode: ComfyNode;
    originSlotName: string;
    targetSlotName: string;
    type: string;
  } | null>(null);
  const wireTooltipTimerRef = useRef<number | null>(null);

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

  // Responsive Container Dimensions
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
  }, []);

  // Keyboard shortcut listener: ⌘F / Ctrl+F (Finder), ? (Shortcuts)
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
  }, []);

  // Dragging Canvas Pan
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; vpX: number; vpY: number }>({ x: 0, y: 0, vpX: 0, vpY: 0 });

  // Dragging Nodes
  const [isDraggingNode, setIsDraggingNode] = useState(false);
  const dragStartRef = useRef<{
    startX: number;
    startY: number;
    initialPositions: Record<string, { x: number; y: number }>;
    activeNodeId: string;
    hasMoved: boolean;
  } | null>(null);

  // Marquee Selection Box
  const [isMarquee, setIsMarquee] = useState(false);
  const marqueeStartRef = useRef<{ screenX: number; screenY: number; worldX: number; worldY: number } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Map nodes by id for quick lookup
  const nodeMap = useMemo(() => {
    const map = new Map<string, ComfyNode>();
    raw.nodes.forEach(n => map.set(String(n.id), n));
    return map;
  }, [raw.nodes]);

  // Lookup map of connected slot indices per node from raw.links
  const connectedPortsMap = useMemo(() => buildConnectedPortsMap(raw), [raw]);

  // Agent Guided Walkthrough / Audit Subgraph Spotlight Set
  const spotlightSet = useMemo(
    () => new Set((spotlightNodeIds || []).map(String)),
    [spotlightNodeIds]
  );

  // Canvas Display Preferences (Settings Popover)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [canvasSettings, setCanvasSettings] = useState<CanvasSettings>(loadCanvasSettings);

  // Bottom quick toolbar hover-to-expand state
  const [isBottomToolbarHovered, setIsBottomToolbarHovered] = useState(false);
  const bottomToolbarCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (bottomToolbarCloseTimerRef.current !== null) {
        window.clearTimeout(bottomToolbarCloseTimerRef.current);
      }
    };
  }, []);

  const handleBottomToolbarEnter = () => {
    if (bottomToolbarCloseTimerRef.current !== null) {
      window.clearTimeout(bottomToolbarCloseTimerRef.current);
      bottomToolbarCloseTimerRef.current = null;
    }
    setIsBottomToolbarHovered(true);
  };

  const handleBottomToolbarLeave = () => {
    if (bottomToolbarCloseTimerRef.current !== null) {
      window.clearTimeout(bottomToolbarCloseTimerRef.current);
    }
    bottomToolbarCloseTimerRef.current = window.setTimeout(() => {
      setIsBottomToolbarHovered(false);
      bottomToolbarCloseTimerRef.current = null;
    }, 180);
  };

  const isBottomToolbarExpanded =
    isBottomToolbarHovered || isSettingsOpen || isFinderOpen || isShortcutsOpen;

  const handleUpdateSettings = (updated: Partial<CanvasSettings>) => {
    if (updated.showSimulationEntry === false && isSimulating) {
      onSimClose?.();
    }
    setCanvasSettings(prev => {
      const next = { ...prev, ...updated };
      saveCanvasSettings(next);
      return next;
    });
  };

  const handleResetSettings = () => {
    if (isSimulating && !DEFAULT_CANVAS_SETTINGS.showSimulationEntry) {
      onSimClose?.();
    }
    setCanvasSettings(DEFAULT_CANVAS_SETTINGS);
    saveCanvasSettings(DEFAULT_CANVAS_SETTINGS);
  };

  const getNodeSize = useCallback(
    (node: ComfyNode) =>
      getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
        connectedPorts: connectedPortsMap.get(String(node.id))
      }),
    [canvasSettings.hideUnconnectedPorts, connectedPortsMap]
  );

  // Compute Upstream & Downstream sets for path highlighting
  const { upstreamNodeIds, downstreamNodeIds, activeLinkIds, relevantNodeIds } = useMemo(() => {
    const upNodes = new Set<string>();
    const downNodes = new Set<string>();
    const activeLinks = new Set<number>();
    const relevantNodes = new Set<string>();

    if (!selectedNodeId) {
      return {
        upstreamNodeIds: upNodes,
        downstreamNodeIds: downNodes,
        activeLinkIds: activeLinks,
        relevantNodeIds: relevantNodes
      };
    }

    relevantNodes.add(selectedNodeId);

    // Direct & indirect upstream: find links where target is selectedNodeId or an upstream node
    const traverseUp = (currId: string) => {
      raw.links.forEach(([lId, originId, , targetId]) => {
        if (String(targetId) === currId) {
          activeLinks.add(lId);
          const oId = String(originId);
          if (!upNodes.has(oId)) {
            upNodes.add(oId);
            relevantNodes.add(oId);
            traverseUp(oId);
          }
        }
      });
    };

    // Direct & indirect downstream: find links where origin is selectedNodeId or a downstream node
    const traverseDown = (currId: string) => {
      raw.links.forEach(([lId, originId, , targetId]) => {
        if (String(originId) === currId) {
          activeLinks.add(lId);
          const tId = String(targetId);
          if (!downNodes.has(tId)) {
            downNodes.add(tId);
            relevantNodes.add(tId);
            traverseDown(tId);
          }
        }
      });
    };

    traverseUp(selectedNodeId);
    traverseDown(selectedNodeId);

    return {
      upstreamNodeIds: upNodes,
      downstreamNodeIds: downNodes,
      activeLinkIds: activeLinks,
      relevantNodeIds: relevantNodes
    };
  }, [selectedNodeId, raw.links]);

  const hoveredLink = useMemo(() => {
    if (!hoveredLinkId) return null;
    return raw.links.find(l => l[0] === hoveredLinkId) || null;
  }, [hoveredLinkId, raw.links]);

  // Anti-occlusion Layer Sorting (keep order stable across hover so SVG <g> never remounts/drops mouseleave)
  const sortedLinks = useMemo(() => {
    if (canvasSettings.hideAllEdges) return [];
    return [...raw.links].sort((a, b) => {
      const aActive = isSimulating ? (activeSimLinkIds?.has(a[0]) || false) : activeLinkIds.has(a[0]);
      const bActive = isSimulating ? (activeSimLinkIds?.has(b[0]) || false) : activeLinkIds.has(b[0]);
      if (aActive && !bActive) return 1;
      if (!aActive && bActive) return -1;

      return 0;
    });
  }, [raw.links, isSimulating, activeSimLinkIds, activeLinkIds, canvasSettings.hideAllEdges]);

  // Auto-pan viewport to center the currently executing simulation nodes
  useEffect(() => {
    if (!autoPanTrigger || !containerRef.current || !activeSimNodeIds || activeSimNodeIds.size === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    const activeNodesList = Array.from(activeSimNodeIds)
      .map(id => ({
        id,
        pos: nodePositions[id] || { x: 0, y: 0 },
        node: nodeMap.get(id)
      }))
      .filter(item => Boolean(item.node));

    if (activeNodesList.length === 0) return;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    activeNodesList.forEach(({ pos, node }) => {
      const [w, h] = getNodeSize(node!);
      minX = Math.min(minX, pos.x);
      maxX = Math.max(maxX, pos.x + w);
      minY = Math.min(minY, pos.y);
      maxY = Math.max(maxY, pos.y + h);
    });

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    const targetX = rect.width / 2 - centerX * viewport.zoom;
    const targetY = rect.height / 2 - centerY * viewport.zoom;

    onUpdateViewport({
      x: Math.round(targetX),
      y: Math.round(targetY),
      zoom: viewport.zoom
    });
  }, [autoPanTrigger]);

  // Screen to World coords
  const screenToWorld = useCallback(
    (screenX: number, screenY: number) => {
      if (!containerRef.current) return { x: 0, y: 0 };
      const rect = containerRef.current.getBoundingClientRect();
      const x = (screenX - rect.left - viewport.x) / viewport.zoom;
      const y = (screenY - rect.top - viewport.y) / viewport.zoom;
      return { x, y };
    },
    [viewport]
  );

  // Smoothly center the canvas on a specific node (compute targetZoom BEFORE screen offset!)
  const panToNode = useCallback(
    (nodeId: string) => {
      const node = nodeMap.get(nodeId);
      if (!node || !containerRef.current) return;
      const pos = nodePositions[nodeId] || { x: 0, y: 0 };
      const [w, h] = getNodeSize(node);
      const rect = containerRef.current.getBoundingClientRect();
      const centerX = pos.x + w / 2;
      const centerY = pos.y + h / 2;
      const targetZoom = Math.max(viewport.zoom, 0.65);
      const targetX = rect.width / 2 - centerX * targetZoom;
      const targetY = rect.height / 2 - centerY * targetZoom;
      onUpdateViewport({
        x: Math.round(targetX),
        y: Math.round(targetY),
        zoom: targetZoom
      });
    },
    [nodeMap, nodePositions, viewport.zoom, onUpdateViewport, getNodeSize]
  );

  // Frame multiple nodes' bounding box smoothly inside the viewport
  const fitNodesToView = useCallback(
    (nodeIds: string[]) => {
      if (!containerRef.current || nodeIds.length === 0) return;
      const rect = containerRef.current.getBoundingClientRect();
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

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
      const padX = 220;
      const padY = 180;
      const spanW = Math.max(260, maxX - minX + padX);
      const spanH = Math.max(180, maxY - minY + padY);
      const zoom = Math.min(Math.max(Math.min(rect.width / spanW, rect.height / spanH), 0.35), 1.05);
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      onUpdateViewport({
        x: Math.round(rect.width / 2 - centerX * zoom),
        y: Math.round(rect.height / 2 - centerY * zoom),
        zoom
      });
    },
    [nodeMap, nodePositions, getNodeSize, onUpdateViewport]
  );

  // Smoothly frame a group's bounding box inside the canvas viewport
  const fitBoundsToView = useCallback(
    (gx: number, gy: number, gw: number, gh: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const padX = 140;
      const padY = 120;
      const spanW = Math.max(280, gw + padX);
      const spanH = Math.max(200, gh + padY);
      const zoom = Math.min(Math.max(Math.min(rect.width / spanW, rect.height / spanH), 0.42), 1.1);
      const centerX = gx + gw / 2;
      const centerY = gy + gh / 2;
      onUpdateViewport({
        x: Math.round(rect.width / 2 - centerX * zoom),
        y: Math.round(rect.height / 2 - centerY * zoom),
        zoom
      });
    },
    [onUpdateViewport]
  );

  // External node focus request (e.g. from Agent Guided Tour, Control Surface, or Audit)
  useEffect(() => {
    if (!focusNodesRequest || focusNodesRequest.nodeIds.length === 0) return;
    const targetIds = focusNodesRequest.nodeIds.filter(id => nodeMap.has(id));
    if (targetIds.length === 0) return;

    if (targetIds.length === 1) {
      onSelectNode(targetIds[0]);
      panToNode(targetIds[0]);
    } else {
      onSelectMultipleNodes(new Set(targetIds));
      if (focusNodesRequest.fitGroup !== false) {
        fitNodesToView(targetIds);
      } else {
        panToNode(targetIds[0]);
      }
    }
    setFinderHighlightNodeId(targetIds[0]);
  }, [focusNodesRequest]);

  // Jump and trace upstream/downstream connection when a port is clicked
  const handlePortClick = useCallback(
    (nodeId: string, slotIndex: number, isInput: boolean) => {
      if (isInput) {
        const matched = raw.links.find(l => String(l[3]) === nodeId && l[4] === slotIndex);
        if (matched) {
          const originId = String(matched[1]);
          onSelectNode(originId);
          panToNode(originId);
        }
      } else {
        const matched = raw.links.find(l => String(l[1]) === nodeId && l[2] === slotIndex);
        if (matched) {
          const targetId = String(matched[3]);
          onSelectNode(targetId);
          panToNode(targetId);
        }
      }
    },
    [raw.links, onSelectNode, panToNode]
  );

  // Fit to Viewport
  const handleFitToView = useCallback(() => {
    if (!containerRef.current || raw.nodes.length === 0) return;
    const rect = containerRef.current.getBoundingClientRect();

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    raw.nodes.forEach(node => {
      const id = String(node.id);
      const pos = nodePositions[id] || { x: 0, y: 0 };
      const [w, h] = getNodeSize(node);
      minX = Math.min(minX, pos.x);
      minY = Math.min(minY, pos.y);
      maxX = Math.max(maxX, pos.x + w);
      maxY = Math.max(maxY, pos.y + h);
    });

    const activeGroups = organizedGroups ?? raw.groups ?? [];
    activeGroups.forEach((grp, idx) => {
      const gId = String(grp.id || `group_${idx}`);
      const bounds = groupPositions[gId] || grp.bounding;
      if (bounds) {
        const [gx, gy, gw, gh] = bounds;
        minX = Math.min(minX, gx);
        minY = Math.min(minY, gy);
        maxX = Math.max(maxX, gx + gw);
        maxY = Math.max(maxY, gy + gh);
      }
    });

    if (minX === Infinity) return;

    // Generous balanced margins (160px horizontal, 140px vertical)
    const graphWidth = maxX - minX + 160;
    const graphHeight = maxY - minY + 140;

    const zoomX = rect.width / graphWidth;
    const zoomY = rect.height / graphHeight;
    const zoom = Math.min(Math.max(Math.min(zoomX, zoomY), 0.25), 1.25);

    const x = (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom;
    const y = (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom;

    onUpdateViewport({ x, y, zoom });
  }, [raw.nodes, raw.groups, organizedGroups, nodePositions, groupPositions, onUpdateViewport, getNodeSize]);

  useEffect(() => {
    if (fitTrigger && fitTrigger > 0) {
      handleFitToView();
    }
  }, [fitTrigger, handleFitToView]);

  // Keep latest viewport ref for non-passive native wheel listener
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const zoomAroundPoint = useCallback(
    (anchorX: number, anchorY: number, nextZoomRaw: number) => {
      const vp = viewportRef.current;
      const newZoom = Math.min(Math.max(nextZoomRaw, 0.15), 3.0);
      if (newZoom === vp.zoom) return;
      const ratio = newZoom / vp.zoom;
      const newX = anchorX - (anchorX - vp.x) * ratio;
      const newY = anchorY - (anchorY - vp.y) * ratio;
      onUpdateViewport({ x: newX, y: newY, zoom: newZoom });
    },
    [onUpdateViewport]
  );

  const zoomAroundCenter = useCallback(
    (factor: number) => {
      const cx = containerDimensions.width / 2;
      const cy = containerDimensions.height / 2;
      zoomAroundPoint(cx, cy, viewportRef.current.zoom * factor);
    },
    [containerDimensions.width, containerDimensions.height, zoomAroundPoint]
  );

  // Non-passive native Wheel Zoom anchored at cursor (eliminates passive listener warnings & smooths trackpads)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleNativeWheel = (e: WheelEvent) => {
      // Allow nested scrollable overlays (like finder dropdown or settings) to scroll normally
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-canvas-overlay="true"]')) return;

      e.preventDefault();
      clearWireProbe();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // Smooth exponential zoom clamped per tick so both trackpad pinch and mouse wheel feel natural
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
      const sensitivity = e.ctrlKey ? 0.008 : 0.0022;
      const zoomFactor = Math.exp(-clampedDelta * sensitivity);

      zoomAroundPoint(mouseX, mouseY, viewportRef.current.zoom * zoomFactor);
    };

    el.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleNativeWheel);
  }, [zoomAroundPoint, clearWireProbe]);

  // Keyboard navigation (properly isolated from open modals and synced with simulation state)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in input, textarea, or select
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      // If any blocking modal/finder is open, do not trigger underlying canvas shortcuts
      if (previewAsset || isShortcutsOpen || isFinderOpen) {
        return;
      }

      // Escape closes settings popover first, otherwise clears spotlight & deselects nodes
      if (e.key === 'Escape') {
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        if (wireTooltip) {
          cancelWireTooltipClose();
          setWireTooltip(null);
          setHoveredLinkId(null);
        }
        if (spotlightSet.size > 0) {
          onClearSpotlight?.();
        }
        onSelectNode(null);
        return;
      }

      // Undo / Redo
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

      // Fit to View ('F')
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        handleFitToView();
        return;
      }

      // Arrow keys nudge selected nodes (disabled during simulation to avoid conflict with stage stepping)
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && selectedNodeIds.size > 0 && !isSimulating) {
        e.preventDefault();
        const delta = e.shiftKey ? 50 : 10;
        let dx = 0;
        let dy = 0;
        if (e.key === 'ArrowLeft') dx = -delta;
        if (e.key === 'ArrowRight') dx = delta;
        if (e.key === 'ArrowUp') dy = -delta;
        if (e.key === 'ArrowDown') dy = delta;

        const newPositions = { ...nodePositions };
        selectedNodeIds.forEach(id => {
          if (newPositions[id]) {
            newPositions[id] = {
              x: newPositions[id].x + dx,
              y: newPositions[id].y + dy
            };
          }
        });
        onUpdatePositions(newPositions, true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedNodeIds,
    nodePositions,
    onUpdatePositions,
    undo,
    redo,
    onSelectNode,
    handleFitToView,
    isSimulating,
    previewAsset,
    isShortcutsOpen,
    isFinderOpen,
    isSettingsOpen,
    wireTooltip,
    cancelWireTooltipClose
  ]);

  // Track click vs drag on canvas
  const canvasClickTracker = useRef<{ x: number; y: number; moved: boolean }>({ x: 0, y: 0, moved: false });

  // Start Canvas Pan or Marquee
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    clearWireProbe();

    // If Shift + Left Click -> Marquee selection
    if (e.button === 0 && e.shiftKey) {
      onSelectNode(null);
      setIsMarquee(true);
      const world = screenToWorld(e.clientX, e.clientY);
      marqueeStartRef.current = {
        screenX: e.clientX,
        screenY: e.clientY,
        worldX: world.x,
        worldY: world.y
      };
      setMarqueeRect({ x: world.x, y: world.y, w: 0, h: 0 });
      return;
    }

    // Left click or Middle click or Alt+Drag on canvas background -> Pan (抓手平移画布)
    if (e.button === 0 || e.button === 1 || e.altKey) {
      setIsPanning(true);
      canvasClickTracker.current = {
        x: e.clientX,
        y: e.clientY,
        moved: false
      };
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        vpX: viewport.x,
        vpY: viewport.y
      };
      return;
    }
  };

  // Node Mouse Down for dragging
  const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
    clearWireProbe();
    if (e.button !== 0) return; // Only left click drags node
    e.stopPropagation();

    let targetIds = selectedNodeIds;
    if (!selectedNodeIds.has(nodeId)) {
      if (e.shiftKey) {
        targetIds = new Set(selectedNodeIds);
        targetIds.add(nodeId);
      } else {
        targetIds = new Set([nodeId]);
      }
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

  // Window Mouse Move & Mouse Up
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isPanning) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        if (Math.hypot(dx, dy) > 4) {
          canvasClickTracker.current.moved = true;
        }
        onUpdateViewport({
          ...viewport,
          x: panStartRef.current.vpX + dx,
          y: panStartRef.current.vpY + dy
        });
        return;
      }

      if (isDraggingNode && dragStartRef.current) {
        const rawDx = e.clientX - dragStartRef.current.startX;
        const rawDy = e.clientY - dragStartRef.current.startY;
        if (!dragStartRef.current.hasMoved && Math.hypot(rawDx, rawDy) < 3) {
          return;
        }
        dragStartRef.current.hasMoved = true;

        const dx = rawDx / viewport.zoom;
        const dy = rawDy / viewport.zoom;

        const newPos = { ...nodePositions };
        selectedNodeIds.forEach(id => {
          const init = dragStartRef.current!.initialPositions[id];
          if (init) {
            newPos[id] = {
              x: Math.round(init.x + dx),
              y: Math.round(init.y + dy)
            };
          }
        });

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

        // Check node intersections
        const enclosedIds = new Set<string>();
        raw.nodes.forEach(node => {
          const id = String(node.id);
          const pos = nodePositions[id] || { x: 0, y: 0 };
          const [nw, nh] = getNodeSize(node);

          // Overlap check
          const overlaps =
            pos.x < x + w &&
            pos.x + nw > x &&
            pos.y < y + h &&
            pos.y + nh > y;

          if (overlaps) {
            enclosedIds.add(id);
          }
        });

        onSelectMultipleNodes(enclosedIds);
      }
    };

    const handleMouseUp = () => {
      if (isPanning) {
        setIsPanning(false);
        if (!canvasClickTracker.current.moved) {
          onSelectNode(null);
          if (spotlightSet.size > 0) {
            onClearSpotlight?.();
          }
        }
      }
      if (isDraggingNode) {
        setIsDraggingNode(false);
        // Only push history & switch to custom layout if the node was actually dragged
        if (dragStartRef.current?.hasMoved) {
          onUpdatePositions(nodePositions, true);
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
    isPanning,
    isDraggingNode,
    isMarquee,
    viewport,
    nodePositions,
    selectedNodeIds,
    raw.nodes,
    screenToWorld,
    onUpdateViewport,
    onUpdatePositions,
    onSelectMultipleNodes,
    getNodeSize
  ]);

  // Multi-node Alignment Actions
  const handleAlign = (type: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY') => {
    if (selectedNodeIds.size < 2) return;
    const newPos = { ...nodePositions };
    const nodes = Array.from(selectedNodeIds).map(id => ({
      id,
      node: nodeMap.get(id)!,
      pos: nodePositions[id] || { x: 0, y: 0 }
    }));

    if (type === 'left') {
      const minX = Math.min(...nodes.map(n => n.pos.x));
      nodes.forEach(n => (newPos[n.id] = { ...newPos[n.id], x: minX }));
    } else if (type === 'right') {
      const maxRight = Math.max(...nodes.map(n => n.pos.x + getNodeSize(n.node)[0]));
      nodes.forEach(n => {
        const [w] = getNodeSize(n.node);
        newPos[n.id] = { ...newPos[n.id], x: maxRight - w };
      });
    } else if (type === 'top') {
      const minY = Math.min(...nodes.map(n => n.pos.y));
      nodes.forEach(n => (newPos[n.id] = { ...newPos[n.id], y: minY }));
    } else if (type === 'bottom') {
      const maxBottom = Math.max(...nodes.map(n => n.pos.y + getNodeSize(n.node)[1]));
      nodes.forEach(n => {
        const [, h] = getNodeSize(n.node);
        newPos[n.id] = { ...newPos[n.id], y: maxBottom - h };
      });
    } else if (type === 'centerX') {
      const avgCenter =
        nodes.reduce((acc, n) => acc + (n.pos.x + getNodeSize(n.node)[0] / 2), 0) / nodes.length;
      nodes.forEach(n => {
        const [w] = getNodeSize(n.node);
        newPos[n.id] = { ...newPos[n.id], x: Math.round(avgCenter - w / 2) };
      });
    } else if (type === 'centerY') {
      const avgCenter =
        nodes.reduce((acc, n) => acc + (n.pos.y + getNodeSize(n.node)[1] / 2), 0) / nodes.length;
      nodes.forEach(n => {
        const [, h] = getNodeSize(n.node);
        newPos[n.id] = { ...newPos[n.id], y: Math.round(avgCenter - h / 2) };
      });
    }

    onUpdatePositions(newPos, true);
  };

  // Multi-node Equidistant Distribution
  const handleDistribute = (axis: 'horizontal' | 'vertical') => {
    if (selectedNodeIds.size < 3) return;
    const newPos = { ...nodePositions };
    const nodes = Array.from(selectedNodeIds).map(id => ({
      id,
      node: nodeMap.get(id)!,
      pos: nodePositions[id] || { x: 0, y: 0 }
    }));

    if (axis === 'horizontal') {
      nodes.sort((a, b) => a.pos.x - b.pos.x);
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const totalSpan = last.pos.x - first.pos.x;
      const step = totalSpan / (nodes.length - 1);

      nodes.forEach((n, idx) => {
        newPos[n.id] = { ...newPos[n.id], x: Math.round(first.pos.x + step * idx) };
      });
    } else {
      nodes.sort((a, b) => a.pos.y - b.pos.y);
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const totalSpan = last.pos.y - first.pos.y;
      const step = totalSpan / (nodes.length - 1);

      nodes.forEach((n, idx) => {
        newPos[n.id] = { ...newPos[n.id], y: Math.round(first.pos.y + step * idx) };
      });
    }

    onUpdatePositions(newPos, true);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-[var(--canvas-bg)] overflow-hidden select-none ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      onMouseDown={handleCanvasMouseDown}
      onMouseLeave={clearWireProbe}
      onMouseMove={e => {
        if ((hoveredLinkId !== null || wireTooltip !== null) && wireTooltipTimerRef.current === null) {
          const targetEl = e.target as Element | null;
          if (!targetEl?.closest('[data-wire-hit], [data-wire-tooltip]')) {
            scheduleWireTooltipClose();
          }
        }
      }}
    >
      {/* Background Dots Grid (adaptive stride when zoomed out to prevent moiré noise) */}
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
              opacity: viewport.zoom < 0.22 ? 0.65 : 1
            }}
          />
        );
      })()}

      {/* Alignment Toolbar (Canvas edit mode only) */}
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
          onPackSubgraph={!activeSubgraph ? onPackSelectedSubgraph : undefined}
        />
      )}

      {/* Top-Left Canvas View Mode Switcher (Free Canvas vs Guided Step Reader) */}
      {onChangeViewMode && (
        <div
          data-canvas-overlay="true"
          role="tablist"
          aria-label="画布阅读模式切换"
          className="absolute top-3 left-4 z-30 flex items-center p-0.5 rounded-lg bg-surface-popover/95 backdrop-blur-md border border-border-strong shadow-popover select-none"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'canvas'}
            onClick={() => onChangeViewMode('canvas')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'canvas'
                ? 'bg-surface-card text-text-strong shadow-card'
                : 'text-text-muted hover:text-text-strong'
            }`}
            title="完整节点画布与自由排版模式"
          >
            <MapIcon className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span>画布模式</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'guided'}
            disabled={raw.nodes.length === 0 && viewMode !== 'guided'}
            onClick={() => (raw.nodes.length > 0 || viewMode === 'guided') && onChangeViewMode('guided')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              raw.nodes.length === 0 && viewMode !== 'guided'
                ? 'text-text-subtle opacity-45 cursor-not-allowed'
                : viewMode === 'guided'
                ? 'bg-primary-soft text-primary-text border border-primary-border'
                : 'text-text-muted hover:text-text-strong cursor-pointer'
            }`}
            title={
              raw.nodes.length === 0
                ? '空白工作流暂无节点可导览'
                : '切换至分步导览模式（顶部全局步骤条 + 自动聚焦当前阶段）'
            }
          >
            <ListOrdered className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span>分步导览</span>
          </button>
        </div>
      )}

      {/* Subgraph Drill-Down Breadcrumb Navigation HUD */}
      {activeSubgraph && (
        <div
          data-canvas-overlay="true"
          className={`absolute ${onChangeViewMode ? 'top-14' : 'top-3'} left-4 z-30 flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-surface-popover border border-primary-border shadow-popover text-xs select-none`}
        >
          <button
            type="button"
            onClick={() => onExitSubgraph?.()}
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base text-text-strong font-medium cursor-pointer transition-colors"
            title="返回主工作流画布"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回主画布</span>
          </button>

          <div className="flex items-center gap-1.5 text-text-muted min-w-0">
            <Package className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span className="truncate max-w-[240px] font-semibold text-text-strong" title={activeSubgraph.title}>
              {activeSubgraph.title}
            </span>
            <span className="text-[10px] font-mono tabular-nums text-text-subtle shrink-0">
              ({activeSubgraph.nodeCount} 节点)
            </span>
          </div>

          {!activeSubgraph.isNative && onExpandSubgraph && (
            <button
              type="button"
              onClick={() => onExpandSubgraph(activeSubgraph.id)}
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-primary-soft hover:bg-primary-hover/15 border border-primary-border text-primary-text text-[11px] font-medium cursor-pointer transition-colors"
              title="将此子图展开还原到主画布并退出子图视图"
            >
              <Expand className="w-3 h-3" />
              <span>展开回主画布</span>
            </button>
          )}
        </div>
      )}

      {/* Agent Spotlight Active HUD Bar (hidden during Guided Mode which renders GuidedStepBar) */}
      {!isGuidedMode && spotlightSet.size > 0 && (
        <div
          data-canvas-overlay="true"
          className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-3 py-1.5 rounded-md bg-surface-popover border border-primary-border shadow-popover text-xs select-none"
        >
          <span className="text-text-strong font-medium">
            画布聚光聚焦中 · <span className="font-mono tabular-nums text-primary-text">{spotlightSet.size}</span> 个阶段节点
          </span>
          <button
            type="button"
            onClick={() => onClearSpotlight?.()}
            className="px-2 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base text-[11px] text-text-muted hover:text-text-strong cursor-pointer transition-colors"
          >
            退出聚焦 (Esc)
          </button>
        </div>
      )}

      {/* Transform Container (avoid will-change-transform so Chromium re-rasterizes vector text & borders crisply at any zoom) */}
      <div
        className="absolute origin-top-left"
        style={{
          transform: `translate(${Math.round(viewport.x)}px, ${Math.round(viewport.y)}px) scale(${viewport.zoom})`
        }}
      >
        {/* SVG Layer: Groups and Connection Links */}
        <svg
          className="absolute overflow-visible pointer-events-none"
          style={{ width: 1, height: 1 }}
        >
          {/* Subtle Wire Emphasis Filter */}
          <defs>
            <filter id="fl-wire-bloom" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Groups (Clean architectural Figma-style section frames) */}
          {(organizedGroups ?? raw.groups ?? []).map((grp, idx) => {
            const gId = String(grp.id || `group_${idx}`);
            const bounds = groupPositions[gId] || grp.bounding || [0, 0, 400, 300];
            const [gx, gy, gw, gh] = bounds;
            const color = grp.color || 'var(--color-text-muted)';
            const isSemanticZoomActive = viewport.zoom < 0.58;

            return (
              <g key={gId}>
                <rect
                  x={gx}
                  y={gy}
                  width={gw}
                  height={gh}
                  rx={14}
                  fill={color}
                  fillOpacity={0.035}
                  stroke={color}
                  strokeWidth={isSemanticZoomActive ? Math.min(3.5, 1.25 / Math.max(0.28, viewport.zoom)) : 1.25}
                  strokeOpacity={isSemanticZoomActive ? 0.42 : 0.32}
                />
                {!isSemanticZoomActive && (
                  <text
                    x={gx + 16}
                    y={gy + 24}
                    fill={color}
                    fillOpacity={0.92}
                    fontSize={grp.font_size || 13}
                    fontWeight="600"
                    className="select-none tracking-wide"
                  >
                    {grp.title}
                  </text>
                )}
              </g>
            );
          })}

          {/* Links / Wires (Hidden entirely if hideAllEdges is active) */}
          {!canvasSettings.hideAllEdges &&
            sortedLinks.map(link => {
              const [lId, originId, originSlot, targetId, targetSlot, type] = link;
              const originNode = nodeMap.get(String(originId));
              const targetNode = nodeMap.get(String(targetId));

              if (!originNode || !targetNode) return null;

              const isLinkActive = isSimulating ? (activeSimLinkIds?.has(lId) || false) : activeLinkIds.has(lId);
              const isHovered = hoveredLinkId === lId;

              // If in focus mode and focusOnlyActiveEdges is true: only show links on active branch unless hovered
              if (
                selectedNodeId &&
                canvasSettings.focusMode &&
                canvasSettings.focusOnlyActiveEdges &&
                !isLinkActive &&
                !isHovered
              ) {
                return null;
              }

              const originPos = nodePositions[String(originId)] || { x: 0, y: 0 };
              const targetPos = nodePositions[String(targetId)] || { x: 0, y: 0 };

              // Calculate pixel-perfect port anchors matching NodeView DOM
              const src = getSlotCoordinates(originNode, originSlot, false, originPos, {
                hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
                connectedPorts: connectedPortsMap.get(String(originId))
              });
              const tgt = getSlotCoordinates(targetNode, targetSlot, true, targetPos, {
                hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
                connectedPorts: connectedPortsMap.get(String(targetId))
              });

              const pathD = createWirePath(
                src.x,
                src.y,
                tgt.x,
                tgt.y,
                canvasSettings.wireStyle
              );

              const slotColor = getSlotColor(type);

              // Determine whether this wire streams flow animation
              const isStreamAnimated =
                isHovered ||
                canvasSettings.flowAnimation === 'always' ||
                (canvasSettings.flowAnimation === 'active_only' && isLinkActive) ||
                (isSimulating && isLinkActive);

              const speedClass =
                isHovered
                  ? 'animate-wire-stream-fast'
                  : canvasSettings.flowSpeed === 'fast'
                  ? 'animate-wire-stream-fast'
                  : canvasSettings.flowSpeed === 'slow'
                  ? 'animate-wire-stream-slow'
                  : 'animate-wire-stream-normal';

              const touchesSpotlight =
                spotlightSet.size > 0 &&
                (spotlightSet.has(String(originId)) || spotlightSet.has(String(targetId)));
              const insideSpotlight =
                spotlightSet.size > 0 &&
                spotlightSet.has(String(originId)) &&
                spotlightSet.has(String(targetId));

              const isDimmedLink =
                !isHovered &&
                (spotlightSet.size > 0
                  ? !touchesSpotlight
                  : (selectedNodeId &&
                      canvasSettings.focusMode &&
                      !canvasSettings.focusOnlyActiveEdges &&
                      !isLinkActive) ||
                    (isSimulating && !isLinkActive));

              const linkOpacity =
                isDimmedLink
                  ? 0.12
                  : spotlightSet.size > 0 && !insideSpotlight
                    ? 0.55
                    : 1;

              return (
                <g key={lId} opacity={linkOpacity}>
                  {/* Layer 0: Canvas-matched cable backing - separates crossing cables without harsh outlines */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="var(--canvas-bg)"
                    strokeWidth={isHovered ? 6.5 : isLinkActive ? 5 : 3.2}
                    strokeOpacity={isHovered || isLinkActive ? 0.88 : 0.55}
                    strokeLinecap="round"
                  />

                  {/* Layer 1: Subtle Underlay when link is active, traced, or hovered */}
                  {(isLinkActive || isHovered) && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={isHovered ? 'var(--color-primary-text)' : slotColor}
                      strokeWidth={isHovered ? 8.5 : 6.5}
                      strokeOpacity={isHovered ? 0.42 : 0.28}
                      strokeLinecap="round"
                      filter="url(#fl-wire-bloom)"
                    />
                  )}

                  {/* Layer 2: Main Solid Data Cable (calm when idle, vivid when traced or hovered) */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isHovered ? 'var(--color-primary-text)' : slotColor}
                    strokeWidth={isHovered ? 3 : isLinkActive ? 2.4 : 1.55}
                    strokeOpacity={isHovered ? 1 : isLinkActive ? 0.96 : 0.52}
                    strokeLinecap="round"
                  />

                  {/* Layer 3: Data Stream Flow */}
                  {isStreamAnimated && !isDimmedLink && (
                    <>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isHovered || isLinkActive ? 'var(--color-primary-text)' : slotColor}
                        strokeWidth={isHovered ? 3 : isLinkActive ? 2.5 : 2}
                        strokeDasharray={isHovered ? '48 202' : isLinkActive ? '40 220' : '32 228'}
                        strokeLinecap="round"
                        className={speedClass}
                        strokeOpacity={isHovered ? 0.95 : isLinkActive ? 0.9 : 0.75}
                      />

                      <path
                        d={pathD}
                        fill="none"
                        stroke="var(--color-text-strong)"
                        strokeWidth={isHovered ? 2.4 : isLinkActive ? 2 : 1.4}
                        strokeDasharray="10 250"
                        strokeLinecap="round"
                        className={speedClass}
                        strokeOpacity={0.9}
                      />
                    </>
                  )}

                  {/* Layer 4: Cable Terminal Plugs / Dots on Source & Target Ports */}
                  <circle
                    cx={src.x}
                    cy={src.y}
                    r={isHovered ? 4.5 : isLinkActive ? 3.5 : 2.5}
                    fill={isHovered ? 'var(--color-primary-text)' : slotColor}
                    stroke="var(--canvas-bg)"
                    strokeWidth={1.5}
                  />
                  <circle
                    cx={tgt.x}
                    cy={tgt.y}
                    r={isHovered ? 4.5 : isLinkActive ? 3.5 : 2.5}
                    fill={isHovered ? 'var(--color-primary-text)' : slotColor}
                    stroke="var(--canvas-bg)"
                    strokeWidth={1.5}
                  />

                  {/* Layer 5: Broad Invisible Hit-Test Stroke for Wire Hover & Path Inspection */}
                  <path
                    data-wire-hit={lId}
                    d={pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={18}
                    style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                    onMouseEnter={e => {
                      cancelWireTooltipClose();
                      setHoveredLinkId(lId);
                      const rect = containerRef.current?.getBoundingClientRect();
                      if (rect) {
                        const originSlotName = originNode?.outputs?.[originSlot]?.name || `slot_${originSlot}`;
                        const targetSlotName = targetNode?.inputs?.[targetSlot]?.name || `slot_${targetSlot}`;
                        setWireTooltip({
                          x: e.clientX - rect.left,
                          y: e.clientY - rect.top,
                          link,
                          originNode,
                          targetNode,
                          originSlotName,
                          targetSlotName,
                          type: String(type)
                        });
                      }
                    }}
                    onMouseMove={e => {
                      const rect = containerRef.current?.getBoundingClientRect();
                      if (rect) {
                        setWireTooltip(prev =>
                          prev ? { ...prev, x: e.clientX - rect.left, y: e.clientY - rect.top } : null
                        );
                      }
                    }}
                    onMouseLeave={() => {
                      scheduleWireTooltipClose(lId);
                    }}
                    onClick={e => {
                      e.stopPropagation();
                      clearWireProbe();
                      const oIdStr = String(originId);
                      onSelectNode(oIdStr);
                      panToNode(oIdStr);
                    }}
                  />
                </g>
              );
            })}

          {/* Non-interactive Top-Layer Highlight Copy for Currently Hovered Wire */}
          {!canvasSettings.hideAllEdges && hoveredLink && (() => {
            const [, originId, originSlot, targetId, targetSlot] = hoveredLink;
            const originNode = nodeMap.get(String(originId));
            const targetNode = nodeMap.get(String(targetId));
            if (!originNode || !targetNode) return null;
            const originPos = nodePositions[String(originId)] || { x: 0, y: 0 };
            const targetPos = nodePositions[String(targetId)] || { x: 0, y: 0 };
            const src = getSlotCoordinates(originNode, originSlot, false, originPos, {
              hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
              connectedPorts: connectedPortsMap.get(String(originId))
            });
            const tgt = getSlotCoordinates(targetNode, targetSlot, true, targetPos, {
              hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
              connectedPorts: connectedPortsMap.get(String(targetId))
            });
            const pathD = createWirePath(src.x, src.y, tgt.x, tgt.y, canvasSettings.wireStyle);
            return (
              <g style={{ pointerEvents: 'none' }}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--color-primary-text)"
                  strokeWidth={8}
                  strokeOpacity={0.28}
                  strokeLinecap="round"
                  filter="url(#fl-wire-bloom)"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--color-primary-text)"
                  strokeWidth={2.8}
                  strokeOpacity={1}
                  strokeLinecap="round"
                />
                <circle cx={src.x} cy={src.y} r={4.5} fill="var(--color-primary-text)" stroke="var(--canvas-bg)" strokeWidth={1.5} />
                <circle cx={tgt.x} cy={tgt.y} r={4.5} fill="var(--color-primary-text)" stroke="var(--canvas-bg)" strokeWidth={1.5} />
              </g>
            );
          })()}
        </svg>

        {/* Nodes Layer */}
        {raw.nodes.map(node => {
          const idStr = String(node.id);
          const pos = nodePositions[idStr] || { x: 0, y: 0 };
          const isSelected = selectedNodeIds.has(idStr);
          const isUpstream = upstreamNodeIds.has(idStr);
          const isDownstream = downstreamNodeIds.has(idStr);

          // Focus dimming: Agent Spotlight takes precedence when active, otherwise Focus Mode dims non-branch nodes
          const isDimmed =
            spotlightSet.size > 0
              ? !spotlightSet.has(idStr)
              : Boolean(
                  selectedNodeId &&
                    canvasSettings.focusMode &&
                    !relevantNodeIds.has(idStr)
                );

          const isSimActive = activeSimNodeIds?.has(idStr);
          const isSimCompleted = completedSimNodeIds?.has(idStr);
          const simStatus = isSimulating
            ? (simNodeStatusMap?.get(idStr) || (isSimActive ? 'running' : isSimCompleted ? 'completed' : 'queued'))
            : 'idle';

          return (
            <NodeView
              key={idStr}
              node={node}
              position={pos}
              isSelected={isSelected}
              isUpstream={isUpstream}
              isDownstream={isDownstream}
              isDimmed={isDimmed}
              isWireHovered={Boolean(hoveredLink && (String(hoveredLink[1]) === idStr || String(hoveredLink[3]) === idStr))}
              isFinderHighlighted={finderHighlightNodeId === idStr}
              hideUnconnectedPorts={canvasSettings.hideUnconnectedPorts}
              connectedPorts={connectedPortsMap.get(idStr)}
              simStatus={simStatus}
              simProgress={isSimActive ? simSamplerProgress : 0}
              simStageLabel={isSimActive ? simCurrentStageTitle : undefined}
              assets={assets}
              workflowAssetLinks={workflowAssetLinks}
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
              onMouseDown={handleNodeMouseDown}
              onDoubleClick={() => onOpenNodeDetail(node)}
              onBindAsset={onBindNodeAsset}
              onPreviewAsset={asset => setPreviewAsset(asset)}
              onPortClick={handlePortClick}
              isNativeSubgraph={Boolean(nativeSubgraphIds?.has(node.type))}
              onEnterSubgraph={onEnterSubgraph}
              onExpandSubgraph={onExpandSubgraph}
            />
          );
        })}

        {/* Marquee Box */}
        {marqueeRect && (
          <div
            className="absolute border border-primary-border bg-primary-soft rounded-sm pointer-events-none"
            style={{
              left: marqueeRect.x,
              top: marqueeRect.y,
              width: marqueeRect.w,
              height: marqueeRect.h
            }}
          />
        )}
      </div>

      {/* Semantic Zoom Section Headers (readable screen-scale group titles when zoomed out < 58%) */}
      {viewport.zoom < 0.58 && (organizedGroups ?? raw.groups ?? []).length > 0 && (() => {
        const placedLabels: Array<{ left: number; top: number; right: number; bottom: number }> = [];
        const labelNodes = (organizedGroups ?? raw.groups ?? [])
          .map((grp, idx) => {
            const gId = String(grp.id || `group_${idx}`);
            const bounds = groupPositions[gId] || grp.bounding || [0, 0, 400, 300];
            const [gx, gy, gw, gh] = bounds;
            const screenX = Math.round(gx * viewport.zoom + viewport.x);
            const screenY = Math.round(gy * viewport.zoom + viewport.y);
            const screenW = Math.round(gw * viewport.zoom);
            if (
              screenX + screenW < -40 ||
              screenX > containerDimensions.width + 40 ||
              screenY + gh * viewport.zoom < -40 ||
              screenY > containerDimensions.height + 40
            ) {
              return null;
            }
            const clampedLeft = Math.max(12, Math.min(containerDimensions.width - 180, screenX));
            const minSafeTop = clampedLeft < 220 ? 54 : 12;
            const estWidth = Math.min(220, Math.max(92, 34 + (grp.title || '').length * 10));
            const labelHeight = 24;
            let resolvedTop = Math.max(minSafeTop, screenY - 26);

            for (let pass = 0; pass < 4; pass++) {
              let collided = false;
              for (const prev of placedLabels) {
                const overlapX = clampedLeft < prev.right + 6 && clampedLeft + estWidth + 6 > prev.left;
                const overlapY = resolvedTop < prev.bottom + 4 && resolvedTop + labelHeight + 4 > prev.top;
                if (overlapX && overlapY) {
                  resolvedTop = prev.bottom + 4;
                  collided = true;
                }
              }
              if (!collided) break;
            }

            placedLabels.push({
              left: clampedLeft,
              top: resolvedTop,
              right: clampedLeft + estWidth,
              bottom: resolvedTop + labelHeight
            });

            const color = grp.color || 'var(--color-primary-text)';
            return (
              <button
                key={gId}
                type="button"
                data-canvas-overlay="true"
                onClick={e => {
                  e.stopPropagation();
                  fitBoundsToView(gx, gy, gw, gh);
                }}
                style={{
                  left: clampedLeft,
                  top: resolvedTop
                }}
                title={`点击放大聚焦「${grp.title}」分组区域`}
                className="pointer-events-auto absolute flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-surface-popover/95 hover:bg-surface-card border border-border-base hover:border-primary-border text-[11px] font-semibold text-text-strong shadow-card transition-colors cursor-pointer whitespace-nowrap max-w-[220px]"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate">{grp.title}</span>
              </button>
            );
          })
          .filter(Boolean);

        return (
          <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
            {labelNodes}
          </div>
        );
      })()}

      {/* Blank / Empty Graph State (Rendered in Viewport Space, outside transform) */}
      {raw.nodes.length === 0 && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none text-text-muted select-none px-4">
          <div
            data-canvas-overlay="true"
            className="pointer-events-auto flex flex-col items-center text-center px-6 py-5 rounded-lg bg-surface-card border border-border-base shadow-card w-[340px] max-w-full"
          >
            <div className="w-11 h-11 rounded-lg bg-surface-sunken border border-border-subtle flex items-center justify-center mb-3">
              <MapIcon className="w-5 h-5 text-text-subtle" />
            </div>
            <h3 className="text-sm font-semibold text-text-strong">空白工作流画布</h3>
            <p className="text-xs text-text-muted mt-1.5 leading-relaxed">
              当前画布尚未放置节点。可点击右上角「智能副驾」悬浮窗，直接用自然语言在当前空白画布生成节点与连线。
            </p>
            {onOpenAgent && (
              <button
                type="button"
                onClick={onOpenAgent}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>打开智能副驾搭建节点 (⌘J)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Wire Hover Probe & Data Path Inspector (with Hover Bridge & Edge Clamping) */}
      {wireTooltip && (() => {
        const flipBelow = wireTooltip.y < 105;
        const safeHalfWidth = Math.min(220, Math.max(120, containerDimensions.width / 2 - 16));
        const clampedX = Math.min(
          Math.max(safeHalfWidth, wireTooltip.x),
          Math.max(safeHalfWidth, containerDimensions.width - safeHalfWidth)
        );
        const topPos = flipBelow ? wireTooltip.y + 18 : wireTooltip.y - 16;

        return (
          <div
            data-canvas-overlay="true"
            data-wire-tooltip="true"
            className="absolute pointer-events-auto z-30 transition-opacity duration-150"
            style={{
              left: clampedX,
              top: topPos,
              transform: flipBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)'
            }}
            onMouseEnter={() => {
              cancelWireTooltipClose();
              setHoveredLinkId(wireTooltip.link[0]);
            }}
            onMouseLeave={() => {
              scheduleWireTooltipClose();
            }}
          >
            <div className="bg-surface-popover border border-primary-border rounded-lg px-3.5 py-2 shadow-popover flex items-center gap-2.5 text-xs">
              <span
                className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-bold uppercase tracking-wider text-text-on-status shrink-0"
                style={{ backgroundColor: getSlotColor(wireTooltip.type) }}
              >
                {wireTooltip.type}
              </span>
              <div className="flex items-center gap-1.5 text-text-base font-medium">
                <button
                  onClick={e => {
                    e.stopPropagation();
                    cancelWireTooltipClose();
                    const oId = String(wireTooltip.originNode.id);
                    setWireTooltip(null);
                    setHoveredLinkId(null);
                    onSelectNode(oId);
                    panToNode(oId);
                  }}
                  className="text-text-strong font-semibold hover:text-primary-text hover:underline truncate max-w-[120px] transition-colors cursor-pointer text-left"
                  title={`点击选中并居中源节点 #${wireTooltip.originNode.id}`}
                >
                  {wireTooltip.originNode.title || wireTooltip.originNode.type}
                </button>
                <span className="text-text-subtle text-[10px]">({wireTooltip.originSlotName})</span>
                <span className="text-primary-text font-bold">➔</span>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    cancelWireTooltipClose();
                    const tId = String(wireTooltip.targetNode.id);
                    setWireTooltip(null);
                    setHoveredLinkId(null);
                    onSelectNode(tId);
                    panToNode(tId);
                  }}
                  className="text-text-strong font-semibold hover:text-primary-text hover:underline truncate max-w-[120px] transition-colors cursor-pointer text-left"
                  title={`点击选中并居中目标节点 #${wireTooltip.targetNode.id}`}
                >
                  {wireTooltip.targetNode.title || wireTooltip.targetNode.type}
                </button>
                <span className="text-text-subtle text-[10px]">({wireTooltip.targetSlotName})</span>
              </div>
              <span className="text-[10px] text-text-subtle border-l border-border-base pl-2 shrink-0">点击节点定位</span>
            </div>
          </div>
        );
      })()}

      {/* Floating Canvas Quick Controls (Compact Pill -> Hover to Expand) */}
      <div
        data-canvas-overlay="true"
        onMouseEnter={handleBottomToolbarEnter}
        onMouseLeave={handleBottomToolbarLeave}
        onClick={() => {
          if (!isBottomToolbarExpanded) {
            handleBottomToolbarEnter();
          }
        }}
        title={!isBottomToolbarExpanded ? '悬停展开画布缩放、定位与偏好设置工具条' : undefined}
        className={`absolute bottom-5 left-5 z-20 flex items-center bg-surface-popover/95 backdrop-blur-md border rounded-lg py-1.5 text-xs font-mono text-text-muted shadow-popover transition-all duration-200 ${
          isBottomToolbarExpanded
            ? 'px-2.5 border-border-strong'
            : 'px-2 border-border-strong/90 hover:border-primary-border cursor-pointer'
        }`}
      >
        <span className="text-text-strong font-bold tabular-nums px-1 min-w-[40px] text-center select-none">
          {Math.round(viewport.zoom * 100)}%
        </span>

        {!isBottomToolbarExpanded && (
          <div className="flex items-center gap-1 pr-0.5 text-text-muted">
            {canvasSettings.hideAllEdges && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-warning-text" title="已开启隐藏所有连线" />
            )}
            {!canvasSettings.hideAllEdges && canvasSettings.showSimulationEntry && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-success-text" title="已启用模拟运行入口" />
            )}
            <ChevronRight className="w-3.5 h-3.5 text-text-subtle" />
          </div>
        )}

        <div
          className={`flex items-center gap-1.5 overflow-hidden whitespace-nowrap transition-all duration-200 ease-out ${
            isBottomToolbarExpanded
              ? 'max-w-[620px] opacity-100 ml-1 pointer-events-auto'
              : 'max-w-0 opacity-0 ml-0 pointer-events-none'
          }`}
        >
          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />
          <button
            onClick={() => zoomAroundCenter(1.2)}
            className="hover:text-text-strong px-1.5 py-0.5 hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
            title="以画布中心放大 (Zoom In)"
          >
            +
          </button>
          <button
            onClick={() => zoomAroundCenter(1 / 1.2)}
            className="hover:text-text-strong px-1.5 py-0.5 hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
            title="以画布中心缩小 (Zoom Out)"
          >
            -
          </button>
          <button
            onClick={handleFitToView}
            className="hover:text-text-strong px-2 py-0.5 hover:bg-state-hover rounded-sm transition-colors cursor-pointer text-primary-text font-sans"
            title="适应画布 (Fit to Canvas, Key: F)"
          >
            适应画布 (F)
          </button>

          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />

          {/* In-Canvas Fast Node Finder Trigger (⌘F) */}
          <button
            onClick={() => setIsFinderOpen(prev => !prev)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer font-sans text-xs border ${
              isFinderOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'border-transparent hover:text-text-strong hover:bg-state-hover text-text-base'
            }`}
            title="在画布中秒级搜索定位节点 (快捷键: ⌘F / Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5 text-primary-text" />
            <span>定位 (⌘F)</span>
          </button>

          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />

          {/* Canvas Display Settings Popover Trigger */}
          <button
            data-settings-trigger="true"
            onClick={() => setIsSettingsOpen(prev => !prev)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer font-sans text-xs border ${
              isSettingsOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : canvasSettings.hideAllEdges
                ? 'bg-status-warning-soft text-status-warning-text border-status-warning-border'
                : 'border-transparent hover:text-text-strong hover:bg-state-hover text-text-base'
            }`}
            title="画布偏好、连线与模拟运行设置"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>设置</span>
            {canvasSettings.hideAllEdges && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-warning-text" title="已开启隐藏所有连线" />
            )}
            {!canvasSettings.hideAllEdges && canvasSettings.showSimulationEntry && (
              <span className="w-1.5 h-1.5 rounded-full bg-status-success-text" title="已启用模拟运行入口" />
            )}
            {!canvasSettings.hideAllEdges && !canvasSettings.showSimulationEntry && canvasSettings.flowAnimation !== 'off' && (
              <span className="w-1.5 h-1.5 rounded-full bg-primary-text" title="流光动效已开启" />
            )}
          </button>

          <div className="w-[1px] h-3 bg-border-base mx-0.5 shrink-0" />

          {/* Keyboard Shortcuts Trigger Button */}
          <button
            onClick={() => setIsShortcutsOpen(true)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer font-sans text-xs border ${
              isShortcutsOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'border-transparent hover:text-text-strong hover:bg-state-hover text-text-base'
            }`}
            title="查看键盘快捷键速查指南 (快捷键: ?)"
          >
            <HelpCircle className="w-3.5 h-3.5 text-text-muted" />
            <span>快捷键 (?)</span>
          </button>
        </div>
      </div>

      {/* Left-Side Floating Simulation Dock (Hidden unless enabled in Settings) */}
      {canvasSettings.showSimulationEntry && (!isSimulating ? (
        onStartSimulation && (
          <div className="absolute left-4 top-1/2 -translate-y-1/2 z-20">
            <button
              onClick={onStartSimulation}
              className="group flex flex-col items-center gap-1.5 p-2 rounded-lg bg-surface-popover hover:bg-status-success-soft border border-border-strong hover:border-status-success-border text-text-base hover:text-status-success-text shadow-popover transition-colors cursor-pointer font-sans"
              title="模拟运行该工作流拓扑时序与数据流向 (快捷键: 模拟中按 空格键)"
            >
              <div className="w-8 h-8 rounded-md bg-status-success-soft border border-status-success-border flex items-center justify-center text-status-success-text transition-colors">
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </div>
              <span className="text-[10px] font-medium tracking-wider [writing-mode:vertical-lr] select-none text-text-muted group-hover:text-status-success-text py-1">
                模拟运行
              </span>
            </button>
          </div>
        )
      ) : (
        <div className="absolute left-4 top-1/2 -translate-y-1/2 z-30 flex items-center gap-3">
          {/* Vertical Control Rail */}
          <div className="flex flex-col items-center gap-1.5 p-2 rounded-lg bg-surface-popover border border-border-strong shadow-popover select-none w-11">
            {/* Exit / Close */}
            <button
              onClick={onSimClose}
              className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
              title="退出模拟运行 (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            <div className="w-6 h-[1px] bg-border-base my-0.5" />

            {/* Stage Index Badge */}
            <div
              className="flex flex-col items-center gap-0.5 py-0.5 cursor-default"
              title={`阶段 ${(simCurrentStageIndex ?? 0) + 1} / ${simTotalStages ?? 1}`}
            >
              <span className="relative flex h-2 w-2 mb-0.5">
                <span className="w-2 h-2 rounded-full bg-status-success-text" />
              </span>
              <span className="text-[9px] font-mono tabular-nums font-bold text-status-success-text px-1 py-0.5 rounded-sm bg-status-success-soft border border-status-success-border">
                {simPlaybackState === 'completed' ? 'OK' : `${(simCurrentStageIndex ?? 0) + 1}/${simTotalStages ?? 1}`}
              </span>
            </div>

            <div className="w-6 h-[1px] bg-border-base my-0.5" />

            {/* Play / Pause Primary Button */}
            <button
              onClick={simPlaybackState === 'running' ? onSimPause : onSimPlay}
              className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer border ${
                simPlaybackState === 'running'
                  ? 'bg-status-warning-soft text-status-warning-text border-status-warning-border'
                  : 'bg-status-success-soft text-status-success-text border-status-success-border'
              }`}
              title={simPlaybackState === 'running' ? '暂停 (Space)' : '继续播放 (Space)'}
            >
              {simPlaybackState === 'running' ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            {/* Step Backward */}
            <button
              onClick={onSimStepBackward}
              disabled={(simCurrentStageIndex ?? 0) <= 0}
              className={`p-1.5 rounded-md transition-colors ${
                (simCurrentStageIndex ?? 0) <= 0
                  ? 'text-text-subtle opacity-40 cursor-not-allowed'
                  : 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
              }`}
              title="上一步单步调试 (Left Arrow)"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            {/* Step Forward */}
            <button
              onClick={onSimStepForward}
              disabled={(simCurrentStageIndex ?? 0) >= (simTotalStages ?? 1) - 1}
              className={`p-1.5 rounded-md transition-colors ${
                (simCurrentStageIndex ?? 0) >= (simTotalStages ?? 1) - 1
                  ? 'text-text-subtle opacity-40 cursor-not-allowed'
                  : 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
              }`}
              title="下一步单步调试 (Right Arrow)"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <div className="w-6 h-[1px] bg-border-base my-0.5" />

            {/* Speed Toggle */}
            <button
              onClick={() => onSimChangeSpeed?.(simSpeed === 1 ? 2 : simSpeed === 2 ? 0.5 : 1)}
              className="px-1.5 py-1 rounded-sm text-[10px] font-mono tabular-nums text-text-base hover:text-text-strong hover:bg-state-hover border border-border-base transition-colors cursor-pointer"
              title="切换播放倍速"
            >
              {simSpeed}x
            </button>

            {/* Auto-Pan Toggle */}
            <button
              onClick={onSimToggleAutoPan}
              className={`p-1.5 rounded-md transition-colors cursor-pointer border ${
                simAutoPan
                  ? 'text-status-success-text bg-status-success-soft border-status-success-border'
                  : 'border-transparent text-text-subtle hover:text-text-base'
              }`}
              title={simAutoPan ? '视口跟随: 开启' : '视口跟随: 关闭'}
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Attached Floating Stage Narrative Bar */}
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-surface-popover border border-border-strong shadow-popover text-xs select-none max-w-[280px]">
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-text-strong font-semibold truncate text-xs" title={simCurrentStageTitle}>
                  {simCurrentStageTitle || '节点运算中'}
                </span>
                {simSamplerProgress !== undefined && simSamplerProgress > 0 && (
                  <span className="font-mono tabular-nums text-primary-text text-[10px] font-bold shrink-0">
                    {Math.round(simSamplerProgress)}%
                  </span>
                )}
              </div>
              <span className="text-[10px] text-text-muted font-mono mt-0.5">
                空格 暂停/继续 · ←/→ 单步
              </span>
            </div>
          </div>
        </div>
      ))}

      {/* Floating Canvas Settings Popover Panel */}
      <CanvasSettingsPopover
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={canvasSettings}
        onUpdateSettings={handleUpdateSettings}
        onResetDefaults={handleResetSettings}
      />

      {/* Lightbox Media Modal for Node Preview */}
      <MediaViewerModal
        isOpen={Boolean(previewAsset)}
        asset={previewAsset}
        onClose={() => setPreviewAsset(null)}
      />

      {/* In-Canvas Fast Node Finder (⌘F) */}
      {isFinderOpen && (
        <CanvasNodeFinder
          isOpen={isFinderOpen}
          onClose={() => setIsFinderOpen(false)}
          raw={raw}
          nodePositions={nodePositions}
          viewport={viewport}
          containerDimensions={containerDimensions}
          onUpdateViewport={onUpdateViewport}
          onSelectNode={onSelectNode}
          onHighlightNode={setFinderHighlightNodeId}
          hideUnconnectedPorts={canvasSettings.hideUnconnectedPorts}
          connectedPortsMap={connectedPortsMap}
        />
      )}

      {/* Bird's Eye Interactive Canvas Minimap */}
      {canvasSettings.showMinimap && (
        <CanvasMinimap
          raw={raw}
          nodePositions={nodePositions}
          groupPositions={groupPositions}
          organizedGroups={organizedGroups}
          viewport={viewport}
          containerDimensions={containerDimensions}
          onUpdateViewport={onUpdateViewport}
          selectedNodeId={selectedNodeId}
          activeSimNodeIds={activeSimNodeIds}
          hideUnconnectedPorts={canvasSettings.hideUnconnectedPorts}
          connectedPortsMap={connectedPortsMap}
          isOpen={isMinimapOpen}
          onToggleOpen={() => setIsMinimapOpen(prev => !prev)}
        />
      )}

      {/* Keyboard Shortcuts Modal */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />
    </div>
  );
};
