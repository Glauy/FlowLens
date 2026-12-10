/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Plus,
  Trash2,
  Eye,
  Star,
  FolderOpen,
  Music,
  FileText,
  Search,
  Link2,
  Upload,
  Crosshair,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  WorkflowRecord,
  AssetRecord,
  WorkflowAssetRecord,
  AssetType
} from '../../../types/workflow';
import { CandidateNode } from '../../../utils/nodeCandidateUtils';

interface WorkflowAssetsTabProps {
  workflow: WorkflowRecord;
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  filteredAssets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  boundCount: number;
  globalCount: number;
  inputNodes: CandidateNode[];
  outputNodes: CandidateNode[];
  otherNodes: CandidateNode[];
  candidateNodeMap: Map<string, CandidateNode>;
  isUploadExpanded: boolean;
  setIsUploadExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  uploadAssetType: AssetType;
  setUploadAssetType: (t: AssetType) => void;
  uploadCaption: string;
  setUploadCaption: (val: string) => void;
  uploadTargetNodeId: string;
  setUploadTargetNodeId: (id: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  assetFilter: 'all' | 'bound' | 'global';
  setAssetFilter: (f: 'all' | 'bound' | 'global') => void;
  assetSearchQuery: string;
  setAssetSearchQuery: (q: string) => void;
  onOpenPoolPicker: () => void;
  onOpenBindModal?: (nodeId?: string) => void;
  onPreviewAsset: (asset: AssetRecord) => void;
  onSetCover: (assetId: string) => void;
  onUnlinkAsset: (assetId: string) => Promise<void>;
  onRebindAsset: (assetId: string, targetNodeId: string) => Promise<void>;
  onSelectNodeById?: (nodeId: string) => void;
}

export const WorkflowAssetsTab: React.FC<WorkflowAssetsTabProps> = ({
  workflow,
  assets,
  filteredAssets,
  boundCount,
  globalCount,
  inputNodes,
  outputNodes,
  otherNodes,
  candidateNodeMap,
  isUploadExpanded,
  setIsUploadExpanded,
  uploadAssetType,
  setUploadAssetType,
  uploadCaption,
  setUploadCaption,
  uploadTargetNodeId,
  setUploadTargetNodeId,
  fileInputRef,
  onFileSelect,
  assetFilter,
  setAssetFilter,
  assetSearchQuery,
  setAssetSearchQuery,
  onOpenPoolPicker,
  onOpenBindModal,
  onPreviewAsset,
  onSetCover,
  onUnlinkAsset,
  onRebindAsset,
  onSelectNodeById
}) => {
  return (
    <div className="p-4 space-y-4">
      {/* Compact Action Toolbar */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={onOpenPoolPicker}
          className="h-8 px-3 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>从素材池引用</span>
        </button>

        <button
          type="button"
          onClick={() => setIsUploadExpanded(prev => !prev)}
          className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
            isUploadExpanded
              ? 'bg-primary-soft border-primary-border text-primary-text'
              : 'bg-surface-card hover:bg-state-hover border-border-base text-text-strong'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>上传本地</span>
          {isUploadExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>

        {onOpenBindModal && (
          <button
            type="button"
            onClick={() => onOpenBindModal()}
            className="h-8 px-2.5 bg-surface-card hover:bg-state-hover text-text-base border border-border-base rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
            title="按节点批量绑定素材"
          >
            <Link2 className="w-3.5 h-3.5 text-text-muted" />
            <span>节点绑定</span>
          </button>
        )}
      </div>

      {/* Collapsible Upload Form */}
      {isUploadExpanded && (
        <div className="p-3.5 bg-surface-sunken/70 border border-border-base rounded-lg space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-text-muted block mb-1">素材用途</label>
              <select
                value={uploadAssetType}
                onChange={e => setUploadAssetType(e.target.value as AssetType)}
                className="w-full h-8 bg-surface-card border border-border-base focus:border-primary-border text-text-base rounded-md px-2 text-xs outline-none cursor-pointer"
              >
                <option value="input">输入底图 (Input)</option>
                <option value="reference">参考垫图 (Reference)</option>
                <option value="showcase">效果示例 (Showcase)</option>
                <option value="output">生成成果 (Output)</option>
                <option value="comparison">对比样张 (Comparison)</option>
                <option value="video">视频 (Video)</option>
                <option value="audio">音频 (Audio)</option>
                <option value="text">文本配置 (Text)</option>
                <option value="attachment">附件 (Attachment)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] text-text-muted block mb-1">简要说明</label>
              <input
                type="text"
                placeholder="如：原图姿势 / 渲染图"
                value={uploadCaption}
                onChange={e => setUploadCaption(e.target.value)}
                className="w-full h-8 bg-surface-card border border-border-base focus:border-primary-border text-text-base rounded-md px-2.5 text-xs outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] text-text-muted block mb-1">绑定画布节点（可选）</label>
            <select
              value={uploadTargetNodeId}
              onChange={e => setUploadTargetNodeId(e.target.value)}
              className="w-full h-8 bg-surface-card border border-border-base text-text-base rounded-md px-2 text-xs outline-none focus:border-primary-border cursor-pointer"
            >
              <option value="">不绑定特定节点（全局素材）</option>
              {inputNodes.length > 0 && (
                <optgroup label="输入媒体节点">
                  {inputNodes.map(n => (
                    <option key={n.id} value={n.id}>
                      #{n.id} {n.title} ({n.type})
                    </option>
                  ))}
                </optgroup>
              )}
              {outputNodes.length > 0 && (
                <optgroup label="输出成果节点">
                  {outputNodes.map(n => (
                    <option key={n.id} value={n.id}>
                      #{n.id} {n.title} ({n.type})
                    </option>
                  ))}
                </optgroup>
              )}
              {otherNodes.length > 0 && (
                <optgroup label="其他节点">
                  {otherNodes.map(n => (
                    <option key={n.id} value={n.id}>
                      #{n.id} {n.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*,text/*,.txt,.json"
            onChange={onFileSelect}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full h-8 bg-surface-card hover:bg-state-hover text-primary-text border border-primary-border rounded-md text-xs font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>选择文件并上传</span>
          </button>
        </div>
      )}

      {/* Filter + Search Strip */}
      {assets.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center p-0.5 bg-surface-sunken border border-border-base rounded-md text-[11px]">
            {(
              [
                { key: 'all', label: `全部 ${assets.length}` },
                { key: 'bound', label: `已绑 ${boundCount}` },
                { key: 'global', label: `全局 ${globalCount}` }
              ] as const
            ).map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setAssetFilter(tab.key)}
                className={`h-6 px-2 rounded-sm transition-colors cursor-pointer tabular-nums ${
                  assetFilter === tab.key
                    ? 'bg-surface-card text-text-strong font-medium shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 max-w-[155px]">
            <Search className="w-3 h-3 text-text-subtle absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="筛素材或节点..."
              value={assetSearchQuery}
              onChange={e => setAssetSearchQuery(e.target.value)}
              className="w-full h-7 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md pl-6 pr-2 text-[11px] text-text-base outline-none"
            />
          </div>
        </div>
      )}

      {/* Linked Asset List */}
      {filteredAssets.length === 0 ? (
        <div className="text-xs text-text-muted py-10 text-center border border-dashed border-border-base rounded-lg">
          {assets.length === 0
            ? '暂无关联素材，点击上方「从素材池引用」或「上传本地」添加'
            : '没有符合筛选条件的素材'}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAssets.map(({ link, asset }) => {
            const isCover = workflow.coverAssetId === asset.id;
            const boundNode =
              link.nodeId !== undefined &&
              link.nodeId !== null &&
              String(link.nodeId).trim() !== ''
                ? candidateNodeMap.get(String(link.nodeId))
                : null;

            return (
              <div
                key={asset.id}
                className="group bg-surface-card border border-border-base hover:border-border-strong rounded-lg overflow-hidden transition-colors"
              >
                {/* Clean Media Preview */}
                <div
                  className="relative h-36 w-full bg-surface-sunken flex items-center justify-center cursor-pointer overflow-hidden"
                  onClick={() => onPreviewAsset(asset)}
                >
                  {asset.mimeType.startsWith('video/') || asset.type === 'video' ? (
                    <video
                      src={asset.dataUrl}
                      className="max-h-full max-w-full object-contain"
                      controls
                    />
                  ) : asset.mimeType.startsWith('audio/') || asset.type === 'audio' ? (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 bg-surface-sunken">
                      <Music className="w-6 h-6 text-primary-text mb-1.5" />
                      <audio src={asset.dataUrl} controls className="w-full max-w-xs h-8" />
                    </div>
                  ) : asset.mimeType.startsWith('text/') || asset.type === 'text' ? (
                    <div className="w-full h-full p-3 overflow-y-auto bg-surface-sunken font-mono text-[11px] text-text-base leading-relaxed">
                      <div className="flex items-center gap-1.5 text-text-muted mb-1">
                        <FileText className="w-3.5 h-3.5" />
                        <span className="truncate">{asset.name}</span>
                      </div>
                      <div className="line-clamp-4 text-text-muted">
                        {asset.dataUrl.length > 260
                          ? asset.dataUrl.substring(0, 260) + '…'
                          : asset.dataUrl}
                      </div>
                    </div>
                  ) : (
                    <img
                      src={asset.dataUrl}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}

                  {isCover && (
                    <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-sm text-[10px] font-medium bg-media-scrim text-text-on-media">
                      封面
                    </span>
                  )}

                  <div
                    onClick={e => e.stopPropagation()}
                    className="absolute top-2 right-2 flex items-center gap-0.5 p-0.5 rounded-md bg-surface-popover/95 backdrop-blur-md border border-border-base shadow-card opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                  >
                    <button
                      type="button"
                      onClick={() => onPreviewAsset(asset)}
                      className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer"
                      title="查看大图"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {!isCover && (
                      <button
                        type="button"
                        onClick={() => onSetCover(asset.id)}
                        className="h-7 px-2 rounded-sm text-[11px] font-medium text-text-strong hover:text-primary-text hover:bg-state-hover cursor-pointer inline-flex items-center gap-1"
                        title="设为工作流封面"
                      >
                        <Star className="w-3 h-3" />
                        <span>设封面</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onUnlinkAsset(asset.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-sm text-text-muted hover:text-status-danger-text hover:bg-status-danger-soft cursor-pointer"
                      title="取消关联（素材仍留在素材库）"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Name & Meta */}
                <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs border-t border-border-subtle">
                  <div className="min-w-0">
                    <div className="font-medium text-text-strong truncate">{asset.name}</div>
                    {link.caption && (
                      <div className="text-[11px] text-text-muted truncate">{link.caption}</div>
                    )}
                  </div>
                  <span className="text-[11px] text-text-subtle font-mono shrink-0 tabular-nums">
                    {Math.max(1, Math.round(asset.size / 1024))} KB
                  </span>
                </div>

                {/* Node Binding Row + Direct Canvas Jump */}
                <div className="px-3 py-1.5 bg-surface-sunken/60 border-t border-border-subtle flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {boundNode ? (
                      <button
                        type="button"
                        onClick={() => onSelectNodeById?.(boundNode.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-primary-text hover:underline min-w-0 cursor-pointer"
                        title={`在画布中定位节点 #${boundNode.id} ${boundNode.title}`}
                      >
                        <Crosshair className="w-3 h-3 shrink-0" />
                        <span className="font-mono tabular-nums shrink-0">#{boundNode.id}</span>
                        <span className="truncate text-text-base">{boundNode.title}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-text-subtle">全局素材</span>
                    )}
                  </div>

                  <select
                    value={
                      link.nodeId !== undefined && link.nodeId !== null
                        ? String(link.nodeId)
                        : ''
                    }
                    onChange={e => void onRebindAsset(asset.id, e.target.value)}
                    className="h-6 bg-surface-card hover:bg-state-hover border border-border-base text-text-base rounded-sm px-1.5 text-[11px] outline-none cursor-pointer max-w-[130px] truncate"
                    title="切换或解绑关联节点"
                  >
                    <option value="">不绑定节点</option>
                    {inputNodes.length > 0 && (
                      <optgroup label="输入媒体节点">
                        {inputNodes.map(n => (
                          <option key={n.id} value={n.id}>
                            #{n.id} {n.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {outputNodes.length > 0 && (
                      <optgroup label="输出成果节点">
                        {outputNodes.map(n => (
                          <option key={n.id} value={n.id}>
                            #{n.id} {n.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherNodes.length > 0 && (
                      <optgroup label="其他节点">
                        {otherNodes.map(n => (
                          <option key={n.id} value={n.id}>
                            #{n.id} {n.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
