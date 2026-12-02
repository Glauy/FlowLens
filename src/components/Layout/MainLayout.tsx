/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { AppSidebar, AppNav } from '../Navigation/AppSidebar';
import { LibraryView } from '../WorkflowLibrary/LibraryView';
import { AssetHubView } from '../AssetLibrary/AssetHubView';
import { AgentCopilotDrawer } from '../AgentCopilot/AgentCopilotDrawer';
import { useProductAgent } from '../../hooks/useProductAgent';
import { AssetRecord } from '../../types/workflow';
import {
  Search,
  Plus,
  Upload,
  X,
  Star,
  Layers,
  FolderOpen,
  Sparkles
} from 'lucide-react';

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

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isAgentOpen, setIsAgentOpen] = useState(false);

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
        e.preventDefault();
        setIsAgentOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, []);

  const handleDataChange = useCallback(() => {
    setRefreshKey(k => k + 1);
  }, []);

  const agent = useProductAgent({
    activeView: activeNav === 'assets' ? 'assets' : activeNav === 'starred' ? 'starred' : 'library',
    onOpenWorkflow,
    onDataMutated: handleDataChange
  });

  return (
    <div className="flex flex-row h-screen w-screen bg-surface-canvas text-text-base overflow-hidden select-none">
      {/* 1. Left Column: Full-height Global Sidebar */}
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
      />

      {/* 2. Right Column: Top Header + Dynamic Content Area + Docked Agent Drawer */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Top Header */}
        <header className="h-14 px-5 border-b border-border-subtle bg-surface-sidebar flex items-center justify-between shrink-0 z-20">
          {/* Left: Contextual Breadcrumb */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <span className="font-medium">FlowLens</span>
              <span className="text-text-subtle">/</span>
              <span className="text-text-strong font-semibold flex items-center gap-1.5 whitespace-nowrap">
                {activeNav === 'assets' ? (
                  <>
                    <FolderOpen className="w-3.5 h-3.5 text-primary-text" />
                    <span>素材资产中心</span>
                  </>
                ) : activeNav === 'starred' ? (
                  <>
                    <Star className="w-3.5 h-3.5 text-primary-text fill-current" />
                    <span>星标工作流</span>
                  </>
                ) : (
                  <>
                    <Layers className="w-3.5 h-3.5 text-primary-text" />
                    <span>工作流知识库</span>
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex-1" />

          {/* Right: Omni-Search, Agent Trigger & Primary Action */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              className="w-52 sm:w-64 md:w-72 flex items-center justify-between bg-surface-sunken hover:bg-surface-card border border-border-base hover:border-border-strong rounded-md pl-3 pr-2 py-1.5 transition-colors cursor-pointer group text-left"
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-text-muted group-hover:text-text-strong transition-colors shrink-0" />
                {searchQuery ? (
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="text-xs text-primary-text font-medium truncate">
                      已搜索: &ldquo;{searchQuery}&rdquo;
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
                      className="text-text-muted hover:text-text-strong shrink-0 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-text-subtle truncate group-hover:text-text-muted transition-colors">
                    {activeNav === 'assets'
                      ? '搜索素材名称、分类或工作流...'
                      : '快速搜索工作流、模型、心得...'}
                  </span>
                )}
              </div>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-text-muted bg-surface-card border border-border-subtle rounded-sm shrink-0">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setIsAgentOpen(prev => !prev)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isAgentOpen
                  ? 'bg-primary-soft text-primary-text border-primary-border'
                  : 'bg-surface-card hover:bg-state-hover text-text-base border-border-base hover:border-border-strong'
              }`}
              title="打开工作流智能助手 (⌘J)"
            >
              <Sparkles className="w-3.5 h-3.5 text-primary-text" />
              <span>智能助手</span>
            </button>

            {activeNav === 'assets' ? (
              <button
                onClick={() => setIsUploadModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-primary-base hover:bg-primary-hover active:bg-primary-active text-text-on-primary rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>上传素材入库</span>
              </button>
            ) : (
              <button
                onClick={() => setIsImportModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-primary-base hover:bg-primary-hover active:bg-primary-active text-text-on-primary rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>收录工作流</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace + Docked Agent Drawer */}
        <div className="flex-1 flex flex-row overflow-hidden min-h-0">
          <div className="flex-1 overflow-hidden min-w-0">
            {activeNav === 'assets' ? (
              <AssetHubView
                onOpenWorkflow={onOpenWorkflow}
                onNavigateToWorkflows={() => handleSelectNav('workflows')}
                externalSearchQuery={searchQuery}
                isUploadModalOpen={isUploadModalOpen}
                onCloseUploadModal={() => setIsUploadModalOpen(false)}
                onDataChange={handleDataChange}
                previewAssetExternal={previewAsset}
                onClearPreviewAsset={() => setPreviewAsset(null)}
                refreshTrigger={refreshKey}
              />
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
              />
            )}
          </div>

          <AgentCopilotDrawer
            isOpen={isAgentOpen}
            onClose={() => setIsAgentOpen(false)}
            scopeLabel={
              activeNav === 'assets'
                ? '当前范围：素材资产中心 · 全局工作流'
                : '当前范围：工作流知识库与资产池'
            }
            scopeMode="library"
            profiles={agent.profiles}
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
          />
        </div>
      </div>
    </div>
  );
};
