/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ChevronDown, ChevronRight, Package } from 'lucide-react';
import { ComfyNode, getNodeDimensions, AssetRecord, WorkflowAssetRecord } from '../../types/workflow';
import { getSlotColor } from '../../utils/theme';
import { resolveNodeColor, type NodeColorConfig, type NodeColorStyle } from '../../utils/nodeColorRules';
import { isNodeBindable } from '../../utils/nodeCandidateUtils';
import { OUTPUT_NODE_TYPES } from '../../utils/candidates/nodeBindabilityRules';
import { getVisibleNodePorts, GRAPH_GEOMETRY, NodeConnectedPorts } from '../../utils/graphGeometry';
import { matchNodeMediaAsset } from './node/nodeAssetMatcher';
import { NodeAssetPreview, RerouteNodeView } from './node/NodeAssetPreview';
import { NodePortsAndWidgets } from './node/NodePortsAndWidgets';
import type { CanvasLodTier } from './canvasViewportUtils';

interface NodeViewProps {
  node: ComfyNode;
  position: { x: number; y: number };
  overrideSize?: [number, number];
  effectiveSize?: [number, number];
  estimatedHeight?: number;
  lodTier?: CanvasLodTier;
  isCollapsed?: boolean;
  canResize?: boolean;
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed?: boolean;
  assets?: AssetRecord[];
  workflowAssetLinks?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  runOutputs?: Array<{
    nodeId?: string;
    filename: string;
    mimeType: string;
    size: number;
    dataUrl: string;
    kind?: 'image' | 'video' | 'audio' | 'text' | 'latent' | 'file';
    text?: string;
    mode?: 'sim' | 'live';
  }>;
  onSelect: (nodeId: string, isShift: boolean) => void;
  onMouseDown: (e: React.MouseEvent, nodeId: string) => void;
  onDoubleClick: (nodeId: string) => void;
  onResizeStart?: (e: React.MouseEvent, nodeId: string) => void;
  onResetSize?: (nodeId: string) => void;
  onToggleCollapse?: (nodeId: string) => void;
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
  nodeColorStyle?: NodeColorStyle;
  nodeColorConfig?: NodeColorConfig;
}

export const NodeView: React.FC<NodeViewProps> = React.memo(({
  node,
  position,
  overrideSize,
  effectiveSize,
  estimatedHeight,
  lodTier = 'detail',
  isCollapsed = false,
  canResize = true,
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
  runOutputs = [],
  onSelect,
  onMouseDown,
  onDoubleClick,
  onResizeStart,
  onResetSize,
  onToggleCollapse,
  onBindAsset,
  onPreviewAsset,
  onPortClick,
  isNativeSubgraph = false,
  onEnterSubgraph,
  onExpandSubgraph,
  nodeColorStyle = 'header',
  nodeColorConfig
}) => {
  const idStr = String(node.id);
  const isSubgraphCard = node.type === 'Subgraph';
  const isBoundaryProxy = node.type === 'SubgraphInput' || node.type === 'SubgraphOutput';
  const subgraphId = String(node.properties?.subgraphId || idStr);
  const [rawWidth] = getNodeDimensions(node);
  const width = effectiveSize?.[0] ?? (isSubgraphCard ? Math.max(276, rawWidth) : rawWidth);
  const targetHeight = effectiveSize?.[1] ?? estimatedHeight;
  const hasCustomSize = Boolean(overrideSize && !isCollapsed);
  const isBypassedMode = node.mode === 4;
  const isMutedMode = node.mode === 2;
  const resolvedColor = resolveNodeColor(node, nodeColorConfig);
  const headerAccent = resolvedColor.color;
  const isFullColor = nodeColorStyle === 'full';

  const isMediaNode = isNodeBindable(node);

  const explicitBoundAsset = React.useMemo(() => {
    if (!isMediaNode || !workflowAssetLinks || workflowAssetLinks.length === 0) return null;
    const match = workflowAssetLinks.find(
      item => item.link.nodeId !== undefined && item.link.nodeId !== null && String(item.link.nodeId) === idStr
    );
    return match ? match.asset : null;
  }, [isMediaNode, workflowAssetLinks, idStr]);

  const matchedAsset = React.useMemo(
    () => matchNodeMediaAsset(node, isMediaNode, explicitBoundAsset, assets),
    [isMediaNode, explicitBoundAsset, node, assets]
  );

  const isOutputNode = React.useMemo(() => {
    const type = (node.type || '').toLowerCase();
    const title = (node.title || '').toLowerCase();
    return (
      OUTPUT_NODE_TYPES.has(type) ||
      title.includes('输出') ||
      title.includes('保存') ||
      title.includes('成果') ||
      title.includes('preview') ||
      title.includes('save')
    );
  }, [node]);

  const runOutput = React.useMemo(() => {
    if (!isOutputNode || runOutputs.length === 0) return null;
    return runOutputs.find(output => output.nodeId && output.nodeId === idStr) ?? null;
  }, [isOutputNode, runOutputs, idStr]);

  const runOutputAsset = React.useMemo<AssetRecord | null>(() => {
    if (!runOutput) return null;
    const kind = runOutput.kind ?? 'image';
    const type: AssetRecord['type'] =
      kind === 'audio'
        ? 'audio'
        : kind === 'video'
          ? runOutput.mimeType.startsWith('image/')
            ? 'output'
            : 'video'
          : kind === 'text'
            ? 'text'
            : kind === 'image'
              ? 'output'
              : 'attachment';
    return {
      id: `run_output_${idStr}_${runOutput.filename}`,
      name: runOutput.filename,
      type,
      mimeType: runOutput.mimeType,
      dataUrl: runOutput.dataUrl,
      size: runOutput.size,
      createdAt: 0
    };
  }, [runOutput, idStr]);

  const displayAsset = runOutputAsset ?? matchedAsset;
  const displayBoundAsset = runOutputAsset ? null : explicitBoundAsset;
  const runOutputLabel = runOutput
    ? runOutput.mode === 'sim'
      ? runOutput.kind === 'video'
        ? '模拟视频占位'
        : runOutput.kind === 'audio'
          ? '模拟音频占位'
          : runOutput.kind === 'text'
            ? '模拟文本'
            : '模拟占位'
      : '最近运行'
    : undefined;

  if (node.type === 'Reroute') {
    return (
      <RerouteNodeView
        idStr={idStr}
        node={node}
        position={position}
        isSelected={isSelected}
        isUpstream={isUpstream}
        isDownstream={isDownstream}
        isDimmed={isDimmed}
        onMouseDown={onMouseDown}
        onSelect={onSelect}
        onDoubleClick={onDoubleClick}
      />
    );
  }

  let borderClass =
    'border-[var(--node-card-border)] hover:border-border-strong shadow-[var(--canvas-node-shadow)] hover:shadow-[var(--canvas-node-shadow-active)]';
  if (simStatus === 'running') {
    borderClass = 'ring-2 ring-status-success-text border-status-success-border shadow-[var(--canvas-node-shadow-active)]';
  } else if (simStatus === 'completed') {
    borderClass = 'ring-1 ring-status-success-border border-status-success-border shadow-[var(--canvas-node-shadow)]';
  } else if (simStatus === 'queued' || simStatus === 'pending') {
    borderClass = 'border-border-subtle opacity-35 shadow-[var(--canvas-node-shadow)]';
  } else if (simStatus === 'pruned') {
    borderClass = 'border-dashed border-border-subtle opacity-25 shadow-[var(--canvas-node-shadow)]';
  } else if (simStatus === 'bypassed') {
    borderClass = 'border-border-base opacity-40 shadow-[var(--canvas-node-shadow)]';
  } else if (isFinderHighlighted) {
    borderClass = 'ring-2 ring-primary-text border-primary-border shadow-[var(--canvas-node-shadow-active)]';
  } else if (isWireHovered || isSelected) {
    borderClass = 'ring-2 ring-primary-text border-primary-border shadow-[var(--canvas-node-shadow-active)]';
  } else if (isUpstream) {
    borderClass = 'ring-2 ring-status-info-text border-status-info-border shadow-[var(--canvas-node-shadow-active)]';
  } else if (isDownstream) {
    borderClass = 'ring-2 ring-status-success-text border-status-success-border shadow-[var(--canvas-node-shadow-active)]';
  } else if (isBypassedMode || isMutedMode) {
    borderClass = 'border-dashed border-border-strong opacity-60 shadow-[var(--canvas-node-shadow)]';
  }

  const widgets = node.widgets_values || [];
  const hasVisibleWidgets = widgets.some(w => w !== null && w !== undefined);
  const { visibleInputs, visibleOutputs, hiddenInputCount, hiddenOutputCount } = React.useMemo(
    () => getVisibleNodePorts(node, hideUnconnectedPorts, connectedPorts),
    [node, hideUnconnectedPorts, connectedPorts]
  );
  const hiddenPortsTotal = hiddenInputCount + hiddenOutputCount;
  const hasVisiblePorts = visibleInputs.length > 0 || visibleOutputs.length > 0;
  const isOverview = lodTier === 'overview';
  const displayTitle = node.title || node.type;
  const hasImageAsset =
    displayAsset &&
    (displayAsset.mimeType.startsWith('image/') ||
      ['cover', 'showcase', 'input', 'reference', 'output', 'comparison'].includes(displayAsset.type));

  return (
    <div
      className={`group/nodecard absolute rounded-lg text-text-base border select-none transition-[border-color,background-color,box-shadow,opacity] duration-150 cursor-grab active:cursor-grabbing flex flex-col ${
        isDimmed ? 'opacity-20 grayscale-[40%] hover:opacity-85' : ''
      } ${borderClass}`}
      style={{
        left: Math.round(position.x),
        top: Math.round(position.y),
        width,
        minHeight: isCollapsed
          ? GRAPH_GEOMETRY.COLLAPSED_HEIGHT
          : isOverview && targetHeight
          ? targetHeight
          : hasCustomSize && targetHeight
          ? targetHeight
          : 68,
        height: isCollapsed
          ? GRAPH_GEOMETRY.COLLAPSED_HEIGHT
          : isOverview && targetHeight
          ? targetHeight
          : hasCustomSize && targetHeight
          ? targetHeight
          : undefined,
        borderWidth: 'var(--canvas-lod-border-w, 1px)',
        backgroundColor: isFullColor
          ? `color-mix(in srgb, ${headerAccent} ${isCollapsed ? '20%' : '13%'}, var(--canvas-node-bg))`
          : 'var(--canvas-node-bg)',
        '--node-card-border': isFullColor
          ? `color-mix(in srgb, ${headerAccent} ${isCollapsed ? '42%' : '36%'}, var(--canvas-node-border))`
          : 'var(--canvas-node-border)'
      } as React.CSSProperties}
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
      {simStatus === 'running' && (
        <div className="absolute -top-7 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-sm bg-status-success-base text-status-success-on font-bold text-[10px] shadow-popover flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-status-success-on" />
          <span>{simStageLabel || '正在计算'}</span>
          {simProgress > 0 && <span className="font-mono tabular-nums ml-0.5">{Math.round(simProgress)}%</span>}
        </div>
      )}

      {simStatus === 'completed' && !isOverview && (
        <div className="absolute -top-2.5 -right-2 z-20 w-5 h-5 rounded-full bg-status-success-base text-status-success-on flex items-center justify-center text-[10px] font-bold shadow-card">
          ✓
        </div>
      )}

      {isOverview ? (
        /* LOD Tier 1 (< 42% zoom): Clean semantic summary block — zero micro-widget clutter */
        <div
          className="relative w-full h-full rounded-[7px] overflow-hidden flex flex-col justify-between p-3.5"
          style={{
            backgroundColor: `color-mix(in srgb, ${headerAccent} ${isFullColor ? '20%' : '8%'}, var(--canvas-node-bg))`
          }}
        >
          <div
            className="absolute top-0 inset-x-0"
            style={{
              height: 'var(--canvas-lod-hdr-h, 7px)',
              backgroundColor: headerAccent
            }}
          />

          <div className="pt-2 flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              {(isSubgraphCard || isNativeSubgraph) && (
                <Package className="w-5 h-5 shrink-0" style={{ color: headerAccent }} />
              )}
              <h3
                className="font-bold tracking-tight text-text-strong leading-snug line-clamp-2 break-words"
                style={{ fontSize: 'var(--canvas-lod-title-size, 20px)' }}
                title={displayTitle}
              >
                {displayTitle}
              </h3>
            </div>

            {node.title && node.title !== node.type && !isSubgraphCard && (
              <div className="text-[13px] font-mono text-text-muted truncate opacity-80">
                {node.type}
              </div>
            )}
          </div>

          {hasImageAsset && displayAsset && (
            <div className="mt-2 flex-1 min-h-[44px] rounded-md overflow-hidden border border-[var(--canvas-node-slot-border)] bg-surface-sunken">
              <img
                src={displayAsset.dataUrl}
                alt={displayAsset.name}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {!hasImageAsset && (
            <div className="pt-2 flex items-center justify-between text-[12px] font-mono text-text-subtle">
              <span className="truncate">
                {isSubgraphCard
                  ? `子图 · ${Number(node.properties?.memberCount || 0)} 节点`
                  : visibleInputs.length + visibleOutputs.length > 0
                  ? `${visibleInputs.length}入 / ${visibleOutputs.length}出`
                  : node.type}
              </span>
              <span className="tabular-nums opacity-75">#{node.id}</span>
            </div>
          )}
        </div>
      ) : (
        /* LOD Tier 2 & 3 (Compact / Detail): Precision Header + Structured Body */
        <>
          <div
            className={`relative h-8 px-2.5 flex items-center justify-between overflow-hidden shrink-0 ${
              isCollapsed ? 'rounded-[7px]' : 'rounded-t-[7px] border-b'
            }`}
            style={{
              backgroundColor: isFullColor
                ? `color-mix(in srgb, ${headerAccent} 26%, var(--canvas-node-bg))`
                : `color-mix(in srgb, ${headerAccent} var(--canvas-lod-hdr-mix, 7%), var(--canvas-node-bg))`,
              borderBottomColor: isFullColor
                ? `color-mix(in srgb, ${headerAccent} 26%, var(--canvas-node-slot-border))`
                : 'var(--canvas-node-slot-border)'
            }}
          >
            <div
              className="absolute top-0 inset-x-0"
              style={{
                height: 'var(--canvas-lod-hdr-h, 2.5px)',
                backgroundColor: headerAccent
              }}
            />
            <div className="flex items-center gap-1 overflow-hidden pt-0.5 min-w-0">
              {onToggleCollapse && (
                <button
                  type="button"
                  onMouseDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    onToggleCollapse(idStr);
                  }}
                  onDoubleClick={e => e.stopPropagation()}
                  className={`p-0.5 -ml-0.5 rounded-sm text-text-subtle hover:text-text-strong hover:bg-state-hover transition-opacity cursor-pointer shrink-0 ${
                    isCollapsed || isSelected
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/nodecard:opacity-100'
                  }`}
                  title={isCollapsed ? '展开节点内容' : '折叠为紧凑标题条'}
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
              {(isSubgraphCard || isNativeSubgraph) && (
                <Package className="w-3.5 h-3.5 shrink-0" style={{ color: headerAccent }} />
              )}
              <h3
                className="text-[12px] font-semibold tracking-tight truncate text-text-strong"
                title={
                  isSubgraphCard
                    ? `${displayTitle}（双击进入子图内部视图）`
                    : hiddenPortsTotal > 0
                    ? `${displayTitle}（已隐藏 ${hiddenPortsTotal} 个未连接端口，双击查看完整属性）`
                    : displayTitle
                }
              >
                {displayTitle}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 pt-0.5 text-[10px] font-mono tabular-nums text-text-subtle">
              {isBypassedMode && (
                <span className="px-1 py-px rounded-sm bg-surface-sunken border border-border-base text-[9px] text-text-muted">
                  旁路
                </span>
              )}
              {isMutedMode && (
                <span className="px-1 py-px rounded-sm bg-surface-sunken border border-border-base text-[9px] text-text-muted">
                  静音
                </span>
              )}
              {simStatus === 'pruned' && (
                <span className="text-text-muted" title="未连接至输出保存节点，ComfyUI执行时将自动剪枝跳过">
                  跳过
                </span>
              )}
              {isSubgraphCard ? (
                <span className="text-primary-text font-semibold">
                  子图 · {Number(node.properties?.memberCount || 0)}
                </span>
              ) : isNativeSubgraph ? (
                <span className="text-primary-text font-semibold">原生子图</span>
              ) : isBoundaryProxy ? (
                <span>{node.type === 'SubgraphInput' ? '外部输入' : '外部输出'}</span>
              ) : (
                <span>#{node.id}</span>
              )}
            </div>
          </div>

          {isCollapsed ? (
            <>
              {visibleInputs.length > 0 && (
                <div
                  className="pointer-events-none absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--canvas-node-bg)]"
                  style={{ backgroundColor: getSlotColor(visibleInputs[0].port.type) }}
                />
              )}
              {visibleOutputs.length > 0 && (
                <div
                  className="pointer-events-none absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--canvas-node-bg)]"
                  style={{ backgroundColor: getSlotColor(visibleOutputs[0].port.type) }}
                />
              )}
            </>
          ) : (
            <div
              className={`pt-2 px-2 pb-2 space-y-1 ${
                hasCustomSize ? 'flex-1 min-h-0 overflow-y-auto' : ''
              }`}
            >
              <NodePortsAndWidgets
                idStr={idStr}
                node={node}
                subgraphId={subgraphId}
                isSubgraphCard={isSubgraphCard}
                isNativeSubgraph={isNativeSubgraph}
                lodTier={lodTier}
                visibleInputs={visibleInputs}
                visibleOutputs={visibleOutputs}
                hiddenPortsTotal={hiddenPortsTotal}
                hasVisiblePorts={hasVisiblePorts}
                hasVisibleWidgets={hasVisibleWidgets}
                hasMatchedAssetOrMedia={Boolean(displayAsset) || isMediaNode}
                isCustomResized={hasCustomSize}
                widgets={widgets}
                onPortClick={onPortClick}
                onEnterSubgraph={onEnterSubgraph}
                onExpandSubgraph={onExpandSubgraph}
              />

              <NodeAssetPreview
                node={node}
                matchedAsset={displayAsset}
                explicitBoundAsset={displayBoundAsset}
                isMediaNode={isMediaNode}
                isOutputNode={isOutputNode}
                runOutputLabel={runOutputLabel}
                hasDividerAbove={hasVisiblePorts || hasVisibleWidgets}
                onBindAsset={onBindAsset}
                onPreviewAsset={onPreviewAsset}
              />
            </div>
          )}

          {canResize && !isCollapsed && onResizeStart && (
            <div
              onMouseDown={e => {
                e.stopPropagation();
                onResizeStart(e, idStr);
              }}
              onClick={e => e.stopPropagation()}
              onDoubleClick={e => {
                e.stopPropagation();
                onResetSize?.(idStr);
              }}
              title={
                hasCustomSize
                  ? '拖拽调整节点尺寸（双击恢复紧凑自适应大小）'
                  : '拖拽调整节点尺寸'
              }
              className={`absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-1 rounded-br-[7px] transition-opacity z-20 ${
                hasCustomSize || isSelected
                  ? 'opacity-85 text-primary-text'
                  : 'opacity-0 group-hover/nodecard:opacity-75 text-text-subtle hover:text-text-strong'
              }`}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" className="pointer-events-none">
                <path
                  d="M 7 2 L 2 7 M 7 5 L 5 7"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          )}
        </>
      )}

      {isUpstream && !isOverview && (
        <span className="absolute -top-2 left-4 px-1.5 py-0.5 bg-status-info-base text-status-info-on text-[9px] font-bold rounded-sm tracking-wide">
          上游
        </span>
      )}
      {isDownstream && !isOverview && (
        <span className="absolute -top-2 right-4 px-1.5 py-0.5 bg-status-success-base text-status-success-on text-[9px] font-bold rounded-sm tracking-wide">
          下游
        </span>
      )}

      {isSubgraphCard && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1.5 inset-x-2.5 h-1.5 rounded-b-md bg-surface-sunken border border-t-0 border-[var(--canvas-node-border)] -z-10"
        />
      )}
    </div>
  );
});
NodeView.displayName = 'NodeView';
