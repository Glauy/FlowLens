/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ChevronDown, Expand, FolderOpen, Minimize2, Package, Trash2 } from 'lucide-react';
import type { SubgraphDefinition } from '../../../types/workflow';

interface SubgraphDropdownMenuProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  subgraphs: SubgraphDefinition[];
  collapsedCount: number;
  selectedNodeCount: number;
  onCollapseStagesToSubgraphs: () => void;
  onExpandAllSubgraphs?: () => void;
  onPackSelectedToSubgraph?: () => void;
  onEnterSubgraph?: (subgraphId: string) => void;
  onToggleSubgraphCollapsed?: (subgraphId: string) => void;
  onDissolveSubgraph?: (subgraphId: string) => void;
}

export const SubgraphDropdownMenu: React.FC<SubgraphDropdownMenuProps> = ({
  isOpen,
  onToggle,
  onClose,
  subgraphs,
  collapsedCount,
  selectedNodeCount,
  onCollapseStagesToSubgraphs,
  onExpandAllSubgraphs,
  onPackSelectedToSubgraph,
  onEnterSubgraph,
  onToggleSubgraphCollapsed,
  onDissolveSubgraph
}) => {
  return (
    <div className="relative">
      <button
        onClick={onToggle}
        className={`h-8 flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer border whitespace-nowrap ${
          collapsedCount > 0
            ? 'bg-primary-soft text-primary-text border-primary-border'
            : 'bg-surface-card hover:bg-state-hover text-text-base border-border-base hover:border-border-strong'
        }`}
        title="将同一职能链路的节点折叠封装为 ComfyUI 子图模块，减少跨区域连线疲劳"
      >
        <Package className="w-3.5 h-3.5 text-primary-text" />
        <span className="hidden sm:inline">子图</span>
        {subgraphs.length > 0 && (
          <span className="text-[10px] font-mono tabular-nums text-text-subtle">
            {collapsedCount}/{subgraphs.length}
          </span>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-text-subtle" />
      </button>

      {isOpen && (
        <div
          className="absolute top-full mt-1.5 left-0 w-80 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2 z-50 text-xs text-text-base"
        >
          <div className="text-[11px] font-medium text-text-subtle px-2 py-1">子图封装与抽象阅读</div>

          <button
            onClick={() => {
              onCollapseStagesToSubgraphs();
              onClose();
            }}
            className="w-full flex flex-col items-start px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer mb-1 border border-transparent hover:bg-state-hover"
          >
            <div className="font-semibold text-text-strong flex items-center gap-1.5">
              <Minimize2 className="w-3.5 h-3.5 text-primary-text" />
              <span>按阶段一键封装为子图</span>
            </div>
            <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
              将加载、条件编码、采样、解码等节点群封装为独立子图模块，仅暴露输入/输出端口。
            </div>
          </button>

          {onPackSelectedToSubgraph && (
            <button
              disabled={selectedNodeCount < 2}
              onClick={() => {
                if (selectedNodeCount >= 2) {
                  onPackSelectedToSubgraph();
                  onClose();
                }
              }}
              className={`w-full flex flex-col items-start px-2.5 py-2 rounded-md text-left transition-colors mb-1 border ${
                selectedNodeCount >= 2
                  ? 'border-primary-border bg-primary-soft text-primary-text cursor-pointer'
                  : 'border-transparent opacity-50 cursor-not-allowed text-text-muted'
              }`}
            >
              <div className="font-semibold flex items-center justify-between w-full">
                <span className="flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5" />
                  <span>将选中节点打包为子图</span>
                </span>
                {selectedNodeCount >= 2 && (
                  <span className="text-[10px] font-mono tabular-nums">已选 {selectedNodeCount}</span>
                )}
              </div>
              <div className="text-[11px] text-text-muted mt-0.5">
                {selectedNodeCount >= 2
                  ? `立即将当前选中的 ${selectedNodeCount} 个节点封装为自定义子图`
                  : '在画布框选或 Shift 多选 ≥2 个节点后即可打包'}
              </div>
            </button>
          )}

          {collapsedCount > 0 && onExpandAllSubgraphs && (
            <button
              onClick={() => {
                onExpandAllSubgraphs();
                onClose();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer hover:bg-state-hover text-text-base font-medium"
            >
              <Expand className="w-3.5 h-3.5 text-text-muted" />
              <span>全部展开回主画布</span>
            </button>
          )}

          {subgraphs.length > 0 && (
            <div className="border-t border-border-subtle mt-1.5 pt-1.5">
              <div className="text-[11px] font-medium text-text-subtle px-2 py-1">
                当前子图模块 ({subgraphs.length})
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
                {subgraphs.map(sg => (
                  <div
                    key={sg.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-surface-sunken border border-border-subtle"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: sg.color }} />
                      <span className="text-[11px] font-medium text-text-strong truncate" title={sg.title}>
                        {sg.title}
                      </span>
                      <span className="text-[10px] font-mono text-text-subtle shrink-0">
                        ({sg.nodeIds.length})
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onEnterSubgraph && (
                        <button
                          onClick={() => {
                            onEnterSubgraph(sg.id);
                            onClose();
                          }}
                          className="p-1 text-primary-text hover:bg-primary-soft rounded-sm transition-colors cursor-pointer"
                          title="进入子图内部视图"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {onToggleSubgraphCollapsed && (
                        <button
                          onClick={() => onToggleSubgraphCollapsed(sg.id)}
                          className="px-1.5 py-0.5 text-[10px] bg-surface-card hover:bg-state-hover border border-border-base rounded-sm text-text-base cursor-pointer"
                          title={sg.collapsed ? '展开到主画布' : '重新折叠为子图'}
                        >
                          {sg.collapsed ? '展开' : '折叠'}
                        </button>
                      )}
                      {onDissolveSubgraph && (
                        <button
                          onClick={() => onDissolveSubgraph(sg.id)}
                          className="p-1 text-text-muted hover:text-status-danger-text hover:bg-status-danger-soft rounded-sm transition-colors cursor-pointer"
                          title="解散该子图定义"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
