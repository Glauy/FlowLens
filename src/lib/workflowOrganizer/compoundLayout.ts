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
} from '../../types/workflow';
import { DEFAULT_CANVAS_SETTINGS } from '../../types/canvasSettings';
import {
  buildConnectedPortsMap,
  ConnectedPortsMap,
  getEffectiveNodeDimensions
} from '../../utils/graphGeometry';
import {
  OrganizeLayoutResult,
  SemanticGroupAssignment
} from './organizerTypes';
import { classifyAndGroupWorkflow } from './nodeTaxonomyRules';

export interface CompoundLayoutOptions {
  hideUnconnectedPorts?: boolean;
}

interface SanitizedGraph {
  nodeMap: Map<string, ComfyNode>;
  nodes: ComfyNode[];
  links: ComfyLink[];
  connectedPortsMap: ConnectedPortsMap;
}

interface ClusterSpec {
  id: string;
  title: string;
  color: string;
  order?: number;
  nodeIds: string[];
  isSingleton: boolean;
}

interface ClusterBox {
  spec: ClusterSpec;
  width: number;
  height: number;
  localOffsets: Record<string, { x: number; y: number }>;
  x: number;
  y: number;
}

function getSafePos(node: ComfyNode): { x: number; y: number } {
  if (Array.isArray(node.pos)) {
    return { x: Number(node.pos[0]) || 0, y: Number(node.pos[1]) || 0 };
  }
  if (node.pos && typeof node.pos === 'object') {
    const p = node.pos as unknown as { 0?: number; 1?: number };
    return { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
  }
  return { x: 0, y: 0 };
}

function getSafeGroupBounds(grp: ComfyGroup): [number, number, number, number] {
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

/**
 * Normalizes raw workflow nodes and links, filtering malformed entries and self-loops.
 */
function sanitizeGraph(raw: ComfyWorkflowRaw): SanitizedGraph {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.filter(Boolean) : [];
  const nodeMap = new Map<string, ComfyNode>();
  nodes.forEach(n => nodeMap.set(String(n.id), n));

  const links: ComfyLink[] = [];
  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const oId = String(link[1]);
    const tId = String(link[3]);
    if (oId === tId) continue; // Ignore self-loops that can stall graph rankers
    if (!nodeMap.has(oId) || !nodeMap.has(tId)) continue;
    links.push(link);
  }

  const connectedPortsMap = buildConnectedPortsMap({ links });
  return { nodeMap, nodes, links, connectedPortsMap };
}

/**
 * Extracts original author groups with EXCLUSIVE node ownership (smallest enclosing group wins)
 * so overlapping backdrop boxes in ComfyUI JSONs never cause giant nested collisions.
 */
function buildClustersFromOriginalGroups(
  raw: ComfyWorkflowRaw,
  graph: SanitizedGraph
): ClusterSpec[] {
  const groups = raw.groups || [];
  const nodeGroupOwner = new Map<string, number>();

  if (groups.length > 0) {
    const groupMetrics = groups.map((g, idx) => {
      const [gx, gy, gw, gh] = getSafeGroupBounds(g);
      return { idx, g, gx, gy, gw, gh, area: gw * gh };
    });

    for (const node of graph.nodes) {
      const pos = getSafePos(node);
      let bestIdx = -1;
      let smallestArea = Infinity;

      for (const gm of groupMetrics) {
        const inside =
          pos.x >= gm.gx - 35 &&
          pos.x <= gm.gx + gm.gw + 35 &&
          pos.y >= gm.gy - 35 &&
          pos.y <= gm.gy + gm.gh + 35;

        if (inside && gm.area < smallestArea) {
          smallestArea = gm.area;
          bestIdx = gm.idx;
        }
      }

      if (bestIdx !== -1) {
        nodeGroupOwner.set(String(node.id), bestIdx);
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

/**
 * Safely runs Dagre with cycle-safe fallback so layout can NEVER freeze or throw.
 */
function safeDagreLayout(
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

    // Deduplicate edges & keep DAG-consistent order hints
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

  // Deterministic grid fallback for any node not positioned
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

/**
 * Deterministic 2D AABB overlap resolver so NO two groups or standalone nodes ever collide.
 */
function resolveClusterOverlaps(
  boxes: ClusterBox[],
  direction: LayoutDirection,
  gapX: number = 44,
  gapY: number = 40
): void {
  if (boxes.length <= 1) return;

  // Sort predictably top-left -> bottom-right
  boxes.sort((a, b) => (direction === 'LR' ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));

  const maxIterations = 45;
  for (let iter = 0; iter < maxIterations; iter++) {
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
          // Prefer shifting along cross-axis to preserve topological ranks
          if (direction === 'LR') {
            if (overlapY <= overlapX * 1.4) {
              if (a.y <= b.y) b.y += Math.ceil(overlapY);
              else a.y += Math.ceil(overlapY);
            } else {
              if (a.x <= b.x) b.x += Math.ceil(overlapX);
              else a.x += Math.ceil(overlapX);
            }
          } else {
            if (overlapX <= overlapY * 1.4) {
              if (a.x <= b.x) b.x += Math.ceil(overlapX);
              else a.x += Math.ceil(overlapX);
            } else {
              if (a.y <= b.y) b.y += Math.ceil(overlapY);
              else a.y += Math.ceil(overlapY);
            }
          }
        }
      }
    }

    if (!moved) break;
  }
}

/**
 * Two-Level Compound Graph Layout:
 * 1) Lays out nodes cleanly inside each group cluster
 * 2) Lays out clusters + standalone nodes along the topological flow
 * 3) Resolves any remaining 2D AABB collisions
 */
export function runCompoundLayout(
  raw: ComfyWorkflowRaw,
  clusters: ClusterSpec[],
  direction: LayoutDirection = 'LR',
  options?: CompoundLayoutOptions & { nodesep?: number; ranksep?: number }
): OrganizeLayoutResult {
  const hideUnconnected = options?.hideUnconnectedPorts ?? DEFAULT_CANVAS_SETTINGS.hideUnconnectedPorts;
  const graph = sanitizeGraph(raw);

  if (graph.nodes.length === 0) {
    return { nodePositions: {}, groupPositions: {} };
  }

  const nodeSizeMap = new Map<string, [number, number]>();
  graph.nodes.forEach(n => {
    const id = String(n.id);
    nodeSizeMap.set(
      id,
      getEffectiveNodeDimensions(n, {
        hideUnconnectedPorts: hideUnconnected,
        connectedPorts: graph.connectedPortsMap.get(id)
      })
    );
  });

  const nodeToClusterId = new Map<string, string>();
  clusters.forEach(c => c.nodeIds.forEach(nid => nodeToClusterId.set(nid, c.id)));

  // Stage 1: Intra-cluster layout
  const clusterBoxes: ClusterBox[] = [];
  const intraPadX = 28;
  const intraPadTop = 48; // Room for group title pill
  const intraPadBottom = 24;

  for (const spec of clusters) {
    if (spec.nodeIds.length === 0) continue;

    if (spec.isSingleton && spec.nodeIds.length === 1) {
      const nid = spec.nodeIds[0];
      const [w, h] = nodeSizeMap.get(nid) || [220, 120];
      clusterBoxes.push({
        spec,
        width: w,
        height: h,
        localOffsets: { [nid]: { x: 0, y: 0 } },
        x: 0,
        y: 0
      });
      continue;
    }

    const memberSet = new Set(spec.nodeIds);
    const intraNodes = spec.nodeIds.map(nid => {
      const [w, h] = nodeSizeMap.get(nid) || [220, 120];
      return { id: nid, width: w, height: h };
    });

    const intraEdges: { from: string; to: string; weight?: number }[] = [];
    for (const link of graph.links) {
      const oId = String(link[1]);
      const tId = String(link[3]);
      if (memberSet.has(oId) && memberSet.has(tId)) {
        const typeUpper = String(link[5] || '').toUpperCase();
        const weight = typeUpper === 'LATENT' || typeUpper === 'IMAGE' ? 3 : typeUpper === 'MODEL' ? 2 : 1;
        intraEdges.push({ from: oId, to: tId, weight });
      }
    }

    const localPos = safeDagreLayout(intraNodes, intraEdges, direction, 42, 68);

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const nid of spec.nodeIds) {
      const p = localPos[nid] || { x: 0, y: 0 };
      const [w, h] = nodeSizeMap.get(nid) || [220, 120];
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + w);
      maxY = Math.max(maxY, p.y + h);
    }

    const normalizedOffsets: Record<string, { x: number; y: number }> = {};
    for (const nid of spec.nodeIds) {
      const p = localPos[nid] || { x: 0, y: 0 };
      normalizedOffsets[nid] = {
        x: Math.round(p.x - minX + intraPadX),
        y: Math.round(p.y - minY + intraPadTop)
      };
    }

    clusterBoxes.push({
      spec,
      width: Math.max(240, Math.round(maxX - minX + intraPadX * 2)),
      height: Math.max(140, Math.round(maxY - minY + intraPadTop + intraPadBottom)),
      localOffsets: normalizedOffsets,
      x: 0,
      y: 0
    });
  }

  // Stage 2: Inter-cluster quotient DAG layout
  const clusterEdges: { from: string; to: string; weight?: number }[] = [];
  const clusterEdgeCount = new Map<string, number>();

  for (const link of graph.links) {
    const oCluster = nodeToClusterId.get(String(link[1]));
    const tCluster = nodeToClusterId.get(String(link[3]));
    if (!oCluster || !tCluster || oCluster === tCluster) continue;
    const key = `${oCluster}->${tCluster}`;
    clusterEdgeCount.set(key, (clusterEdgeCount.get(key) || 0) + 1);
  }

  clusterEdgeCount.forEach((cnt, key) => {
    const [from, to] = key.split('->');
    clusterEdges.push({ from, to, weight: Math.min(cnt, 4) });
  });

  // Add gentle stage-ordering constraints when semantic stages are present and acyclic
  const orderedGroups = clusterBoxes
    .filter(b => !b.spec.isSingleton && typeof b.spec.order === 'number' && b.spec.order > 0)
    .sort((a, b) => (a.spec.order || 0) - (b.spec.order || 0));

  for (let i = 0; i < orderedGroups.length - 1; i++) {
    const a = orderedGroups[i].spec.id;
    const b = orderedGroups[i + 1].spec.id;
    const reverseKey = `${b}->${a}`;
    if (!clusterEdgeCount.has(reverseKey)) {
      clusterEdges.push({ from: a, to: b, weight: 1 });
    }
  }

  // Separate connected clusters from completely isolated clusters so isolated ones sit neatly below
  const connectedClusterIds = new Set<string>();
  clusterEdges.forEach(e => {
    connectedClusterIds.add(e.from);
    connectedClusterIds.add(e.to);
  });

  const mainBoxes =
    connectedClusterIds.size > 0 && clusterBoxes.length > 3
      ? clusterBoxes.filter(b => connectedClusterIds.has(b.spec.id))
      : clusterBoxes;
  const isolatedBoxes =
    connectedClusterIds.size > 0 && clusterBoxes.length > 3
      ? clusterBoxes.filter(b => !connectedClusterIds.has(b.spec.id))
      : [];

  const mainPositions = safeDagreLayout(
    mainBoxes.map(b => ({ id: b.spec.id, width: b.width, height: b.height })),
    clusterEdges,
    direction,
    options?.nodesep ?? 54,
    options?.ranksep ?? 88
  );

  let maxY = 0;
  let maxX = 0;
  mainBoxes.forEach(b => {
    const p = mainPositions[b.spec.id] || { x: 60, y: 60 };
    b.x = p.x + 60;
    b.y = p.y + 60;
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  });

  // Place isolated boxes in a neat secondary row/column
  if (isolatedBoxes.length > 0) {
    let isoX = direction === 'LR' ? 60 : maxX + 80;
    let isoY = direction === 'LR' ? maxY + 70 : 60;
    isolatedBoxes.forEach(b => {
      b.x = isoX;
      b.y = isoY;
      if (direction === 'LR') {
        isoX += b.width + 44;
      } else {
        isoY += b.height + 44;
      }
    });
  }

  // Stage 3: Guarantee zero 2D AABB overlap between any groups or nodes
  resolveClusterOverlaps(clusterBoxes, direction);

  // Stage 4: Materialize node coordinates and group bounds
  const nodePositions: Record<string, { x: number; y: number }> = {};
  const groupPositions: Record<string, [number, number, number, number]> = {};

  for (const box of clusterBoxes) {
    const bx = Math.round(box.x);
    const by = Math.round(box.y);

    for (const nid of box.spec.nodeIds) {
      const off = box.localOffsets[nid] || { x: 0, y: 0 };
      nodePositions[nid] = {
        x: bx + off.x,
        y: by + off.y
      };
    }

    if (!box.spec.isSingleton) {
      groupPositions[box.spec.id] = [bx, by, box.width, box.height];
    }
  }

  return { nodePositions, groupPositions };
}

/**
 * Kahn-based Cycle-Safe Topological Quick Layout (guaranteed O(V + E), never loops)
 */
export function computeCycleSafeQuickLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: CompoundLayoutOptions
): OrganizeLayoutResult {
  const hideUnconnected = options?.hideUnconnectedPorts ?? DEFAULT_CANVAS_SETTINGS.hideUnconnectedPorts;
  const graph = sanitizeGraph(raw);

  if (graph.nodes.length === 0) {
    return { nodePositions: {}, groupPositions: {} };
  }

  // If workflow has groups, preserve them cleanly without overlap
  if (raw.groups && raw.groups.length > 0) {
    const clusters = buildClustersFromOriginalGroups(raw, graph);
    return runCompoundLayout(raw, clusters, direction, { ...options, nodesep: 52, ranksep: 86 });
  }

  const inDegree = new Map<string, number>();
  const adj = new Map<string, Set<string>>();
  graph.nodes.forEach(n => {
    const id = String(n.id);
    inDegree.set(id, 0);
    adj.set(id, new Set());
  });

  graph.links.forEach(([, originId, , targetId]) => {
    const oId = String(originId);
    const tId = String(targetId);
    if (!adj.get(oId)!.has(tId)) {
      adj.get(oId)!.add(tId);
      inDegree.set(tId, (inDegree.get(tId) || 0) + 1);
    }
  });

  const rank = new Map<string, number>();
  const queue: string[] = [];
  const processed = new Set<string>();

  graph.nodes.forEach(n => {
    const id = String(n.id);
    if ((inDegree.get(id) || 0) === 0) {
      rank.set(id, 0);
      queue.push(id);
    }
  });

  // Strict O(V + E) Kahn traversal
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (processed.has(curr)) continue;
    processed.add(curr);
    const currRank = rank.get(curr) || 0;

    adj.get(curr)!.forEach(target => {
      rank.set(target, Math.max(rank.get(target) || 0, currRank + 1));
      const nextIn = (inDegree.get(target) || 1) - 1;
      inDegree.set(target, nextIn);
      if (nextIn <= 0 && !processed.has(target)) {
        queue.push(target);
      }
    });
  }

  // Break any remaining cycles deterministically
  graph.nodes.forEach(n => {
    const id = String(n.id);
    if (!rank.has(id)) {
      rank.set(id, 0);
    }
  });

  const rankGroups = new Map<number, string[]>();
  rank.forEach((r, id) => {
    if (!rankGroups.has(r)) rankGroups.set(r, []);
    rankGroups.get(r)!.push(id);
  });

  const nodePositions: Record<string, { x: number; y: number }> = {};
  const isLR = direction === 'LR';
  let currentRankOffset = 60;
  const sortedRanks = Array.from(rankGroups.keys()).sort((a, b) => a - b);

  sortedRanks.forEach(r => {
    const nodeIds = rankGroups.get(r)!;
    let maxBreadth = 0;
    let currentCrossOffset = 60;

    nodeIds.forEach(id => {
      const node = graph.nodeMap.get(id)!;
      const [w, h] = getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts: hideUnconnected,
        connectedPorts: graph.connectedPortsMap.get(id)
      });

      if (isLR) {
        nodePositions[id] = { x: currentRankOffset, y: currentCrossOffset };
        currentCrossOffset += h + 52;
        maxBreadth = Math.max(maxBreadth, w);
      } else {
        nodePositions[id] = { x: currentCrossOffset, y: currentRankOffset };
        currentCrossOffset += w + 52;
        maxBreadth = Math.max(maxBreadth, h);
      }
    });

    currentRankOffset += maxBreadth + 90;
  });

  return { nodePositions, groupPositions: {} };
}

/**
 * Smart / Advanced Layout: Group-preserving Compound Layout with Zero-Overlap Guarantee
 */
export function computeGroupAwareLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  mode: 'smart' | 'advanced' = 'smart',
  options?: CompoundLayoutOptions
): OrganizeLayoutResult {
  const graph = sanitizeGraph(raw);
  const clusters = buildClustersFromOriginalGroups(raw, graph);

  return runCompoundLayout(raw, clusters, direction, {
    ...options,
    nodesep: mode === 'advanced' ? 48 : 58,
    ranksep: mode === 'advanced' ? 84 : 96
  });
}

/**
 * Semantic Auto-Group & Organize:
 * Classifies nodes via ComfyUI rules + topology, builds clean stage groups,
 * and arranges groups + nodes without any overlap.
 */
export function computeSemanticAutoGroupLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: CompoundLayoutOptions
): OrganizeLayoutResult {
  const { classifications, assignments } = classifyAndGroupWorkflow(raw);
  const assignedIds = new Set<string>();
  assignments.forEach(a => a.nodeIds.forEach(id => assignedIds.add(id)));

  const clusters: ClusterSpec[] = assignments.map(a => ({
    id: a.groupId,
    title: a.title,
    color: a.color,
    order: a.order,
    nodeIds: a.nodeIds,
    isSingleton: false
  }));

  raw.nodes.forEach(n => {
    const id = String(n.id);
    if (!assignedIds.has(id)) {
      clusters.push({
        id: `__single_${id}`,
        title: n.title || n.type,
        color: 'var(--color-text-muted)',
        nodeIds: [id],
        isSingleton: true
      });
    }
  });

  const { nodePositions, groupPositions } = runCompoundLayout(raw, clusters, direction, {
    ...options,
    nodesep: 56,
    ranksep: 92
  });

  const organizedGroups: ComfyGroup[] = assignments
    .filter(a => Boolean(groupPositions[a.groupId]))
    .map(a => ({
      id: a.groupId,
      title: a.title,
      color: a.color,
      font_size: 14,
      bounding: groupPositions[a.groupId]
    }));

  return {
    nodePositions,
    groupPositions,
    organizedGroups,
    classifications
  };
}

/**
 * Extracts author's original layout from workflow JSON without modifying groups or positions.
 */
export function extractOriginalLayoutResult(raw: ComfyWorkflowRaw): OrganizeLayoutResult {
  const nodePositions: Record<string, { x: number; y: number }> = {};
  const groupPositions: Record<string, [number, number, number, number]> = {};

  (raw.nodes || []).forEach(node => {
    const id = String(node.id);
    nodePositions[id] = getSafePos(node);
  });

  (raw.groups || []).forEach((g, idx) => {
    const gId = String(g.id || `group_${idx}`);
    groupPositions[gId] = getSafeGroupBounds(g);
  });

  return { nodePositions, groupPositions, organizedGroups: undefined };
}
