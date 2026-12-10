/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { ComfyGroup, ComfyLink, ComfyNode, ComfyWorkflowRaw } from '../../../types/workflow';
import type { CanvasSettings } from '../../../types/canvasSettings';
import { createWirePath, getSlotCoordinates, NodeConnectedPorts } from '../../../utils/graphGeometry';
import { getSlotColor, resolveGroupAccentColor } from '../../../utils/theme';
import { isSemanticZoomOut } from '../canvasViewportUtils';
import type { WireTooltipState } from './canvasTypes';

interface CanvasSvgLayerProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  raw: ComfyWorkflowRaw;
  organizedGroups?: ComfyGroup[];
  groupPositions: Record<string, [number, number, number, number]>;
  viewportZoom: number;
  canvasSettings: CanvasSettings;
  visibleLinks: ComfyLink[];
  nodeMap: Map<string, ComfyNode>;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeSet?: Set<string>;
  connectedPortsMap: Map<string, NodeConnectedPorts>;
  isExecutionActive: boolean;
  activeExecLinkIds: Set<number>;
  activeLinkIds: Set<number>;
  selectedNodeId: string | null;
  selectedGroupId?: string | null;
  canEditGroups?: boolean;
  hoveredLinkId: number | null;
  hoveredLink: ComfyLink | null;
  spotlightSet: Set<string>;
  cancelWireTooltipClose: () => void;
  scheduleWireTooltipClose: (linkId?: number) => void;
  clearWireProbe: () => void;
  setHoveredLinkId: React.Dispatch<React.SetStateAction<number | null>>;
  setWireTooltip: React.Dispatch<React.SetStateAction<WireTooltipState | null>>;
  onSelectNode: (nodeId: string | null, isMulti?: boolean) => void;
  panToNode: (nodeId: string) => void;
  onGroupHeaderMouseDown?: (e: React.MouseEvent, groupId: string) => void;
  onGroupHeaderDoubleClick?: (groupId: string, currentTitle: string) => void;
  onGroupResizeMouseDown?: (e: React.MouseEvent, groupId: string) => void;
}

export const CanvasSvgLayer: React.FC<CanvasSvgLayerProps> = ({
  containerRef,
  raw,
  organizedGroups,
  groupPositions,
  viewportZoom,
  canvasSettings,
  visibleLinks,
  nodeMap,
  nodePositions,
  nodeSizes,
  collapsedNodeSet,
  connectedPortsMap,
  isExecutionActive,
  activeExecLinkIds,
  activeLinkIds,
  selectedNodeId,
  selectedGroupId = null,
  canEditGroups = true,
  hoveredLinkId,
  hoveredLink,
  spotlightSet,
  cancelWireTooltipClose,
  scheduleWireTooltipClose,
  clearWireProbe,
  setHoveredLinkId,
  setWireTooltip,
  onSelectNode,
  panToNode,
  onGroupHeaderMouseDown,
  onGroupHeaderDoubleClick,
  onGroupResizeMouseDown
}) => {
  const zoomBoost = viewportZoom < 0.78 ? Math.min(3.8, 0.78 / Math.max(viewportZoom, 0.16)) : 1;

  return (
    <svg className="absolute overflow-visible pointer-events-none" style={{ width: 1, height: 1 }}>
      <defs>
        <filter id="fl-wire-bloom" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Groups / Architectural Stage Sections */}
      {(organizedGroups ?? raw.groups ?? []).map((grp, idx) => {
        const gId = String(grp.id || `group_${idx}`);
        const bounds = groupPositions[gId] || grp.bounding || [0, 0, 400, 300];
        const [gx, gy, gw, gh] = bounds;
        const color = resolveGroupAccentColor(grp);
        const isSemanticZoomActive = isSemanticZoomOut(viewportZoom);
        const isSelectedGroup = selectedGroupId === gId;
        const r = Math.min(12, gw / 2, gh / 2);
        const hdrH = Math.min(34, gh);
        const hdrPath = `M ${gx + r},${gy} H ${gx + gw - r} Q ${gx + gw},${gy} ${gx + gw},${gy + r} V ${gy + hdrH} H ${gx} V ${gy + r} Q ${gx},${gy} ${gx + r},${gy} Z`;

        return (
          <g key={gId} className="group/svggrp">
            <rect
              x={gx}
              y={gy}
              width={gw}
              height={gh}
              rx={12}
              fill={color}
              stroke={color}
              strokeWidth={
                (isSelectedGroup ? 2.1 : isSemanticZoomActive ? 1.35 : 1.15) *
                Math.min(2.4, zoomBoost)
              }
              style={{
                fillOpacity: isSelectedGroup
                  ? '0.075'
                  : 'var(--canvas-group-fill-opacity, 0.045)',
                strokeOpacity: isSelectedGroup
                  ? '0.88'
                  : 'var(--canvas-group-stroke-opacity, 0.42)'
              }}
            />
            {!isSemanticZoomActive && gw >= 140 && gh >= 72 && (
              <>
                <path
                  d={hdrPath}
                  fill={color}
                  fillOpacity={isSelectedGroup ? 0.14 : 0.075}
                />
                <line
                  x1={gx}
                  y1={gy + hdrH}
                  x2={gx + gw}
                  y2={gy + hdrH}
                  stroke={color}
                  strokeWidth={1}
                  strokeOpacity={isSelectedGroup ? 0.42 : 0.2}
                />
                <circle cx={gx + 16} cy={gy + hdrH / 2} r={3.5} fill={color} fillOpacity={0.95} />
                <text
                  x={gx + 26}
                  y={gy + hdrH / 2 + 4.5}
                  fill="var(--color-text-strong)"
                  fillOpacity={0.92}
                  fontSize={grp.font_size || 13}
                  fontWeight="600"
                  className="select-none tracking-tight"
                >
                  {grp.title}
                </text>

                {canEditGroups && (
                  <>
                    <path
                      d={hdrPath}
                      fill="transparent"
                      style={{ pointerEvents: 'all', cursor: 'grab' }}
                      onMouseDown={e => {
                        e.stopPropagation();
                        onGroupHeaderMouseDown?.(e, gId);
                      }}
                      onClick={e => e.stopPropagation()}
                      onDoubleClick={e => {
                        e.stopPropagation();
                        onGroupHeaderDoubleClick?.(gId, grp.title);
                      }}
                    >
                      <title>拖拽移动分组及成员节点（按住 Alt 仅移框 · 双击改名）</title>
                    </path>

                    <path
                      d={`M ${gx + gw - 14} ${gy + gh - 5} L ${gx + gw - 5} ${gy + gh - 14} M ${gx + gw - 9} ${gy + gh - 5} L ${gx + gw - 5} ${gy + gh - 9}`}
                      stroke={color}
                      strokeWidth={1.6}
                      strokeOpacity={isSelectedGroup ? 0.9 : 0.35}
                      strokeLinecap="round"
                    />
                    <rect
                      x={gx + gw - 20}
                      y={gy + gh - 20}
                      width={22}
                      height={22}
                      fill="transparent"
                      style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
                      onMouseDown={e => {
                        e.stopPropagation();
                        onGroupResizeMouseDown?.(e, gId);
                      }}
                      onClick={e => e.stopPropagation()}
                    >
                      <title>拖拽调整分组框大小</title>
                    </rect>
                  </>
                )}
              </>
            )}
          </g>
        );
      })}

      {/* Links / Wires */}
      {!canvasSettings.hideAllEdges &&
        visibleLinks.map(link => {
          const [lId, originId, originSlot, targetId, targetSlot, type] = link;
          const originNode = nodeMap.get(String(originId));
          const targetNode = nodeMap.get(String(targetId));
          if (!originNode || !targetNode) return null;

          const isLinkActive = isExecutionActive ? activeExecLinkIds.has(lId) : activeLinkIds.has(lId);
          const isHovered = hoveredLinkId === lId;

          if (
            selectedNodeId &&
            canvasSettings.focusMode &&
            canvasSettings.focusOnlyActiveEdges &&
            !isLinkActive &&
            !isHovered
          ) {
            return null;
          }

          const oIdStr = String(originId);
          const tIdStr = String(targetId);
          const originPos = nodePositions[oIdStr] || { x: 0, y: 0 };
          const targetPos = nodePositions[tIdStr] || { x: 0, y: 0 };

          const src = getSlotCoordinates(originNode, originSlot, false, originPos, {
            hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
            connectedPorts: connectedPortsMap.get(oIdStr),
            overrideSize: nodeSizes?.[oIdStr],
            collapsed: collapsedNodeSet?.has(oIdStr)
          });
          const tgt = getSlotCoordinates(targetNode, targetSlot, true, targetPos, {
            hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
            connectedPorts: connectedPortsMap.get(tIdStr),
            overrideSize: nodeSizes?.[tIdStr],
            collapsed: collapsedNodeSet?.has(tIdStr)
          });

          const pathD = createWirePath(src.x, src.y, tgt.x, tgt.y, canvasSettings.wireStyle);
          const slotColor = getSlotColor(type);

          const isStreamAnimated =
            isHovered ||
            canvasSettings.flowAnimation === 'always' ||
            (canvasSettings.flowAnimation === 'active_only' && isLinkActive) ||
            (isExecutionActive && isLinkActive);

          const speedClass = isHovered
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
                (isExecutionActive && !isLinkActive));

          const linkOpacity = isDimmedLink
            ? 0.1
            : isHovered || isLinkActive
            ? 1
            : spotlightSet.size > 0 && !insideSpotlight
            ? 0.45
            : undefined;

          return (
            <g
              key={lId}
              style={
                linkOpacity !== undefined
                  ? { opacity: linkOpacity }
                  : { opacity: 'var(--canvas-wire-idle-opacity, 0.44)' }
              }
            >
              {(isHovered || isLinkActive) && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--canvas-bg)"
                  strokeWidth={(isHovered ? 6 : 4.5) * Math.min(2.4, zoomBoost)}
                  strokeOpacity={0.85}
                  strokeLinecap="round"
                />
              )}

              {!isHovered && !isLinkActive && !isDimmedLink && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--canvas-bg)"
                  strokeWidth={2.2 * Math.min(1.9, zoomBoost)}
                  style={{ strokeOpacity: 'var(--canvas-wire-halo-opacity, 0.55)' }}
                  strokeLinecap="round"
                />
              )}

              {(isLinkActive || isHovered) && (
                <path
                  d={pathD}
                  fill="none"
                  stroke={isHovered ? 'var(--color-primary-text)' : slotColor}
                  strokeWidth={(isHovered ? 8.5 : 6.2) * Math.min(2.4, zoomBoost)}
                  strokeOpacity={isHovered ? 0.42 : 0.26}
                  strokeLinecap="round"
                  filter="url(#fl-wire-bloom)"
                />
              )}

              <path
                d={pathD}
                fill="none"
                stroke={isHovered ? 'var(--color-primary-text)' : slotColor}
                strokeWidth={
                  isHovered
                    ? 3 * Math.min(2.5, zoomBoost)
                    : isLinkActive
                    ? 2.4 * Math.min(2.6, zoomBoost)
                    : 1.55 * Math.min(2.2, zoomBoost)
                }
                strokeOpacity={isHovered ? 1 : isLinkActive ? 0.96 : 0.92}
                strokeLinecap="round"
              />

              {isStreamAnimated && !isDimmedLink && (
                <>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isHovered || isLinkActive ? 'var(--color-primary-text)' : slotColor}
                    strokeWidth={(isHovered ? 3 : isLinkActive ? 2.4 : 1.9) * Math.min(2.4, zoomBoost)}
                    strokeDasharray={isHovered ? '48 202' : isLinkActive ? '40 220' : '32 228'}
                    strokeLinecap="round"
                    className={speedClass}
                    strokeOpacity={isHovered ? 0.95 : isLinkActive ? 0.9 : 0.78}
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke="var(--color-text-strong)"
                    strokeWidth={(isHovered ? 2.4 : isLinkActive ? 2 : 1.4) * Math.min(2.2, zoomBoost)}
                    strokeDasharray="10 250"
                    strokeLinecap="round"
                    className={speedClass}
                    strokeOpacity={0.9}
                  />
                </>
              )}

              <circle
                cx={src.x}
                cy={src.y}
                r={(isHovered ? 4.4 : isLinkActive ? 3.5 : 2.1) * Math.min(2, zoomBoost)}
                fill={isHovered ? 'var(--color-primary-text)' : slotColor}
                stroke={isHovered || isLinkActive ? 'var(--canvas-bg)' : undefined}
                strokeWidth={isHovered || isLinkActive ? 1.4 * Math.min(1.8, zoomBoost) : 0}
              />
              <circle
                cx={tgt.x}
                cy={tgt.y}
                r={(isHovered ? 4.4 : isLinkActive ? 3.5 : 2.1) * Math.min(2, zoomBoost)}
                fill={isHovered ? 'var(--color-primary-text)' : slotColor}
                stroke={isHovered || isLinkActive ? 'var(--canvas-bg)' : undefined}
                strokeWidth={isHovered || isLinkActive ? 1.4 * Math.min(1.8, zoomBoost) : 0}
              />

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
                    setWireTooltip(prev => (prev ? { ...prev, x: e.clientX - rect.left, y: e.clientY - rect.top } : null));
                  }
                }}
                onMouseLeave={() => scheduleWireTooltipClose(lId)}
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

      {/* Hovered Wire Top Highlight */}
      {!canvasSettings.hideAllEdges && hoveredLink && (() => {
        const [, originId, originSlot, targetId, targetSlot] = hoveredLink;
        const originNode = nodeMap.get(String(originId));
        const targetNode = nodeMap.get(String(targetId));
        if (!originNode || !targetNode) return null;
        const oIdStr = String(originId);
        const tIdStr = String(targetId);
        const originPos = nodePositions[oIdStr] || { x: 0, y: 0 };
        const targetPos = nodePositions[tIdStr] || { x: 0, y: 0 };
        const src = getSlotCoordinates(originNode, originSlot, false, originPos, {
          hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
          connectedPorts: connectedPortsMap.get(oIdStr),
          overrideSize: nodeSizes?.[oIdStr],
          collapsed: collapsedNodeSet?.has(oIdStr)
        });
        const tgt = getSlotCoordinates(targetNode, targetSlot, true, targetPos, {
          hideUnconnectedPorts: canvasSettings.hideUnconnectedPorts,
          connectedPorts: connectedPortsMap.get(tIdStr),
          overrideSize: nodeSizes?.[tIdStr],
          collapsed: collapsedNodeSet?.has(tIdStr)
        });
        const pathD = createWirePath(src.x, src.y, tgt.x, tgt.y, canvasSettings.wireStyle);
        return (
          <g style={{ pointerEvents: 'none' }}>
            <path
              d={pathD}
              fill="none"
              stroke="var(--color-primary-text)"
              strokeWidth={8 * Math.min(2.6, zoomBoost)}
              strokeOpacity={0.28}
              strokeLinecap="round"
              filter="url(#fl-wire-bloom)"
            />
            <path
              d={pathD}
              fill="none"
              stroke="var(--color-primary-text)"
              strokeWidth={3.1 * Math.min(2.8, zoomBoost)}
              strokeOpacity={1}
              strokeLinecap="round"
            />
            <circle cx={src.x} cy={src.y} r={4.5 * Math.min(2.2, zoomBoost)} fill="var(--color-primary-text)" stroke="var(--canvas-bg)" strokeWidth={1.5 * Math.min(2, zoomBoost)} />
            <circle cx={tgt.x} cy={tgt.y} r={4.5 * Math.min(2.2, zoomBoost)} fill="var(--color-primary-text)" stroke="var(--canvas-bg)" strokeWidth={1.5 * Math.min(2, zoomBoost)} />
          </g>
        );
      })()}
    </svg>
  );
};
