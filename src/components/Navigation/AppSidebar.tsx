/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Layers,
  FolderOpen,
  Star,
  Compass,
  PanelLeft,
  PanelLeftClose,
  ChevronRight,
  Image as ImageIcon,
  Music,
  Video as VideoIcon,
  FileText,
  Search,
  Plus
} from 'lucide-react';
import { WorkflowRecord, AssetRecord } from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { AppearancePopover } from './AppearancePopover';

export type AppNav = 'workflows' | 'assets' | 'starred';

interface AppSidebarProps {
  activeNav: AppNav;
  onSelectNav: (nav: AppNav) => void;
  onOpenWorkflow: (workflowId: string) => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  refreshTrigger?: number;
  onOpenSearch?: () => void;
  onQuickCreate?: () => void;
}

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeNav,
  onSelectNav,
  onOpenWorkflow,
  onPreviewAsset,
  isCollapsed = false,
  onToggleCollapse,
  refreshTrigger = 0,
  onOpenSearch,
  onQuickCreate
}) => {
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [, setIsLoading] = useState(true);

  const loadSidebarData = useCallback(async () => {
    try {
      await StorageService.initialize();
      const [allWfs, allAssets] = await Promise.all([
        StorageService.getAllWorkflows(),
        StorageService.getAllAssets()
      ]);
      setWorkflows(allWfs);
      setAssets(allAssets);
    } catch (err) {
      console.error('Failed to load sidebar data', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSidebarData();
  }, [loadSidebarData, refreshTrigger]);

  const workflowsCount = workflows.length;
  const starredWorkflowsCount = workflows.filter(w => w.isFavorite).length;
  const assetsCount = assets.length;

  const recentWorkflows = [...workflows]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5);

  const recentAssets = [...assets]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5);

  const renderAssetIcon = (asset: AssetRecord) => {
    if (
      asset.dataUrl &&
      (asset.type === 'reference' ||
        asset.type === 'input' ||
        asset.type === 'output' ||
        asset.type === 'cover')
    ) {
      return (
        <img
          src={asset.dataUrl}
          alt={asset.name}
          onError={e => {
            (e.currentTarget as HTMLElement).style.display = 'none';
          }}
          className="w-full h-full object-cover"
        />
      );
    }
    if (asset.type === 'audio') {
      return <Music className="w-3.5 h-3.5 text-text-muted" />;
    }
    if (asset.type === 'video') {
      return <VideoIcon className="w-3.5 h-3.5 text-text-muted" />;
    }
    if (asset.type === 'text') {
      return <FileText className="w-3.5 h-3.5 text-text-muted" />;
    }
    return <ImageIcon className="w-3.5 h-3.5 text-text-muted" />;
  };

  return (
    <aside
      className={`h-full bg-surface-sidebar border-r border-border-subtle flex flex-col shrink-0 transition-[width] duration-200 select-none ${
        isCollapsed ? 'w-14' : 'w-64'
      }`}
    >
      {isCollapsed ? (
        <div className="h-full flex flex-col items-center justify-between py-3">
          <div className="w-full flex flex-col items-center space-y-3">
            <button
              onClick={onToggleCollapse}
              className="w-9 h-9 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="显示/隐藏侧边栏 (Ctrl+Shift+S / ⌘B)"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <div className="flex flex-col items-center space-y-1.5 pt-1">
              {onQuickCreate && (
                <button
                  onClick={onQuickCreate}
                  className="w-9 h-9 rounded-md flex items-center justify-center text-primary-text hover:bg-primary-soft transition-colors cursor-pointer"
                  title={activeNav === 'assets' ? '上传素材入库' : '收录新工作流'}
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}

              {onOpenSearch && (
                <button
                  onClick={onOpenSearch}
                  className="w-9 h-9 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                  title="全局搜索 / 指令中心 (⌘K)"
                >
                  <Search className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="w-6 h-px bg-border-subtle my-0.5" />

            <nav className="flex flex-col items-center space-y-1.5">
              <button
                onClick={() => onSelectNav('workflows')}
                className={`w-9 h-9 rounded-md flex items-center justify-center transition-colors cursor-pointer border ${
                  activeNav === 'workflows'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
                }`}
                title={`工作流知识库 (${workflowsCount})`}
              >
                <Layers className="w-4 h-4" />
              </button>

              <button
                onClick={() => onSelectNav('assets')}
                className={`w-9 h-9 rounded-md flex items-center justify-center transition-colors cursor-pointer border ${
                  activeNav === 'assets'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
                }`}
                title={`素材资产中心 (${assetsCount})`}
              >
                <FolderOpen className="w-4 h-4" />
              </button>

              <button
                onClick={() => onSelectNav('starred')}
                className={`w-9 h-9 rounded-md flex items-center justify-center transition-colors cursor-pointer border ${
                  activeNav === 'starred'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
                }`}
                title={`星标工作流 (${starredWorkflowsCount})`}
              >
                <Star className={`w-4 h-4 ${activeNav === 'starred' ? 'fill-current' : ''}`} />
              </button>
            </nav>

            {(recentWorkflows.length > 0 || recentAssets.length > 0) && (
              <div className="w-6 h-px bg-border-subtle my-0.5" />
            )}

            <div className="flex flex-col items-center space-y-2 pt-0.5">
              {recentWorkflows.slice(0, 4).map(wf => {
                const initial = (wf.modelInfo || wf.name || 'W').charAt(0).toUpperCase();
                return (
                  <button
                    key={wf.id}
                    onClick={() => onOpenWorkflow(wf.id)}
                    className="w-7 h-7 rounded-sm bg-surface-sunken hover:bg-surface-card border border-border-base hover:border-primary-border flex items-center justify-center transition-colors cursor-pointer group"
                    title={`快速进入画布：${wf.name} (${wf.modelInfo} · ${wf.nodeCount} 节点)`}
                  >
                    <span className="text-[10px] font-mono font-semibold text-text-muted group-hover:text-text-strong transition-colors">
                      {initial}
                    </span>
                  </button>
                );
              })}

              {recentAssets.slice(0, 2).map(asset => (
                <button
                  key={asset.id}
                  onClick={() => onPreviewAsset?.(asset)}
                  className="w-7 h-7 rounded-sm bg-surface-sunken hover:bg-surface-card border border-border-base hover:border-border-strong flex items-center justify-center overflow-hidden transition-colors cursor-pointer"
                  title={`素材预览：${asset.name}`}
                >
                  {renderAssetIcon(asset)}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full flex flex-col items-center gap-2 pb-1">
            <AppearancePopover placement="sidebar-collapsed" />
            <button
              type="button"
              onClick={onToggleCollapse}
              className="px-1.5 py-0.5 bg-surface-sunken border border-border-base hover:border-border-strong rounded-sm text-text-muted hover:text-text-strong font-mono text-[9px] cursor-pointer transition-colors"
              title="展开侧边栏 (⌘B)"
            >
              ⌘B
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Sidebar Header */}
          <div className="h-14 px-4 border-b border-border-subtle flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-md bg-primary-base flex items-center justify-center text-text-on-primary">
                <Compass className="w-4 h-4" />
              </div>
              <span className="font-display font-bold text-sm tracking-tight text-text-strong">
                FlowLens
              </span>
            </div>

            {onToggleCollapse && (
              <button
                onClick={onToggleCollapse}
                className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title="显示/隐藏侧边栏 (Ctrl+Shift+S / ⌘B)"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Main Content */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
            <div>
              <div className="text-[11px] font-semibold text-text-subtle px-2 mb-1.5 tracking-wide">
                主菜单
              </div>
              <nav className="space-y-1">
                <button
                  onClick={() => onSelectNav('workflows')}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer border ${
                    activeNav === 'workflows'
                      ? 'bg-primary-soft text-text-strong border-primary-border'
                      : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Layers
                      className={`w-4 h-4 ${
                        activeNav === 'workflows' ? 'text-primary-text' : 'text-text-muted'
                      }`}
                    />
                    <span>工作流</span>
                  </div>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      activeNav === 'workflows' ? 'text-primary-text' : 'text-text-subtle'
                    }`}
                  >
                    {workflowsCount}
                  </span>
                </button>

                <button
                  onClick={() => onSelectNav('assets')}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer border ${
                    activeNav === 'assets'
                      ? 'bg-primary-soft text-text-strong border-primary-border'
                      : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <FolderOpen
                      className={`w-4 h-4 ${
                        activeNav === 'assets' ? 'text-primary-text' : 'text-text-muted'
                      }`}
                    />
                    <span>素材</span>
                  </div>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      activeNav === 'assets' ? 'text-primary-text' : 'text-text-subtle'
                    }`}
                  >
                    {assetsCount}
                  </span>
                </button>

                <button
                  onClick={() => onSelectNav('starred')}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer border ${
                    activeNav === 'starred'
                      ? 'bg-primary-soft text-text-strong border-primary-border'
                      : 'text-text-muted hover:text-text-strong hover:bg-state-hover border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Star
                      className={`w-4 h-4 ${
                        activeNav === 'starred' ? 'fill-current text-primary-text' : 'text-text-muted'
                      }`}
                    />
                    <span>星标</span>
                  </div>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      activeNav === 'starred' ? 'text-primary-text' : 'text-text-subtle'
                    }`}
                  >
                    {starredWorkflowsCount}
                  </span>
                </button>
              </nav>
            </div>

            <div className="border-t border-border-subtle" />

            {/* Recent Workflows */}
            <div>
              <div className="text-[11px] font-semibold text-text-subtle px-2 mb-2 flex items-center justify-between">
                <span>最近工作流</span>
                <span className="font-mono tabular-nums text-[10px]">{recentWorkflows.length}</span>
              </div>

              <div className="space-y-1">
                {recentWorkflows.length === 0 ? (
                  <div className="px-2 py-3 text-xs text-text-subtle">暂无最近工作流</div>
                ) : (
                  recentWorkflows.map(wf => (
                    <div
                      key={wf.id}
                      onClick={() => onOpenWorkflow(wf.id)}
                      className="group flex items-center justify-between px-2.5 py-2 rounded-md text-xs text-text-base hover:text-text-strong hover:bg-state-hover border border-transparent hover:border-border-subtle transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <div className="truncate font-medium group-hover:text-text-strong transition-colors">
                          {wf.name}
                        </div>
                        <div className="text-[11px] text-text-subtle font-mono tabular-nums mt-0.5">
                          {wf.nodeCount} 节点 · {formatRelativeTime(wf.updatedAt)}
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-text-subtle group-hover:text-primary-text opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Recent Assets */}
            <div>
              <div className="text-[11px] font-semibold text-text-subtle px-2 mb-2 flex items-center justify-between">
                <span>最近素材</span>
                <span className="font-mono tabular-nums text-[10px]">{recentAssets.length}</span>
              </div>

              <div className="space-y-1">
                {recentAssets.length === 0 ? (
                  <div className="px-2 py-3 text-xs text-text-subtle">暂无最近素材</div>
                ) : (
                  recentAssets.map(asset => (
                    <div
                      key={asset.id}
                      onClick={() => onPreviewAsset?.(asset)}
                      className="group flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-state-hover border border-transparent hover:border-border-subtle transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-6 h-6 rounded-sm bg-surface-sunken flex items-center justify-center overflow-hidden shrink-0 border border-border-base">
                          {renderAssetIcon(asset)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs text-text-base group-hover:text-text-strong truncate">
                            {asset.name}
                          </div>
                          <div className="text-[10px] text-text-subtle font-mono tabular-nums truncate">
                            {asset.type} · {formatRelativeTime(asset.createdAt)}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-text-subtle group-hover:text-primary-text opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Appearance & Footer shortcut hints */}
          <div className="p-3 border-t border-border-subtle space-y-2.5 shrink-0">
            <AppearancePopover placement="sidebar-expanded" />
            <div className="text-[10px] text-text-subtle flex items-center justify-between">
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 bg-surface-sunken border border-border-base rounded-sm text-text-muted font-mono text-[9px]">
                  ⌘B
                </kbd>
                <span>折叠</span>
              </span>
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 bg-surface-sunken border border-border-base rounded-sm text-text-muted font-mono text-[9px]">
                  ⌘K
                </kbd>
                <span>指令搜索</span>
              </span>
            </div>
          </div>
        </>
      )}
    </aside>
  );
};
