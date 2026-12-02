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
  FolderKanban
} from 'lucide-react';
import { LayoutAlgorithm, LayoutDirection } from '../../types/workflow';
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
  isAgentOpen?: boolean;
  onToggleAgent?: () => void;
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
  isAgentOpen = false,
  onToggleAgent
}) => {
  const [isLayoutMenuOpen, setIsLayoutMenuOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(workflowName);
  const inputRef = useRef<HTMLInputElement>(null);
  const modelTheme = getModelVisualTheme(modelInfo);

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
    <header className="h-14 px-4 bg-surface-sidebar border-b border-border-base flex items-center justify-between z-30 select-none shrink-0">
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
                className="text-sm font-semibold text-text-strong truncate max-w-[180px] sm:max-w-[320px] cursor-pointer hover:text-primary-text transition-colors"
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

      {/* Middle: Layout & Undo/Redo Controls */}
      <div className="flex items-center gap-2">
        {/* Undo & Redo */}
        <div className="flex items-center bg-surface-sunken border border-border-base rounded-lg p-0.5">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className={`p-1.5 rounded-md transition-colors ${
              canUndo ? 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer' : 'text-text-subtle opacity-40 cursor-not-allowed'
            }`}
            title="撤销布局调整 (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className={`p-1.5 rounded-md transition-colors ${
              canRedo ? 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer' : 'text-text-subtle opacity-40 cursor-not-allowed'
            }`}
            title="重做布局调整 (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Auto Layout Dropdown */}
        <div className="relative">
          <button
            onClick={() => setIsLayoutMenuOpen(!isLayoutMenuOpen)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-card hover:bg-surface-popover border border-border-base rounded-lg text-xs font-medium text-text-base transition-colors cursor-pointer shadow-card"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary-text" />
            <span>自动布局</span>
            <span className="text-[10px] text-text-muted uppercase bg-surface-sunken border border-border-subtle px-1.5 py-0.5 rounded-sm font-mono">
              {currentLayout}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
          </button>

          {isLayoutMenuOpen && (
            <div
              className="absolute top-full mt-1.5 left-0 w-72 bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2 z-50 text-xs text-text-base"
              onMouseLeave={() => setIsLayoutMenuOpen(false)}
            >
              <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider px-2 py-1">
                选择布局与整理策略
              </div>

              <button
                onClick={() => {
                  onApplyLayout('semantic');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer mb-1 border ${
                  currentLayout === 'semantic'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>智能语义分组整理</span>
                  <span className="text-[10px] font-mono text-primary-text">Auto-Group</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5">
                  基于节点类型与端口规则自动划分阶段分组，防重叠重排。
                </div>
              </button>

              <button
                onClick={() => {
                  onApplyLayout('smart');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer mb-1 border ${
                  currentLayout === 'smart'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>Smart 分层 (推荐)</span>
                  <span className="text-[10px] font-mono text-text-muted">Dagre</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5">
                  智能拓扑分层，计算真实节点宽高与跨级连线。
                </div>
              </button>

              <button
                onClick={() => {
                  onApplyLayout('advanced');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer mb-1 border ${
                  currentLayout === 'advanced'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>Advanced 紧凑对齐</span>
                  <span className="text-[10px] font-mono text-text-muted">Enhanced</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5">
                  主干拉直、Reroute 压缩与群组自适应吸附。
                </div>
              </button>

              <button
                onClick={() => {
                  onApplyLayout('quick');
                  setIsLayoutMenuOpen(false);
                }}
                className={`w-full flex flex-col items-start px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer mb-1 border ${
                  currentLayout === 'quick'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'border-transparent hover:bg-state-hover'
                }`}
              >
                <div className="font-semibold flex items-center justify-between w-full">
                  <span>Quick 轻量级分级</span>
                  <span className="text-[10px] font-mono text-text-muted">Topological</span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5">
                  快速依赖深层排布，结构直观简洁。
                </div>
              </button>

              <div className="border-t border-border-subtle my-1 pt-1">
                <div className="text-[10px] font-semibold text-text-muted uppercase tracking-wider px-2 py-1">
                  布局方向
                </div>
                <div className="grid grid-cols-2 gap-1 px-1">
                  <button
                    onClick={() => {
                      onApplyLayout(currentLayout, 'LR');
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
                      onApplyLayout(currentLayout, 'TB');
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

        {/* One-Click Semantic Auto-Group & Organize */}
        {onAutoGroupOrganize && (
          <button
            onClick={onAutoGroupOrganize}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border shadow-card ${
              currentLayout === 'semantic'
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-surface-popover text-text-base border-border-base hover:border-primary-border'
            }`}
            title="按规则自动识别节点职责、创建阶段分组并防重叠重排"
          >
            <FolderKanban className="w-3.5 h-3.5 text-primary-text" />
            <span className="hidden sm:inline">智能分组</span>
          </button>
        )}

        {/* Reset Original Layout */}
        <button
          onClick={onResetOriginal}
          className="flex items-center gap-1 px-2.5 py-1.5 bg-surface-card hover:bg-surface-popover border border-border-base rounded-lg text-xs text-text-base transition-colors cursor-pointer"
          title="恢复作者保存的原始节点坐标与分组"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">恢复原始</span>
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
      <div className="flex items-center gap-2.5">
        {/* Model stats */}
        <div className="hidden lg:flex items-center gap-2 bg-surface-sunken border border-border-base rounded-lg px-3 py-1 text-xs font-mono tabular-nums">
          <span className="flex items-center gap-1.5 font-semibold text-text-strong">
            {modelTheme.category === 'video' && <Video className="w-3 h-3 shrink-0 text-primary-text" />}
            {modelTheme.category === 'audio' && <Music className="w-3 h-3 shrink-0 text-primary-text" />}
            {modelTheme.category === 'image' && <Sparkles className="w-3 h-3 shrink-0 text-primary-text" />}
            {modelTheme.category === 'universal' && <Cpu className="w-3 h-3 shrink-0 text-primary-text" />}
            <span>{modelInfo}</span>
          </span>
          <span className="text-border-strong">|</span>
          <span className="text-text-base flex items-center gap-1">
            <Layers className="w-3 h-3 text-text-subtle" />
            {nodeCount} 节点
          </span>
          <span className="text-text-subtle">/ {linkCount} 连线</span>
        </div>

        {/* Direct 'Bind Asset' Quick Trigger Button */}
        {onOpenBindModal && (
          <button
            onClick={onOpenBindModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface-card hover:bg-surface-popover text-text-base border border-border-base hover:border-primary-border hover:text-primary-text transition-colors cursor-pointer shadow-card"
            title="选择工作流节点与输入参数，绑定素材库素材"
          >
            <Link2 className="w-3.5 h-3.5 text-primary-text" />
            <span className="hidden sm:inline">绑定素材</span>
          </button>
        )}

        {/* Unified Sheet Trigger */}
        <button
          onClick={onToggleSheet}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-card border whitespace-nowrap shrink-0 ${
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

        {/* Product Agent Copilot Trigger */}
        {onToggleAgent && (
          <button
            type="button"
            onClick={onToggleAgent}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-card border whitespace-nowrap shrink-0 ${
              isAgentOpen
                ? 'bg-primary-soft text-primary-text border-primary-border'
                : 'bg-surface-card hover:bg-surface-popover text-text-base border-border-base hover:border-border-strong'
            }`}
            title="打开工作流智能助手 (快捷键: ⌘J)"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary-text" />
            <span>智能助手</span>
          </button>
        )}

        {/* Theme & Light/Dark Appearance Switcher */}
        <AppearancePopover placement="header" />
      </div>
    </header>
  );
};
