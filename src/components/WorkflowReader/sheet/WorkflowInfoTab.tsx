/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Plus, Trash2, AlertCircle, Upload } from 'lucide-react';
import {
  WorkflowRecord,
  WorkflowPreviewMode,
  TagCategory,
  Tag,
  AssetRecord,
  WorkflowAssetRecord,
  ComfyWorkflowRaw
} from '../../../types/workflow';
import { LocalComfyVerifyCard, type CapturedComfyOutputAsset } from '../LocalComfyVerifyCard';
import type { ComfyRunnerController } from '../verify/useLocalComfyRunner';
import { ComfyBomCard } from '../ComfyBomCard';
import type {
  ComfyUiVerificationPayload,
  LiveComfyExecutionState
} from '../../../lib/backend/comfyUiClient';
import { WorkflowTopologyPreview } from '../../WorkflowLibrary/WorkflowTopologyPreview';

interface WorkflowInfoTabProps {
  workflow: WorkflowRecord;
  name: string;
  setName: (val: string) => void;
  description: string;
  setDescription: (val: string) => void;
  onSaveInfo: () => void;
  coverAsset: AssetRecord | null;
  coverImageFailed: boolean;
  setCoverImageFailed: (v: boolean) => void;
  onOpenCoverPicker: () => void;
  coverFileInputRef: React.RefObject<HTMLInputElement | null>;
  onCoverUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveCover: () => void;
  onChangePreviewMode: (mode: WorkflowPreviewMode) => void;
  raw: ComfyWorkflowRaw | null;
  comfyUiUrl: string;
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onSelectNodeById?: (nodeId: string) => void;
  liveComfyVerification: ComfyUiVerificationPayload | null;
  onVerificationChange: (v: ComfyUiVerificationPayload | null) => void;
  onLiveComfyExecutionChange?: (state: LiveComfyExecutionState | null) => void;
  onCapturedComfyOutputs?: (captured: CapturedComfyOutputAsset[]) => Promise<void>;
  comfyRunner?: ComfyRunnerController;
  categories: TagCategory[];
  allTags: Tag[];
  workflowTags: { tag: Tag; category: TagCategory; isAutoDetected: boolean }[];
  activeTagIds: Set<string>;
  onToggleTag: (tag: Tag, isAuto?: boolean) => void;
  isAddingTag: string | null;
  setIsAddingTag: (catId: string | null) => void;
  newTagInput: { [catId: string]: string };
  setNewTagInput: React.Dispatch<React.SetStateAction<{ [catId: string]: string }>>;
  onCreateNewTag: (catId: string) => Promise<void>;
}

export const WorkflowInfoTab: React.FC<WorkflowInfoTabProps> = ({
  workflow,
  name,
  setName,
  description,
  setDescription,
  onSaveInfo,
  coverAsset,
  coverImageFailed,
  setCoverImageFailed,
  onOpenCoverPicker,
  coverFileInputRef,
  onCoverUpload,
  onRemoveCover,
  onChangePreviewMode,
  raw,
  comfyUiUrl,
  assets,
  onSelectNodeById,
  liveComfyVerification,
  onVerificationChange,
  onLiveComfyExecutionChange,
  onCapturedComfyOutputs,
  comfyRunner,
  categories,
  allTags,
  workflowTags,
  activeTagIds,
  onToggleTag,
  isAddingTag,
  setIsAddingTag,
  newTagInput,
  setNewTagInput,
  onCreateNewTag
}) => {
  return (
    <div className="p-4 space-y-5">
      {/* Cover & Card Display Preference */}
      <div className="space-y-2.5 pb-4 border-b border-border-subtle">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onOpenCoverPicker}
              className="relative w-16 h-11 rounded-md overflow-hidden bg-surface-sunken border border-border-base shrink-0 flex items-center justify-center cursor-pointer group"
              title="点击更换工作流封面"
            >
              {coverAsset && !coverImageFailed ? (
                <img
                  src={coverAsset.dataUrl}
                  alt="Workflow Cover"
                  referrerPolicy="no-referrer"
                  onError={() => setCoverImageFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : coverAsset && coverImageFailed ? (
                <AlertCircle className="w-4 h-4 text-status-danger-text" />
              ) : (
                <WorkflowTopologyPreview
                  workflowId={workflow.id}
                  updatedAt={workflow.updatedAt}
                  rawJson={workflow.rawJson}
                  variant="compact"
                />
              )}
            </button>

            <div className="min-w-0">
              <div className="text-xs font-medium text-text-strong">
                {coverAsset && !coverImageFailed ? '已绑定封面图' : '矢量节点拓扑预览'}
              </div>
              <div className="text-[11px] text-text-muted truncate max-w-[170px] mt-0.5">
                {coverAsset ? coverAsset.name : '按工作流 JSON 实时绘制，无需外链图片'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenCoverPicker}
              className="h-7 px-2.5 bg-surface-card hover:bg-state-hover text-text-strong border border-border-base rounded-md text-xs font-medium transition-colors cursor-pointer"
            >
              选封面
            </button>
            <button
              type="button"
              onClick={() => coverFileInputRef.current?.click()}
              className="w-7 h-7 flex items-center justify-center bg-surface-card hover:bg-state-hover text-text-muted hover:text-text-strong border border-border-base rounded-md transition-colors cursor-pointer"
              title="上传本地图片设为封面"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            {coverAsset && (
              <button
                type="button"
                onClick={onRemoveCover}
                className="w-7 h-7 flex items-center justify-center text-text-subtle hover:text-status-danger-text hover:bg-status-danger-soft rounded-md transition-colors cursor-pointer"
                title="清除封面，恢复默认拓扑预览"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <input
            ref={coverFileInputRef}
            type="file"
            accept="image/*"
            onChange={onCoverUpload}
            className="hidden"
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-text-muted">卡片展示方式</span>
          <div className="flex items-center bg-surface-sunken border border-border-subtle rounded-md p-0.5 text-[11px]">
            {(
              [
                { id: 'inherit', label: '跟随全局' },
                { id: 'cover', label: '优先封面' },
                { id: 'topology', label: '节点拓扑' }
              ] as { id: WorkflowPreviewMode; label: string }[]
            ).map(opt => {
              const currentMode = workflow.previewMode || 'inherit';
              const active = currentMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void onChangePreviewMode(opt.id)}
                  className={`h-6 px-2 rounded-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-surface-card text-text-strong shadow-card'
                      : 'text-text-muted hover:text-text-strong'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Basic Info */}
      <div className="space-y-3">
        <div>
          <label className="text-xs font-medium text-text-muted block mb-1">工作流名称</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            onBlur={onSaveInfo}
            className="w-full h-9 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 text-xs text-text-strong outline-none font-medium"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-text-muted block mb-1">用途说明</label>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            onBlur={onSaveInfo}
            rows={2}
            placeholder="补充该工作流的适用场景或特点..."
            className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-base outline-none leading-relaxed resize-none"
          />
        </div>
      </div>

      {/* Detected Checkpoints */}
      {workflow.extractedMeta?.checkpoints?.length > 0 && (
        <div className="space-y-1.5 pt-3 border-t border-border-subtle">
          <div className="text-xs font-medium text-text-muted">检测到的主模型</div>
          <div className="divide-y divide-border-subtle rounded-md border border-border-base bg-surface-sunken/50 overflow-hidden">
            {workflow.extractedMeta.checkpoints.map((ck, i) => (
              <div
                key={i}
                className="text-[11px] font-mono text-text-base px-2.5 py-1.5 truncate select-text"
                title={ck}
              >
                {ck}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Local ComfyUI Verification, Execution & Structured BOM */}
      {raw && (
        <>
          <LocalComfyVerifyCard
            raw={raw}
            comfyUiUrl={comfyUiUrl}
            workflowAssets={assets}
            onFocusNodeId={onSelectNodeById}
            onVerificationChange={onVerificationChange}
            onLiveExecutionChange={onLiveComfyExecutionChange}
            onOutputsCaptured={onCapturedComfyOutputs}
            runner={comfyRunner}
          />
          <ComfyBomCard
            raw={raw}
            workflowName={workflow.name}
            modelInfo={workflow.modelInfo}
            liveVerification={liveComfyVerification}
            onFocusNodeId={onSelectNodeById}
          />
        </>
      )}

      {/* Multi-Dimensional Tags */}
      <div className="space-y-4 pt-3 border-t border-border-subtle">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-text-strong">多维标签</span>
          <span className="text-[11px] text-text-subtle">点击切换关联</span>
        </div>

        {categories.map(cat => {
          const catTags = allTags.filter(t => t.categoryId === cat.id);

          return (
            <div key={cat.id} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-text-muted">{cat.name}</span>
                <button
                  type="button"
                  onClick={() => setIsAddingTag(isAddingTag === cat.id ? null : cat.id)}
                  className="text-[11px] text-text-subtle hover:text-primary-text transition-colors cursor-pointer inline-flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" />
                  <span>新增</span>
                </button>
              </div>

              {isAddingTag === cat.id && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="输入新标签名称..."
                    value={newTagInput[cat.id] || ''}
                    onChange={e => setNewTagInput(prev => ({ ...prev, [cat.id]: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === 'Enter') void onCreateNewTag(cat.id);
                      if (e.key === 'Escape') setIsAddingTag(null);
                    }}
                    className="flex-1 h-7 bg-surface-sunken border border-border-base focus:border-primary-border rounded-sm px-2 text-xs text-text-strong outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => onCreateNewTag(cat.id)}
                    className="h-7 px-2.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-xs cursor-pointer font-medium transition-colors"
                  >
                    确定
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {catTags.map(tag => {
                  const isLinked = activeTagIds.has(tag.id);
                  const wfTag = workflowTags.find(wt => wt.tag.id === tag.id);

                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => onToggleTag(tag, wfTag?.isAutoDetected)}
                      className={`h-7 text-xs px-2.5 rounded-md border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                        isLinked
                          ? 'bg-primary-soft border-primary-border text-primary-text font-medium'
                          : 'bg-surface-card border-border-base text-text-muted hover:border-border-strong hover:text-text-strong'
                      }`}
                    >
                      <span>{tag.name}</span>
                      {wfTag?.isAutoDetected && <span className="text-[10px] opacity-75">自动</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
