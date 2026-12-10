/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw, LayoutDirection } from '../../../types/workflow';
import { DEFAULT_CANVAS_SETTINGS } from '../../../types/canvasSettings';
import { getEffectiveNodeDimensions } from '../../../utils/graphGeometry';
import { OrganizeLayoutResult } from '../organizerTypes';
import {
  buildClustersFromOriginalGroups,
  ClusterBox,
  ClusterSpec,
  CompoundLayoutOptions,
  resolveClusterOverlaps,
  safeDagreLayout,
  sanitizeGraph
} from './layoutPrimitives';

/**
 * Two-Level Compound Graph Layout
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

  const collapsedSet = new Set(options?.collapsedNodeIds || []);
  const nodeSizeMap = new Map<string, [number, number]>();
  graph.nodes.forEach(n => {
    const id = String(n.id);
    nodeSizeMap.set(
      id,
      getEffectiveNodeDimensions(n, {
        hideUnconnectedPorts: hideUnconnected,
        connectedPorts: graph.connectedPortsMap.get(id),
        overrideSize: options?.nodeSizes?.[id],
        collapsed: collapsedSet.has(id)
      })
    );
  });

  const nodeToClusterId = new Map<string, string>();
  clusters.forEach(c => c.nodeIds.forEach(nid => nodeToClusterId.set(nid, c.id)));

  const clusterBoxes: ClusterBox[] = [];
  const intraPadX = 28;
  const intraPadTop = 48;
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

    let localPos: Record<string, { x: number; y: number }>;
    if (intraEdges.length === 0 && intraNodes.length >= 5) {
      localPos = {};
      const cellGapX = 44;
      const cellGapY = 38;
      if (direction === 'LR') {
        const cols = intraNodes.length >= 9 ? 3 : 2;
        const rows = Math.ceil(intraNodes.length / cols);
        const colWidths = new Array(cols).fill(0);
        const rowHeights = new Array(rows).fill(0);
        intraNodes.forEach((n, idx) => {
          const r = idx % rows;
          const c = Math.floor(idx / rows);
          colWidths[c] = Math.max(colWidths[c], n.width);
          rowHeights[r] = Math.max(rowHeights[r], n.height);
        });
        const colX = [0];
        for (let c = 1; c < cols; c++) colX.push(colX[c - 1] + colWidths[c - 1] + cellGapX);
        const rowY = [0];
        for (let r = 1; r < rows; r++) rowY.push(rowY[r - 1] + rowHeights[r - 1] + cellGapY);
        intraNodes.forEach((n, idx) => {
          localPos[n.id] = { x: colX[Math.floor(idx / rows)], y: rowY[idx % rows] };
        });
      } else {
        const rows = intraNodes.length >= 9 ? 3 : 2;
        const cols = Math.ceil(intraNodes.length / rows);
        const colWidths = new Array(cols).fill(0);
        const rowHeights = new Array(rows).fill(0);
        intraNodes.forEach((n, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          colWidths[c] = Math.max(colWidths[c], n.width);
          rowHeights[r] = Math.max(rowHeights[r], n.height);
        });
        const colX = [0];
        for (let c = 1; c < cols; c++) colX.push(colX[c - 1] + colWidths[c - 1] + cellGapX);
        const rowY = [0];
        for (let r = 1; r < rows; r++) rowY.push(rowY[r - 1] + rowHeights[r - 1] + cellGapY);
        intraNodes.forEach((n, idx) => {
          localPos[n.id] = { x: colX[idx % cols], y: rowY[Math.floor(idx / cols)] };
        });
      }
    } else {
      localPos = safeDagreLayout(intraNodes, intraEdges, direction, 42, 68);
    }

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

  const orderedGroups = clusterBoxes
    .filter(b => !b.spec.isSingleton && typeof b.spec.order === 'number' && b.spec.order > 0)
    .sort((a, b) => (a.spec.order || 0) - (b.spec.order || 0));

  for (let i = 0; i < orderedGroups.length - 1; i++) {
    const a = orderedGroups[i].spec.id;
    const b = orderedGroups[i + 1].spec.id;
    if (!clusterEdgeCount.has(`${b}->${a}`)) {
      clusterEdges.push({ from: a, to: b, weight: 1 });
    }
  }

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

  if (isolatedBoxes.length > 0) {
    if (direction === 'LR') {
      const maxRowWidth = Math.max(1400, maxX - 60);
      let isoX = 60;
      let isoY = maxY + 76;
      let rowMaxH = 0;
      isolatedBoxes.forEach(b => {
        if (isoX > 60 && isoX + b.width > 60 + maxRowWidth) {
          isoX = 60;
          isoY += rowMaxH + 44;
          rowMaxH = 0;
        }
        b.x = isoX;
        b.y = isoY;
        isoX += b.width + 48;
        rowMaxH = Math.max(rowMaxH, b.height);
      });
    } else {
      const maxColHeight = Math.max(1000, maxY - 60);
      let isoX = maxX + 80;
      let isoY = 60;
      let colMaxW = 0;
      isolatedBoxes.forEach(b => {
        if (isoY > 60 && isoY + b.height > 60 + maxColHeight) {
          isoY = 60;
          isoX += colMaxW + 48;
          colMaxW = 0;
        }
        b.x = isoX;
        b.y = isoY;
        isoY += b.height + 44;
        colMaxW = Math.max(colMaxW, b.width);
      });
    }
  }

  resolveClusterOverlaps(clusterBoxes, direction);

  const nodePositions: Record<string, { x: number; y: number }> = {};
  const groupPositions: Record<string, [number, number, number, number]> = {};

  for (const box of clusterBoxes) {
    const bx = Math.round(box.x);
    const by = Math.round(box.y);

    for (const nid of box.spec.nodeIds) {
      const off = box.localOffsets[nid] || { x: 0, y: 0 };
      nodePositions[nid] = { x: bx + off.x, y: by + off.y };
    }

    if (!box.spec.isSingleton) {
      groupPositions[box.spec.id] = [bx, by, box.width, box.height];
    }
  }

  return { nodePositions, groupPositions };
}

/**
 * Kahn-based Cycle-Safe Topological Quick Layout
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

  graph.nodes.forEach(n => {
    const id = String(n.id);
    if (!rank.has(id)) rank.set(id, 0);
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

    const collapsedSet = new Set(options?.collapsedNodeIds || []);
    nodeIds.forEach(id => {
      const node = graph.nodeMap.get(id)!;
      const [w, h] = getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts: hideUnconnected,
        connectedPorts: graph.connectedPortsMap.get(id),
        overrideSize: options?.nodeSizes?.[id],
        collapsed: collapsedSet.has(id)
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
