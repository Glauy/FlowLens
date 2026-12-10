/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyLink, ComfyNode } from '../../types/workflow';

export interface CanvasWorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ViewportRectInput {
  x: number;
  y: number;
  zoom: number;
  width: number;
  height: number;
  bufferWorldPx?: number;
}

export const DEFAULT_VIEWPORT_WORLD_BUFFER = 480;

/**
 * Computes the visible world-space bounding rectangle with a generous safety buffer
 * so panning feels seamless without nodes or cables popping in abruptly.
 * Returns null if container dimensions are not yet measured.
 */
export function computeVisibleWorldBounds(input: ViewportRectInput): CanvasWorldBounds | null {
  if (!Number.isFinite(input.width) || !Number.isFinite(input.height) || input.width <= 0 || input.height <= 0) {
    return null;
  }
  const zoom = Math.max(0.05, Number.isFinite(input.zoom) ? input.zoom : 1);
  const buffer = input.bufferWorldPx ?? DEFAULT_VIEWPORT_WORLD_BUFFER;

  return {
    minX: -input.x / zoom - buffer,
    minY: -input.y / zoom - buffer,
    maxX: (input.width - input.x) / zoom + buffer,
    maxY: (input.height - input.y) / zoom + buffer
  };
}

export function isBoxIntersectingWorldBounds(
  x: number,
  y: number,
  w: number,
  h: number,
  bounds: CanvasWorldBounds
): boolean {
  return x + w >= bounds.minX && x <= bounds.maxX && y + h >= bounds.minY && y <= bounds.maxY;
}

export type CanvasLodTier = 'overview' | 'compact' | 'detail';

/**
 * 3-tier semantic LOD classifier for zero-re-render zoom adaptation:
 * - overview (< 0.42): High-contrast semantic blocks with legible titles, hiding dense port/widget noise
 * - compact  (0.42 - 0.68): Clean header + visible ports/model tags, hiding secondary widget chrome
 * - detail   (>= 0.68): Full precision parameter grid & inspection craft
 */
export function getCanvasLodTier(zoom: number): CanvasLodTier {
  if (zoom < 0.42) return 'overview';
  if (zoom < 0.68) return 'compact';
  return 'detail';
}

/**
 * Semantic zoom level classifier used for simplifying canvas labels/chrome at very low zoom.
 */
export function isSemanticZoomOut(zoom: number): boolean {
  return zoom < 0.58;
}

export function filterVisibleCanvasNodes(params: {
  nodes: ComfyNode[];
  nodePositions: Record<string, { x: number; y: number }>;
  getNodeSize: (node: ComfyNode) => [number, number];
  worldBounds: CanvasWorldBounds | null;
  alwaysVisibleNodeIds?: Set<string>;
}): ComfyNode[] {
  const { nodes, nodePositions, getNodeSize, worldBounds, alwaysVisibleNodeIds } = params;
  if (!worldBounds || nodes.length <= 24) {
    return nodes;
  }

  return nodes.filter(node => {
    const idStr = String(node.id);
    if (alwaysVisibleNodeIds?.has(idStr)) return true;
    const pos = nodePositions[idStr] || { x: 0, y: 0 };
    const [w, h] = getNodeSize(node);
    return isBoxIntersectingWorldBounds(pos.x, pos.y, w, h, worldBounds);
  });
}

export function filterVisibleCanvasLinks(params: {
  links: ComfyLink[];
  visibleNodeIdSet: Set<string>;
  nodeMap: Map<string, ComfyNode>;
  nodePositions: Record<string, { x: number; y: number }>;
  getNodeSize: (node: ComfyNode) => [number, number];
  worldBounds: CanvasWorldBounds | null;
  alwaysVisibleLinkIds?: Set<number>;
}): ComfyLink[] {
  const {
    links,
    visibleNodeIdSet,
    nodeMap,
    nodePositions,
    getNodeSize,
    worldBounds,
    alwaysVisibleLinkIds
  } = params;

  if (!worldBounds || links.length <= 40) {
    return links;
  }

  return links.filter(link => {
    const [lId, originId, , targetId] = link;
    if (alwaysVisibleLinkIds?.has(lId)) return true;
    const oStr = String(originId);
    const tStr = String(targetId);
    if (visibleNodeIdSet.has(oStr) || visibleNodeIdSet.has(tStr)) {
      return true;
    }

    // Even when both endpoints are offscreen, retain long cross-viewport wires whose span intersects the viewport
    const originNode = nodeMap.get(oStr);
    const targetNode = nodeMap.get(tStr);
    if (!originNode || !targetNode) return false;
    const oPos = nodePositions[oStr] || { x: 0, y: 0 };
    const tPos = nodePositions[tStr] || { x: 0, y: 0 };
    const [ow, oh] = getNodeSize(originNode);
    const [tw, th] = getNodeSize(targetNode);

    const minX = Math.min(oPos.x, tPos.x);
    const minY = Math.min(oPos.y, tPos.y);
    const maxX = Math.max(oPos.x + ow, tPos.x + tw);
    const maxY = Math.max(oPos.y + oh, tPos.y + th);

    return maxX >= worldBounds.minX && minX <= worldBounds.maxX && maxY >= worldBounds.minY && minY <= worldBounds.maxY;
  });
}
