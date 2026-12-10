/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Search, Check, Trash2, ChevronDown, Sliders } from 'lucide-react';
import { ComfyNode, AssetRecord, WorkflowAssetRecord } from '../../../types/workflow';
import { CandidateNode } from '../../../utils/nodeCandidateUtils';

interface BindTargetContextBarProps {
  currentNode?: ComfyNode;
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  targetType: 'input_slot' | 'widget_param' | 'node_primary';
  onSelectTarget: (
    type: 'input_slot' | 'widget_param' | 'node_primary',
    slotIndex: number | null,
    paramName: string
  ) => void;
  selectedSlotIndex: number | null;
  selectedParamName: string;
  isNodePickerOpen: boolean;
  setIsNodePickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isSlotPickerOpen: boolean;
  setIsSlotPickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  nodeDropdownRef: React.RefObject<HTMLDivElement | null>;
  slotDropdownRef: React.RefObject<HTMLDivElement | null>;
  nodeCategoryFilter: 'all' | 'input' | 'output';
  setNodeCategoryFilter: (cat: 'all' | 'input' | 'output') => void;
  nodeSearchQuery: string;
  setNodeSearchQuery: (q: string) => void;
  inputNodesCount: number;
  outputNodesCount: number;
  allCandidatesCount: number;
  filteredNodes: CandidateNode[];
  eligibleInputs: { inp: NonNullable<ComfyNode['inputs']>[number]; idx: number }[];
  eligibleWidgets: { w: unknown; idx: number }[];
  currentlyBoundToThisNode?: { link: WorkflowAssetRecord; asset: AssetRecord };
  onUnbindCurrentNode: () => void;
}

export const BindTargetContextBar: React.FC<BindTargetContextBarProps> = ({
  currentNode,
  selectedNodeId,
  onSelectNode,
  targetType,
  onSelectTarget,
  selectedSlotIndex,
  selectedParamName,
  isNodePickerOpen,
  setIsNodePickerOpen,
  isSlotPickerOpen,
  setIsSlotPickerOpen,
  nodeDropdownRef,
  slotDropdownRef,
  nodeCategoryFilter,
  setNodeCategoryFilter,
  nodeSearchQuery,
  setNodeSearchQuery,
  inputNodesCount,
  outputNodesCount,
  allCandidatesCount,
  filteredNodes,
  eligibleInputs,
  eligibleWidgets,
  currentlyBoundToThisNode,
  onUnbindCurrentNode
}) => {
  return (
    <div className="px-5 py-2.5 bg-surface-card border-b border-border-base flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-3">
        {/* Target Node Selector Dropdown */}
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-text-muted font-medium">目标节点:</span>
          <div className="relative" ref={nodeDropdownRef}>
            <button
              type="button"
              onClick={() => setIsNodePickerOpen(prev => !prev)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-text-strong font-medium transition-colors cursor-pointer text-xs"
            >
              {currentNode ? (
                <>
                  <span className="text-primary-text font-mono tabular-nums font-bold">#{currentNode.id}</span>
                  <span className="truncate max-w-[150px]">{currentNode.title || currentNode.type}</span>
                </>
              ) : (
                <span className="text-text-muted">选择目标节点...</span>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-text-muted ml-0.5" />
            </button>

            {isNodePickerOpen && (
              <div className="absolute top-full left-0 mt-1.5 w-80 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2.5 z-50 text-xs">
                <div className="flex items-center bg-surface-sunken p-0.5 rounded-md border border-border-base text-[11px] mb-2">
                  <button
                    onClick={() => setNodeCategoryFilter('input')}
                    className={`flex-1 py-1 rounded-sm font-medium cursor-pointer ${
                      nodeCategoryFilter === 'input'
                        ? 'bg-primary-soft text-primary-text border border-primary-border'
                        : 'text-text-muted hover:text-text-strong'
                    }`}
                  >
                    输入节点 ({inputNodesCount})
                  </button>
                  <button
                    onClick={() => setNodeCategoryFilter('output')}
                    className={`flex-1 py-1 rounded-sm font-medium cursor-pointer ${
                      nodeCategoryFilter === 'output'
                        ? 'bg-primary-soft text-primary-text border border-primary-border'
                        : 'text-text-muted hover:text-text-strong'
                    }`}
                  >
                    输出 ({outputNodesCount})
                  </button>
                  <button
                    onClick={() => setNodeCategoryFilter('all')}
                    className={`flex-1 py-1 rounded-sm font-medium cursor-pointer ${
                      nodeCategoryFilter === 'all'
                        ? 'bg-primary-soft text-primary-text border border-primary-border'
                        : 'text-text-muted hover:text-text-strong'
                    }`}
                  >
                    全部 ({allCandidatesCount})
                  </button>
                </div>

                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="搜索节点 ID 或名称..."
                    value={nodeSearchQuery}
                    onChange={e => setNodeSearchQuery(e.target.value)}
                    className="w-full bg-surface-sunken border border-border-base rounded-md pl-8 pr-2 py-1 text-xs text-text-strong outline-none focus:border-primary-border"
                    autoFocus
                  />
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                  {filteredNodes.map(n => {
                    const isCur = String(n.id) === String(selectedNodeId);
                    return (
                      <div
                        key={n.id}
                        onClick={() => onSelectNode(n.id)}
                        className={`p-2 rounded-md flex items-center justify-between cursor-pointer border ${
                          isCur
                            ? 'bg-primary-soft border-primary-border text-text-strong'
                            : 'bg-surface-sunken border-border-subtle hover:bg-state-hover text-text-base'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono tabular-nums text-primary-text font-bold shrink-0">#{n.id}</span>
                            <span className="truncate font-medium">{n.title}</span>
                          </div>
                          <span className="text-[10px] text-text-subtle font-mono truncate block">{n.type}</span>
                        </div>
                        {n.currentBoundAssetName && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-sm bg-status-success-soft border border-status-success-border text-status-success-text shrink-0">
                            已绑
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Target Parameter / Slot Selector */}
        {currentNode && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-text-muted font-medium">绑定槽位:</span>
            <div className="relative" ref={slotDropdownRef}>
              <button
                type="button"
                onClick={() => setIsSlotPickerOpen(prev => !prev)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-text-base hover:text-text-strong transition-colors cursor-pointer text-xs"
              >
                <Sliders className="w-3 h-3 text-primary-text" />
                <span className="truncate max-w-[140px]">
                  {targetType === 'node_primary'
                    ? '默认主输入 / 核心展示'
                    : targetType === 'input_slot'
                    ? `输入端口: ${selectedParamName || 'slot_' + selectedSlotIndex}`
                    : `参数: ${selectedParamName}`}
                </span>
                <ChevronDown className="w-3 h-3 text-text-muted ml-0.5" />
              </button>

              {isSlotPickerOpen && (
                <div className="absolute top-full left-0 mt-1.5 w-64 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2 z-50 text-xs space-y-1">
                  <div
                    onClick={() => onSelectTarget('node_primary', null, '')}
                    className={`p-2 rounded-md cursor-pointer flex items-center justify-between ${
                      targetType === 'node_primary'
                        ? 'bg-primary-soft text-primary-text font-semibold'
                        : 'hover:bg-state-hover text-text-base'
                    }`}
                  >
                    <span>默认主输入 / 核心展示</span>
                    {targetType === 'node_primary' && <Check className="w-3.5 h-3.5" />}
                  </div>

                  {eligibleInputs.length > 0 && (
                    <div className="border-t border-border-subtle pt-1">
                      <div className="text-[10px] text-text-subtle uppercase px-2 py-0.5">媒体输入端口</div>
                      {eligibleInputs.map(({ inp, idx }) => (
                        <div
                          key={idx}
                          onClick={() => onSelectTarget('input_slot', idx, inp.name)}
                          className={`p-1.5 rounded-md cursor-pointer flex items-center justify-between ${
                            targetType === 'input_slot' && selectedSlotIndex === idx
                              ? 'bg-primary-soft text-primary-text font-semibold'
                              : 'hover:bg-state-hover text-text-base'
                          }`}
                        >
                          <span>
                            {inp.name} ({inp.type})
                          </span>
                          {targetType === 'input_slot' && selectedSlotIndex === idx && <Check className="w-3 h-3" />}
                        </div>
                      ))}
                    </div>
                  )}

                  {eligibleWidgets.length > 0 && (
                    <div className="border-t border-border-subtle pt-1">
                      <div className="text-[10px] text-text-subtle uppercase px-2 py-0.5">素材参数 (Widgets)</div>
                      {eligibleWidgets.map(({ w, idx }) => (
                        <div
                          key={idx}
                          onClick={() => onSelectTarget('widget_param', idx, `widget_${idx}`)}
                          className={`p-1.5 rounded-md cursor-pointer flex items-center justify-between ${
                            targetType === 'widget_param' && selectedSlotIndex === idx
                              ? 'bg-primary-soft text-primary-text font-semibold'
                              : 'hover:bg-state-hover text-text-base'
                          }`}
                        >
                          <span className="truncate max-w-[200px]">
                            [{idx}]: {String(w)}
                          </span>
                          {targetType === 'widget_param' && selectedSlotIndex === idx && <Check className="w-3 h-3" />}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Currently Bound Status & Quick Unbind */}
      {currentlyBoundToThisNode && (
        <div className="flex items-center gap-2 text-xs bg-surface-sunken px-2.5 py-1 rounded-md border border-border-base">
          <span className="text-text-subtle">当前已挂载:</span>
          <span className="text-status-success-text font-medium truncate max-w-[150px]">
            {currentlyBoundToThisNode.asset.name}
          </span>
          <button
            type="button"
            onClick={onUnbindCurrentNode}
            className="text-status-danger-text hover:bg-status-danger-soft text-xs font-semibold px-1.5 py-0.5 rounded-sm transition-colors cursor-pointer flex items-center gap-0.5"
            title="解除绑定"
          >
            <Trash2 className="w-3 h-3" />
            <span>解绑</span>
          </button>
        </div>
      )}
    </div>
  );
};
