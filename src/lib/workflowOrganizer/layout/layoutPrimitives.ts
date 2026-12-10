/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import dagre from 'dagre';
import {
  ComfyGroup,
  ComfyLink,
  ComfyNode,
  ComfyWorkflowRaw,
  LayoutDirection
} from '../../../types/workflow';
import { DEFAULT_CANVAS_SETTINGS } from '../../../types/canvasSettings';
import {
  buildConnectedPortsMap,
  ConnectedPortsMap,
  getEffectiveNodeDimensions
} from '../../../utils/graphGeometry';

export interface CompoundLayoutOptions {
  hideUnconnectedPorts?: boolean;
  /** Optional live node coordinates to preserve current grouping after prior layouts or drags */
  nodePositions?: Record<string, { x: number; y: number }>;
  /** Optional user-resized dimensions per node ID */
  nodeSizes?: Record<string, [number, number]>;
  /** Optional collapsed node IDs */
  collapsedNodeIds?: string[];
  /** Optional live group bounding boxes matching nodePositions */
  groupPositions?: Record<string, [number, number, number, number]>;
}

export interface SanitizedGraph {
  nodeMap: Map<string, ComfyNode>;
  nodes: ComfyNode[];
  links: ComfyLink[];
  connectedPortsMap: ConnectedPortsMap;
}

export interface ClusterSpec {
  id: string;
  title: string;
  color: string;
  order?: number;
  nodeIds: string[];
  isSingleton: boolean;
}

export interface ClusterBox {
  spec: ClusterSpec;
  width: number;
  height: number;
  localOffsets: Record<string, { x: number; y: number }>;
  x: number;
  y: number;
}

export function getSafePos(node: ComfyNode): { x: number; y: number } {
  if (Array.isArray(node.pos)) {
    return { x: Number(node.pos[0]) || 0, y: Number(node.pos[1]) || 0 };
  }
  if (node.pos && typeof node.pos === 'object') {
    const p = node.pos as unknown as { 0?: number; 1?: number };
    return { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
  }
  return { x: 0, y: 0 };
}

export function getSafeGroupBounds(grp: ComfyGroup): [number, number, number, number] {
  if (Array.isArray(grp.bounding) && grp.bounding.length >= 4) {
    return [
      Number(grp.bounding[0]) || 0,
      Number(grp.bounding[1]) || 0,
      Math.max(80, Number(grp.bounding[2]) || 400),
      Math.max(80, Number(grp.bounding[3]) || 300)
    ];
  }
  return [0, 0, 400, 300];
}

export function sanitizeGraph(raw: ComfyWorkflowRaw): SanitizedGraph {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.filter(Boolean) : [];
  const nodeMap = new Map<string, ComfyNode>();
  nodes.forEach(n => nodeMap.set(String(n.id), n));

  const links: ComfyLink[] = [];
  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const oId = String(link[1]);
    const tId = String(link[3]);
    if (oId === tId) continue;
    if (!nodeMap.has(oId) || !nodeMap.has(tId)) continue;
    links.push(link);
  }

  const connectedPortsMap = buildConnectedPortsMap({ links });
  return { nodeMap, nodes, links, connectedPortsMap };
}

export function buildClustersFromOriginalGroups(
  raw: ComfyWorkflowRaw,
  graph: SanitizedGraph,
  options?: CompoundLayoutOptions
): ClusterSpec[] {
  const groups = raw.groups || [];
  const nodeGroupOwner = new Map<string, number>();
  const hideUnconnected = options?.hideUnconnectedPorts ?? DEFAULT_CANVAS_SETTINGS.hideUnconnectedPorts;

  if (groups.length > 0) {
    const groupMetrics = groups.map((g, idx) => {
      const gId = String(g.id || `group_${idx}`);
      const liveBounds = options?.groupPositions?.[gId];
      const [gx, gy, gw, gh] =
        Array.isArray(liveBounds) && liveBounds.length >= 4
          ? [
              Number(liveBounds[0]) || 0,
              Number(liveBounds[1]) || 0,
              Math.max(80, Number(liveBounds[2]) || 400),
              Math.max(80, Number(liveBounds[3]) || 300)
            ]
          : getSafeGroupBounds(g);
      return { idx, gId, g, gx, gy, gw, gh, area: gw * gh };
    });

    const collapsedSet = new Set(options?.collapsedNodeIds || []);

    for (const node of graph.nodes) {
      const id = String(node.id);
      const pos = options?.nodePositions?.[id] || getSafePos(node);
      const [nw, nh] = getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts: hideUnconnected,
        connectedPorts: graph.connectedPortsMap.get(id),
        overrideSize: options?.nodeSizes?.[id],
        collapsed: collapsedSet.has(id)
      });
      const cx = pos.x + nw / 2;
      const cy = pos.y + nh / 2;

      let bestIdx = -1;
      let smallestArea = Infinity;

      for (const gm of groupMetrics) {
        const insideStrict =
          cx >= gm.gx && cx <= gm.gx + gm.gw && cy >= gm.gy && cy <= gm.gy + gm.gh;
        if (insideStrict && gm.area < smallestArea) {
          smallestArea = gm.area;
          bestIdx = gm.idx;
        }
      }

      if (bestIdx === -1) {
        for (const gm of groupMetrics) {
          const insideTol =
            cx >= gm.gx - 20 &&
            cx <= gm.gx + gm.gw + 20 &&
            cy >= gm.gy - 32 &&
            cy <= gm.gy + gm.gh + 20;
          if (insideTol && gm.area < smallestArea) {
            smallestArea = gm.area;
            bestIdx = gm.idx;
          }
        }
      }

      if (bestIdx !== -1) {
        nodeGroupOwner.set(id, bestIdx);
      }
    }
  }

  const clusters: ClusterSpec[] = [];
  const groupedNodesByIdx = new Map<number, string[]>();

  for (const node of graph.nodes) {
    const id = String(node.id);
    const ownerIdx = nodeGroupOwner.get(id);
    if (ownerIdx !== undefined) {
      if (!groupedNodesByIdx.has(ownerIdx)) groupedNodesByIdx.set(ownerIdx, []);
      groupedNodesByIdx.get(ownerIdx)!.push(id);
    } else {
      clusters.push({
        id: `__single_${id}`,
        title: node.title || node.type,
        color: 'var(--color-text-muted)',
        nodeIds: [id],
        isSingleton: true
      });
    }
  }

  groups.forEach((grp, idx) => {
    const memberIds = groupedNodesByIdx.get(idx);
    if (!memberIds || memberIds.length === 0) return;
    clusters.push({
      id: String(grp.id || `group_${idx}`),
      title: grp.title || `分组 ${idx + 1}`,
      color: grp.color || 'var(--color-primary-text)',
      nodeIds: memberIds,
      isSingleton: false
    });
  });

  return clusters;
}

export function safeDagreLayout(
  nodes: { id: string; width: number; height: number; order?: number }[],
  edges: { from: string; to: string; weight?: number }[],
  direction: LayoutDirection,
  nodesep: number,
  ranksep: number
): Record<string, { x: number; y: number }> {
  const result: Record<string, { x: number; y: number }> = {};
  if (nodes.length === 0) return result;

  if (nodes.length === 1) {
    result[nodes[0].id] = { x: 0, y: 0 };
    return result;
  }

  try {
    const g = new dagre.graphlib.Graph({ multigraph: false });
    g.setGraph({
      rankdir: direction === 'LR' ? 'LR' : 'TB',
      nodesep,
      ranksep,
      marginx: 0,
      marginy: 0,
      ranker: 'tight-tree'
    });
    g.setDefaultEdgeLabel(() => ({}));

    const validSet = new Set<string>();
    for (const n of nodes) {
      validSet.add(n.id);
      g.setNode(n.id, { width: n.width, height: n.height });
    }

    const seenEdges = new Set<string>();
    for (const e of edges) {
      if (e.from === e.to || !validSet.has(e.from) || !validSet.has(e.to)) continue;
      const key = `${e.from}->${e.to}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      g.setEdge(e.from, e.to, { weight: e.weight ?? 1, minlen: 1 });
    }

    dagre.layout(g);

    for (const n of nodes) {
      const laid = g.node(n.id);
      if (laid && Number.isFinite(laid.x) && Number.isFinite(laid.y)) {
        result[n.id] = {
          x: Math.round(laid.x - n.width / 2),
          y: Math.round(laid.y - n.height / 2)
        };
      }
    }
  } catch {
    // Fallback handled below
  }

  let cursorX = 0;
  let cursorY = 0;
  for (const n of nodes) {
    if (!result[n.id]) {
      result[n.id] = { x: cursorX, y: cursorY };
      if (direction === 'LR') {
        cursorY += n.height + nodesep;
      } else {
        cursorX += n.width + nodesep;
      }
    }
  }

  return result;
}

export function resolveClusterOverlaps(
  boxes: ClusterBox[],
  direction: LayoutDirection,
  gapX: number = 56,
  gapY: number = 48
): void {
  if (boxes.length <= 1) return;

  const sortBoxes = () => {
    boxes.sort((a, b) => (direction === 'LR' ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
  };

  for (let iter = 0; iter < 150; iter++) {
    sortBoxes();
    let moved = false;

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const aRight = a.x + a.width + gapX;
        const aBottom = a.y + a.height + gapY;
        const bRight = b.x + b.width + gapX;
        const bBottom = b.y + b.height + gapY;
        const overlapX = Math.min(aRight, bRight) - Math.max(a.x, b.x);
        const overlapY = Math.min(aBottom, bBottom) - Math.max(a.y, b.y);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (direction === 'LR') {
            if (overlapY <= overlapX * 1.45) {
              b.y = Math.max(b.y + Math.ceil(overlapY), a.y <= b.y ? Math.ceil(aBottom) : b.y);
            } else {
              b.x = Math.max(b.x + Math.ceil(overlapX), Math.ceil(aRight));
            }
          } else {
            if (overlapX <= overlapY * 1.45) {
              b.x = Math.max(b.x + Math.ceil(overlapX), a.x <= b.x ? Math.ceil(aRight) : b.x);
            } else {
              b.y = Math.max(b.y + Math.ceil(overlapY), Math.ceil(aBottom));
            }
          }
        }
      }
    }

    if (!moved) return;
  }

  sortBoxes();
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const aRight = a.x + a.width + gapX;
      const aBottom = a.y + a.height + gapY;
      const overlapX = Math.min(aRight, b.x + b.width + gapX) - Math.max(a.x, b.x);
      const overlapY = Math.min(aBottom, b.y + b.height + gapY) - Math.max(a.y, b.y);
      if (overlapX > 0 && overlapY > 0) {
        if (direction === 'LR') b.y = Math.ceil(aBottom);
        else b.x = Math.ceil(aRight);
      }
    }
  }
}
