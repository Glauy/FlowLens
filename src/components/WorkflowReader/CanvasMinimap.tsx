/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import {
  ComfyGroup,
  ComfyWorkflowRaw
} from '../../types/workflow';
import {
  ConnectedPortsMap,
  getEffectiveNodeDimensions
} from '../../utils/graphGeometry';
import { resolveGroupAccentColor } from '../../utils/theme';
import { resolveNodeColor, type NodeColorConfig } from '../../utils/nodeColorRules';
import { Map as MapIcon, ChevronDown, ChevronUp, Eye, EyeOff } from 'lucide-react';

interface CanvasMinimapProps {
  raw: ComfyWorkflowRaw;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  viewport: { x: number; y: number; zoom: number };
  containerDimensions: { width: number; height: number };
  onUpdateViewport: (viewport: { x: number; y: number; zoom: number }) => void;
  selectedNodeId: string | null;
  activeSimNodeIds?: Set<string>;
  hideUnconnectedPorts?: boolean;
  connectedPortsMap?: ConnectedPortsMap;
  isOpen: boolean;
  onToggleOpen: () => void;
  nodeColorConfig?: NodeColorConfig;
}

export const CanvasMinimap: React.FC<CanvasMinimapProps> = ({
  raw,
  nodePositions,
  nodeSizes,
  collapsedNodeIds,
  groupPositions,
  organizedGroups,
  viewport,
  containerDimensions,
  onUpdateViewport,
  selectedNodeId,
  activeSimNodeIds,
  hideUnconnectedPorts = false,
  connectedPortsMap,
  isOpen,
  onToggleOpen,
  nodeColorConfig
}) => {
  const collapsedSet = useMemo(() => new Set(collapsedNodeIds || []), [collapsedNodeIds]);
  const minimapWidth = 200;
  const minimapHeight = 130;
  const padding = 120; // World unit padding

  const mapAreaRef = useRef<HTMLDivElement>(null);
  const [isDraggingViewport, setIsDraggingViewport] = useState(false);
  const [frozenBounds, setFrozenBounds] = useState<{
    minX: number;
    minY: number;
    worldWidth: number;
    worldHeight: number;
    scale: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Viewport camera world coordinates (live)
  const vpWorld = useMemo(() => {
    const vpLeft = -viewport.x / viewport.zoom;
    const vpTop = -viewport.y / viewport.zoom;
    const vpRight = vpLeft + containerDimensions.width / viewport.zoom;
    const vpBottom = vpTop + containerDimensions.height / viewport.zoom;
    return { vpLeft, vpTop, vpRight, vpBottom };
  }, [viewport, containerDimensions]);

  // 1. Calculate World Bounding Box (encompassing all nodes, groups, and current viewport)
  const liveBounds = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    // Node bounds
    raw.nodes.forEach(node => {
      const id = String(node.id);
      const pos = nodePositions[id] || { x: 0, y: 0 };
      const [w, h] = getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts,
        connectedPorts: connectedPortsMap?.get(id),
        overrideSize: nodeSizes?.[id],
        collapsed: collapsedSet.has(id)
      });
      minX = Math.min(minX, pos.x);
      minY = Math.min(minY, pos.y);
      maxX = Math.max(maxX, pos.x + w);
      maxY = Math.max(maxY, pos.y + h);
    });

    // Group bounds
    (organizedGroups ?? raw.groups ?? []).forEach((grp, idx) => {
      const gId = String(grp.id || `group_${idx}`);
      const b = groupPositions[gId] || grp.bounding;
      if (b) {
        const [gx, gy, gw, gh] = b;
        minX = Math.min(minX, gx);
        minY = Math.min(minY, gy);
        maxX = Math.max(maxX, gx + gw);
        maxY = Math.max(maxY, gy + gh);
      }
    });

    minX = Math.min(minX, vpWorld.vpLeft) - padding;
    minY = Math.min(minY, vpWorld.vpTop) - padding;
    maxX = Math.max(maxX, vpWorld.vpRight) + padding;
    maxY = Math.max(maxY, vpWorld.vpBottom) + padding;

    if (minX === Infinity || !isFinite(minX)) {
      minX = -500;
      minY = -500;
      maxX = 1500;
      maxY = 1000;
    }

    const worldWidth = maxX - minX;
    const worldHeight = maxY - minY;

    // Compute uniform aspect ratio scale
    const scale = Math.min(minimapWidth / worldWidth, minimapHeight / worldHeight);

    // Centering offsets inside the minimap canvas area
    const offsetX = (minimapWidth - worldWidth * scale) / 2;
    const offsetY = (minimapHeight - worldHeight * scale) / 2;

    return {
      minX,
      minY,
      worldWidth,
      worldHeight,
      scale,
      offsetX,
      offsetY
    };
  }, [raw.nodes, raw.groups, organizedGroups, nodePositions, nodeSizes, collapsedSet, groupPositions, vpWorld, hideUnconnectedPorts, connectedPortsMap]);

  // Freeze projection coordinate system during active drag to prevent feedback-loop jitter
  const bounds = frozenBounds ?? liveBounds;

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const containerDimsRef = useRef(containerDimensions);
  containerDimsRef.current = containerDimensions;

  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  // Transform world coordinates to minimap coordinates
  const worldToMinimap = useCallback(
    (wx: number, wy: number) => {
      const x = (wx - bounds.minX) * bounds.scale + bounds.offsetX;
      const y = (wy - bounds.minY) * bounds.scale + bounds.offsetY;
      return { x, y };
    },
    [bounds]
  );

  // Transform minimap coordinates to world coordinates
  const minimapToWorld = useCallback((mx: number, my: number) => {
    const b = boundsRef.current;
    const wx = (mx - b.offsetX) / b.scale + b.minX;
    const wy = (my - b.offsetY) / b.scale + b.minY;
    return { wx, wy };
  }, []);

  // Pan canvas so that specified world coordinate is centered in view
  const panToWorldCenter = useCallback(
    (targetWx: number, targetWy: number) => {
      const vp = viewportRef.current;
      const dims = containerDimsRef.current;
      const targetX = dims.width / 2 - targetWx * vp.zoom;
      const targetY = dims.height / 2 - targetWy * vp.zoom;
      onUpdateViewport({
        x: Math.round(targetX),
        y: Math.round(targetY),
        zoom: vp.zoom
      });
    },
    [onUpdateViewport]
  );

  // Handle clicking or dragging on minimap
  const handleMinimapMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!mapAreaRef.current) return;
    const rect = mapAreaRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Lock current world bounds for smooth, non-jittery dragging
    const snapshot = { ...liveBounds };
    setFrozenBounds(snapshot);
    boundsRef.current = snapshot;

    const { wx, wy } = minimapToWorld(mx, my);
    panToWorldCenter(wx, wy);
    setIsDraggingViewport(true);
  };

  useEffect(() => {
    if (!isDraggingViewport) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!mapAreaRef.current) return;
      const rect = mapAreaRef.current.getBoundingClientRect();
      const mx = Math.max(0, Math.min(minimapWidth, e.clientX - rect.left));
      const my = Math.max(0, Math.min(minimapHeight, e.clientY - rect.top));
      const { wx, wy } = minimapToWorld(mx, my);
      panToWorldCenter(wx, wy);
    };

    const handleMouseUp = () => {
      setIsDraggingViewport(false);
      setFrozenBounds(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingViewport, minimapToWorld, panToWorldCenter]);

  // Compute Viewport Rectangle on Minimap
  const vpRect = useMemo(() => {
    const topLeft = worldToMinimap(vpWorld.vpLeft, vpWorld.vpTop);
    const w = (vpWorld.vpRight - vpWorld.vpLeft) * bounds.scale;
    const h = (vpWorld.vpBottom - vpWorld.vpTop) * bounds.scale;
    return {
      x: topLeft.x,
      y: topLeft.y,
      w: Math.max(w, 8),
      h: Math.max(h, 6)
    };
  }, [vpWorld, bounds, worldToMinimap]);

  // If collapsed: Render a floating compact trigger button
  if (!isOpen) {
    return (
      <div className="absolute right-4 bottom-4 z-20">
        <button
          onClick={onToggleOpen}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-popover hover:bg-surface-dialog border border-border-base hover:border-primary-border text-text-muted hover:text-primary-text text-xs font-sans shadow-popover transition-colors cursor-pointer group"
          title="展开全图鹰眼缩略小地图"
        >
          <MapIcon className="w-3.5 h-3.5 text-primary-text" />
          <span className="font-medium text-[11px]">小地图</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-canvas-overlay="true"
      onMouseDown={e => e.stopPropagation()}
      className="absolute right-4 bottom-4 z-20 flex flex-col bg-surface-popover border border-border-strong rounded-lg shadow-popover overflow-hidden select-none"
    >
      {/* Minimap Top Header */}
      <div className="h-7 px-2.5 border-b border-border-base flex items-center justify-between bg-surface-sidebar text-text-muted">
        <div className="flex items-center gap-1.5">
          <MapIcon className="w-3 h-3 text-primary-text" />
          <span className="text-[10px] font-semibold text-text-base">全图鹰眼</span>
          <span className="text-[9px] font-mono tabular-nums text-text-muted bg-surface-sunken border border-border-subtle px-1 rounded-sm">
            {raw.nodes.length} 节点
          </span>
        </div>

        <button
          onClick={onToggleOpen}
          className="p-1 hover:text-text-strong text-text-subtle hover:bg-state-hover rounded-sm transition-colors cursor-pointer"
          title="收起小地图"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Minimap Interactive Canvas Area */}
      <div
        ref={mapAreaRef}
        onMouseDown={handleMinimapMouseDown}
        style={{ width: minimapWidth, height: minimapHeight }}
        className="relative bg-surface-sunken cursor-crosshair overflow-hidden"
      >
        {/* Subtle grid background */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(circle, var(--canvas-grid) 1px, transparent 1px)',
            backgroundSize: '10px 10px'
          }}
        />

        {/* Groups */}
        {(organizedGroups ?? raw.groups ?? []).map((grp, idx) => {
          const gId = String(grp.id || `group_${idx}`);
          const b = groupPositions[gId] || grp.bounding;
          if (!b) return null;
          const [gx, gy, gw, gh] = b;
          const p = worldToMinimap(gx, gy);
          const w = gw * bounds.scale;
          const h = gh * bounds.scale;
          const groupColor = resolveGroupAccentColor(grp);
          return (
            <div
              key={gId}
              className="absolute rounded-sm border pointer-events-none"
              style={{
                left: p.x,
                top: p.y,
                width: Math.max(w, 4),
                height: Math.max(h, 4),
                backgroundColor: `color-mix(in srgb, ${groupColor} 7%, transparent)`,
                borderColor: `color-mix(in srgb, ${groupColor} 32%, transparent)`
              }}
            />
          );
        })}

        {/* Nodes */}
        {raw.nodes.map(node => {
          const id = String(node.id);
          const pos = nodePositions[id] || { x: 0, y: 0 };
          const [w, h] = getEffectiveNodeDimensions(node, {
            hideUnconnectedPorts,
            connectedPorts: connectedPortsMap?.get(id),
            overrideSize: nodeSizes?.[id],
            collapsed: collapsedSet.has(id)
          });
          const p = worldToMinimap(pos.x, pos.y);
          const mw = Math.max(w * bounds.scale, 4);
          const mh = Math.max(h * bounds.scale, 3);

          const isSelected = selectedNodeId === id;
          const isSimActive = activeSimNodeIds?.has(id);
          const headerColor = resolveNodeColor(node, nodeColorConfig).color;

          return (
            <div
              key={id}
              className={`absolute rounded-[2px] transition-colors pointer-events-none ${
                isSimActive
                  ? 'ring-1 ring-status-success-border bg-status-success-text z-10'
                  : isSelected
                  ? 'ring-1 ring-primary-border bg-primary-text z-10'
                  : 'bg-surface-card'
              }`}
              style={{
                left: p.x,
                top: p.y,
                width: mw,
                height: mh,
                ...(isSimActive || isSelected ? {} : { backgroundColor: headerColor })
              }}
            />
          );
        })}

        {/* Camera Viewport Indicator Box */}
        <div
          className={`absolute rounded-sm border transition-colors cursor-move ${
            isDraggingViewport
              ? 'border-primary-text bg-primary-soft'
              : 'border-primary-border bg-primary-soft/60 hover:bg-primary-soft'
          }`}
          style={{
            left: vpRect.x,
            top: vpRect.y,
            width: vpRect.w,
            height: vpRect.h
          }}
        />
      </div>
    </div>
  );
};
