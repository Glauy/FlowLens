/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { ComfyNode, getNodeDimensions, AssetRecord, WorkflowAssetRecord } from '../../types/workflow';
import { getSlotColor, getNodeHeaderColor } from '../../utils/theme';
import { isNodeBindable, isWidgetBindable } from '../../utils/nodeCandidateUtils';
import { getVisibleNodePorts, NodeConnectedPorts } from '../../utils/graphGeometry';
import {
  Image as ImageIcon,
  Music,
  Video as VideoIcon,
  Play,
  Pause,
  Maximize2,
  Copy,
  Check,
  Plus,
  Volume2,
  Package,
  FolderOpen,
  Expand
} from 'lucide-react';

interface NodeViewProps {
  node: ComfyNode;
  position: { x: number; y: number };
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed?: boolean;
  assets?: AssetRecord[];
  workflowAssetLinks?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onSelect: (nodeId: string, isShift: boolean) => void;
  onMouseDown: (e: React.MouseEvent, nodeId: string) => void;
  onDoubleClick: (nodeId: string) => void;
  onBindAsset?: (node: ComfyNode) => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
  simStatus?: 'idle' | 'running' | 'completed' | 'pending' | 'queued' | 'pruned' | 'bypassed';
  simProgress?: number;
  simStageLabel?: string;
  isFinderHighlighted?: boolean;
  isWireHovered?: boolean;
  hideUnconnectedPorts?: boolean;
  connectedPorts?: NodeConnectedPorts;
  onPortClick?: (nodeId: string, slotIndex: number, isInput: boolean) => void;
  isNativeSubgraph?: boolean;
  onEnterSubgraph?: (subgraphId: string) => void;
  onExpandSubgraph?: (subgraphId: string) => void;
}

export const NodeView: React.FC<NodeViewProps> = ({
  node,
  position,
  isSelected,
  isUpstream,
  isDownstream,
  isDimmed = false,
  isFinderHighlighted = false,
  isWireHovered = false,
  hideUnconnectedPorts = false,
  connectedPorts,
  simStatus = 'idle',
  simProgress = 0,
  simStageLabel,
  assets = [],
  workflowAssetLinks = [],
  onSelect,
  onMouseDown,
  onDoubleClick,
  onBindAsset,
  onPreviewAsset,
  onPortClick,
  isNativeSubgraph = false,
  onEnterSubgraph,
  onExpandSubgraph
}) => {
  const idStr = String(node.id);
  const isSubgraphCard = node.type === 'Subgraph';
  const isBoundaryProxy = node.type === 'SubgraphInput' || node.type === 'SubgraphOutput';
  const subgraphId = String(node.properties?.subgraphId || idStr);
  const [rawWidth] = getNodeDimensions(node);
  const width = isSubgraphCard ? Math.max(276, rawWidth) : rawWidth;
  const headerAccent =
    (isSubgraphCard && typeof node.properties?.subgraphColor === 'string' && node.properties.subgraphColor) ||
    getNodeHeaderColor(node.type);

  // Audio Playback State
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Per-widget Prompt Copy State (prevents multiple prompt boxes highlighting together)
  const [copiedWidgetIdx, setCopiedWidgetIdx] = useState<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  // Strictly check whether this node is a media-capable node
  // Non-media nodes (KSampler, LoRA, Cache, VAE, CLIP, etc.) can NEVER display or bind assets
  const isMediaNode = isNodeBindable(node);

  // 1. Explicitly bound asset to this node (Absolute highest priority - only for media nodes)
  const explicitBoundAsset = React.useMemo(() => {
    if (!isMediaNode || !workflowAssetLinks || workflowAssetLinks.length === 0) return null;
    const match = workflowAssetLinks.find(
      item => item.link.nodeId !== undefined && item.link.nodeId !== null && String(item.link.nodeId) === idStr
    );
    return match ? match.asset : null;
  }, [isMediaNode, workflowAssetLinks, idStr]);

  // Match asset to this node - STRICTLY restricted to media-capable nodes
  const matchedAsset = React.useMemo(() => {
    // Non-media nodes (KSampler, LoRA, Cache, VAE, etc.) MUST NEVER match or display assets!
    if (!isMediaNode) return null;

    if (explicitBoundAsset) return explicitBoundAsset;
    if (!assets || assets.length === 0) return null;

    const title = (node.title || '').toLowerCase();
    const type = (node.type || '').toLowerCase();

    // 2. Direct widget filename match on bindable widgets ONLY
    const widgets = node.widgets_values || [];
    for (let idx = 0; idx < widgets.length; idx++) {
      const w = widgets[idx];
      if (typeof w === 'string' && isWidgetBindable(w, idx, node)) {
        const wClean = w.trim().toLowerCase();
        const wBase = wClean.replace(/\.[^/.]+$/, '');
        for (const asset of assets) {
          const aName = asset.name.toLowerCase();
          const aBase = aName.replace(/\.[^/.]+$/, '');
          // Exact or precise base name match (min length 4 to avoid accidental substring matches)
          if (wClean === aName || wBase === aBase || (wBase.length >= 4 && aName.includes(wBase))) {
            return asset;
          }
        }
      }
    }

    // 3. Pose / Portrait / Reference nodes (e.g. "真人参考图 image 2 #4", "姿势图库 image 1 #2")
    if (title.includes('真人') || title.includes('参考图') || title.includes('image 2') || title.includes('face') || title.includes('portrait')) {
      const face = assets.find(a =>
        a.id.includes('pose_model') ||
        a.name.includes('真人') ||
        a.name.includes('Portrait') ||
        a.type === 'reference' ||
        a.id.includes('pulid')
      );
      if (face) return face;
    }

    if (title.includes('姿势') || title.includes('线稿') || title.includes('sketch') || title.includes('lineart') || type.includes('pose') || type.includes('gallery')) {
      const sketch = assets.find(a =>
        a.id.includes('pose_sketch') ||
        a.name.includes('姿势') ||
        a.name.includes('线稿') ||
        a.type === 'input'
      );
      if (sketch) return sketch;
    }

    // 4. Audio nodes
    if (type.includes('audio') || title.includes('音频') || title.includes('sound') || title.includes('music')) {
      const audioAsset = assets.find(a => a.type === 'audio' || a.mimeType.startsWith('audio/'));
      if (audioAsset) return audioAsset;
    }

    // 5. Video nodes
    if (type.includes('video') || title.includes('视频') || type.includes('animatediff')) {
      const vidAsset = assets.find(a => a.type === 'video' || a.mimeType.startsWith('video/'));
      if (vidAsset) return vidAsset;
    }

    // 6. Output / Save nodes
    if (type.includes('save') || type.includes('preview') || title.includes('输出') || title.includes('output') || title.includes('最终')) {
      const outAsset = assets.find(a => a.type === 'cover' || a.type === 'showcase' || a.type === 'output');
      if (outAsset) return outAsset;
    }

    // 7. Generic LoadImage fallback ONLY for actual image loaders
    if (type === 'loadimage' || type === 'loadimagemask' || type.includes('loadimage')) {
      const inputAsset = assets.find(a => a.type === 'reference' || a.type === 'input') || assets[0];
      if (inputAsset) return inputAsset;
    }

    return null;
  }, [isMediaNode, explicitBoundAsset, node, assets]);

  const isReroute = node.type === 'Reroute';

  // Reroute node special compact design
  if (isReroute) {
    const isLit = isSelected || isUpstream || isDownstream;
    return (
      <div
        className={`absolute rounded-full cursor-move transition-colors select-none flex items-center justify-center border shadow-card ${
          isDimmed ? 'opacity-20 hover:opacity-80' : ''
        } ${
          isSelected
            ? 'ring-2 ring-primary-text border-primary-border bg-primary-soft'
            : isLit
            ? 'ring-2 ring-status-info-text border-status-info-border bg-[var(--canvas-node-bg)]'
            : 'border-[var(--canvas-node-border)] bg-[var(--canvas-node-bg)] hover:border-border-strong'
        }`}
        style={{
          left: Math.round(position.x),
          top: Math.round(position.y),
          width: 80,
          height: 36
        }}
        onMouseDown={e => onMouseDown(e, idStr)}
        onClick={e => {
          e.stopPropagation();
          onSelect(idStr, e.shiftKey);
        }}
        onDoubleClick={e => {
          e.stopPropagation();
          onDoubleClick(idStr);
        }}
      >
        {/* Left input port */}
        <div
          className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-[var(--canvas-node-bg)]"
          style={{ backgroundColor: getSlotColor(node.inputs?.[0]?.type || 'ANY') }}
        />
        <span className="text-[10px] font-mono font-medium text-text-muted">Reroute</span>
        {/* Right output port */}
        <div
          className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-[var(--canvas-node-bg)]"
          style={{ backgroundColor: getSlotColor(node.outputs?.[0]?.type || 'ANY') }}
        />
      </div>
    );
  }

  // Highlights (Crisp border & subtle focus ring, no neon bloom)
  let borderClass = 'border-[var(--canvas-node-border)] hover:border-border-strong shadow-card';

  if (simStatus === 'running') {
    borderClass = 'ring-2 ring-status-success-text border-status-success-border shadow-popover';
  } else if (simStatus === 'completed') {
    borderClass = 'ring-1 ring-status-success-border border-status-success-border shadow-card';
  } else if (simStatus === 'queued' || simStatus === 'pending') {
    borderClass = 'border-border-subtle opacity-35 shadow-card';
  } else if (simStatus === 'pruned') {
    borderClass = 'border-dashed border-border-subtle opacity-25 shadow-card';
  } else if (simStatus === 'bypassed') {
    borderClass = 'border-border-base opacity-40 shadow-card';
  } else if (isFinderHighlighted) {
    borderClass = 'ring-2 ring-primary-text border-primary-border shadow-dialog';
  } else if (isWireHovered) {
    borderClass = 'ring-2 ring-primary-text border-primary-border shadow-popover';
  } else if (isSelected) {
    borderClass = 'ring-2 ring-primary-text border-primary-border shadow-popover';
  } else if (isUpstream) {
    borderClass = 'ring-2 ring-status-info-text border-status-info-border shadow-card';
  } else if (isDownstream) {
    borderClass = 'ring-2 ring-status-success-text border-status-success-border shadow-card';
  }

  const widgets = node.widgets_values || [];
  const hasVisibleWidgets = widgets.some(w => w !== null && w !== undefined);
  const { visibleInputs, visibleOutputs, hiddenInputCount, hiddenOutputCount } = React.useMemo(
    () => getVisibleNodePorts(node, hideUnconnectedPorts, connectedPorts),
    [node, hideUnconnectedPorts, connectedPorts]
  );
  const hiddenPortsTotal = hiddenInputCount + hiddenOutputCount;
  const hasVisiblePorts = visibleInputs.length > 0 || visibleOutputs.length > 0;

  return (
    <div
      className={`absolute rounded-lg bg-[var(--canvas-node-bg)] text-text-base border select-none transition-colors duration-150 cursor-grab active:cursor-grabbing ${
        isDimmed ? 'opacity-20 grayscale-[50%] hover:opacity-85' : ''
      } ${borderClass}`}
      style={{
        left: Math.round(position.x),
        top: Math.round(position.y),
        width,
        minHeight: 68
      }}
      onMouseDown={e => onMouseDown(e, idStr)}
      onClick={e => {
        e.stopPropagation();
        onSelect(idStr, e.shiftKey);
      }}
      onDoubleClick={e => {
        e.stopPropagation();
        onDoubleClick(idStr);
      }}
    >
      {/* Simulation Running Badge Floating on Top of Node */}
      {simStatus === 'running' && (
        <div className="absolute -top-7 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-sm bg-status-success-base text-status-success-on font-bold text-[10px] shadow-popover flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-status-success-on" />
          <span>{simStageLabel || '正在计算'}</span>
          {simProgress > 0 && (
            <span className="font-mono tabular-nums ml-0.5">{Math.round(simProgress)}%</span>
          )}
        </div>
      )}

      {/* Simulation Completed Badge */}
      {simStatus === 'completed' && (
        <div className="absolute -top-2.5 -right-2 z-20 w-5 h-5 rounded-full bg-status-success-base text-status-success-on flex items-center justify-center text-[10px] font-bold shadow-card">
          ✓
        </div>
      )}

      {/* Node Header - fixed exactly 32px height (h-8), crisp studio tint + 2.5px semantic top accent */}
      <div
        className="relative h-8 px-3 rounded-t-lg flex items-center justify-between border-b border-border-subtle overflow-hidden bg-[var(--canvas-node-bg)]"
        style={{
          backgroundColor: `color-mix(in srgb, ${headerAccent} 10%, var(--canvas-node-bg))`
        }}
      >
        <div
          className="absolute top-0 inset-x-0 h-[2.5px]"
          style={{ backgroundColor: headerAccent }}
        />
        <div className="flex items-center gap-2 overflow-hidden pt-0.5">
          {isSubgraphCard || isNativeSubgraph ? (
            <Package className="w-3.5 h-3.5 shrink-0" style={{ color: headerAccent }} />
          ) : (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: headerAccent }}
            />
          )}
          <h3
            className="text-xs font-semibold tracking-tight truncate text-text-strong"
            title={
              isSubgraphCard
                ? `${node.title || '子图模块'}（双击进入子图内部视图）`
                : hiddenPortsTotal > 0
                ? `${node.title || node.type}（已隐藏 ${hiddenPortsTotal} 个未连接端口，双击查看完整属性）`
                : node.title || node.type
            }
          >
            {node.title || node.type}
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          {simStatus === 'pruned' && (
            <span className="text-[9px] font-mono text-text-muted bg-surface-sunken px-1 py-0.5 rounded-sm border border-border-subtle" title="未连接至输出保存节点，ComfyUI执行时将自动剪枝跳过">
              跳过
            </span>
          )}
          {isSubgraphCard ? (
            <span className="text-[10px] font-mono tabular-nums text-primary-text bg-primary-soft px-1.5 py-0.5 rounded-sm border border-primary-border font-semibold">
              子图 · {Number(node.properties?.memberCount || 0)}
            </span>
          ) : isNativeSubgraph ? (
            <span className="text-[10px] font-mono text-primary-text bg-primary-soft px-1.5 py-0.5 rounded-sm border border-primary-border font-semibold">
              原生子图
            </span>
          ) : isBoundaryProxy ? (
            <span className="text-[10px] font-mono text-text-muted bg-surface-sunken px-1.5 py-0.5 rounded-sm border border-border-subtle">
              {node.type === 'SubgraphInput' ? '外部输入' : '外部输出'}
            </span>
          ) : (
            <span className="text-[10px] font-mono tabular-nums text-text-muted bg-surface-sunken px-1.5 py-0.5 rounded-sm border border-border-subtle">
              #{node.id}
            </span>
          )}
        </div>
      </div>

      {/* Ports Area - pt-2 (8px), exactly matching GRAPH_GEOMETRY */}
      <div className="pt-2 px-2 pb-2 space-y-1">
        {hasVisiblePorts ? (
          <div className="flex justify-between items-start gap-2">
            {/* Inputs Column */}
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
                    className="w-3 h-3 rounded-full border-2 border-[var(--canvas-node-bg)] shadow-card shrink-0 group-hover:scale-125 transition-transform"
                    style={{ backgroundColor: getSlotColor(inp.type) }}
                  />
                  <span className="text-[11px] text-text-muted group-hover:text-primary-text truncate leading-none transition-colors">
                    {inp.name}
                  </span>
                </div>
              ))}
            </div>

            {/* Outputs Column */}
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
                  <span className="text-[11px] text-text-muted group-hover:text-primary-text truncate text-right leading-none transition-colors">
                    {out.name}
                  </span>
                  <div
                    className="w-3 h-3 rounded-full border-2 border-[var(--canvas-node-bg)] shadow-card shrink-0 group-hover:scale-125 transition-transform"
                    style={{ backgroundColor: getSlotColor(out.type) }}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : !hasVisibleWidgets && !matchedAsset && !isMediaNode && !isSubgraphCard ? (
          <div className="py-1 text-center text-[10px] text-text-subtle">
            {hiddenPortsTotal > 0 ? `已隐藏 ${hiddenPortsTotal} 个未连接端口` : '无连接端口'}
          </div>
        ) : null}

        {/* Subgraph Encapsulated Module Summary & Quick Drill-Down Controls */}
        {(isSubgraphCard || isNativeSubgraph) && (
          <div className={`${hasVisiblePorts ? 'mt-2 pt-2 border-t border-border-subtle' : ''} space-y-2`}>
            {isSubgraphCard && (
              <div className="bg-surface-sunken border border-border-subtle rounded-md px-2 py-1.5 space-y-1">
                <div className="flex items-center justify-between text-[10px] text-text-muted">
                  <span>已封装内部节点</span>
                  <span className="font-mono tabular-nums text-text-strong font-medium">
                    {Number(node.properties?.memberCount || 0)} 个
                  </span>
                </div>
                {Array.isArray(node.properties?.summaryItems) &&
                  (node.properties?.summaryItems as string[]).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {(node.properties?.summaryItems as string[]).slice(0, 4).map((item, idx) => (
                        <span
                          key={idx}
                          className="text-[10px] font-mono text-text-base bg-surface-card border border-border-subtle px-1.5 py-0.5 rounded-sm truncate max-w-[116px]"
                          title={item}
                        >
                          {item}
                        </span>
                      ))}
                      {(node.properties?.summaryItems as string[]).length > 4 && (
                        <span className="text-[10px] font-mono text-text-subtle px-1 py-0.5">
                          +{(node.properties?.summaryItems as string[]).length - 4}
                        </span>
                      )}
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
                  className="flex items-center justify-center gap-1 py-1 px-2 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-text-muted hover:text-text-strong text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  title="在当前主画布展开显示内部节点"
                >
                  <Expand className="w-3 h-3 shrink-0" />
                  <span>展开</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Widgets Value Preview (Prompts, Model Checkpoints, Sampler parameters) */}
        {hasVisibleWidgets && (
          <div className={`${hasVisiblePorts ? 'mt-2 pt-2 border-t border-border-subtle' : ''} space-y-1`}>
            {widgets.map((val, idx) => {
              if (val === null || val === undefined) return null;

              // Long text (Positive/Negative Prompts)
              if (typeof val === 'string' && val.length > 25) {
                return (
                  <div key={idx} className="relative group/prompt">
                    <div
                      className="text-[11px] text-text-base bg-surface-sunken px-2.5 py-2 pr-7 rounded-sm border border-border-subtle line-clamp-3 font-sans leading-relaxed"
                      title={val}
                    >
                      {val}
                    </div>
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        navigator.clipboard.writeText(String(val)).catch(() => {});
                        setCopiedWidgetIdx(idx);
                        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                        copyTimerRef.current = window.setTimeout(() => setCopiedWidgetIdx(null), 1500);
                      }}
                      className="absolute top-1.5 right-1.5 p-1 bg-surface-card hover:bg-state-hover border border-border-subtle text-text-muted hover:text-text-strong rounded-sm text-[10px] cursor-pointer transition-colors"
                      title="复制此段提示词文本"
                    >
                      {copiedWidgetIdx === idx ? <Check className="w-3 h-3 text-status-success-text" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                );
              }

              // Model safetensors filename
              if (typeof val === 'string' && (val.endsWith('.safetensors') || val.endsWith('.ckpt') || val.endsWith('.png'))) {
                return (
                  <div
                    key={idx}
                    className="text-[10px] font-mono text-primary-text bg-primary-soft px-2 py-0.5 rounded-sm border border-primary-border truncate flex items-center gap-1.5"
                    title={val}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-primary-text shrink-0" />
                    <span className="truncate">{val}</span>
                  </div>
                );
              }

              // Numerical or short parameter values
              return (
                <div
                  key={idx}
                  className="inline-flex items-center text-[10px] font-mono text-text-muted bg-surface-sunken px-2 py-0.5 rounded-sm mr-1 mb-1 border border-border-subtle"
                >
                  <span className="text-text-subtle mr-1 tabular-nums">p{idx}:</span>
                  <span className="text-text-strong font-medium truncate max-w-[120px]">{String(val)}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Media Asset Preview Section (Images, Audio, Video, or Unbound Dropzone) */}
        {matchedAsset ? (
          <div className={hasVisiblePorts || hasVisibleWidgets ? 'mt-2 pt-2 border-t border-border-subtle' : ''}>
            {/* 1. Image Asset */}
            {(matchedAsset.mimeType.startsWith('image/') ||
              ['cover', 'showcase', 'input', 'reference', 'output', 'comparison'].includes(matchedAsset.type)) && (
              <div
                className="relative rounded-md overflow-hidden border border-border-base bg-surface-sunken group/img cursor-pointer"
                onClick={e => {
                  e.stopPropagation();
                  onPreviewAsset?.(matchedAsset);
                }}
                title="点击查看高精原图"
              >
                <img
                  src={matchedAsset.dataUrl}
                  alt={matchedAsset.name}
                  className="w-full h-36 object-cover group-hover/img:scale-105 transition-transform duration-300"
                />
                {explicitBoundAsset && (
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-status-success-base text-status-success-on flex items-center gap-1 z-10 select-none">
                    <span className="w-1.5 h-1.5 rounded-full bg-status-success-on" />
                    <span>已绑定显示</span>
                  </span>
                )}
                <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover/img:opacity-100 transition-opacity flex items-end justify-between p-2">
                  <div className="min-w-0 pr-1">
                    <span className="text-[10px] text-text-on-media truncate block font-medium">
                      {matchedAsset.name}
                    </span>
                    {explicitBoundAsset && (
                      <span className="text-[9px] text-text-on-media-muted font-mono">专属绑定素材</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        onBindAsset?.(node);
                      }}
                      className="text-[10px] text-text-base hover:text-text-strong bg-surface-popover border border-border-base hover:bg-state-hover px-1.5 py-0.5 rounded-sm transition-colors cursor-pointer"
                      title="更换此节点绑定的素材"
                    >
                      更换
                    </button>
                    <span className="text-[10px] text-primary-text font-mono flex items-center gap-0.5 bg-surface-sunken border border-border-base px-1.5 py-0.5 rounded-sm">
                      <Maximize2 className="w-2.5 h-2.5" /> 放大
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 2. Audio Asset */}
            {(matchedAsset.type === 'audio' || matchedAsset.mimeType.startsWith('audio/')) && (
              <div
                className="p-2.5 bg-surface-sunken rounded-md border border-border-base flex items-center justify-between gap-2"
                onClick={e => e.stopPropagation()}
              >
                <audio
                  ref={audioRef}
                  src={matchedAsset.dataUrl}
                  onEnded={() => setIsPlayingAudio(false)}
                  onPause={() => setIsPlayingAudio(false)}
                  onPlay={() => setIsPlayingAudio(true)}
                />
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    onClick={() => {
                      if (audioRef.current) {
                        if (isPlayingAudio) audioRef.current.pause();
                        else audioRef.current.play().catch(() => setIsPlayingAudio(false));
                      }
                    }}
                    className="w-7 h-7 rounded-full bg-primary-base hover:bg-primary-hover text-text-on-primary flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  >
                    {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold text-text-strong truncate">{matchedAsset.name}</div>
                    <div className="text-[9px] text-text-muted flex items-center gap-1">
                      <Volume2 className="w-2.5 h-2.5 text-primary-text" />
                      <span>{isPlayingAudio ? '播放中...' : '音频素材采样'}</span>
                    </div>
                  </div>
                </div>
                {isPlayingAudio && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <span className="w-1 h-3 bg-primary-text rounded-sm" />
                    <span className="w-1 h-4 bg-primary-text rounded-sm" />
                    <span className="w-1 h-2 bg-primary-text rounded-sm" />
                  </div>
                )}
              </div>
            )}

            {/* 3. Video Asset */}
            {(matchedAsset.type === 'video' || matchedAsset.mimeType.startsWith('video/')) && (
              <div
                className="relative rounded-md overflow-hidden border border-border-base bg-surface-media group/vid cursor-pointer"
                onClick={e => {
                  e.stopPropagation();
                  onPreviewAsset?.(matchedAsset);
                }}
                title="点击全屏播放高清视频"
              >
                <video
                  src={matchedAsset.dataUrl}
                  muted
                  loop
                  playsInline
                  className="w-full h-36 object-contain"
                  onMouseEnter={e => {
                    try { (e.target as HTMLVideoElement).play(); } catch {}
                  }}
                  onMouseLeave={e => {
                    try {
                      const v = e.target as HTMLVideoElement;
                      v.pause();
                      v.currentTime = 0;
                    } catch {}
                  }}
                />
                <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-sm bg-media-scrim text-[9px] text-text-on-media font-mono flex items-center gap-1 border border-border-on-media">
                  <VideoIcon className="w-2.5 h-2.5 text-text-on-media-muted" />
                  <span>视频</span>
                </div>
                <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover/vid:opacity-100 flex items-center justify-center transition-opacity pointer-events-none">
                  <span className="text-[10px] text-primary-text font-mono flex items-center gap-1 bg-surface-popover border border-border-strong px-2 py-1 rounded-md">
                    <Maximize2 className="w-3 h-3" /> 全屏播放
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : isMediaNode ? (
          /* Unbound media node dropzone */
          <div
            onClick={e => {
              e.stopPropagation();
              onBindAsset?.(node);
            }}
            className={`${hasVisiblePorts || hasVisibleWidgets ? 'mt-2' : ''} border border-dashed border-border-base hover:border-primary-border bg-surface-sunken hover:bg-primary-soft rounded-md p-2.5 flex flex-col items-center justify-center text-center transition-colors cursor-pointer group/upload`}
            title="为此节点关联或上传素材"
          >
            <div className="flex items-center gap-1.5 text-text-muted group-hover/upload:text-primary-text mb-0.5">
              <Plus className="w-3 h-3 text-primary-text" />
              <span className="text-[10px] font-semibold">关联或上传素材</span>
            </div>
            <span className="text-[9px] text-text-subtle">图片 / 视频 / 音频</span>
          </div>
        ) : null}
      </div>

      {/* Path highlight indicator badges */}
      {isUpstream && (
        <span className="absolute -top-2 left-4 px-1.5 py-0.5 bg-status-info-base text-status-info-on text-[9px] font-bold rounded-sm uppercase tracking-wider">
          Upstream
        </span>
      )}
      {isDownstream && (
        <span className="absolute -top-2 right-4 px-1.5 py-0.5 bg-status-success-base text-status-success-on text-[9px] font-bold rounded-sm uppercase tracking-wider">
          Downstream
        </span>
      )}

      {/* Subtle stacked layer rim for Subgraph cards */}
      {isSubgraphCard && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1.5 inset-x-2.5 h-1.5 rounded-b-md bg-surface-sunken border border-t-0 border-[var(--canvas-node-border)] -z-10"
        />
      )}
    </div>
  );
};
