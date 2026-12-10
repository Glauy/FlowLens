/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ComfyWorkflowRaw,
  ComfyNode
} from '../../types/workflow';
import {
  ConnectedPortsMap,
  getEffectiveNodeDimensions
} from '../../utils/graphGeometry';
import {
  Search,
  X,
  ChevronUp,
  ChevronDown,
  ArrowRight,
  Filter
} from 'lucide-react';
import { resolveNodeColor, type NodeColorConfig } from '../../utils/nodeColorRules';

export type NodeCategoryFilter = 'all' | 'prompt' | 'sampler' | 'loader' | 'output' | 'media';

interface CanvasNodeFinderProps {
  isOpen: boolean;
  onClose: () => void;
  raw: ComfyWorkflowRaw;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  viewport: { x: number; y: number; zoom: number };
  containerDimensions: { width: number; height: number };
  onUpdateViewport: (viewport: { x: number; y: number; zoom: number }) => void;
  onSelectNode: (nodeId: string | null) => void;
  onHighlightNode?: (nodeId: string | null) => void;
  hideUnconnectedPorts?: boolean;
  connectedPortsMap?: ConnectedPortsMap;
  nodeColorConfig?: NodeColorConfig;
}

export const CanvasNodeFinder: React.FC<CanvasNodeFinderProps> = ({
  isOpen,
  onClose,
  raw,
  nodePositions,
  nodeSizes,
  collapsedNodeIds,
  viewport,
  containerDimensions,
  onUpdateViewport,
  onSelectNode,
  onHighlightNode,
  hideUnconnectedPorts = false,
  connectedPortsMap,
  nodeColorConfig
}) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<NodeCategoryFilter>('all');
  const [currentIndex, setCurrentIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Store latest values in stable refs to prevent re-triggering effects when viewport changes
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const containerDimsRef = useRef(containerDimensions);
  containerDimsRef.current = containerDimensions;

  const nodePositionsRef = useRef(nodePositions);
  nodePositionsRef.current = nodePositions;

  const nodeSizesRef = useRef(nodeSizes);
  nodeSizesRef.current = nodeSizes;

  const collapsedSetRef = useRef<Set<string>>(new Set(collapsedNodeIds || []));
  collapsedSetRef.current = new Set(collapsedNodeIds || []);

  // Auto-focus input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    } else {
      onHighlightNode?.(null);
    }
  }, [isOpen, onHighlightNode]);

  // Node category classifier
  const getNodeCategory = useCallback((node: ComfyNode): NodeCategoryFilter => {
    const type = (node.type || '').toLowerCase();
    const title = (node.title || '').toLowerCase();

    if (type.includes('clip') || title.includes('prompt') || title.includes('提示词') || type.includes('textencode')) {
      return 'prompt';
    }
    if (type.includes('sampler') || title.includes('sampler') || title.includes('采样') || type.includes('flowmatch')) {
      return 'sampler';
    }
    if (type.includes('loader') || type.includes('checkpoint') || type.includes('lora') || title.includes('模型') || type.includes('vae')) {
      return 'loader';
    }
    if (type.includes('save') || type.includes('preview') || title.includes('输出') || title.includes('保存') || type.includes('combine')) {
      return 'output';
    }
    if (type.includes('image') || type.includes('video') || type.includes('audio') || type.includes('mask') || type.includes('detailer')) {
      return 'media';
    }
    return 'all';
  }, []);

  // Filter matched nodes based on query and category
  const matchedNodes = useMemo(() => {
    const q = query.trim().toLowerCase();

    return raw.nodes.filter(node => {
      // 1. Category tab filter
      if (categoryFilter !== 'all') {
        const cat = getNodeCategory(node);
        if (cat !== categoryFilter) return false;
      }

      // If no query string, include all within category
      if (!q) return true;

      // 2. Title and Type match
      const title = (node.title || '').toLowerCase();
      const type = (node.type || '').toLowerCase();
      const idStr = String(node.id);

      if (title.includes(q) || type.includes(q)) return true;
      if (q === idStr || q === `#${idStr}`) return true;

      // 3. Widget parameters match (prompts, model names, step count, etc.)
      const widgets = node.widgets_values || [];
      for (const w of widgets) {
        if (typeof w === 'string' && w.toLowerCase().includes(q)) {
          return true;
        }
        if (typeof w === 'number' && String(w) === q) {
          return true;
        }
      }

      return false;
    });
  }, [raw.nodes, query, categoryFilter, getNodeCategory]);

  // Center canvas on target node (stable function using refs)
  const navigateToNode = useCallback(
    (node: ComfyNode) => {
      const id = String(node.id);
      const pos = nodePositionsRef.current[id] || { x: 0, y: 0 };
      const [w, h] = getEffectiveNodeDimensions(node, {
        hideUnconnectedPorts,
        connectedPorts: connectedPortsMap?.get(id),
        overrideSize: nodeSizesRef.current?.[id],
        collapsed: collapsedSetRef.current.has(id)
      });

      const targetCenterX = pos.x + w / 2;
      const targetCenterY = pos.y + h / 2;

      const currentZoom = viewportRef.current.zoom;
      const dims = containerDimsRef.current;

      // Ensure pleasant zoom level (at least 0.75x so user can read parameters)
      const targetZoom = Math.min(Math.max(currentZoom, 0.75), 1.25);

      const targetX = dims.width / 2 - targetCenterX * targetZoom;
      const targetY = dims.height / 2 - targetCenterY * targetZoom;

      onUpdateViewport({
        x: Math.round(targetX),
        y: Math.round(targetY),
        zoom: targetZoom
      });

      onSelectNode(id);
      onHighlightNode?.(id);
    },
    [onUpdateViewport, onSelectNode, onHighlightNode, hideUnconnectedPorts, connectedPortsMap]
  );

  const navigateToNodeRef = useRef(navigateToNode);
  navigateToNodeRef.current = navigateToNode;
  const matchedNodesRef = useRef(matchedNodes);
  matchedNodesRef.current = matchedNodes;

  // Auto-navigate to first match when query or specific category filter changes
  useEffect(() => {
    if (!isOpen || (!query.trim() && categoryFilter === 'all')) return;
    const matches = matchedNodesRef.current;
    if (matches.length > 0) {
      setCurrentIndex(0);
      navigateToNodeRef.current(matches[0]);
    }
  }, [query, categoryFilter, isOpen]);

  // Keep active row visible when stepping through results
  useEffect(() => {
    if (!listRef.current) return;
    const rows = listRef.current.querySelectorAll('[data-finder-item]');
    rows[currentIndex]?.scrollIntoView({ block: 'nearest' });
  }, [currentIndex]);

  // Step to Next Match
  const handleNext = () => {
    if (matchedNodes.length === 0) return;
    const nextIdx = (currentIndex + 1) % matchedNodes.length;
    setCurrentIndex(nextIdx);
    navigateToNode(matchedNodes[nextIdx]);
  };

  // Step to Previous Match
  const handlePrev = () => {
    if (matchedNodes.length === 0) return;
    const prevIdx = (currentIndex - 1 + matchedNodes.length) % matchedNodes.length;
    setCurrentIndex(prevIdx);
    navigateToNode(matchedNodes[prevIdx]);
  };

  // Keyboard navigation inside input (stopPropagation prevents leaking to canvas)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        handlePrev();
      } else {
        handleNext();
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      handleNext();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      handlePrev();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      data-canvas-overlay="true"
      className="absolute top-4 left-1/2 -translate-x-1/2 z-40 w-full max-w-lg px-4 select-none"
    >
      <div className="bg-surface-popover border border-border-strong rounded-lg shadow-popover overflow-hidden flex flex-col text-text-base">
        {/* Main Search Bar Row */}
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-border-base">
          <Search className="w-4 h-4 text-primary-text shrink-0" />

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="搜索节点名称、类型、参数 (如: KSampler, #3, Wan 2.1)..."
            className="flex-1 bg-transparent text-sm text-text-strong placeholder-text-subtle outline-none min-w-0"
          />

          {/* Matches Counter */}
          <div className="flex items-center gap-1.5 shrink-0">
            {matchedNodes.length > 0 ? (
              <span className="text-xs font-mono font-medium tabular-nums text-primary-text bg-primary-soft border border-primary-border px-2 py-0.5 rounded-sm">
                {currentIndex + 1} / {matchedNodes.length}
              </span>
            ) : query.trim() ? (
              <span className="text-xs font-mono tabular-nums text-text-subtle bg-surface-sunken border border-border-subtle px-2 py-0.5 rounded-sm">
                0 匹配
              </span>
            ) : (
              <span className="text-xs font-mono tabular-nums text-text-subtle">
                {raw.nodes.length} 节点
              </span>
            )}

            {/* Stepper Buttons */}
            <div className="flex items-center border border-border-base rounded-md overflow-hidden bg-surface-sunken">
              <button
                onClick={handlePrev}
                disabled={matchedNodes.length <= 1}
                className="p-1 text-text-muted hover:text-text-strong hover:bg-state-hover disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-colors"
                title="上一个匹配 (Shift+Enter / ↑)"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <div className="w-[1px] h-3 bg-border-base" />
              <button
                onClick={handleNext}
                disabled={matchedNodes.length <= 1}
                className="p-1 text-text-muted hover:text-text-strong hover:bg-state-hover disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-colors"
                title="下一个匹配 (Enter / ↓)"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-1 text-text-subtle hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer ml-1"
              title="关闭节点定位 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quick Category Filter Chips */}
        <div className="px-3 py-1.5 bg-surface-card border-b border-border-subtle flex items-center gap-1.5 overflow-x-auto text-[11px] scrollbar-none">
          <span className="text-text-subtle font-medium shrink-0 flex items-center gap-1 text-[10px]">
            <Filter className="w-2.5 h-2.5" />
            <span>分类:</span>
          </span>

          {[
            { id: 'all', label: '全部' },
            { id: 'prompt', label: '提示词' },
            { id: 'sampler', label: '采样器' },
            { id: 'loader', label: '模型载入' },
            { id: 'output', label: '成果输出' },
            { id: 'media', label: '图像/视频' }
          ].map(cat => (
            <button
              key={cat.id}
              onClick={() => {
                setCategoryFilter(cat.id as NodeCategoryFilter);
                setCurrentIndex(0);
              }}
              className={`px-2 py-0.5 rounded-sm transition-colors cursor-pointer shrink-0 font-medium border ${
                categoryFilter === cat.id
                  ? 'bg-primary-soft text-primary-text border-primary-border'
                  : 'border-transparent text-text-muted hover:text-text-strong hover:bg-state-hover'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Matched Nodes Dropdown List (shown on search query OR active category filter) */}
        {(query.trim() || categoryFilter !== 'all') && matchedNodes.length > 0 && (
          <div ref={listRef} className="max-h-56 overflow-y-auto divide-y divide-border-subtle bg-surface-sunken">
            {matchedNodes.map((node, idx) => {
              const isSelected = idx === currentIndex;
              const headerColor = resolveNodeColor(node, nodeColorConfig).color;

              // Find matched snippet in widget values
              const matchedWidget = query.trim()
                ? (node.widgets_values || []).find(
                    w => typeof w === 'string' && w.toLowerCase().includes(query.trim().toLowerCase())
                  )
                : undefined;

              return (
                <div
                  key={String(node.id)}
                  data-finder-item
                  onClick={() => {
                    setCurrentIndex(idx);
                    navigateToNode(node);
                  }}
                  className={`px-3.5 py-2 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    isSelected ? 'bg-primary-soft border-l-2 border-primary-base' : 'hover:bg-state-hover'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: headerColor }}
                    />

                    <div className="min-w-0 flex flex-col">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-text-strong truncate">
                          {node.title || node.type}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-text-muted bg-surface-card border border-border-subtle px-1 rounded-sm">
                          #{node.id}
                        </span>
                        <span className="text-[10px] text-text-muted font-mono truncate max-w-[120px]">
                          {node.type}
                        </span>
                      </div>

                      {matchedWidget && typeof matchedWidget === 'string' && (
                        <span className="text-[10px] text-primary-text truncate max-w-sm mt-0.5 italic">
                          "{matchedWidget.slice(0, 80)}..."
                        </span>
                      )}
                    </div>
                  </div>

                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                      isSelected ? 'text-primary-text translate-x-0.5' : 'text-text-subtle'
                    }`}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
