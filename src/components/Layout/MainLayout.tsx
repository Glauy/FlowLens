/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { AppSidebar, AppNav } from '../Navigation/AppSidebar';
import { LibraryView } from '../WorkflowLibrary/LibraryView';
import { ErrorBoundary } from '../Common/ErrorBoundary';

const LazyAssetHubView = lazy(() =>
  import('../AssetLibrary/AssetHubView').then(m => ({ default: m.AssetHubView }))
);
const LazyAgentCopilotDrawer = lazy(() =>
  import('../AgentCopilot/AgentCopilotDrawer').then(m => ({ default: m.AgentCopilotDrawer }))
);
import { useProductAgent } from '../../hooks/useProductAgent';
import { queuePendingCanvasGroups } from '../../hooks/agent/pendingCanvasGroups';
import { AssetRecord } from '../../types/workflow';
import { openWorkspaceSettings, updateStoredPreferences, usePreferences } from '../../lib/preferences';
import { Search, Plus, Upload, X } from 'lucide-react';

interface MainLayoutProps {
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ onOpenWorkflow }) => {
  const [activeNav, setActiveNav] = useState<AppNav>(() => {
    const hash = window.location.hash;
    if (hash === '#/assets') return 'assets';
    if (hash === '#/starred') return 'starred';
    return 'workflows';
  });

  const { preferences } = usePreferences();
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isAgentOpen, setIsAgentOpen] = useState(false);

  useEffect(() => {
    if (!preferences.enableAssistant && isAgentOpen) {
      setIsAgentOpen(false);
    }
  }, [preferences.enableAssistant, isAgentOpen]);

  const [searchQuery, setSearchQuery] = useState('');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const [previewAsset, setPreviewAsset] = useState<AssetRecord | null>(null);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash === '#/assets') setActiveNav('assets');
      else if (hash === '#/starred') setActiveNav('starred');
      else if (hash === '#/workflows' || !hash || hash === '#/') setActiveNav('workflows');
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleSelectNav = (nav: AppNav) => {
    setActiveNav(nav);
    window.location.hash = `#/${nav}`;
  };

  // Global Keyboard Shortcuts (⌘B sidebar, ⌘K command palette, ⌘J agent copilot)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 's')
      ) {
        e.preventDefault();
        setIsSidebarOpen(prev => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        if (!preferences.enableAssistant) return;
        e.preventDefault();
        setIsAgentOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, [preferences.enableAssistant]);

  const handleDataChange = useCallback(() => {
    setRefreshKey(k => k + 1);
  }, []);

  useEffect(() => {
    const onRefresh = () => setRefreshKey(k => k + 1);
    window.addEventListener('flowlens:data-refresh', onRefresh);
    return () => window.removeEventListener('flowlens:data-refresh', onRefresh);
  }, []);

  const agent = useProductAgent({
    activeView: activeNav === 'assets' ? 'assets' : activeNav === 'starred' ? 'starred' : 'library',
    onOpenWorkflow,
    onDataMutated: handleDataChange,
    onDeferCanvasGroups: queuePendingCanvasGroups
  });

  const viewTitle =
    activeNav === 'assets'
      ? '素材资产中心'
      : activeNav === 'starred'
      ? '标星工作流'
      : '工作流知识库';

  return (
    <div className="flex flex-row h-screen w-screen bg-surface-canvas text-text-base overflow-hidden select-none">
      {/* 1. Left Column: Streamlined Studio Sidebar */}
      <AppSidebar
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        onOpenWorkflow={onOpenWorkflow}
        onPreviewAsset={asset => {
          setPreviewAsset(asset);
          handleSelectNav('assets');
        }}
        isCollapsed={!isSidebarOpen}
        onToggleCollapse={() => setIsSidebarOpen(prev => !prev)}
        refreshTrigger={refreshKey}
        onOpenSearch={() => setIsCommandPaletteOpen(true)}
        onQuickCreate={() => {
          if (activeNav === 'assets') {
            setIsUploadModalOpen(true);
          } else {
            setIsImportModalOpen(true);
          }
        }}
        onOpenSettings={() => openWorkspaceSettings('appearance')}
        onOpenStorageSettings={() => openWorkspaceSettings('data')}
      />

      {/* 2. Right Column: Top Header + Dynamic Content Area + Docked Agent Drawer */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Top Header (Chrome Plane matching Sidebar) */}
        <header className="h-13 px-6 border-b border-border-base bg-surface-sidebar flex items-center justify-between gap-4 shrink-0 z-20">
          {/* Left: Clean Contextual Title */}
          <div className="flex items-center gap-2 min-w-0">
            {!isSidebarOpen && (
              <>
                <span className="text-xs font-medium text-text-subtle shrink-0">FlowLens</span>
                <span className="text-border-strong text-xs shrink-0" aria-hidden="true">
                  /
                </span>
              </>
            )}
            <h1 className="text-sm font-semibold text-text-strong tracking-tight truncate">
              {viewTitle}
            </h1>
          </div>

          {/* Right: Unified Omni-Search & Primary CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeNav === 'assets') {
                  const el = document.querySelector<HTMLInputElement>(
                    'input[aria-label="搜索素材名称"]'
                  );
                  el?.focus();
                  el?.select();
                  return;
                }
                setIsCommandPaletteOpen(true);
              }}
              className="h-8 w-52 sm:w-64 flex items-center justify-between bg-surface-card hover:bg-state-hover border border-border-base hover:border-border-strong rounded-md pl-2.5 pr-2 shadow-card transition-colors cursor-pointer group text-left"
            >
              <span className="flex items-center gap-2 flex-1 min-w-0">
                <Search
                  className="w-3.5 h-3.5 text-text-subtle group-hover:text-text-muted transition-colors shrink-0"
                  aria-hidden="true"
                />
                {searchQuery ? (
                  <span className="flex items-center gap-1.5 truncate">
                    <span className="text-xs text-primary-text font-medium truncate">
                      {searchQuery}
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={e => {
                        e.stopPropagation();
                        setSearchQuery('');
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          setSearchQuery('');
                        }
                      }}
                      className="text-text-subtle hover:text-text-strong shrink-0 cursor-pointer"
                      aria-label="清除搜索"
                    >
                      <X className="w-3 h-3" />
                    </span>
                  </span>
                ) : (
                  <span className="text-xs text-text-subtle truncate">
                    {activeNav === 'assets' ? '搜索素材...' : '搜索工作流、模型、备忘...'}
                  </span>
                )}
              </span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-text-subtle bg-surface-sunken border border-border-subtle rounded-sm shrink-0">
                ⌘K
              </kbd>
            </button>

            {activeNav === 'assets' ? (
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(true)}
                className="h-8 flex items-center gap-1.5 px-3 bg-primary-base hover:bg-primary-hover active:bg-primary-active text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>上传素材</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="h-8 flex items-center gap-1.5 px-3 bg-primary-base hover:bg-primary-hover active:bg-primary-active text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>收录工作流</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace + Floating Draggable AI Copilot */}
        <div className="relative flex-1 flex flex-row overflow-hidden min-h-0">
          <div className="flex-1 overflow-hidden min-w-0">
            {activeNav === 'assets' ? (
              <Suspense
                fallback={
                  <div className="h-full w-full flex items-center justify-center bg-surface-canvas text-xs text-text-muted">
                    正在加载素材资产中心...
                  </div>
                }
              >
                <LazyAssetHubView
                  onOpenWorkflow={onOpenWorkflow}
                  onNavigateToWorkflows={() => handleSelectNav('workflows')}
                  externalSearchQuery={searchQuery}
                  onSearchQueryChange={setSearchQuery}
                  isUploadModalOpen={isUploadModalOpen}
                  onRequestUpload={() => setIsUploadModalOpen(true)}
                  onCloseUploadModal={() => setIsUploadModalOpen(false)}
                  onDataChange={handleDataChange}
                  previewAssetExternal={previewAsset}
                  onClearPreviewAsset={() => setPreviewAsset(null)}
                  refreshTrigger={refreshKey}
                />
              </Suspense>
            ) : (
              <LibraryView
                onOpenWorkflow={onOpenWorkflow}
                onOpenAssetHub={() => handleSelectNav('assets')}
                activeNav={activeNav}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                isImportModalOpen={isImportModalOpen}
                setIsImportModalOpen={setIsImportModalOpen}
                isCommandPaletteOpen={isCommandPaletteOpen}
                setIsCommandPaletteOpen={setIsCommandPaletteOpen}
                onDataChange={handleDataChange}
                refreshTrigger={refreshKey}
                onCompareWorkflowsWithAi={targets => {
                  if (targets.length !== 2) return;
                  updateStoredPreferences({ enableAssistant: true });
                  setIsAgentOpen(true);
                  void agent.sendMessage(
                    `请深度对比《${targets[0].name}》与《${targets[1].name}》这两个工作流：从底模/量化、显存门槛、采样策略、增删节点类型和适用场景给出清晰选型结论`,
                    'compare_workflows',
                    { targetWorkflowIds: [targets[0].id, targets[1].id] }
                  );
                }}
                onAskAiAssistant={query => {
                  updateStoredPreferences({ enableAssistant: true });
                  setIsAgentOpen(true);
                  void agent.sendMessage(query, 'product_command');
                }}
                onAutoCatalogWorkflow={wf => {
                  updateStoredPreferences({ enableAssistant: true });
                  setIsAgentOpen(true);
                  void agent.sendMessage(
                    `请为刚导入的工作流《${wf.name}》(ID: ${wf.id}) 执行自动建档：生成结构化简介与适用场景、建议分类标签、提炼核心模型与 Custom Nodes 装机清单，并评估显存门槛（可输出可一键保存的备忘录与标签提案）。`,
                    'product_command',
                    { targetWorkflowIds: [wf.id] }
                  );
                }}
              />
            )}
          </div>

          {preferences.enableAssistant && (
            <ErrorBoundary compact scopeLabel="AI 产品副驾">
              <Suspense fallback={null}>
                <LazyAgentCopilotDrawer
                  enabled={preferences.enableAssistant}
                  isOpen={isAgentOpen}
                  presentation="floating"
                  defaultCorner="bottom-right"
                  onClose={() => setIsAgentOpen(false)}
                  onToggle={() => setIsAgentOpen(prev => !prev)}
                  scopeLabel={
                    activeNav === 'assets'
                      ? '当前范围：素材资产中心 · 全局工作流'
                      : '当前范围：工作流知识库与资产池'
                  }
                  scopeMode="library"
                  profiles={agent.profiles}
                  onRefreshProfiles={agent.refreshProfiles}
                  activeProfileId={agent.activeProfileId}
                  onSelectProfile={agent.setActiveProfileId}
                  executionMode={agent.executionMode}
                  onChangeExecutionMode={agent.setExecutionMode}
                  messages={agent.messages}
                  isStreaming={agent.isStreaming}
                  onSendMessage={agent.sendMessage}
                  onAbort={agent.abortCurrentTask}
                  onClear={agent.clearMessages}
                  onApplyAction={agent.applyProposalAction}
                  onApplyAllActions={agent.applyAllProposals}
                  onUndoAction={agent.undoProposalAction}
                  onOpenWorkflow={onOpenWorkflow}
                  onOpenSettings={() => openWorkspaceSettings('assistant')}
                />
              </Suspense>
            </ErrorBoundary>
          )}
        </div>
      </div>
    </div>
  );
};
