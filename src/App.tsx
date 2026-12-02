/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { MainLayout } from './components/Layout/MainLayout';
import { ReaderView } from './components/WorkflowReader/ReaderView';

export default function App() {
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#/workflow/')) {
      return hash.replace('#/workflow/', '');
    }
    return null;
  });
  const [pendingFocusNodeIds, setPendingFocusNodeIds] = useState<string[] | null>(null);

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

  const handleOpenWorkflow = (id: string, focusNodeIds?: string[]) => {
    setPendingFocusNodeIds(focusNodeIds && focusNodeIds.length > 0 ? focusNodeIds : null);
    window.location.hash = `#/workflow/${id}`;
    setActiveWorkflowId(id);
  };

  const handleBackToLibrary = () => {
    setPendingFocusNodeIds(null);
    window.location.hash = '#/workflows';
    setActiveWorkflowId(null);
  };

  if (activeWorkflowId) {
    return (
      <ReaderView
        workflowId={activeWorkflowId}
        onBack={handleBackToLibrary}
        onOpenWorkflow={handleOpenWorkflow}
        initialFocusNodeIds={pendingFocusNodeIds}
        onConsumeInitialFocus={() => setPendingFocusNodeIds(null)}
      />
    );
  }

  return <MainLayout onOpenWorkflow={handleOpenWorkflow} />;
}
