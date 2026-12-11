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
  Database,
  PanelLeft,
  PanelLeftClose,
  Search,
  Plus,
  Settings
} from 'lucide-react';
import { WorkflowSummaryRecord, AssetRecord, AssetSummaryRecord } from '../../types/workflow';
import {
  getActiveStorageModeInfo,
  StorageService,
  type ActiveStorageModeInfo
} from '../../lib/storage';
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
  onOpenSettings?: () => void;
  onOpenStorageSettings?: () => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeNav,
  onSelectNav,
  onOpenWorkflow,
  isCollapsed = false,
  onToggleCollapse,
  refreshTrigger = 0,
  onOpenSearch,
  onQuickCreate,
  onOpenSettings,
  onOpenStorageSettings
}) => {
  const [workflows, setWorkflows] = useState<WorkflowSummaryRecord[]>([]);
  const [assets, setAssets] = useState<AssetSummaryRecord[]>([]);
  const [storageMode, setStorageMode] = useState<ActiveStorageModeInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getActiveStorageModeInfo()
      .then(info => {
        if (!cancelled) setStorageMode(info);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const isStorageReady = storageMode?.source === 'server-workspace';
  const storageLabel = isStorageReady ? '服务端' : '服务端存储异常';
  const storageShortLabel = isStorageReady ? 'SQLite' : '未连接';

  const loadSidebarData = useCallback(async () => {
    try {
      await StorageService.initialize();
      const [allWfs, allAssets] = await Promise.all([
        StorageService.getAllWorkflowSummaries(),
        StorageService.getAllAssetSummaries()
      ]);
      setWorkflows(allWfs);
      setAssets(allAssets);
    } catch (err) {
      console.error('Failed to load sidebar data', err);
    }
  }, []);

  useEffect(() => {
    loadSidebarData();
  }, [loadSidebarData, refreshTrigger]);

  const workflowsCount = workflows.length;
  const starredWorkflowsCount = workflows.filter(w => w.isFavorite).length;
  const assetsCount = assets.length;

  // Keep only a compact 4-item quick-jump list (single-line, zero duplicate metadata)
  const recentWorkflows = [...workflows]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4);

  const navItems: {
    id: AppNav;
    label: string;
    count: number;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'workflows', label: '工作流', count: workflowsCount, icon: Layers },
    { id: 'assets', label: '素材库', count: assetsCount, icon: FolderOpen },
    { id: 'starred', label: '已标星', count: starredWorkflowsCount, icon: Star }
  ];

  return (
    <aside
      className={`h-full bg-surface-sidebar border-r border-border-subtle flex flex-col shrink-0 transition-[width] duration-200 select-none ${
        isCollapsed ? 'w-14' : 'w-56'
      }`}
    >
      {isCollapsed ? (
        <div className="h-full flex flex-col items-center justify-between py-2.5">
          <div className="w-full flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              className="w-8 h-8 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
              title="展开侧边栏 (⌘B)"
              aria-label="展开侧边栏"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <div className="w-6 h-px bg-border-subtle my-0.5" />

            <nav className="flex flex-col items-center gap-1" aria-label="主导航">
              {navItems.map(item => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectNav(item.id)}
                    className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-primary-soft text-primary-text'
                        : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
                    }`}
                    title={`${item.label} (${item.count})`}
                    aria-label={item.label}
                  >
                    <Icon
                      className={`w-4 h-4 ${
                        item.id === 'starred' && isActive ? 'fill-current' : ''
                      }`}
                    />
                  </button>
                );
              })}
            </nav>

            {(onQuickCreate || onOpenSearch) && (
              <>
                <div className="w-6 h-px bg-border-subtle my-0.5" />
                <div className="flex flex-col items-center gap-1">
                  {onQuickCreate && (
                    <button
                      type="button"
                      onClick={onQuickCreate}
                      className="w-8 h-8 rounded-md flex items-center justify-center text-primary-text hover:bg-primary-soft transition-colors cursor-pointer"
                      title={activeNav === 'assets' ? '上传素材' : '收录工作流'}
                      aria-label={activeNav === 'assets' ? '上传素材' : '收录工作流'}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  )}
                  {onOpenSearch && (
                    <button
                      type="button"
                      onClick={onOpenSearch}
                      className="w-8 h-8 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                      title="全局搜索 (⌘K)"
                      aria-label="全局搜索"
                    >
                      <Search className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="w-full flex flex-col items-center gap-1 pt-2 border-t border-border-subtle">
            {onOpenStorageSettings && (
              <button
                type="button"
                onClick={onOpenStorageSettings}
                className="w-8 h-8 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title={`数据存储：${storageLabel}（${storageShortLabel}）· 点击查看数据归属与切换规则`}
                aria-label={`数据存储：${storageLabel}`}
              >
                <Database className="w-4 h-4" />
              </button>
            )}
            <AppearancePopover placement="sidebar-collapsed" />
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-8 h-8 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title="设置与个人偏好"
                aria-label="设置与个人偏好"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Sidebar Brand Header */}
          <div className="h-13 px-3.5 border-b border-border-subtle flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-primary-base flex items-center justify-center text-text-on-primary shrink-0">
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <span className="font-display font-semibold text-sm tracking-tight text-text-strong truncate">
                FlowLens
              </span>
            </div>

            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className="w-7 h-7 rounded-md flex items-center justify-center text-text-subtle hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title="收起侧边栏 (⌘B)"
                aria-label="收起侧边栏"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Navigation Body */}
          <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-6">
            <nav className="space-y-0.5" aria-label="工作区导航">
              {navItems.map(item => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectNav(item.id)}
                    className={`w-full flex items-center justify-between h-8 px-2.5 rounded-md text-[13px] transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-primary-soft text-text-strong font-medium'
                        : 'text-text-muted hover:text-text-strong hover:bg-state-hover font-normal'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-primary-text' : 'text-text-subtle'
                        } ${item.id === 'starred' && isActive ? 'fill-current' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        isActive ? 'text-primary-text' : 'text-text-subtle'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Compact Quick-Jump Recents (single-line only, avoids duplicating main library cards) */}
            {recentWorkflows.length > 0 && (
              <div>
                <div className="px-2.5 mb-1.5 text-[11px] font-medium text-text-subtle">
                  最近打开
                </div>
                <div className="space-y-0.5">
                  {recentWorkflows.map(wf => (
                    <button
                      key={wf.id}
                      type="button"
                      onClick={() => onOpenWorkflow(wf.id)}
                      className="w-full text-left h-7 px-2.5 rounded-md text-xs text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer truncate block"
                      title={wf.name}
                    >
                      {wf.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom-Left Footer: Theme / Light-Dark Switcher + Settings Entry */}
          <div className="px-2.5 py-2 border-t border-border-subtle space-y-1 shrink-0 bg-surface-sidebar">
            {onOpenStorageSettings && (
              <button
                type="button"
                onClick={onOpenStorageSettings}
                className="w-full flex items-center gap-2.5 h-8 px-2 rounded-md text-xs text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title="查看服务端 SQLite 工作区状态、数据归属与备份规则"
              >
                <Database className="w-3.5 h-3.5 text-text-subtle shrink-0" aria-hidden="true" />
                <span className="truncate flex-1 text-left">
                  数据：{storageMode ? storageLabel : '正在解析...'}
                </span>
                <span className="text-[10px] font-mono text-text-subtle shrink-0">
                  {storageMode ? storageShortLabel : '—'}
                </span>
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full flex items-center gap-2.5 h-8 px-2 rounded-md text-xs text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
                title="打开个人偏好、卡片展示及大模型设置"
              >
                <Settings className="w-3.5 h-3.5 text-text-subtle shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">设置与偏好</span>
              </button>
            )}
            <AppearancePopover placement="sidebar-expanded" />
          </div>
        </>
      )}
    </aside>
  );
};
