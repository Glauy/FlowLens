/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { MainLayout } from './components/Layout/MainLayout';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { AccessTokenModal } from './components/Common/AccessTokenModal';
import { StorageModeBanner } from './components/Common/StorageModeBanner';
import { SettingsTabId, useWorkspaceSettingsOpener } from './lib/preferences';

const LazyReaderView = React.lazy(() =>
  import('./components/WorkflowReader/ReaderView').then(m => ({ default: m.ReaderView }))
);
const LazySettingsModal = React.lazy(() =>
  import('./components/Settings/SettingsModal').then(m => ({ default: m.SettingsModal }))
);

export default function App() {
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#/workflow/')) {
      return hash.replace('#/workflow/', '');
    }
    return null;
  });
  const [pendingFocusNodeIds, setPendingFocusNodeIds] = useState<string[] | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('appearance');

  const handleOpenSettings = useCallback((tab: SettingsTabId = 'appearance') => {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
  }, []);

  useWorkspaceSettingsOpener(handleOpenSettings);

  useEffect(() => {
    const handleSettingsShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setIsSettingsOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleSettingsShortcut);
    return () => window.removeEventListener('keydown', handleSettingsShortcut);
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#/workflow/')) {
        setActiveWorkflowId(hash.replace('#/workflow/', ''));
      } else {
        setActiveWorkflowId(null);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleOpenWorkflow = useCallback((id: string, focusNodeIds?: string[]) => {
    setPendingFocusNodeIds(focusNodeIds && focusNodeIds.length > 0 ? focusNodeIds : null);
    window.location.hash = `#/workflow/${id}`;
    setActiveWorkflowId(id);
  }, []);

  const handleBackToLibrary = useCallback(() => {
    setPendingFocusNodeIds(null);
    window.location.hash = '#/workflows';
    setActiveWorkflowId(null);
  }, []);

  const handleConsumeInitialFocus = useCallback(() => {
    setPendingFocusNodeIds(null);
  }, []);

  return (
    <ErrorBoundary scopeLabel="FlowLens 应用" onBackToLibrary={activeWorkflowId ? handleBackToLibrary : undefined}>
      {activeWorkflowId ? (
        <Suspense
          fallback={
            <div className="min-h-screen w-full flex items-center justify-center bg-surface-canvas text-xs text-text-muted">
              正在加载工作流画布...
            </div>
          }
        >
          <LazyReaderView
            workflowId={activeWorkflowId}
            onBack={handleBackToLibrary}
            onOpenWorkflow={handleOpenWorkflow}
            initialFocusNodeIds={pendingFocusNodeIds}
            onConsumeInitialFocus={handleConsumeInitialFocus}
          />
        </Suspense>
      ) : (
        <MainLayout onOpenWorkflow={handleOpenWorkflow} />
      )}

      {isSettingsOpen && (
        <Suspense fallback={null}>
          <LazySettingsModal
            isOpen={isSettingsOpen}
            initialTab={settingsTab}
            onClose={() => setIsSettingsOpen(false)}
            onDataImported={() => {
              window.dispatchEvent(new CustomEvent('flowlens:data-refresh'));
            }}
          />
        </Suspense>
      )}
      <AccessTokenModal />
      <StorageModeBanner />
    </ErrorBoundary>
  );
}
