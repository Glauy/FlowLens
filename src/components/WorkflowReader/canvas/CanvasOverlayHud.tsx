/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Expand,
  ListOrdered,
  Map as MapIcon,
  Package,
  Sparkles
} from 'lucide-react';
import type { ComfyGroup, ComfyWorkflowRaw } from '../../../types/workflow';
import type { ActiveSubgraphContext } from '../../../hooks/useWorkflowOrganizer';
import type { LiveComfyExecutionState } from '../../../lib/backend/comfyProtocol';
import { getSlotColor, resolveGroupAccentColor } from '../../../utils/theme';
import type { WireTooltipState } from './canvasTypes';

interface CanvasOverlayHudProps {
  raw: ComfyWorkflowRaw;
  organizedGroups?: ComfyGroup[];
  groupPositions: Record<string, [number, number, number, number]>;
  viewport: { x: number; y: number; zoom: number };
  containerDimensions: { width: number; height: number };
  viewMode: 'canvas' | 'guided';
  onChangeViewMode?: (mode: 'canvas' | 'guided') => void;
  activeSubgraph: ActiveSubgraphContext | null;
  onExitSubgraph?: () => void;
  onExpandSubgraph?: (subgraphId: string) => void;
  isGuidedMode: boolean;
  spotlightSet: Set<string>;
  onClearSpotlight?: () => void;
  onOpenAgent?: () => void;
  liveExecutionState: LiveComfyExecutionState | null;
  hideLiveExecBanner?: boolean;
  wireTooltip: WireTooltipState | null;
  cancelWireTooltipClose: () => void;
  scheduleWireTooltipClose: (linkId?: number) => void;
  setWireTooltip: React.Dispatch<React.SetStateAction<WireTooltipState | null>>;
  setHoveredLinkId: React.Dispatch<React.SetStateAction<number | null>>;
  onSelectNode: (nodeId: string | null) => void;
  panToNode: (nodeId: string) => void;
  fitBoundsToView: (gx: number, gy: number, gw: number, gh: number) => void;
  hasTopExecutionBar?: boolean;
}

export const CanvasOverlayHud: React.FC<CanvasOverlayHudProps> = ({
  raw,
  organizedGroups,
  groupPositions,
  viewport,
  containerDimensions,
  viewMode,
  onChangeViewMode,
  activeSubgraph,
  onExitSubgraph,
  onExpandSubgraph,
  isGuidedMode,
  spotlightSet,
  onClearSpotlight,
  onOpenAgent,
  liveExecutionState,
  hideLiveExecBanner = false,
  wireTooltip,
  cancelWireTooltipClose,
  scheduleWireTooltipClose,
  setWireTooltip,
  setHoveredLinkId,
  onSelectNode,
  panToNode,
  fitBoundsToView,
  hasTopExecutionBar = false
}) => {
  const [isModeExpanded, setIsModeExpanded] = useState(false);
  const modeCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (modeCloseTimerRef.current !== null) {
        window.clearTimeout(modeCloseTimerRef.current);
      }
    };
  }, []);

  const handleModeEnter = () => {
    if (modeCloseTimerRef.current !== null) {
      window.clearTimeout(modeCloseTimerRef.current);
      modeCloseTimerRef.current = null;
    }
    setIsModeExpanded(true);
  };

  const handleModeLeave = () => {
    if (modeCloseTimerRef.current !== null) {
      window.clearTimeout(modeCloseTimerRef.current);
    }
    modeCloseTimerRef.current = window.setTimeout(() => {
      setIsModeExpanded(false);
      modeCloseTimerRef.current = null;
    }, 180);
  };

  return (
    <>
      {onChangeViewMode && (
        <div
          data-canvas-overlay="true"
          role="tablist"
          aria-label="画布阅读模式切换"
          onMouseEnter={handleModeEnter}
          onMouseLeave={handleModeLeave}
          onFocusCapture={handleModeEnter}
          onBlurCapture={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsModeExpanded(false);
            }
          }}
          className={`absolute top-3 left-4 z-30 flex items-center p-0.5 rounded-lg bg-surface-popover/95 backdrop-blur-md border shadow-popover select-none transition-[border-color] duration-200 ${
            isModeExpanded ? 'border-border-strong' : 'border-border-base hover:border-border-strong'
          }`}
        >
          {(isModeExpanded || viewMode === 'canvas') && (
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'canvas'}
              onClick={() => {
                if (!isModeExpanded) {
                  handleModeEnter();
                  return;
                }
                onChangeViewMode('canvas');
              }}
              className={`flex items-center justify-center h-7 rounded-md text-xs font-medium transition-[background-color,color,padding] duration-200 cursor-pointer whitespace-nowrap ${
                isModeExpanded ? 'gap-1.5 px-2.5' : 'w-7 px-0'
              } ${
                viewMode === 'canvas'
                  ? 'bg-primary-soft text-primary-text'
                  : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
              }`}
              title={isModeExpanded ? '完整节点画布与自由排版模式' : '当前：画布模式（悬停切换模式）'}
              aria-label="画布模式"
            >
              <MapIcon className="w-3.5 h-3.5 shrink-0" />
              <span
                className={`overflow-hidden transition-[max-width,opacity] duration-200 ${
                  isModeExpanded ? 'max-w-[72px] opacity-100' : 'max-w-0 opacity-0'
                }`}
              >
                画布模式
              </span>
            </button>
          )}

          {(isModeExpanded || viewMode === 'guided') && (
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'guided'}
              disabled={raw.nodes.length === 0 && viewMode !== 'guided'}
              onClick={() => {
                if (!isModeExpanded) {
                  handleModeEnter();
                  return;
                }
                if (raw.nodes.length > 0 || viewMode === 'guided') {
                  onChangeViewMode('guided');
                }
              }}
              className={`flex items-center justify-center h-7 rounded-md text-xs font-medium transition-[background-color,color,padding] duration-200 whitespace-nowrap ${
                isModeExpanded ? 'gap-1.5 px-2.5' : 'w-7 px-0'
              } ${
                raw.nodes.length === 0 && viewMode !== 'guided'
                  ? 'text-text-subtle opacity-45 cursor-not-allowed'
                  : viewMode === 'guided'
                  ? 'bg-primary-soft text-primary-text cursor-pointer'
                  : 'text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer'
              }`}
              title={
                !isModeExpanded
                  ? '当前：分步导览（悬停切换模式）'
                  : raw.nodes.length === 0
                  ? '空白工作流暂无节点可导览'
                  : '切换至分步导览模式（顶部全局步骤条 + 自动聚焦当前阶段）'
              }
              aria-label="分步导览"
            >
              <ListOrdered className="w-3.5 h-3.5 shrink-0" />
              <span
                className={`overflow-hidden transition-[max-width,opacity] duration-200 ${
                  isModeExpanded ? 'max-w-[72px] opacity-100' : 'max-w-0 opacity-0'
                }`}
              >
                分步导览
              </span>
            </button>
          )}
        </div>
      )}

      {activeSubgraph && (
        <div
          data-canvas-overlay="true"
          className={`absolute ${onChangeViewMode ? 'top-14' : 'top-3'} left-4 z-30 flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-surface-popover border border-primary-border shadow-popover text-xs select-none`}
        >
          <button
            type="button"
            onClick={() => onExitSubgraph?.()}
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base text-text-strong font-medium cursor-pointer transition-colors"
            title="返回主工作流画布"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回主画布</span>
          </button>

          <div className="flex items-center gap-1.5 text-text-muted min-w-0">
            <Package className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span className="truncate max-w-[240px] font-semibold text-text-strong" title={activeSubgraph.title}>
              {activeSubgraph.title}
            </span>
            <span className="text-[10px] font-mono tabular-nums text-text-subtle shrink-0">
              ({activeSubgraph.nodeCount} 节点)
            </span>
          </div>

          {!activeSubgraph.isNative && onExpandSubgraph && (
            <button
              type="button"
              onClick={() => onExpandSubgraph(activeSubgraph.id)}
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-primary-soft hover:bg-primary-hover/15 border border-primary-border text-primary-text text-[11px] font-medium cursor-pointer transition-colors"
              title="将此子图展开还原到主画布并退出子图视图"
            >
              <Expand className="w-3 h-3" />
              <span>展开回主画布</span>
            </button>
          )}
        </div>
      )}

      {!isGuidedMode && spotlightSet.size > 0 && (
        <div
          data-canvas-overlay="true"
          className={`absolute ${hasTopExecutionBar ? 'top-15' : 'top-3'} left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-3 py-1.5 rounded-md bg-surface-popover border border-primary-border shadow-popover text-xs select-none`}
        >
          <span className="text-text-strong font-medium">
            画布聚光聚焦中 · <span className="font-mono tabular-nums text-primary-text">{spotlightSet.size}</span> 个阶段节点
          </span>
          <button
            type="button"
            onClick={() => onClearSpotlight?.()}
            className="px-2 py-0.5 rounded-sm bg-surface-sunken hover:bg-state-hover border border-border-base text-[11px] text-text-muted hover:text-text-strong cursor-pointer transition-colors"
          >
            退出聚焦 (Esc)
          </button>
        </div>
      )}

      {viewport.zoom < 0.58 && (organizedGroups ?? raw.groups ?? []).length > 0 && (() => {
        const placedLabels: Array<{ left: number; top: number; right: number; bottom: number }> = [];
        const labelNodes = (organizedGroups ?? raw.groups ?? [])
          .map((grp, idx) => {
            const gId = String(grp.id || `group_${idx}`);
            const bounds = groupPositions[gId] || grp.bounding || [0, 0, 400, 300];
            const [gx, gy, gw, gh] = bounds;
            const screenX = Math.round(gx * viewport.zoom + viewport.x);
            const screenY = Math.round(gy * viewport.zoom + viewport.y);
            const screenW = Math.round(gw * viewport.zoom);
            if (
              screenX + screenW < -40 ||
              screenX > containerDimensions.width + 40 ||
              screenY + gh * viewport.zoom < -40 ||
              screenY > containerDimensions.height + 40
            ) {
              return null;
            }
            const clampedLeft = Math.max(12, Math.min(containerDimensions.width - 180, screenX + 6));
            const minSafeTop = clampedLeft < 220 ? 54 : 12;
            const estWidth = Math.min(220, Math.max(92, 34 + (grp.title || '').length * 10));
            const labelHeight = 22;
            let resolvedTop = Math.max(minSafeTop, screenY - 10);

            for (let pass = 0; pass < 4; pass++) {
              let collided = false;
              for (const prev of placedLabels) {
                const overlapX = clampedLeft < prev.right + 6 && clampedLeft + estWidth + 6 > prev.left;
                const overlapY = resolvedTop < prev.bottom + 4 && resolvedTop + labelHeight + 4 > prev.top;
                if (overlapX && overlapY) {
                  resolvedTop = prev.bottom + 4;
                  collided = true;
                }
              }
              if (!collided) break;
            }

            placedLabels.push({
              left: clampedLeft,
              top: resolvedTop,
              right: clampedLeft + estWidth,
              bottom: resolvedTop + labelHeight
            });

            const color = resolveGroupAccentColor(grp);
            return (
              <button
                key={gId}
                type="button"
                data-canvas-overlay="true"
                onClick={e => {
                  e.stopPropagation();
                  fitBoundsToView(gx, gy, gw, gh);
                }}
                style={{
                  left: clampedLeft,
                  top: resolvedTop,
                  borderColor: `color-mix(in srgb, ${color} 38%, var(--color-border-base))`
                }}
                title={`点击放大聚焦「${grp.title}」分组区域`}
                className="pointer-events-auto absolute flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-surface-popover/95 hover:bg-surface-card border text-[11px] font-semibold text-text-strong shadow-[var(--canvas-node-shadow)] transition-colors cursor-pointer whitespace-nowrap max-w-[220px]"
              >
                <span className="w-2 h-2 rounded-[2px] shrink-0" style={{ backgroundColor: color }} />
                <span className="truncate">{grp.title}</span>
              </button>
            );
          })
          .filter(Boolean);

        return <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">{labelNodes}</div>;
      })()}

      {raw.nodes.length === 0 && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none text-text-muted select-none px-4">
          <div
            data-canvas-overlay="true"
            className="pointer-events-auto flex flex-col items-center text-center px-6 py-5 rounded-lg bg-surface-card border border-border-base shadow-card w-[340px] max-w-full"
          >
            <div className="w-11 h-11 rounded-lg bg-surface-sunken border border-border-subtle flex items-center justify-center mb-3">
              <MapIcon className="w-5 h-5 text-text-subtle" />
            </div>
            <h3 className="text-sm font-semibold text-text-strong">空白工作流画布</h3>
            <p className="text-xs text-text-muted mt-1.5 leading-relaxed">
              当前画布尚未放置节点。点击下方按钮开启「AI 副驾」悬浮窗，即可用自然语言直接生成节点与连线。
            </p>
            {onOpenAgent && (
              <button
                type="button"
                onClick={onOpenAgent}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>启用并打开 AI 副驾 (⌘J)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {wireTooltip && (() => {
        const flipBelow = wireTooltip.y < 105;
        const safeHalfWidth = Math.min(220, Math.max(120, containerDimensions.width / 2 - 16));
        const clampedX = Math.min(
          Math.max(safeHalfWidth, wireTooltip.x),
          Math.max(safeHalfWidth, containerDimensions.width - safeHalfWidth)
        );
        const topPos = flipBelow ? wireTooltip.y + 18 : wireTooltip.y - 16;

        return (
          <div
            data-canvas-overlay="true"
            data-wire-tooltip="true"
            className="absolute pointer-events-auto z-30 transition-opacity duration-150"
            style={{
              left: clampedX,
              top: topPos,
              transform: flipBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)'
            }}
            onMouseEnter={() => {
              cancelWireTooltipClose();
              setHoveredLinkId(wireTooltip.link[0]);
            }}
            onMouseLeave={() => scheduleWireTooltipClose()}
          >
            <div className="bg-surface-popover border border-primary-border rounded-lg px-3.5 py-2 shadow-popover flex items-center gap-2.5 text-xs">
              <span
                className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-bold uppercase tracking-wider text-text-on-status shrink-0"
                style={{ backgroundColor: getSlotColor(wireTooltip.type) }}
              >
                {wireTooltip.type}
              </span>
              <div className="flex items-center gap-1.5 text-text-base font-medium">
                <button
                  onClick={e => {
                    e.stopPropagation();
                    cancelWireTooltipClose();
                    const oId = String(wireTooltip.originNode.id);
                    setWireTooltip(null);
                    setHoveredLinkId(null);
                    onSelectNode(oId);
                    panToNode(oId);
                  }}
                  className="text-text-strong font-semibold hover:text-primary-text hover:underline truncate max-w-[120px] transition-colors cursor-pointer text-left"
                  title={`点击选中并居中源节点 #${wireTooltip.originNode.id}`}
                >
                  {wireTooltip.originNode.title || wireTooltip.originNode.type}
                </button>
                <span className="text-text-subtle text-[10px]">({wireTooltip.originSlotName})</span>
                <span className="text-primary-text font-bold">➔</span>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    cancelWireTooltipClose();
                    const tId = String(wireTooltip.targetNode.id);
                    setWireTooltip(null);
                    setHoveredLinkId(null);
                    onSelectNode(tId);
                    panToNode(tId);
                  }}
                  className="text-text-strong font-semibold hover:text-primary-text hover:underline truncate max-w-[120px] transition-colors cursor-pointer text-left"
                  title={`点击选中并居中目标节点 #${wireTooltip.targetNode.id}`}
                >
                  {wireTooltip.targetNode.title || wireTooltip.targetNode.type}
                </button>
                <span className="text-text-subtle text-[10px]">({wireTooltip.targetSlotName})</span>
              </div>
              <span className="text-[10px] text-text-subtle border-l border-border-base pl-2 shrink-0">点击节点定位</span>
            </div>
          </div>
        );
      })()}

      {!hideLiveExecBanner && liveExecutionState && (
        <div
          className={`absolute left-4 z-30 flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-popover/95 border border-primary-border shadow-popover text-xs text-text-strong pointer-events-none ${
            onChangeViewMode && activeSubgraph
              ? 'top-25'
              : onChangeViewMode || activeSubgraph
              ? 'top-14'
              : 'top-3'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-primary-base animate-pulse shrink-0" />
          <span className="truncate max-w-[260px]">
            {liveExecutionState.statusText ||
              (liveExecutionState.mode === 'sim' ? '后端模拟引擎正在执行' : '本机 ComfyUI 正在执行')}
          </span>
          {liveExecutionState.samplerProgress > 0 && (
            <span className="font-mono tabular-nums text-[11px] font-semibold text-primary-text shrink-0">
              {liveExecutionState.samplerProgress}%
            </span>
          )}
        </div>
      )}
    </>
  );
};
