/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import dagre from 'dagre';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  MinusCircle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  ArrowRightLeft,
  ArrowUpDown
} from 'lucide-react';
import type { AgentTraceRecord, AgentTraceSpan } from '../../lib/backend/traceProtocol';
import {
  formatDuration,
  getSpanKindMeta,
  getSpanReadableLabel
} from './traceDisplayUtils';

interface TraceGraphViewProps {
  trace: AgentTraceRecord;
  selectedSpanId: string | null;
  onSelectSpan: (span: AgentTraceSpan) => void;
}

type GraphDirection = 'LR' | 'TB';

const NODE_WIDTH = 220;
const NODE_HEIGHT = 82;

interface PositionedNode {
  span: AgentTraceSpan;
  x: number;
  y: number;
}

interface PositionedEdge {
  id: string;
  sourceId: string;
  targetId: string;
  points: { x: number; y: number }[];
  isSkipped: boolean;
  isRunning: boolean;
}

function buildExecutionDag(spans: AgentTraceSpan[], direction: GraphDirection): {
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  graphWidth: number;
  graphHeight: number;
} {
  if (spans.length === 0) {
    return { nodes: [], edges: [], graphWidth: 400, graphHeight: 240 };
  }

  const g = new dagre.graphlib.Graph({ multigraph: false });
  g.setGraph({
    rankdir: direction,
    nodesep: direction === 'LR' ? 32 : 36,
    ranksep: direction === 'LR' ? 68 : 54,
    marginx: 36,
    marginy: 36
  });
  g.setDefaultEdgeLabel(() => ({}));

  const spanMap = new Map(spans.map(s => [s.spanId, s]));
  for (const s of spans) {
    g.setNode(s.spanId, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  const edgeRecords: { id: string; source: string; target: string; isSkipped: boolean; isRunning: boolean }[] = [];
  const edgeKeys = new Set<string>();

  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    const explicitDeps = (s.dependsOnSpanIds || []).filter(id => spanMap.has(id) && id !== s.spanId);
    const fallbackDeps =
      explicitDeps.length > 0
        ? explicitDeps
        : s.parentSpanId && spanMap.has(s.parentSpanId) && s.parentSpanId !== s.spanId
          ? [s.parentSpanId]
          : i > 0
            ? [spans[i - 1].spanId]
            : [];

    for (const srcId of fallbackDeps) {
      const key = `${srcId}->${s.spanId}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      g.setEdge(srcId, s.spanId);
      edgeRecords.push({
        id: key,
        source: srcId,
        target: s.spanId,
        isSkipped: s.status === 'skipped',
        isRunning: s.status === 'running'
      });
    }
  }

  dagre.layout(g);

  const nodes: PositionedNode[] = [];
  for (const s of spans) {
    const layoutNode = g.node(s.spanId) as { x?: number; y?: number } | undefined;
    nodes.push({
      span: s,
      x: (layoutNode?.x ?? NODE_WIDTH / 2) - NODE_WIDTH / 2,
      y: (layoutNode?.y ?? NODE_HEIGHT / 2) - NODE_HEIGHT / 2
    });
  }

  const edges: PositionedEdge[] = edgeRecords.map(rec => {
    const edgeData = g.edge(rec.source, rec.target) as { points?: { x: number; y: number }[] } | undefined;
    return {
      id: rec.id,
      sourceId: rec.source,
      targetId: rec.target,
      points: edgeData?.points || [],
      isSkipped: rec.isSkipped,
      isRunning: rec.isRunning
    };
  });

  const maxX = Math.max(...nodes.map(n => n.x + NODE_WIDTH), 400) + 40;
  const maxY = Math.max(...nodes.map(n => n.y + NODE_HEIGHT), 260) + 40;

  return {
    nodes,
    edges,
    graphWidth: maxX,
    graphHeight: maxY
  };
}

function buildEdgeSvgPath(
  edge: PositionedEdge,
  nodeMap: Map<string, PositionedNode>,
  direction: GraphDirection
): string {
  const src = nodeMap.get(edge.sourceId);
  const tgt = nodeMap.get(edge.targetId);
  if (!src || !tgt) return '';

  if (direction === 'LR') {
    const sx = src.x + NODE_WIDTH;
    const sy = src.y + NODE_HEIGHT / 2;
    const tx = tgt.x;
    const ty = tgt.y + NODE_HEIGHT / 2;
    const dx = Math.max(28, Math.abs(tx - sx) * 0.45);
    return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;
  }

  const sx = src.x + NODE_WIDTH / 2;
  const sy = src.y + NODE_HEIGHT;
  const tx = tgt.x + NODE_WIDTH / 2;
  const ty = tgt.y;
  const dy = Math.max(24, Math.abs(ty - sy) * 0.45);
  return `M ${sx} ${sy} C ${sx} ${sy + dy}, ${tx} ${ty - dy}, ${tx} ${ty}`;
}

export const TraceGraphView: React.FC<TraceGraphViewProps> = ({
  trace,
  selectedSpanId,
  onSelectSpan
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<GraphDirection>('LR');
  const [transform, setTransform] = useState({ x: 24, y: 24, zoom: 1 });
  const [isPanning, setIsPanning] = useState(false);

  const traceDuration = Math.max(
    1,
    trace.durationMs ??
      Math.max(...trace.spans.map(s => (s.endedAt || Date.now()) - trace.startedAt), 1)
  );

  const { nodes, edges, graphWidth, graphHeight } = useMemo(
    () => buildExecutionDag(trace.spans, direction),
    [trace.spans, direction]
  );

  const nodeMap = useMemo(
    () => new Map(nodes.map(n => [n.span.spanId, n])),
    [nodes]
  );

  const fitToViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el || nodes.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const pad = 28;
    const scaleX = (rect.width - pad * 2) / graphWidth;
    const scaleY = (rect.height - pad * 2) / graphHeight;
    const zoom = Math.max(0.45, Math.min(1.08, Math.min(scaleX, scaleY)));
    const x = Math.max(16, (rect.width - graphWidth * zoom) / 2);
    const y = Math.max(16, (rect.height - graphHeight * zoom) / 2);
    setTransform({ x, y, zoom });
  }, [graphWidth, graphHeight, nodes.length]);

  useEffect(() => {
    fitToViewport();
  }, [trace.traceId, direction, fitToViewport]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setTransform(prev => {
      const nextZoom = Math.min(1.6, Math.max(0.4, Number((prev.zoom * factor).toFixed(3))));
      return { ...prev, zoom: nextZoom };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Ignore clicks on interactive buttons or node cards
    if ((e.target as HTMLElement).closest('button')) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const originX = transform.x;
    const originY = transform.y;
    setIsPanning(true);

    const onMove = (mv: PointerEvent) => {
      setTransform(prev => ({
        ...prev,
        x: originX + (mv.clientX - startX),
        y: originY + (mv.clientY - startY)
      }));
    };

    const onUp = () => {
      setIsPanning(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      className={`relative w-full h-full overflow-hidden bg-canvas-bg select-none ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(circle, var(--canvas-grid) 1px, transparent 1px)',
        backgroundSize: '20px 20px'
      }}
    >
      {/* Floating Canvas Controls */}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 bg-surface-popover/95 border border-border-base rounded-md p-1 shadow-card">
        <button
          type="button"
          onClick={() => setDirection(prev => (prev === 'LR' ? 'TB' : 'LR'))}
          className="inline-flex items-center gap-1.5 h-6 px-2 rounded-xs text-[11px] font-medium text-text-base hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer whitespace-nowrap"
          title="切换执行图排列方向（横向流水线 / 纵向调用流）"
        >
          {direction === 'LR' ? (
            <>
              <ArrowRightLeft className="w-3 h-3 text-primary-text" />
              <span>横向流水线</span>
            </>
          ) : (
            <>
              <ArrowUpDown className="w-3 h-3 text-primary-text" />
              <span>纵向调用流</span>
            </>
          )}
        </button>

        <div className="w-px h-4 bg-border-subtle" />

        <button
          type="button"
          onClick={() =>
            setTransform(p => ({ ...p, zoom: Math.max(0.4, Number((p.zoom - 0.15).toFixed(2))) }))
          }
          className="w-6 h-6 flex items-center justify-center rounded-xs text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer"
          title="缩小"
          aria-label="缩小执行图"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono tabular-nums text-[10px] text-text-muted w-9 text-center">
          {Math.round(transform.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() =>
            setTransform(p => ({ ...p, zoom: Math.min(1.6, Number((p.zoom + 0.15).toFixed(2))) }))
          }
          className="w-6 h-6 flex items-center justify-center rounded-xs text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer"
          title="放大"
          aria-label="放大执行图"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={fitToViewport}
          className="w-6 h-6 flex items-center justify-center rounded-xs text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer"
          title="适应窗口居中显示"
          aria-label="适应窗口居中显示"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      </div>

      {/* Interactive Legend Hint */}
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-3 px-2.5 py-1 rounded-md bg-surface-popover/90 border border-border-subtle text-[10px] text-text-muted">
        <span>实线：实际执行路径</span>
        <span aria-hidden="true">·</span>
        <span>虚线淡化：路由跳过分支</span>
        <span aria-hidden="true">·</span>
        <span>点击节点查看黑盒详情</span>
      </div>

      {/* Transformed DAG Layer */}
      <div
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.zoom})`,
          transformOrigin: '0 0',
          width: `${graphWidth}px`,
          height: `${graphHeight}px`
        }}
        className="relative"
      >
        <svg
          width={graphWidth}
          height={graphHeight}
          className="absolute inset-0 pointer-events-none overflow-visible"
        >
          <defs>
            <marker
              id="trace-arrow-active"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-primary-base)" />
            </marker>
            <marker
              id="trace-arrow-muted"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-border-strong)" />
            </marker>
          </defs>

          {edges.map(edge => {
            const d = buildEdgeSvgPath(edge, nodeMap, direction);
            if (!d) return null;
            const isHighlighted =
              edge.sourceId === selectedSpanId || edge.targetId === selectedSpanId;

            return (
              <path
                key={edge.id}
                d={d}
                fill="none"
                stroke={
                  edge.isSkipped
                    ? 'var(--color-border-strong)'
                    : isHighlighted || edge.isRunning
                      ? 'var(--color-primary-base)'
                      : 'var(--color-border-strong)'
                }
                strokeWidth={isHighlighted ? 2 : 1.5}
                strokeDasharray={edge.isSkipped ? '5 4' : edge.isRunning ? '6 4' : undefined}
                strokeOpacity={edge.isSkipped ? 0.55 : 0.9}
                markerEnd={
                  isHighlighted || edge.isRunning
                    ? 'url(#trace-arrow-active)'
                    : 'url(#trace-arrow-muted)'
                }
              />
            );
          })}
        </svg>

        {nodes.map(({ span, x, y }) => {
          const isSelected = span.spanId === selectedSpanId;
          const isSkipped = span.status === 'skipped';
          const isError = span.status === 'error';
          const isRunning = span.status === 'running';
          const kindMeta = getSpanKindMeta(span.kind);
          const pct =
            span.durationMs !== undefined
              ? Math.min(100, Math.max(0, (span.durationMs / traceDuration) * 100))
              : 0;

          return (
            <button
              key={span.spanId}
              type="button"
              onClick={() => onSelectSpan(span)}
              style={{
                left: `${x}px`,
                top: `${y}px`,
                width: `${NODE_WIDTH}px`,
                height: `${NODE_HEIGHT}px`
              }}
              className={`absolute text-left rounded-lg border px-3 py-2 flex flex-col justify-between transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-surface-card border-primary-border ring-2 ring-focus-ring shadow-card'
                  : isError
                    ? 'bg-surface-card border-status-danger-border hover:border-status-danger-base shadow-card'
                    : isSkipped
                      ? 'bg-surface-sunken/70 border-dashed border-border-base opacity-65 hover:opacity-100'
                      : 'bg-surface-card border-border-base hover:border-border-strong shadow-card'
              }`}
            >
              {/* Top Status & Timing Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 text-primary-text animate-spin shrink-0" />
                  ) : isError ? (
                    <AlertCircle className="w-3.5 h-3.5 text-status-danger-text shrink-0" />
                  ) : isSkipped ? (
                    <MinusCircle className="w-3.5 h-3.5 text-text-subtle shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text shrink-0" />
                  )}
                  <span className={`text-[10px] font-medium truncate ${kindMeta.accentTextClass}`}>
                    {kindMeta.label}
                  </span>
                </div>

                <span className="font-mono tabular-nums text-[10px] text-text-muted shrink-0">
                  {isRunning
                    ? '执行中'
                    : isSkipped
                      ? '已跳过'
                      : formatDuration(span.durationMs)}
                </span>
              </div>

              {/* Main Human Title & Technical Identifier */}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-text-strong truncate leading-tight">
                  {getSpanReadableLabel(span)}
                </div>
                <div className="font-mono text-[10px] text-text-subtle truncate mt-0.5">
                  {span.name}
                </div>
              </div>

              {/* Micro Latency Share Progress Line */}
              <div className="h-1 w-full bg-surface-sunken rounded-full overflow-hidden">
                <div
                  style={{ width: `${isSkipped ? 0 : Math.max(pct, span.durationMs ? 2 : 0)}%` }}
                  className={`h-full rounded-full ${
                    isError ? 'bg-status-danger-base' : kindMeta.barClass
                  }`}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
