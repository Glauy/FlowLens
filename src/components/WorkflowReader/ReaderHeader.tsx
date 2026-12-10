/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Cpu,
  Edit2,
  Image as ImageIcon,
  Music,
  Star,
  Video
} from 'lucide-react';
import type {
  LayoutDirection,
  LayoutViewId,
  SubgraphDefinition
} from '../../types/workflow';
import type { LayoutViewSummary } from '../../hooks/organizer/organizerTypes';
import { getModelVisualTheme } from '../../utils/modelBadges';
import type { LlmProviderId } from '../../lib/llm/workflowLlmClient';
import { LayoutStrategyMenu } from './header/LayoutStrategyMenu';
import { SubgraphDropdownMenu } from './header/SubgraphDropdownMenu';
import { WorkflowExportMenu } from './header/WorkflowExportMenu';
import { HeaderMoreMenu } from './header/HeaderMoreMenu';

type HeaderMenuKey = 'layout' | 'subgraph' | 'export' | 'more' | null;

interface ReaderHeaderProps {
  workflowName: string;
  onRenameWorkflow?: (newName: string) => void;
  modelInfo: string;
  nodeCount: number;
  linkCount?: number;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onBack: () => void;
  activeViewId: LayoutViewId;
  isLayoutModified: boolean;
  isLayoutStale: boolean;
  viewSummaries: Record<LayoutViewId, LayoutViewSummary>;
  currentDirection: LayoutDirection;
  onSelectLayoutView: (viewId: LayoutViewId) => void;
  onRecomputeLayoutView: (viewId: LayoutViewId, direction?: LayoutDirection) => void;
  onRestoreViewBaseline: (viewId?: LayoutViewId) => void;
  onChangeDirection: (direction: LayoutDirection) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onExportWorkflow: () => void;
  onExportApiPrompt?: () => void;
  onExportBundle?: () => void;
  isExportingBundle?: boolean;
  isSheetOpen: boolean;
  onToggleSheet: () => void;
  assetCount: number;
  onOpenBindModal?: () => void;
  subgraphs?: SubgraphDefinition[];
  selectedNodeCount?: number;
  onCollapseStagesToSubgraphs?: () => void;
  onExpandAllSubgraphs?: () => void;
  onPackSelectedToSubgraph?: () => void;
  onEnterSubgraph?: (subgraphId: string) => void;
  onToggleSubgraphCollapsed?: (subgraphId: string) => void;
  onDissolveSubgraph?: (subgraphId: string) => void;
  isLlmOrganizing?: boolean;
  onOrganizeWithLlm?: (providerId?: LlmProviderId, model?: string) => void;
}

export const ReaderHeader: React.FC<ReaderHeaderProps> = ({
  workflowName,
  onRenameWorkflow,
  modelInfo,
  nodeCount,
  isFavorite,
  onToggleFavorite,
  onBack,
  activeViewId,
  isLayoutModified,
  isLayoutStale,
  viewSummaries,
  currentDirection,
  onSelectLayoutView,
  onRecomputeLayoutView,
  onRestoreViewBaseline,
  onChangeDirection,
  onExportWorkflow,
  onExportApiPrompt,
  onExportBundle,
  isExportingBundle = false,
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
  onDissolveSubgraph,
  isLlmOrganizing = false,
  onOrganizeWithLlm
}) => {
  const [openMenu, setOpenMenu] = useState<HeaderMenuKey>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(workflowName);
  const headerRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const modelTheme = getModelVisualTheme(modelInfo);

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

  useEffect(() => {
    if (!openMenu) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const handleSaveRename = () => {
    setIsEditingName(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== workflowName && onRenameWorkflow) {
      onRenameWorkflow(trimmed);
    } else {
      setNameDraft(workflowName);
    }
  };

  const toggleMenu = (key: Exclude<HeaderMenuKey, null>) => {
    setOpenMenu(prev => (prev === key ? null : key));
  };

  return (
    <header
      ref={headerRef}
      className="h-13 px-4 bg-surface-sidebar border-b border-border-base flex items-center justify-between gap-4 z-30 select-none shrink-0"
    >
      {/* Zone 1: Workflow Identity & Quiet Single-Line Context */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          onClick={onBack}
          className="h-8 w-8 shrink-0 flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
          title="返回工作流库"
          aria-label="返回工作流库"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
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
              className="text-sm font-semibold bg-surface-sunken border border-primary-border rounded-md px-2 py-0.5 text-text-strong outline-none ring-1 ring-focus-ring min-w-[180px] max-w-[320px]"
            />
          ) : (
            <div className="flex items-center gap-1 group/name min-w-0">
              <h1
                onDoubleClick={() => setIsEditingName(true)}
                className="text-sm font-semibold text-text-strong truncate max-w-[180px] sm:max-w-[280px] lg:max-w-[380px] cursor-pointer hover:text-primary-text transition-colors"
                title={`${workflowName}（双击可直接重命名）`}
              >
                {workflowName}
              </h1>
              <button
                type="button"
                onClick={() => setIsEditingName(true)}
                className="opacity-0 group-hover/name:opacity-100 p-1 shrink-0 text-text-subtle hover:text-text-base hover:bg-state-hover rounded-sm transition-[opacity,colors] cursor-pointer"
                title="重命名工作流"
                aria-label="重命名工作流"
              >
                <Edit2 className="w-3 h-3" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleFavorite}
            className={`p-1.5 shrink-0 rounded-md transition-colors cursor-pointer ${
              isFavorite
                ? 'text-status-warning-text hover:bg-status-warning-soft'
                : 'text-text-subtle hover:text-text-base hover:bg-state-hover'
            }`}
            title={isFavorite ? '取消收藏' : '加入收藏'}
            aria-label={isFavorite ? '取消收藏' : '加入收藏'}
          >
            <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          <div className="hidden lg:flex items-center gap-1.5 pl-2 ml-1 border-l border-border-subtle text-xs text-text-muted whitespace-nowrap shrink-0">
            <span className="inline-flex items-center gap-1 text-text-base font-medium whitespace-nowrap">
              {modelTheme.category === 'video' && <Video className="w-3.5 h-3.5 shrink-0 text-text-subtle" />}
              {modelTheme.category === 'audio' && <Music className="w-3.5 h-3.5 shrink-0 text-text-subtle" />}
              {modelTheme.category === 'image' && <ImageIcon className="w-3.5 h-3.5 shrink-0 text-text-subtle" />}
              {modelTheme.category === 'universal' && <Cpu className="w-3.5 h-3.5 shrink-0 text-text-subtle" />}
              <span>{modelInfo}</span>
            </span>
            <span className="text-text-subtle" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-text-subtle whitespace-nowrap">
              {nodeCount} 节点
            </span>
          </div>
        </div>
      </div>

      {/* Zone 2: Canvas Structure & Organization */}
      <div className="flex items-center gap-2 shrink-0">
        <LayoutStrategyMenu
          isOpen={openMenu === 'layout'}
          onToggle={() => toggleMenu('layout')}
          onClose={() => setOpenMenu(null)}
          activeViewId={activeViewId}
          isModified={isLayoutModified}
          isStale={isLayoutStale}
          viewSummaries={viewSummaries}
          currentDirection={currentDirection}
          onSelectLayoutView={onSelectLayoutView}
          onRecomputeLayoutView={onRecomputeLayoutView}
          onRestoreViewBaseline={onRestoreViewBaseline}
          onChangeDirection={onChangeDirection}
          isLlmOrganizing={isLlmOrganizing}
          onOrganizeWithLlm={onOrganizeWithLlm}
        />

        {onCollapseStagesToSubgraphs && (
          <SubgraphDropdownMenu
            isOpen={openMenu === 'subgraph'}
            onToggle={() => toggleMenu('subgraph')}
            onClose={() => setOpenMenu(null)}
            subgraphs={subgraphs}
            collapsedCount={collapsedCount}
            selectedNodeCount={selectedNodeCount}
            onCollapseStagesToSubgraphs={onCollapseStagesToSubgraphs}
            onExpandAllSubgraphs={onExpandAllSubgraphs}
            onPackSelectedToSubgraph={onPackSelectedToSubgraph}
            onEnterSubgraph={onEnterSubgraph}
            onToggleSubgraphCollapsed={onToggleSubgraphCollapsed}
            onDissolveSubgraph={onDissolveSubgraph}
          />
        )}
      </div>

      {/* Zone 3: Workspace Drawer, Consolidated Export & Overflow */}
      <div className="flex items-center gap-2 shrink-0 justify-end">
        <button
          type="button"
          onClick={onToggleSheet}
          className={`h-8 flex items-center gap-1.5 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer border whitespace-nowrap shrink-0 ${
            isSheetOpen
              ? 'bg-primary-soft text-primary-text border-primary-border'
              : 'bg-surface-card hover:bg-state-hover text-text-strong border-border-base hover:border-border-strong'
          }`}
          title="打开工作流档案、节点体检与知识备忘 (快捷键: I)"
        >
          <BookOpen className="w-3.5 h-3.5 text-primary-text shrink-0" />
          <span>资料与备忘</span>
          {assetCount > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-text-muted">{assetCount}</span>
          )}
        </button>

        <WorkflowExportMenu
          isOpen={openMenu === 'export'}
          onToggle={() => toggleMenu('export')}
          onClose={() => setOpenMenu(null)}
          onExportWorkflow={onExportWorkflow}
          onExportApiPrompt={onExportApiPrompt}
          onExportBundle={onExportBundle}
          isExportingBundle={isExportingBundle}
        />

        <HeaderMoreMenu
          isOpen={openMenu === 'more'}
          onToggle={() => toggleMenu('more')}
          onClose={() => setOpenMenu(null)}
          onOpenBindModal={onOpenBindModal}
        />
      </div>
    </header>
  );
};
