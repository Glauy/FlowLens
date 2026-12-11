/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  X,
  Layers,
  BookOpen,
  Image as ImageIcon,
  Star,
  Sliders,
  History
} from 'lucide-react';
import type { WorkflowAssistTaskType } from '../../lib/backend';
import {
  WorkflowRecord,
  TagCategory,
  Tag,
  AssetRecord,
  WorkflowAssetRecord,
  AssetType,
  ComfyNode,
  ComfyWorkflowRaw,
  WorkflowVersionRecord
} from '../../types/workflow';
import type { CapturedComfyOutputAsset } from './LocalComfyVerifyCard';
import type { ComfyRunnerController } from './verify/useLocalComfyRunner';
import type { LiveComfyExecutionState } from '../../lib/backend/comfyUiClient';
import { AssetPickerModal } from './AssetPickerModal';
import { NodeDetailDrawer } from './NodeDetailDrawer';
import { MediaViewerModal } from '../MediaViewer';
import { WorkflowVersionsPanel } from './WorkflowVersionsPanel';
import { MarkdownNotePanel } from './sheet/MarkdownNotePanel';
import { WorkflowInfoTab } from './sheet/WorkflowInfoTab';
import { WorkflowAssetsTab } from './sheet/WorkflowAssetsTab';
import { useWorkflowSheetController } from './sheet/useWorkflowSheetController';

export type SheetTab = 'info' | 'notes' | 'assets' | 'versions';

interface WorkflowSheetProps {
  isOpen: boolean;
  onClose: () => void;
  workflow: WorkflowRecord;
  onUpdateWorkflow: (updated: Partial<WorkflowRecord>) => void;
  categories: TagCategory[];
  allTags: Tag[];
  workflowTags: { tag: Tag; category: TagCategory; isAutoDetected: boolean }[];
  onToggleTag: (tag: Tag, isAuto?: boolean) => void;
  onCreateTag: (categoryId: string, tagName: string) => Promise<void>;
  noteText: string;
  onSaveNote: (note: string) => void;
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onAddAsset: (file: File, type: AssetType, caption?: string, targetNodeId?: string) => Promise<void>;
  onUnlinkAsset: (assetId: string) => Promise<void>;
  onRefreshAssets?: () => Promise<void> | void;
  onBindAssetToNode?: (assetId: string, nodeId?: string | null) => Promise<void>;
  initialTab?: SheetTab;
  onOpenBindModal?: (nodeId?: string) => void;
  dockMode?: 'workflow' | 'node';
  onSwitchDockMode?: (mode: 'workflow' | 'node') => void;
  inspectingNode?: ComfyNode | null;
  raw?: ComfyWorkflowRaw | null;
  onSelectNodeById?: (nodeId: string) => void;
  onOpenBindAssetModal?: (nodeId: string, paramName?: string, slotIndex?: number) => void;
  onUnbindNodeAsset?: (nodeId: string) => void;
  onUpdateNodeColor?: (nodeId: string, color: string | null) => Promise<void> | void;
  onAskAgent?: (
    intent: string,
    taskType?: WorkflowAssistTaskType,
    overrideNodeIds?: string[]
  ) => void;
  versionsRefreshKey?: number;
  onRollbackToVersion?: (version: WorkflowVersionRecord) => Promise<void>;
  onCapturedComfyOutputs?: (captured: CapturedComfyOutputAsset[]) => Promise<void>;
  onLiveComfyExecutionChange?: (state: LiveComfyExecutionState | null) => void;
  comfyRunner?: ComfyRunnerController;
}

export const WorkflowSheet: React.FC<WorkflowSheetProps> = ({
  isOpen,
  onClose,
  workflow,
  onUpdateWorkflow,
  categories,
  allTags,
  workflowTags,
  onToggleTag,
  onCreateTag,
  noteText,
  onSaveNote,
  assets,
  onAddAsset,
  onUnlinkAsset,
  onRefreshAssets,
  onBindAssetToNode,
  initialTab = 'notes',
  onOpenBindModal,
  dockMode = 'workflow',
  onSwitchDockMode,
  inspectingNode = null,
  raw = null,
  onSelectNodeById,
  onOpenBindAssetModal,
  onUnbindNodeAsset,
  onUpdateNodeColor,
  onAskAgent,
  versionsRefreshKey = 0,
  onRollbackToVersion,
  onCapturedComfyOutputs,
  onLiveComfyExecutionChange,
  comfyRunner
}) => {
  const sheet = useWorkflowSheetController({
    workflow,
    onUpdateWorkflow,
    onCreateTag,
    noteText,
    onSaveNote,
    assets,
    workflowTags,
    onAddAsset,
    onBindAssetToNode,
    onRefreshAssets,
    initialTab
  });

  if (!isOpen) return null;

  return (
    <>
      <aside className="w-[400px] xl:w-[440px] h-full bg-surface-dialog border-l border-border-base flex flex-col text-text-base select-none shrink-0 z-20">
        <div className="h-13 px-4 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar shrink-0 gap-2">
          <div className="flex items-center bg-surface-sunken p-0.5 rounded-md border border-border-base text-xs">
            <button
              type="button"
              onClick={() => onSwitchDockMode?.('workflow')}
              className={`flex items-center gap-1.5 h-7 px-2.5 rounded-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                dockMode === 'workflow'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>工作流档案</span>
            </button>

            <button
              type="button"
              onClick={() => onSwitchDockMode?.('node')}
              className={`flex items-center gap-1.5 h-7 px-2.5 rounded-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                dockMode === 'node'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>节点详情</span>
              {inspectingNode && (
                <span className="text-[10px] font-mono text-primary-text tabular-nums">
                  #{inspectingNode.id}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center hover:bg-state-hover text-text-muted hover:text-text-strong rounded-md transition-colors cursor-pointer"
            title="收起工作台 (I)"
            aria-label="收起工作台"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {dockMode === 'node' ? (
          inspectingNode && raw ? (
            <NodeDetailDrawer
              node={inspectingNode}
              raw={raw}
              onClose={onClose}
              onSelectNodeById={onSelectNodeById || (() => {})}
              workflowAssetLinks={assets}
              onOpenBindAssetModal={onOpenBindAssetModal}
              onUnbindNodeAsset={onUnbindNodeAsset}
              onUpdateNodeColor={onUpdateNodeColor}
              onPreviewAsset={sheet.setPreviewingAsset}
              onAskAgent={onAskAgent}
              isEmbedded={true}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-text-muted">
              <div className="w-10 h-10 rounded-lg bg-surface-sunken border border-border-base flex items-center justify-center mb-3">
                <Sliders className="w-5 h-5 text-text-subtle" />
              </div>
              <span className="text-xs font-semibold text-text-strong">未选择节点</span>
              <span className="text-[11px] text-text-muted mt-1 max-w-xs leading-relaxed">
                在左侧画布中点击任意节点，即可在此查看参数值、上下游连线及绑定素材
              </span>
            </div>
          )
        ) : (
          <>
            <div className="px-4 pt-3 border-b border-border-subtle bg-surface-sidebar/60 shrink-0">
              <div className="flex items-center justify-between gap-2 pb-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-[13px] font-semibold text-text-strong truncate" title={workflow.name}>
                      {workflow.name}
                    </h3>
                    {workflow.isFavorite && (
                      <Star className="w-3.5 h-3.5 text-status-warning-text fill-current shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-text-muted mt-0.5 truncate">
                    {workflow.modelInfo}
                    {workflow.extractedMeta?.quantization ? ` · ${workflow.extractedMeta.quantization}` : ''}
                    {` · ${workflow.nodeCount} 节点 · ${workflow.linkCount} 连线`}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 h-9 text-xs">
                {[
                  { id: 'notes' as const, label: '心得备忘', icon: <BookOpen className="w-3.5 h-3.5" /> },
                  { id: 'info' as const, label: '规格标签', icon: <Layers className="w-3.5 h-3.5" /> },
                  {
                    id: 'assets' as const,
                    label: '素材关联',
                    icon: <ImageIcon className="w-3.5 h-3.5" />,
                    count: assets.length
                  },
                  { id: 'versions' as const, label: '版本对比', icon: <History className="w-3.5 h-3.5" /> }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => sheet.setActiveTab(tab.id)}
                    className={`relative h-full flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      sheet.activeTab === tab.id
                        ? 'text-text-strong font-semibold'
                        : 'text-text-muted hover:text-text-strong font-medium'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                    {tab.count !== undefined && tab.count > 0 && (
                      <span className="text-[11px] font-mono tabular-nums text-text-subtle">
                        {tab.count}
                      </span>
                    )}
                    {sheet.activeTab === tab.id && (
                      <span className="absolute bottom-0 inset-x-0 h-[2px] bg-primary-base rounded-t-full" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {sheet.activeTab === 'info' && (
                <WorkflowInfoTab
                  workflow={workflow}
                  name={sheet.name}
                  setName={sheet.setName}
                  description={sheet.description}
                  setDescription={sheet.setDescription}
                  onSaveInfo={sheet.handleSaveInfo}
                  coverAsset={sheet.coverAsset}
                  coverImageFailed={sheet.coverImageFailed}
                  setCoverImageFailed={sheet.setCoverImageFailed}
                  onOpenCoverPicker={() => {
                    sheet.setPickerMode('cover');
                    sheet.setIsPickerModalOpen(true);
                  }}
                  coverFileInputRef={sheet.coverFileInputRef}
                  onCoverUpload={sheet.handleCoverUpload}
                  onRemoveCover={sheet.handleRemoveCover}
                  onChangePreviewMode={sheet.handleChangePreviewMode}
                  raw={raw}
                  comfyUiUrl={sheet.preferences.comfyUiUrl}
                  assets={assets}
                  onSelectNodeById={onSelectNodeById}
                  liveComfyVerification={sheet.liveComfyVerification}
                  onVerificationChange={sheet.setLiveComfyVerification}
                  onLiveComfyExecutionChange={onLiveComfyExecutionChange}
                  onCapturedComfyOutputs={onCapturedComfyOutputs}
                  comfyRunner={comfyRunner}
                  categories={categories}
                  allTags={allTags}
                  workflowTags={workflowTags}
                  activeTagIds={sheet.activeTagIds}
                  onToggleTag={onToggleTag}
                  isAddingTag={sheet.isAddingTag}
                  setIsAddingTag={sheet.setIsAddingTag}
                  newTagInput={sheet.newTagInput}
                  setNewTagInput={sheet.setNewTagInput}
                  onCreateNewTag={sheet.handleCreateNewTag}
                />
              )}

              {sheet.activeTab === 'notes' && (
                <MarkdownNotePanel
                  workflowName={workflow.name}
                  noteContent={sheet.noteContent}
                  noteSavedBadge={sheet.noteSavedBadge}
                  isNotePreview={sheet.isNotePreview}
                  onTogglePreview={() => sheet.setIsNotePreview(!sheet.isNotePreview)}
                  onNoteChange={sheet.handleNoteChange}
                  onAskAgent={onAskAgent}
                />
              )}

              {sheet.activeTab === 'assets' && (
                <WorkflowAssetsTab
                  workflow={workflow}
                  assets={assets}
                  filteredAssets={sheet.filteredAssets}
                  boundCount={sheet.boundCount}
                  globalCount={sheet.globalCount}
                  inputNodes={sheet.inputNodes}
                  outputNodes={sheet.outputNodes}
                  otherNodes={sheet.otherNodes}
                  candidateNodeMap={sheet.candidateNodeMap}
                  isUploadExpanded={sheet.isUploadExpanded}
                  setIsUploadExpanded={sheet.setIsUploadExpanded}
                  uploadAssetType={sheet.uploadAssetType}
                  setUploadAssetType={sheet.setUploadAssetType}
                  uploadCaption={sheet.uploadCaption}
                  setUploadCaption={sheet.setUploadCaption}
                  uploadTargetNodeId={sheet.uploadTargetNodeId}
                  setUploadTargetNodeId={sheet.setUploadTargetNodeId}
                  fileInputRef={sheet.fileInputRef}
                  onFileSelect={sheet.handleFileSelect}
                  assetFilter={sheet.assetFilter}
                  setAssetFilter={sheet.setAssetFilter}
                  assetSearchQuery={sheet.assetSearchQuery}
                  setAssetSearchQuery={sheet.setAssetSearchQuery}
                  onOpenPoolPicker={() => {
                    sheet.setPickerMode('link');
                    sheet.setIsPickerModalOpen(true);
                  }}
                  onOpenBindModal={onOpenBindModal}
                  onPreviewAsset={sheet.setPreviewingAsset}
                  onSetCover={sheet.handleSetCover}
                  onUnlinkAsset={onUnlinkAsset}
                  onRebindAsset={sheet.handleRebindAsset}
                  onSelectNodeById={onSelectNodeById}
                />
              )}

              {sheet.activeTab === 'versions' && (
                <WorkflowVersionsPanel
                  workflowId={workflow.id}
                  currentRaw={raw}
                  currentRawJson={workflow.rawJson}
                  refreshKey={versionsRefreshKey}
                  onRollbackToVersion={async ver => {
                    if (onRollbackToVersion) {
                      await onRollbackToVersion(ver);
                    }
                  }}
                  onFocusNodeId={onSelectNodeById}
                />
              )}
            </div>
          </>
        )}
      </aside>

      {sheet.isPickerModalOpen && (
        <AssetPickerModal
          workflowId={workflow.id}
          currentCoverAssetId={workflow.coverAssetId}
          linkedAssetIds={sheet.linkedAssetIds}
          onSelectAsCover={sheet.handleSetCover}
          onLinkAsset={sheet.handleLinkFromPool}
          onUploadNew={onAddAsset}
          onClose={() => sheet.setIsPickerModalOpen(false)}
          mode={sheet.pickerMode}
        />
      )}

      <MediaViewerModal
        isOpen={Boolean(sheet.previewingAsset)}
        asset={sheet.previewingAsset}
        onClose={() => sheet.setPreviewingAsset(null)}
      />
    </>
  );
};
