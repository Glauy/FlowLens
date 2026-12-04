/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Star,
  Sparkles,
  RotateCcw,
  Undo2,
  Redo2,
  ChevronDown,
  ArrowRightLeft,
  ArrowUpDown,
  Download,
  Layers,
  BookOpen,
  Link2,
  Video,
  Music,
  Cpu,
  Edit2,
  FolderKanban,
  Package,
  FolderOpen,
  Expand,
  Minimize2,
  Trash2
} from 'lucide-react';
import { LayoutAlgorithm, LayoutDirection, SubgraphDefinition } from '../../types/workflow';
import { getModelVisualTheme } from '../../utils/modelBadges';
import { AppearancePopover } from '../Navigation/AppearancePopover';

interface ReaderHeaderProps {
  workflowName: string;
  onRenameWorkflow?: (newName: string) => void;
  modelInfo: string;
  nodeCount: number;
  linkCount: number;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onBack: () => void;
  currentLayout: LayoutAlgorithm;
  currentDirection: LayoutDirection;
  onApplyLayout: (algorithm: LayoutAlgorithm, direction?: LayoutDirection) => void;
  onAutoGroupOrganize?: () => void;
  onResetOriginal: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onExportWorkflow: () => void;
  isSheetOpen: boolean;
  onToggleSheet: () => void;
  assetCount: number;
  onOpenBindModal?: () => void;
  // Subgraph controls
  subgraphs?: SubgraphDefinition[];
  selectedNodeCount?: number;
  onCollapseStagesToSubgraphs?: () => void;
  onExpandAllSubgraphs?: () => void;
  onPackSelectedToSubgraph?: () => void;
  onEnterSubgraph?: (subgraphId: string) => void;
  onToggleSubgraphCollapsed?: (subgraphId: string) => void;
  onDissolveSubgraph?: (subgraphId: string) => void;
}

export const ReaderHeader: React.FC<ReaderHeaderProps> = ({
  workflowName,
  onRenameWorkflow,
  modelInfo,
  nodeCount,
  linkCount,
  isFavorite,
  onToggleFavorite,
  onBack,
  currentLayout,
  currentDirection,
  onApplyLayout,
  onAutoGroupOrganize,
  onResetOriginal,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onExportWorkflow,
  isSheetOpen,
  onToggleSheet,
  assetCount,
  onOpenBindModal,
  subgraphs = [],
  selectedNodeCount = 0,
  onCollapseStagesToSubgraphs,
  onExpandAllSubgraphs,
  onPackSelectedToSubgraph,
  onEnterSubgraph,
  onToggleSubgraphCollapsed,
  onDissolveSubgraph
}) => {
  const [isLayoutMenuOpen, setIsLayoutMenuOpen] = useState(false);
  const [isSubgraphMenuOpen, setIsSubgraphMenuOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(workflowName);
  const inputRef = useRef<HTMLInputElement>(null);
  const modelTheme = getModelVisualTheme(modelInfo);

  const normalizedLayout =
    currentLayout === 'quick' || currentLayout === 'advanced' ? 'smart' : currentLayout;

  const layoutBadgeText =
    normalizedLayout === 'functional'
      ? '功能重组'
      : normalizedLayout === 'semantic'
      ? '规范重组'
      : normalizedLayout === 'smart'
      ? '拓扑整理'
      : normalizedLayout === 'original'
      ? '原始'
      : '自定义';

  const collapsedCount = subgraphs.filter(s => s.collapsed).length;

  useEffect(() => {
    setNameDraft(workflowName);
  }, [workflowName]);

  useEffect(() => {
    if (isEditingName && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditingName]);

  const handleSaveRename = () => {
    setIsEditingName(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== workflowName && onRenameWorkflow) {
      onRenameWorkflow(trimmed);
    } else {
      setNameDraft(workflowName);
    }
  };

  return (
    <header className="h-14 px-4 bg-surface-card border-b border-border-base flex items-center justify-between z-30 select-none shrink-0">
      {/* Left: Back & Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onBack}
          className="p-2 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-lg transition-colors cursor-pointer"
          title="返回工作流库"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          {isEditingName ? (
            <input
              ref={inputRef}
              type="text"
              value={nameDraft}
              onChange={e => setNameDraft(e.target.value)}
              onBlur={handleSaveRename}
              onKeyDown={e => {
                if (e.key === 'Enter') handleSaveRename();
                if (e.key === 'Escape') {
                  setNameDraft(workflowName);
                  setIsEditingName(false);
                }
              }}
              className="text-sm font-semibold bg-surface-sunken border border-primary-border rounded-md px-2 py-0.5 text-text-strong outline-none ring-1 ring-focus-ring min-w-[180px] max-w-[280px]"
            />
          ) : (
            <div className="flex items-center gap-1.5 group/name min-w-0">
              <h1
                onDoubleClick={() => setIsEditingName(true)}
                className="text-sm font-semibold text-text-strong truncate max-w-[160px] sm:max-w-[280px] cursor-pointer hover:text-primary-text transition-colors"
                title={`${workflowName} (双击直接重命名)`}
              >
                {workflowName}
              </h1>
              <button
                onClick={() => setIsEditingName(true)}
                className="opacity-0 group-hover/name:opacity-100 p-1 text-text-subtle hover:text-text-base hover:bg-state-hover rounded-sm transition-all cursor-pointer"
                title="重命名工作流 (或双击标题)"
              >
                <Edit2 className="w-3 h-3" />
              </button>
            </div>
          )}

          <button
            onClick={onToggleFavorite}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              isFavorite
                ? 'text-status-warning-text hover:bg-status-warning-soft'
                : 'text-text-subtle hover:text-text-base hover:bg-state-hover'
            }`}
            title={isFavorite ? '取消收藏' : '加入收藏'}
          >
            <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>

      {/* Middle: Layout, Canonical Reorganize, Subgraphs & Undo/Redo Controls */}
      <div className="flex items-center gap-1.5">
        {/* Undo & Redo */}
        <div className="flex items-center bg-surface-sunken border border-border-base rounded-lg p-0.5">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className={`p-1.5 rounded-md transition-colors ${
              canUndo ? 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer' : 'text-text-subtle opacity-40 cursor-not-allowed'
            }`}
            title="撤销布局与子图调整 (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className={`p-1.5 rounded-md transition-colors ${
              canRedo ? 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer' : 'text-text-subtle opacity-40 cursor-not-allowed'
            }`}
            title="重做布局与子图调整 (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Auto Layout Dropdown (Merged cleanly into 2 clear strategies) */}
        <div className="relative">
          <button
            onClick={() => {
              setIsLayoutMenuOpen(prev => !prev);
              setIsSubgraphMenuOpen(false);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-card hover:bg-surface-popover border border-border-base rounded-lg text-xs font-medium text-text-base transition-colors cursor-pointer shadow-card whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary-text" />
            <span>自动布局</span>
            <span className="text-[10px] text-text-muted bg-surface-sunken border border-border-subtle px-1.5 py-0.5 rounded-sm font-mono">
              {layoutBadgeText}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
          </button>

          {isLayoutMenuOpen && (
            <div
              className="absolute top-full mt-1.5 left-0 w-80 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2 z-50 text-xs text-text-base"
              onMouseLeave={() => setIsLayoutMenuOpen(false)}
            >
              <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider px-2 py-1">
                选择常用布局策略（三选一）
              </div>

              <button
                onClick={() => {
                  onApplyLayout('smart');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer mb-1.5 border ${
                  normalizedLayout === 'smart'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>拓扑分层整理 · 保留原分组</span>
                  <span className="text-[10px] font-mono text-text-muted">Topology</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
                  保留工作流原有分组或已折叠子图，按依赖层级梳理连线并消除节点重叠。
                </div>
              </button>

              <button
                onClick={() => {
                  onApplyLayout('semantic');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer mb-1.5 border ${
                  normalizedLayout === 'semantic'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>规范阶段重组 · 按技术角色</span>
                  <span className="text-[10px] font-mono text-primary-text">Canonical</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
                  清除旧分组，将模型加载、提示词、采样、解码等按 6 大技术阶段归类重排。
                </div>
              </button>

              <button
                onClick={() => {
                  onApplyLayout('functional');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer mb-1 border ${
                  normalizedLayout === 'functional'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>功能模块重组 · 类子图链路</span>
                  <span className="text-[10px] font-mono text-status-success-text">Functional</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
                  按「去水印/重绘、超分放大、精修」等功能链路打包分组，专属模型与提示词随功能内聚，大幅减少跨组长连线。
                </div>
              </button>

              <div className="border-t border-border-subtle my-1 pt-1">
                <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider px-2 py-1">
                  排布方向
                </div>
                <div className="grid grid-cols-2 gap-1 px-1">
                  <button
                    onClick={() => {
                      onApplyLayout(normalizedLayout === 'original' || normalizedLayout === 'custom' ? 'smart' : normalizedLayout, 'LR');
                      setIsLayoutMenuOpen(false);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-sm font-medium cursor-pointer border ${
                      currentDirection === 'LR'
                        ? 'bg-primary-soft text-primary-text border-primary-border'
                        : 'bg-surface-sunken text-text-muted hover:text-text-strong border-transparent'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>左右 (LR)</span>
                  </button>
                  <button
                    onClick={() => {
                      onApplyLayout(normalizedLayout === 'original' || normalizedLayout === 'custom' ? 'smart' : normalizedLayout, 'TB');
                      setIsLayoutMenuOpen(false);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-sm font-medium cursor-pointer border ${
                      currentDirection === 'TB'
                        ? 'bg-primary-soft text-primary-text border-primary-border'
                        : 'bg-surface-sunken text-text-muted hover:text-text-strong border-transparent'
                    }`}
                  >
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    <span>上下 (TB)</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* One-Click Strip Old Groups & Canonical Re-Organize */}
        {onAutoGroupOrganize && (
          <button
            onClick={onAutoGroupOrganize}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border shadow-card whitespace-nowrap ${
              normalizedLayout === 'semantic'
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-surface-popover text-text-base border-border-base hover:border-primary-border'
            }`}
            title="删除原工作流杂乱分组，按统一规范自动分类重建阶段分组并防重叠重排"
          >
            <FolderKanban className="w-3.5 h-3.5 text-primary-text" />
            <span className="hidden sm:inline">规范重组</span>
          </button>
        )}

        {/* Subgraph Encapsulation Dropdown */}
        {onCollapseStagesToSubgraphs && (
          <div className="relative">
            <button
              onClick={() => {
                setIsSubgraphMenuOpen(prev => !prev);
                setIsLayoutMenuOpen(false);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border shadow-card whitespace-nowrap ${
                collapsedCount > 0
                  ? 'bg-primary-soft text-primary-text border-primary-border'
                  : 'bg-surface-card hover:bg-surface-popover text-text-base border-border-base hover:border-primary-border'
              }`}
              title="将同一职能链路的节点折叠封装为 ComfyUI 子图模块，减少跨区域连线疲劳"
            >
              <Package className="w-3.5 h-3.5 text-primary-text" />
              <span className="hidden sm:inline">子图</span>
              {subgraphs.length > 0 && (
                <span className="text-[10px] font-mono tabular-nums bg-surface-sunken border border-border-subtle px-1.5 py-0.5 rounded-sm text-text-strong">
                  {collapsedCount}/{subgraphs.length}
                </span>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
            </button>

            {isSubgraphMenuOpen && (
              <div
                className="absolute top-full mt-1.5 left-0 w-80 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2 z-50 text-xs text-text-base"
                onMouseLeave={() => setIsSubgraphMenuOpen(false)}
              >
                <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider px-2 py-1">
                  子图封装与抽象阅读
                </div>

                <button
                  onClick={() => {
                    onCollapseStagesToSubgraphs();
                    setIsSubgraphMenuOpen(false);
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
                        setIsSubgraphMenuOpen(false);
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
                      setIsSubgraphMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer hover:bg-state-hover text-text-base font-medium"
                  >
                    <Expand className="w-3.5 h-3.5 text-text-muted" />
                    <span>全部展开回主画布</span>
                  </button>
                )}

                {subgraphs.length > 0 && (
                  <div className="border-t border-border-subtle mt-1.5 pt-1.5">
                    <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider px-2 py-1">
                      当前子图模块 ({subgraphs.length})
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
                      {subgraphs.map(sg => (
                        <div
                          key={sg.id}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-surface-sunken border border-border-subtle"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: sg.color }}
                            />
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
                                  setIsSubgraphMenuOpen(false);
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
        )}

        {/* Reset Original Layout */}
        <button
          onClick={onResetOriginal}
          className="flex items-center gap-1 px-2.5 py-1.5 bg-surface-card hover:bg-surface-popover border border-border-base rounded-lg text-xs text-text-base transition-colors cursor-pointer whitespace-nowrap"
          title="恢复作者保存的原始节点坐标与分组"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden md:inline">恢复原始</span>
        </button>

        {/* Export JSON */}
        <button
          onClick={onExportWorkflow}
          className="p-2 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-lg transition-colors cursor-pointer"
          title="导出工作流 JSON"
        >
          <Download className="w-4 h-4" />
        </button>
      </div>

      {/* Right: Quick Graph Statistics & Single Unified Sheet Trigger Button */}
      <div className="flex items-center gap-2">
        {/* Model stats */}
        <div className="hidden xl:flex items-center gap-2 bg-surface-sunken border border-border-base rounded-lg px-3 py-1 text-xs font-mono tabular-nums">
          <span className="flex items-center gap-1.5 font-semibold text-text-strong">
            {modelTheme.category === 'video' && <Video className="w-3 h-3 shrink-0 text-primary-text" />}
            {modelTheme.category === 'audio' && <Music className="w-3 h-3 shrink-0 text-primary-text" />}
            {modelTheme.category === 'image' && <Sparkles className="w-3 h-3 shrink-0 text-primary-text" />}
            {modelTheme.category === 'universal' && <Cpu className="w-3 h-3 shrink-0 text-primary-text" />}
            <span>{modelInfo}</span>
          </span>
          <span className="text-border-strong">|</span>
          <span className="text-text-base flex items-center gap-1 font-medium">
            <Layers className="w-3 h-3 text-text-muted" />
            {nodeCount} 节点
          </span>
          <span className="text-text-muted">/ {linkCount} 连线</span>
        </div>

        {/* Direct 'Bind Asset' Quick Trigger Button */}
        {onOpenBindModal && (
          <button
            onClick={onOpenBindModal}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-surface-card hover:bg-surface-popover text-text-base border border-border-base hover:border-primary-border hover:text-primary-text transition-colors cursor-pointer shadow-card whitespace-nowrap"
            title="选择工作流节点与输入参数，绑定素材库素材"
          >
            <Link2 className="w-3.5 h-3.5 text-primary-text" />
            <span className="hidden sm:inline">绑定素材</span>
          </button>
        )}

        {/* Unified Sheet Trigger */}
        <button
          onClick={onToggleSheet}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-card border whitespace-nowrap shrink-0 ${
            isSheetOpen
              ? 'bg-primary-soft text-primary-text border-primary-border'
              : 'bg-surface-card hover:bg-surface-popover text-text-base border-border-base hover:border-border-strong'
          }`}
          title="打开工作流档案与知识备忘 (快捷键: I)"
        >
          <BookOpen className="w-3.5 h-3.5 text-primary-text" />
          <span>资料与备忘</span>
          {assetCount > 0 && (
            <span className="text-[10px] font-mono tabular-nums text-text-muted">
              ({assetCount})
            </span>
          )}
        </button>

        {/* Theme & Light/Dark Appearance Switcher */}
        <AppearancePopover placement="header" />
      </div>
    </header>
  );
};
