/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import {
  ComfyNode,
  ComfyWorkflowRaw,
  ComfyWorkflowTopologyDigest,
  ComfyWorkflowTopologyDigestNode,
  getNodeDimensions
} from '../../types/workflow';

interface MiniNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  accentVar: string;
}

interface MiniGroup {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface MiniEdge {
  id: string;
  d: string;
}

interface ParsedMiniGraph {
  nodes: MiniNode[];
  groups: MiniGroup[];
  edges: MiniEdge[];
  isEmpty: boolean;
}

const MINI_GRAPH_CACHE = new Map<string, ParsedMiniGraph>();

function resolveNodeAccentVar(node: ComfyNode | ComfyWorkflowTopologyDigestNode): string {
  const t = `${node.type || ''} ${node.title || ''}`.toLowerCase();
  if (t.includes('checkpoint') || t.includes('unet') || t.includes('diffusionmodel') || t.includes('loader')) {
    return 'var(--canvas-header-checkpoint)';
  }
  if (t.includes('lora')) return 'var(--canvas-header-lora)';
  if (t.includes('clip') || t.includes('prompt') || t.includes('textencode')) {
    return 'var(--canvas-header-clip)';
  }
  if (t.includes('sampler') || t.includes('guider')) return 'var(--canvas-header-sampler)';
  if (t.includes('vae')) return 'var(--canvas-header-vae)';
  if (t.includes('latent')) return 'var(--canvas-header-latent)';
  if (t.includes('save') || t.includes('preview') || t.includes('output')) {
    return 'var(--canvas-header-output)';
  }
  if (t.includes('controlnet') || t.includes('mask') || t.includes('inpaint')) {
    return 'var(--canvas-header-controlnet)';
  }
  if (t.includes('video') || t.includes('wan') || t.includes('vhs')) {
    return 'var(--canvas-header-video)';
  }
  return 'var(--canvas-header-default)';
}

function buildMiniGraph(
  cacheKey: string,
  rawJson: string | undefined,
  topologyDigest: ComfyWorkflowTopologyDigest | undefined,
  viewW: number,
  viewH: number,
  padX: number,
  padY: number
): ParsedMiniGraph {
  const fullKey = `${cacheKey}:${viewW}x${viewH}`;
  const cached = MINI_GRAPH_CACHE.get(fullKey);
  if (cached) return cached;

  const emptyResult: ParsedMiniGraph = { nodes: [], groups: [], edges: [], isEmpty: true };

  let parsed: {
    nodes?: (ComfyNode | ComfyWorkflowTopologyDigestNode)[];
    links?: ComfyWorkflowRaw['links'];
    groups?: ComfyWorkflowRaw['groups'];
  } | null = topologyDigest || null;

  if (!parsed && rawJson) {
    try {
      parsed = JSON.parse(rawJson) as ComfyWorkflowRaw;
    } catch {
      return emptyResult;
    }
  }

  if (!parsed) return emptyResult;

  const rawNodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
  if (rawNodes.length === 0) {
    MINI_GRAPH_CACHE.set(fullKey, emptyResult);
    return emptyResult;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const nodeBounds = rawNodes.map(n => {
    const x = Array.isArray(n.pos) ? Number(n.pos[0]) || 0 : 0;
    const y = Array.isArray(n.pos) ? Number(n.pos[1]) || 0 : 0;
    const [w, h] = getNodeDimensions(n as ComfyNode);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
    return { node: n, x, y, w, h };
  });

  const rawGroups = Array.isArray(parsed.groups) ? parsed.groups : [];
  for (const g of rawGroups) {
    if (!Array.isArray(g.bounding) || g.bounding.length < 4) continue;
    const [gx, gy, gw, gh] = g.bounding;
    if (!Number.isFinite(gx) || !Number.isFinite(gy) || gw <= 0 || gh <= 0) continue;
    if (gx < minX) minX = gx;
    if (gy < minY) minY = gy;
    if (gx + gw > maxX) maxX = gx + gw;
    if (gy + gh > maxY) maxY = gy + gh;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const availW = Math.max(1, viewW - padX * 2);
  const availH = Math.max(1, viewH - padY * 2);
  const scale = Math.min(availW / spanX, availH / spanY);

  const offsetX = padX + (availW - spanX * scale) / 2;
  const offsetY = padY + (availH - spanY * scale) / 2;

  const mapX = (v: number) => offsetX + (v - minX) * scale;
  const mapY = (v: number) => offsetY + (v - minY) * scale;

  const minNodeW = viewW < 100 ? 4 : 9;
  const minNodeH = viewW < 100 ? 3 : 6;

  const nodeMap = new Map<string, MiniNode>();
  const nodes: MiniNode[] = nodeBounds.map(({ node, x, y, w, h }) => {
    const mw = Math.max(minNodeW, Math.min(viewW * 0.28, w * scale));
    const mh = Math.max(minNodeH, Math.min(viewH * 0.34, h * scale));
    const mini: MiniNode = {
      id: String(node.id),
      x: mapX(x),
      y: mapY(y),
      w: mw,
      h: mh,
      accentVar: resolveNodeAccentVar(node)
    };
    nodeMap.set(mini.id, mini);
    return mini;
  });

  const groups: MiniGroup[] = rawGroups
    .filter(g => Array.isArray(g.bounding) && g.bounding.length >= 4 && g.bounding[2] > 0 && g.bounding[3] > 0)
    .slice(0, 16)
    .map(g => ({
      x: mapX(g.bounding[0]),
      y: mapY(g.bounding[1]),
      w: Math.max(8, g.bounding[2] * scale),
      h: Math.max(8, g.bounding[3] * scale)
    }));

  const rawLinks = Array.isArray(parsed.links) ? parsed.links : [];
  const edges: MiniEdge[] = [];
  const edgeLimit = viewW < 100 ? 40 : 120;

  for (let i = 0; i < rawLinks.length && edges.length < edgeLimit; i++) {
    const link = rawLinks[i];
    if (!Array.isArray(link) || link.length < 5) continue;
    const src = nodeMap.get(String(link[1]));
    const dst = nodeMap.get(String(link[3]));
    if (!src || !dst) continue;
    const x1 = src.x + src.w;
    const y1 = src.y + src.h * 0.5;
    const x2 = dst.x;
    const y2 = dst.y + dst.h * 0.5;
    const dx = Math.max(8, Math.abs(x2 - x1) * 0.45);
    edges.push({
      id: `${link[0]}_${i}`,
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
    });
  }

  const result: ParsedMiniGraph = { nodes, groups, edges, isEmpty: false };
  if (MINI_GRAPH_CACHE.size > 160) {
    MINI_GRAPH_CACHE.clear();
  }
  MINI_GRAPH_CACHE.set(fullKey, result);
  return result;
}

interface WorkflowTopologyPreviewProps {
  workflowId: string;
  updatedAt: number;
  rawJson?: string;
  topologyDigest?: ComfyWorkflowTopologyDigest;
  variant?: 'card' | 'compact';
}

export const WorkflowTopologyPreview: React.FC<WorkflowTopologyPreviewProps> = ({
  workflowId,
  updatedAt,
  rawJson,
  topologyDigest,
  variant = 'card'
}) => {
  const isCompact = variant === 'compact';
  const viewW = isCompact ? 64 : 320;
  const viewH = isCompact ? 42 : 160;
  const padX = isCompact ? 6 : 24;
  const padY = isCompact ? 5 : 20;

  const graph = useMemo(
    () => buildMiniGraph(`${workflowId}:${updatedAt}`, rawJson, topologyDigest, viewW, viewH, padX, padY),
    [workflowId, updatedAt, rawJson, topologyDigest, viewW, viewH, padX, padY]
  );

  const patternId = `topo-grid-${workflowId.replace(/[^a-zA-Z0-9_-]/g, '')}-${variant}`;

  if (graph.isEmpty) {
    return (
      <div className="w-full h-full bg-[var(--canvas-bg)] flex items-center justify-center relative overflow-hidden">
        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          className="w-full h-full block"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id={patternId}
              width={isCompact ? 8 : 14}
              height={isCompact ? 8 : 14}
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx={isCompact ? 4 : 7}
                cy={isCompact ? 4 : 7}
                r={isCompact ? 0.6 : 0.85}
                fill="var(--canvas-grid)"
              />
            </pattern>
          </defs>
          <rect width={viewW} height={viewH} fill={`url(#${patternId})`} />
          {!isCompact && (
            <g opacity="0.65">
              <rect
                x="84"
                y="62"
                width="48"
                height="34"
                rx="4"
                fill="var(--color-surface-card)"
                stroke="var(--color-border-strong)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <path
                d="M 132 79 C 154 79, 166 79, 188 79"
                fill="none"
                stroke="var(--color-border-strong)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <rect
                x="188"
                y="62"
                width="48"
                height="34"
                rx="4"
                fill="var(--color-surface-card)"
                stroke="var(--color-border-strong)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            </g>
          )}
        </svg>
        {!isCompact && (
          <span className="absolute bottom-2.5 text-[11px] text-text-subtle font-medium">
            空白画布
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-[var(--canvas-bg)] relative overflow-hidden">
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        className="w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={patternId}
            width={isCompact ? 8 : 14}
            height={isCompact ? 8 : 14}
            patternUnits="userSpaceOnUse"
          >
            <circle
              cx={isCompact ? 4 : 7}
              cy={isCompact ? 4 : 7}
              r={isCompact ? 0.55 : 0.85}
              fill="var(--canvas-grid)"
            />
          </pattern>
        </defs>

        <rect width={viewW} height={viewH} fill={`url(#${patternId})`} />

        {/* Subtle group containers */}
        {!isCompact &&
          graph.groups.map((g, idx) => (
            <rect
              key={idx}
              x={g.x}
              y={g.y}
              width={g.w}
              height={g.h}
              rx="4"
              fill="var(--canvas-group-bg)"
              stroke="var(--canvas-group-border)"
              strokeWidth="0.75"
            />
          ))}

        {/* Bezier flow wires */}
        <g fill="none" stroke="var(--color-border-strong)" strokeOpacity={isCompact ? '0.65' : '0.78'}>
          {graph.edges.map(edge => (
            <path key={edge.id} d={edge.d} strokeWidth={isCompact ? 0.85 : 1.05} />
          ))}
        </g>

        {/* Precision mini nodes with semantic top header accent */}
        {graph.nodes.map(node => {
          const headerH = isCompact ? Math.min(2, node.h * 0.4) : Math.min(3.5, Math.max(2, node.h * 0.28));
          const r = isCompact ? 1 : 2;
          return (
            <g key={node.id}>
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={r}
                fill="var(--canvas-node-bg)"
                stroke="var(--canvas-node-border)"
                strokeWidth={isCompact ? 0.65 : 0.8}
              />
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={headerH}
                rx={r}
                fill={node.accentVar}
                fillOpacity="0.88"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};
