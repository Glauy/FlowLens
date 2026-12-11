/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Expand, FolderOpen } from 'lucide-react';
import type { ComfyNode, ComfyNodeInput, ComfyNodeOutput } from '../../../types/workflow';
import { getSlotColor } from '../../../utils/theme';
import type { CanvasLodTier } from '../canvasViewportUtils';

const NODE_WIDGET_LABEL_MAP: Record<string, string[]> = {
  KSampler: ['seed', 'mode', 'steps', 'cfg', 'sampler', 'scheduler', 'denoise'],
  KSamplerAdvanced: ['noise', 'seed', 'mode', 'steps', 'cfg', 'sampler', 'scheduler', 'start', 'end'],
  EmptyLatentImage: ['width', 'height', 'batch'],
  EmptySD3LatentImage: ['width', 'height', 'batch'],
  CheckpointLoaderSimple: ['ckpt'],
  UNETLoader: ['unet', 'dtype'],
  CLIPLoader: ['clip', 'type'],
  DualCLIPLoader: ['clip_1', 'clip_2', 'type'],
  VAELoader: ['vae'],
  LoraLoader: ['lora', 'model', 'clip'],
  LoraLoaderModelOnly: ['lora', 'strength'],
  FluxGuidance: ['guidance'],
  ModelSamplingFlux: ['max_shift', 'base_shift', 'width', 'height'],
  ModelSamplingAuraFlow: ['shift'],
  ImageScale: ['method', 'width', 'height', 'crop'],
  SaveImage: ['prefix']
};

function isFileLikeWidgetValue(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const lower = val.toLowerCase().trim();
  return (
    lower.endsWith('.safetensors') ||
    lower.endsWith('.ckpt') ||
    lower.endsWith('.pt') ||
    lower.endsWith('.pth') ||
    lower.endsWith('.bin') ||
    lower.endsWith('.gguf') ||
    lower.endsWith('.onnx') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp')
  );
}

interface NodePortsAndWidgetsProps {
  idStr: string;
  node: ComfyNode;
  subgraphId: string;
  isSubgraphCard: boolean;
  isNativeSubgraph: boolean;
  lodTier?: CanvasLodTier;
  visibleInputs: Array<{ port: ComfyNodeInput; rawIndex: number }>;
  visibleOutputs: Array<{ port: ComfyNodeOutput; rawIndex: number }>;
  hiddenPortsTotal: number;
  hasVisiblePorts: boolean;
  hasVisibleWidgets: boolean;
  hasMatchedAssetOrMedia: boolean;
  isCustomResized?: boolean;
  widgets: unknown[];
  onPortClick?: (nodeId: string, slotIndex: number, isInput: boolean) => void;
  onEnterSubgraph?: (subgraphId: string) => void;
  onExpandSubgraph?: (subgraphId: string) => void;
}

export const NodePortsAndWidgets: React.FC<NodePortsAndWidgetsProps> = ({
  idStr,
  node,
  subgraphId,
  isSubgraphCard,
  isNativeSubgraph,
  lodTier = 'detail',
  visibleInputs,
  visibleOutputs,
  hiddenPortsTotal,
  hasVisiblePorts,
  hasVisibleWidgets,
  hasMatchedAssetOrMedia,
  isCustomResized = false,
  widgets,
  onPortClick,
  onEnterSubgraph,
  onExpandSubgraph
}) => {
  const [copiedWidgetIdx, setCopiedWidgetIdx] = useState<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isCompact = lodTier === 'compact';

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const { promptEntries, fileEntries, scalarEntries } = useMemo(() => {
    const prompts: Array<{ idx: number; val: string }> = [];
    const files: Array<{ idx: number; val: string }> = [];
    const scalars: Array<{ idx: number; label: string; val: string }> = [];
    // API-format imports carry the exact input names; prefer them over type heuristics.
    const knownLabels =
      node.api_widget_names && node.api_widget_names.length > 0
        ? node.api_widget_names
        : NODE_WIDGET_LABEL_MAP[node.type] || [];

    widgets.forEach((val, idx) => {
      if (val === null || val === undefined) return;
      if (isFileLikeWidgetValue(val)) {
        files.push({ idx, val });
        return;
      }
      if (typeof val === 'string' && val.length > 25) {
        prompts.push({ idx, val });
        return;
      }
      const label = knownLabels[idx] || `p${idx}`;
      scalars.push({ idx, label, val: String(val) });
    });

    return { promptEntries: prompts, fileEntries: files, scalarEntries: scalars };
  }, [widgets, node.type, node.api_widget_names]);

  return (
    <>
      {hasVisiblePorts ? (
        <div className="flex justify-between items-start gap-2">
          <div className="flex-1 flex flex-col min-w-0">
            {visibleInputs.map(({ port: inp, rawIndex }) => (
              <div
                key={rawIndex}
                className="h-6 flex items-center gap-1.5 relative -ml-3.5 group cursor-pointer"
                onClick={e => {
                  e.stopPropagation();
                  onPortClick?.(idStr, rawIndex, true);
                }}
                title={`${inp.name} (${inp.type}) - 点击跳转溯源至上游节点`}
              >
                <div
                  className="w-3 h-3 rounded-full ring-2 ring-[var(--canvas-node-bg)] shadow-[0_0_0_1px_rgba(15,23,42,0.18)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.18)] shrink-0 group-hover:scale-125 transition-transform"
                  style={{ backgroundColor: getSlotColor(inp.type) }}
                />
                <span className="text-[11px] font-medium text-text-muted group-hover:text-text-strong truncate leading-none transition-colors">
                  {inp.name}
                </span>
              </div>
            ))}
          </div>

          <div className="flex-1 flex flex-col items-end min-w-0">
            {visibleOutputs.map(({ port: out, rawIndex }) => (
              <div
                key={rawIndex}
                className="h-6 flex items-center justify-end gap-1.5 relative -mr-3.5 group cursor-pointer"
                onClick={e => {
                  e.stopPropagation();
                  onPortClick?.(idStr, rawIndex, false);
                }}
                title={`${out.name} (${out.type}) - 点击跳转至下游目标节点`}
              >
                <span className="text-[11px] font-medium text-text-muted group-hover:text-text-strong truncate text-right leading-none transition-colors">
                  {out.name}
                </span>
                <div
                  className="w-3 h-3 rounded-full ring-2 ring-[var(--canvas-node-bg)] shadow-[0_0_0_1px_rgba(15,23,42,0.18)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.18)] shrink-0 group-hover:scale-125 transition-transform"
                  style={{ backgroundColor: getSlotColor(out.type) }}
                />
              </div>
            ))}
          </div>
        </div>
      ) : !hasVisibleWidgets && !hasMatchedAssetOrMedia && !isSubgraphCard ? (
        <div className="py-1 text-center text-[10px] text-text-subtle">
          {hiddenPortsTotal > 0 ? `已隐藏 ${hiddenPortsTotal} 个未连接端口` : '无连接端口'}
        </div>
      ) : null}

      {(isSubgraphCard || isNativeSubgraph) && (
        <div className={`${hasVisiblePorts ? 'mt-2 pt-2 border-t border-[var(--canvas-node-slot-border)]' : ''} space-y-2`}>
          {isSubgraphCard && (
            <div className="bg-[var(--canvas-node-slot-bg)] border border-[var(--canvas-node-slot-border)] rounded-md px-2.5 py-1.5 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-text-muted">
                <span>已封装内部节点</span>
                <span className="font-mono tabular-nums text-text-strong font-semibold">
                  {Number(node.properties?.memberCount || 0)} 个
                </span>
              </div>
              {!isCompact &&
                Array.isArray(node.properties?.summaryItems) &&
                (node.properties?.summaryItems as string[]).length > 0 && (
                  <div className="text-[10px] font-mono text-text-muted truncate">
                    {(node.properties?.summaryItems as string[]).slice(0, 3).join(' · ')}
                    {(node.properties?.summaryItems as string[]).length > 3
                      ? ` +${(node.properties?.summaryItems as string[]).length - 3}`
                      : ''}
                  </div>
                )}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {onEnterSubgraph && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onEnterSubgraph(subgraphId);
                }}
                className="flex-1 flex items-center justify-center gap-1 py-1 px-2 rounded-md bg-primary-soft hover:bg-primary-hover/15 border border-primary-border text-primary-text text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title="下钻进入该子图内部查看节点细节"
              >
                <FolderOpen className="w-3 h-3 shrink-0" />
                <span>进入子图</span>
              </button>
            )}
            {isSubgraphCard && onExpandSubgraph && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onExpandSubgraph(subgraphId);
                }}
                className="flex items-center justify-center gap-1 py-1 px-2 rounded-md bg-[var(--canvas-node-slot-bg)] hover:bg-state-hover border border-[var(--canvas-node-slot-border)] text-text-muted hover:text-text-strong text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                title="在当前主画布展开显示内部节点"
              >
                <Expand className="w-3 h-3 shrink-0" />
                <span>展开</span>
              </button>
            )}
          </div>
        </div>
      )}

      {hasVisibleWidgets && (
        <div className={`${hasVisiblePorts ? 'mt-2 pt-2 border-t border-[var(--canvas-node-slot-border)]' : ''} space-y-1.5`}>
          {promptEntries.map(({ idx, val }) => (
            <div key={idx} className="relative group/prompt">
              <div
                className={`text-[11px] text-text-base bg-[var(--canvas-node-slot-bg)] px-2.5 py-2 pr-7 rounded-md border border-[var(--canvas-node-slot-border)] font-sans leading-relaxed ${
                  isCustomResized ? 'max-h-64 overflow-y-auto whitespace-pre-wrap break-words' : 'line-clamp-3'
                }`}
                title={val}
              >
                {val}
              </div>
              {!isCompact && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    navigator.clipboard.writeText(String(val)).catch(() => {});
                    setCopiedWidgetIdx(idx);
                    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = window.setTimeout(() => setCopiedWidgetIdx(null), 1500);
                  }}
                  className="opacity-0 group-hover/prompt:opacity-100 focus-visible:opacity-100 absolute top-1.5 right-1.5 p-1 bg-[var(--canvas-node-bg)] hover:bg-state-hover border border-[var(--canvas-node-slot-border)] text-text-muted hover:text-text-strong rounded-sm text-[10px] cursor-pointer transition-opacity"
                  title="复制此段提示词文本"
                >
                  {copiedWidgetIdx === idx ? <Check className="w-3 h-3 text-status-success-text" /> : <Copy className="w-3 h-3" />}
                </button>
              )}
            </div>
          ))}

          {fileEntries.map(({ idx, val }) => (
            <div
              key={idx}
              className="text-[10px] font-mono text-text-strong bg-[var(--canvas-node-slot-bg)] px-2.5 py-1 rounded-md border border-[var(--canvas-node-slot-border)] truncate flex items-center gap-1.5"
              title={val}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-primary-text shrink-0" />
              <span className="truncate">{val}</span>
            </div>
          ))}

          {scalarEntries.length > 0 && (
            <div
              className={`rounded-md bg-[var(--canvas-node-slot-bg)] border border-[var(--canvas-node-slot-border)] px-2 py-1 ${
                scalarEntries.length === 1 ? 'flex items-center justify-between gap-2' : 'grid grid-cols-2 gap-x-2.5 gap-y-0.5'
              }`}
            >
              {(isCompact ? scalarEntries.slice(0, 4) : scalarEntries).map(({ idx, label, val }) => (
                <div key={idx} className="flex items-center justify-between gap-1.5 min-w-0 py-0.5">
                  <span className="text-[10px] text-text-subtle truncate">{label}</span>
                  <span className="text-[10px] font-mono tabular-nums font-medium text-text-strong truncate text-right" title={val}>
                    {val}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
};
