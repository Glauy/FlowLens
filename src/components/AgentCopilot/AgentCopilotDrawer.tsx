/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  AgentExecutionMode,
  AgentMessage,
  FocusNodesOptions,
  SendMessageOptions
} from '../../hooks/useProductAgent';
import {
  AgentImageAttachment,
  BackendAgentProfile,
  WorkflowAssistTaskType
} from '../../lib/backend';
import {
  fetchLlmProviders,
  getCachedServerLlmCatalog,
  loadLlmProviderPreference,
  LLM_PREF_EVENT,
  LlmProviderPreference
} from '../../lib/llm/workflowLlmClient';
import { useAgentTraces } from '../../hooks/useAgentTraces';
import { ControlParamEdit } from './ArtifactCards';
import {
  MAX_ATTACHED_IMAGES,
  ALLOWED_MIME_TYPES,
  compressDataUrlIfNeeded,
  prepareImageAttachment,
  buildCopilotPresets
} from './drawer/copilotImageUtils';
import { useFloatingDragPanel } from './drawer/useFloatingDragPanel';
import { CopilotMessageFeed } from './drawer/CopilotMessageFeed';
import { CopilotInputComposer } from './drawer/CopilotInputComposer';
import {
  CopilotCollapsedFloatingPill,
  CopilotDrawerHeaderAndBar
} from './drawer/CopilotDrawerHeaderAndBar';

const LazyAgentTraceInspectorModal = React.lazy(() =>
  import('./AgentTraceInspectorModal').then(m => ({ default: m.AgentTraceInspectorModal }))
);
const LazyAgentRegistryModal = React.lazy(() =>
  import('./AgentRegistryModal').then(m => ({ default: m.AgentRegistryModal }))
);

export type { ControlParamEdit };

export interface CopilotImageAssetOption {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
}

interface AgentCopilotDrawerProps {
  enabled?: boolean;
  isOpen: boolean;
  onClose: () => void;
  onToggle?: () => void;
  presentation?: 'docked' | 'floating';
  defaultCorner?: 'top-right' | 'bottom-right';
  scopeLabel: string;
  scopeMode: 'library' | 'canvas';
  isBlankWorkflow?: boolean;
  selectedNodesSummary?: string | null;
  availableImageAssets?: CopilotImageAssetOption[];
  profiles: BackendAgentProfile[];
  onRefreshProfiles?: () => void;
  activeProfileId: string;
  onSelectProfile: (profileId: string) => void;
  executionMode: AgentExecutionMode;
  onChangeExecutionMode: (mode: AgentExecutionMode) => void;
  messages: AgentMessage[];
  isStreaming: boolean;
  onSendMessage: (
    intent: string,
    taskType?: WorkflowAssistTaskType,
    options?: SendMessageOptions
  ) => void;
  onAbort: () => void;
  onClear: () => void;
  onApplyAction: (messageId: string, actionIndex: number) => void;
  onApplyAllActions: (messageId: string) => void;
  onUndoAction: (messageId: string, actionIndex: number) => void;
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onClearSpotlight?: () => void;
  onApplyControlEdits?: (edits: ControlParamEdit[]) => Promise<void> | void;
  onUndoControlEdits?: () => Promise<void> | void;
  canUndoControlEdits?: boolean;
  onExportControlJson?: (edits: ControlParamEdit[], mode: 'copy' | 'download') => Promise<void> | void;
  onOpenSettings?: () => void;
}

export const AgentCopilotDrawer: React.FC<AgentCopilotDrawerProps> = ({
  enabled = true,
  isOpen,
  onClose,
  onToggle,
  presentation = 'docked',
  defaultCorner = 'top-right',
  scopeLabel,
  scopeMode,
  isBlankWorkflow = false,
  selectedNodesSummary,
  availableImageAssets = [],
  profiles,
  onRefreshProfiles,
  activeProfileId,
  onSelectProfile,
  executionMode,
  onChangeExecutionMode,
  messages,
  isStreaming,
  onSendMessage,
  onAbort,
  onClear,
  onApplyAction,
  onApplyAllActions,
  onUndoAction,
  onOpenWorkflow,
  onFocusNodes,
  onClearSpotlight,
  onApplyControlEdits,
  onUndoControlEdits,
  canUndoControlEdits,
  onExportControlJson,
  onOpenSettings
}) => {
  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState<AgentImageAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isAssetPickerOpen, setIsAssetPickerOpen] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [expandedPreviews, setExpandedPreviews] = useState<Record<string, boolean>>({});
  const [llmPref, setLlmPref] = useState<LlmProviderPreference>(() => loadLlmProviderPreference());
  const [isTraceInspectorOpen, setIsTraceInspectorOpen] = useState(false);
  const [isRegistryOpen, setIsRegistryOpen] = useState(false);
  const {
    enabled: traceEnabled,
    traces: agentTraces,
    runningCount: runningTraceCount,
    isStreamConnected: isTraceStreamConnected,
    refreshTraces,
    clearTraces,
    replayTrace
  } = useAgentTraces();

  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    panelRef,
    floatingPos,
    hasCustomPos,
    isDraggingPanel,
    handleResetFloatingPos,
    startFloatingDrag
  } = useFloatingDragPanel({ enabled, isOpen, presentation, defaultCorner });

  useEffect(() => {
    const syncPref = () => setLlmPref(loadLlmProviderPreference());
    window.addEventListener(LLM_PREF_EVENT, syncPref);
    if (!getCachedServerLlmCatalog()) {
      fetchLlmProviders()
        .then(() => setLlmPref(loadLlmProviderPreference()))
        .catch(() => {});
    }
    return () => window.removeEventListener(LLM_PREF_EVENT, syncPref);
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    if (isOpen) {
      if (profiles.length === 0) onRefreshProfiles?.();
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen, profiles.length, onRefreshProfiles]);

  const handleAttachFiles = async (files: File[], source: 'upload' | 'paste') => {
    if (files.length === 0) return;
    setAttachError(null);
    const remainingSlots = MAX_ATTACHED_IMAGES - pendingImages.length;
    if (remainingSlots <= 0) {
      setAttachError(`最多附加 ${MAX_ATTACHED_IMAGES} 张排障图片`);
      return;
    }

    const accepted: AgentImageAttachment[] = [];
    let firstError: string | null = null;
    for (const file of files.slice(0, remainingSlots)) {
      try {
        accepted.push(await prepareImageAttachment(file, source));
      } catch (err: unknown) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : '图片处理失败';
        }
      }
    }
    if (accepted.length > 0) {
      setPendingImages(prev => [...prev, ...accepted].slice(0, MAX_ATTACHED_IMAGES));
    }
    if (files.length > remainingSlots) {
      setAttachError(`单次最多附加 ${MAX_ATTACHED_IMAGES} 张图片，超出部分已忽略`);
    } else if (firstError) {
      setAttachError(firstError);
    }
  };

  const handleAttachAssetOption = async (asset: CopilotImageAssetOption) => {
    setAttachError(null);
    if (pendingImages.length >= MAX_ATTACHED_IMAGES) {
      setAttachError(`最多附加 ${MAX_ATTACHED_IMAGES} 张排障图片`);
      return;
    }
    const mime = (asset.mimeType || 'image/png').toLowerCase() as AgentImageAttachment['mimeType'];
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      setAttachError('该素材格式不支持视觉排障');
      return;
    }
    let inlineDataUrl = asset.dataUrl;
    if (!inlineDataUrl.startsWith('data:image/')) {
      // SQLite workspace assets are served from /api/v1/storage/assets/:id/content.
      // Convert them to an inline data URL before handing them to the agent.
      try {
        const res = await fetch(inlineDataUrl);
        if (!res.ok) throw new Error(`素材读取失败 (${res.status})`);
        const blob = await res.blob();
        inlineDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('素材读取失败'));
          reader.readAsDataURL(blob);
        });
      } catch (err: unknown) {
        setAttachError(err instanceof Error ? err.message : '素材读取失败');
        return;
      }
    }
    if (!inlineDataUrl.startsWith('data:image/')) {
      setAttachError('该素材格式不支持视觉排障');
      return;
    }
    const approxBytes = Math.floor((inlineDataUrl.length * 3) / 4);
    const { dataUrl, mimeType } = await compressDataUrlIfNeeded(inlineDataUrl, mime, approxBytes);
    setPendingImages(prev =>
      [
        ...prev,
        {
          id: `asset_${asset.id}_${Date.now().toString(36)}`,
          name: asset.name,
          mimeType,
          dataUrl,
          source: 'asset' as const
        }
      ].slice(0, MAX_ATTACHED_IMAGES)
    );
    setIsAssetPickerOpen(false);
  };

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void handleAttachFiles(imageFiles, 'paste');
    }
  };

  if (!enabled) return null;
  if (!isOpen && presentation !== 'floating') return null;

  const fallbackCornerStyle =
    defaultCorner === 'bottom-right' ? { right: '20px', bottom: '20px' } : { right: '16px', top: '16px' };

  if (!isOpen && presentation === 'floating') {
    return (
      <>
        <CopilotCollapsedFloatingPill
          panelRef={panelRef}
          floatingPos={floatingPos}
          fallbackCornerStyle={fallbackCornerStyle}
          isDraggingPanel={isDraggingPanel}
          startFloatingDrag={startFloatingDrag}
          onToggleOrClose={() => (onToggle ? onToggle() : onClose())}
          traceEnabled={traceEnabled}
          runningTraceCount={runningTraceCount}
          traceCount={agentTraces.length}
          onOpenTraceInspector={() => setIsTraceInspectorOpen(true)}
          hasCustomPos={hasCustomPos}
          onResetFloatingPos={handleResetFloatingPos}
        />

        {traceEnabled && isTraceInspectorOpen && (
          <React.Suspense fallback={null}>
            <LazyAgentTraceInspectorModal
              isOpen={isTraceInspectorOpen}
              onClose={() => setIsTraceInspectorOpen(false)}
              traces={agentTraces}
              isStreamConnected={isTraceStreamConnected}
              onRefresh={() => void refreshTraces()}
              onClear={() => void clearTraces()}
              onOpenRegistry={() => setIsRegistryOpen(true)}
              onReplayTrace={replayTrace}
            />
          </React.Suspense>
        )}
      </>
    );
  }

  const presets = buildCopilotPresets(scopeMode, isBlankWorkflow);
  const canSend = Boolean((input.trim() || pendingImages.length > 0) && !isStreaming);
  const handleSubmit = () => {
    if (!canSend) return;
    const trimmed = input.trim();
    const imagesToSend = pendingImages;
    setInput('');
    setPendingImages([]);
    setAttachError(null);
    setIsAssetPickerOpen(false);
    onSendMessage(
      trimmed,
      imagesToSend.length > 0 ? 'diagnose_graph' : 'product_command',
      imagesToSend.length > 0 ? { imageAttachments: imagesToSend } : undefined
    );
  };

  const isFloating = presentation === 'floating';
  const selectableAssets = availableImageAssets.filter(
    a =>
      Boolean(a.dataUrl) &&
      (a.dataUrl.startsWith('data:image/') ||
        a.dataUrl.startsWith('/api/') ||
        /^https?:\/\//i.test(a.dataUrl))
  );

  return (
    <>
      <aside
        ref={panelRef}
        data-canvas-overlay="true"
        aria-label="工作流智能副驾"
        onWheel={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        style={isFloating ? (floatingPos ? { left: `${floatingPos.x}px`, top: `${floatingPos.y}px` } : fallbackCornerStyle) : undefined}
        className={
          isFloating
            ? `absolute z-30 w-[380px] sm:w-[410px] max-w-[calc(100%-24px)] h-[min(640px,calc(100%-32px))] min-h-[380px] rounded-xl bg-surface-popover border shadow-dialog flex flex-col select-text overflow-hidden ${
                isDraggingPanel ? 'border-primary-border ring-2 ring-focus-ring' : 'border-border-strong'
              }`
            : 'w-[390px] sm:w-[430px] h-full shrink-0 bg-surface-sidebar border-l border-border-base flex flex-col select-text z-30'
        }
      >
        <CopilotDrawerHeaderAndBar
          isFloating={isFloating}
          hasCustomPos={hasCustomPos}
          scopeLabel={scopeLabel}
          scopeMode={scopeMode}
          selectedNodesSummary={selectedNodesSummary}
          messagesCount={messages.length}
          traceEnabled={traceEnabled}
          runningTraceCount={runningTraceCount}
          traceCount={agentTraces.length}
          profiles={profiles}
          activeProfileId={activeProfileId}
          executionMode={executionMode}
          isStreaming={isStreaming}
          llmPref={llmPref}
          startFloatingDrag={startFloatingDrag}
          onResetFloatingPos={handleResetFloatingPos}
          onClear={onClear}
          onOpenTraceInspector={() => setIsTraceInspectorOpen(true)}
          onOpenRegistry={() => setIsRegistryOpen(true)}
          onOpenSettings={onOpenSettings}
          onClose={onClose}
          onSelectProfile={onSelectProfile}
          onChangeExecutionMode={onChangeExecutionMode}
          onTraceSelectedNodes={() =>
            onSendMessage('追踪当前选中节点的上下游信号流向与参数作用', 'inspect_selection')
          }
        />

        <CopilotMessageFeed
          messages={messages}
          presets={presets}
          expandedTraces={expandedTraces}
          setExpandedTraces={setExpandedTraces}
          expandedPreviews={expandedPreviews}
          setExpandedPreviews={setExpandedPreviews}
          onSendMessage={onSendMessage}
          onApplyAction={onApplyAction}
          onApplyAllActions={onApplyAllActions}
          onUndoAction={onUndoAction}
          onOpenWorkflow={onOpenWorkflow}
          onFocusNodes={onFocusNodes}
          onClearSpotlight={onClearSpotlight}
          onApplyControlEdits={onApplyControlEdits}
          onUndoControlEdits={onUndoControlEdits}
          canUndoControlEdits={canUndoControlEdits}
          onExportControlJson={onExportControlJson}
          scrollEndRef={scrollEndRef}
        />

        <CopilotInputComposer
          input={input}
          setInput={setInput}
          pendingImages={pendingImages}
          onRemovePendingImage={idx => {
            setPendingImages(prev => prev.filter((_, i) => i !== idx));
            setAttachError(null);
          }}
          attachError={attachError}
          onDismissAttachError={() => setAttachError(null)}
          isAssetPickerOpen={isAssetPickerOpen}
          onToggleAssetPicker={() => setIsAssetPickerOpen(prev => !prev)}
          onCloseAssetPicker={() => setIsAssetPickerOpen(false)}
          selectableAssets={selectableAssets}
          onAttachAssetOption={asset => void handleAttachAssetOption(asset)}
          onAttachFiles={(files, src) => void handleAttachFiles(files, src)}
          onTextareaPaste={handleTextareaPaste}
          isStreaming={isStreaming}
          canSend={canSend}
          onSubmit={handleSubmit}
          onAbort={onAbort}
          scopeMode={scopeMode}
          isBlankWorkflow={isBlankWorkflow}
          inputRef={inputRef}
          fileInputRef={fileInputRef}
        />
      </aside>

      {traceEnabled && isTraceInspectorOpen && (
        <React.Suspense fallback={null}>
          <LazyAgentTraceInspectorModal
            isOpen={isTraceInspectorOpen}
            onClose={() => setIsTraceInspectorOpen(false)}
            traces={agentTraces}
            isStreamConnected={isTraceStreamConnected}
            onRefresh={() => void refreshTraces()}
            onClear={() => void clearTraces()}
            onOpenRegistry={() => setIsRegistryOpen(true)}
            onReplayTrace={replayTrace}
          />
        </React.Suspense>
      )}

      {isRegistryOpen && (
        <React.Suspense fallback={null}>
          <LazyAgentRegistryModal isOpen={isRegistryOpen} onClose={() => setIsRegistryOpen(false)} />
        </React.Suspense>
      )}
    </>
  );
};
