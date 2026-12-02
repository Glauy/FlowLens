/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Layers,
  BookOpen,
  Image as ImageIcon,
  Plus,
  Trash2,
  Eye,
  Check,
  Tag as TagIcon,
  Star,
  FolderOpen,
  Music,
  FileText,
  Search,
  Link2,
  Sliders,
  AlertCircle,
  Upload
} from 'lucide-react';
import {
  WorkflowRecord,
  TagCategory,
  Tag,
  AssetRecord,
  WorkflowAssetRecord,
  AssetType,
  ComfyNode,
  ComfyWorkflowRaw
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { AssetPickerModal } from './AssetPickerModal';
import { filterCandidateNodes, CandidateNode } from '../../utils/nodeCandidateUtils';
import { NodeDetailDrawer } from './NodeDetailDrawer';
import { MediaViewerModal } from '../MediaViewer';

export type SheetTab = 'info' | 'notes' | 'assets';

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
  onBindAssetToNode,
  initialTab = 'notes',
  onOpenBindModal,
  dockMode = 'workflow',
  onSwitchDockMode,
  inspectingNode = null,
  raw = null,
  onSelectNodeById,
  onOpenBindAssetModal,
  onUnbindNodeAsset
}) => {
  const [activeTab, setActiveTab] = useState<SheetTab>(initialTab);

  // Sync tab if initialTab changes
  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  // Editing Name & Description
  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description);

  useEffect(() => {
    setName(workflow.name);
    setDescription(workflow.description);
  }, [workflow.name, workflow.description]);

  // Cover asset resolution
  const [coverAsset, setCoverAsset] = useState<AssetRecord | null>(null);
  const [coverImageFailed, setCoverImageFailed] = useState(false);

  useEffect(() => {
    setCoverImageFailed(false);
    async function loadCover() {
      if (workflow.coverAssetId) {
        const found = assets.find(a => a.asset.id === workflow.coverAssetId)?.asset;
        if (found) {
          setCoverAsset(found);
          return;
        }
        const fromDb = await StorageService.getAssetById(workflow.coverAssetId);
        setCoverAsset(fromDb);
      } else {
        setCoverAsset(null);
      }
    }
    loadCover();
  }, [workflow.coverAssetId, assets]);

  // Markdown note local state
  const [noteContent, setNoteContent] = useState(noteText);
  const [isNotePreview, setIsNotePreview] = useState(false);
  const [noteSavedBadge, setNoteSavedBadge] = useState(false);

  useEffect(() => {
    setNoteContent(noteText);
  }, [noteText]);

  // Tag creation
  const [newTagInput, setNewTagInput] = useState<{ [catId: string]: string }>({});
  const [isAddingTag, setIsAddingTag] = useState<string | null>(null);

  // Asset upload & Picker Modal
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadAssetType, setUploadAssetType] = useState<AssetType>('showcase');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadTargetNodeId, setUploadTargetNodeId] = useState<string>('');
  const [assetFilter, setAssetFilter] = useState<'all' | 'bound' | 'global'>('all');
  const [assetSearchQuery, setAssetSearchQuery] = useState('');
  const [previewingAsset, setPreviewingAsset] = useState<AssetRecord | null>(null);
  const [isPickerModalOpen, setIsPickerModalOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'cover' | 'link'>('link');

  const activeTagIds = new Set(workflowTags.map(wt => wt.tag.id));
  const linkedAssetIds = new Set(assets.map(a => a.asset.id));

  // Parse workflow raw nodes to extract candidate binding nodes
  const parsedNodes: ComfyNode[] = useMemo(() => {
    try {
      const raw = JSON.parse(workflow.rawJson);
      return raw?.nodes || [];
    } catch {
      return [];
    }
  }, [workflow.rawJson]);

  // Map of currently bound assets per node
  const boundMap = useMemo(() => {
    const map = new Map<string, { assetId: string; assetName: string }>();
    assets.forEach(({ link, asset }) => {
      if (link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '') {
        map.set(String(link.nodeId), { assetId: asset.id, assetName: asset.name });
      }
    });
    return map;
  }, [assets]);

  const { inputNodes, outputNodes, otherNodes, allCandidates } = useMemo(() => {
    return filterCandidateNodes(parsedNodes, boundMap);
  }, [parsedNodes, boundMap]);

  const candidateNodeMap = useMemo(() => {
    const map = new Map<string, CandidateNode>();
    allCandidates.forEach(c => map.set(c.id, c));
    return map;
  }, [allCandidates]);

  const handleNoteChange = (val: string) => {
    setNoteContent(val);
    onSaveNote(val);
    setNoteSavedBadge(true);
    setTimeout(() => setNoteSavedBadge(false), 2000);
  };

  const handleSaveInfo = () => {
    onUpdateWorkflow({
      name,
      description,
      updatedAt: Date.now()
    });
  };

  const handleCreateNewTag = async (categoryId: string) => {
    const tagName = (newTagInput[categoryId] || '').trim();
    if (!tagName) return;
    await onCreateTag(categoryId, tagName);
    setNewTagInput(prev => ({ ...prev, [categoryId]: '' }));
    setIsAddingTag(null);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    await onAddAsset(file, uploadAssetType, uploadCaption, uploadTargetNodeId || undefined);
    setUploadCaption('');
    setUploadTargetNodeId('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRebindAsset = async (assetId: string, targetNodeId: string) => {
    if (onBindAssetToNode) {
      await onBindAssetToNode(assetId, targetNodeId === '' ? null : targetNodeId);
    }
  };

  const filteredAssets = useMemo(() => {
    return assets.filter(({ link, asset }) => {
      // 1. Text search
      if (assetSearchQuery.trim()) {
        const q = assetSearchQuery.toLowerCase();
        const matchesName = asset.name.toLowerCase().includes(q);
        const matchesCaption = (link.caption || '').toLowerCase().includes(q);
        const node = link.nodeId !== undefined && link.nodeId !== null ? candidateNodeMap.get(String(link.nodeId)) : undefined;
        const matchesNode = node ? node.title.toLowerCase().includes(q) || node.id.includes(q) : false;
        if (!matchesName && !matchesCaption && !matchesNode) return false;
      }
      // 2. Tab filter
      const isBound = link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '';
      if (assetFilter === 'bound') return isBound;
      if (assetFilter === 'global') return !isBound;
      return true;
    });
  }, [assets, assetFilter, assetSearchQuery, candidateNodeMap]);

  const boundCount = useMemo(() => {
    return assets.filter(a => a.link.nodeId !== undefined && a.link.nodeId !== null && String(a.link.nodeId).trim() !== '').length;
  }, [assets]);
  const globalCount = assets.length - boundCount;

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      const assetId = 'asset_cover_' + Date.now().toString(36);
      const assetRecord: AssetRecord = {
        id: assetId,
        name: file.name,
        type: 'cover',
        mimeType: file.type || 'image/png',
        dataUrl,
        size: file.size,
        createdAt: Date.now()
      };
      // 1. Save asset to global pool
      await StorageService.saveAsset(assetRecord);
      // 2. Pure reference: set coverAssetId (decoupled from workflow_assets)
      await StorageService.setWorkflowCover(workflow.id, assetId);
      onUpdateWorkflow({ coverAssetId: assetId, updatedAt: Date.now() });
    };
    reader.readAsDataURL(file);
  };

  const handleSetCover = async (assetId: string) => {
    await StorageService.setWorkflowCover(workflow.id, assetId);
    onUpdateWorkflow({ coverAssetId: assetId, updatedAt: Date.now() });
    setIsPickerModalOpen(false);
  };

  const handleRemoveCover = async () => {
    await StorageService.setWorkflowCover(workflow.id, null);
    onUpdateWorkflow({ coverAssetId: undefined, updatedAt: Date.now() });
  };

  const handleLinkFromPool = async (assetId: string, type: AssetType) => {
    await StorageService.linkAssetToWorkflow({
      workflowId: workflow.id,
      assetId,
      assetType: type,
      caption: '',
      order: assets.length + 1
    });
    // refresh assets
    const updated = await StorageService.getWorkflowAssets(workflow.id);
    onUpdateWorkflow({ updatedAt: Date.now() });
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Docked Zero-Overlay Right Panel: NO backdrop, canvas remains 100% interactive! */}
      <aside
        className="w-[420px] xl:w-[460px] h-full bg-surface-dialog border-l border-border-base shadow-dialog flex flex-col text-text-base select-none shrink-0 z-20"
      >
        {/* Top Dock Bar: Dual Mode Switcher & Close */}
        <div className="h-14 px-4 border-b border-border-base flex items-center justify-between bg-surface-sidebar shrink-0 gap-2">
          {/* Mode Switcher Segmented Control */}
          <div className="flex items-center bg-surface-sunken p-0.5 rounded-md border border-border-base text-xs">
            <button
              onClick={() => onSwitchDockMode?.('workflow')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-medium transition-colors cursor-pointer ${
                dockMode === 'workflow'
                  ? 'bg-primary-soft text-primary-text border border-primary-border font-semibold'
                  : 'border border-transparent text-text-muted hover:text-text-strong'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-primary-text" />
              <span>工作流档案</span>
            </button>

            <button
              onClick={() => onSwitchDockMode?.('node')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-medium transition-colors cursor-pointer ${
                dockMode === 'node'
                  ? 'bg-primary-soft text-primary-text border border-primary-border font-semibold'
                  : 'border border-transparent text-text-muted hover:text-text-strong'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 text-primary-text" />
              <span>节点详情</span>
              {inspectingNode ? (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-sm bg-surface-card text-primary-text border border-border-base font-semibold tabular-nums">
                  #{inspectingNode.id}
                </span>
              ) : null}
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-state-hover text-text-muted hover:text-text-strong rounded-md transition-colors cursor-pointer"
            title="折叠侧边栏 (快捷键: I)"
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
              onPreviewAsset={setPreviewingAsset}
              isEmbedded={true}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-text-muted">
              <Sliders className="w-10 h-10 text-text-subtle mb-3" />
              <span className="text-xs font-semibold text-text-base">未选择工作流节点</span>
              <span className="text-[11px] text-text-muted mt-1 max-w-xs leading-relaxed">
                在左侧画布中点击或双击任意节点，即可在此实时并排查看与调试其参数、端口及绑定素材
              </span>
            </div>
          )
        ) : (
          <>
            {/* Persistent Workflow Identity Header (Retains clear context across all tabs) */}
            <div className="px-5 py-3 border-b border-border-base bg-surface-sidebar flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-text-strong truncate" title={workflow.name}>
                    {workflow.name}
                  </h3>
                  {workflow.isFavorite && (
                    <Star className="w-3.5 h-3.5 text-status-warning-text fill-current shrink-0" />
                  )}
                </div>
                <div className="flex items-center gap-1.5 mt-1 font-mono text-[10px] text-text-muted tabular-nums">
                  <span className="px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-base border border-border-base font-semibold">
                    {workflow.modelInfo}
                  </span>
                  {workflow.extractedMeta?.quantization && (
                    <span className="px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-base">
                      {workflow.extractedMeta.quantization}
                    </span>
                  )}
                  <span className="text-text-subtle">•</span>
                  <span>{workflow.nodeCount} 节点</span>
                  <span className="text-text-subtle">•</span>
                  <span>{workflow.linkCount} 连线</span>
                </div>
              </div>

              {/* Quick Cover Mini-Preview / Trigger */}
              <div
                onClick={() => {
                  setPickerMode('cover');
                  setIsPickerModalOpen(true);
                }}
                className="relative w-12 h-10 rounded-md overflow-hidden bg-surface-sunken border border-border-base hover:border-primary-border shrink-0 flex items-center justify-center cursor-pointer group transition-colors"
                title={coverAsset ? `当前视觉封面：${coverAsset.name} (点击更换)` : '未设视觉封面 (点击从素材库配置)'}
              >
                {coverAsset && !coverImageFailed ? (
                  <img src={coverAsset.dataUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon className="w-4 h-4 text-text-subtle group-hover:text-primary-text transition-colors" />
                )}
                <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover:opacity-100 flex items-center justify-center text-[9px] text-text-on-media font-medium transition-opacity">
                  封面
                </div>
              </div>
            </div>

            {/* 3 Tabs Navigation Bar inside Workflow Mode */}
            <div className="flex border-b border-border-base bg-surface-sidebar text-xs font-medium px-4 shrink-0">
              {/* Tab 1: 心得备忘 (Notes first for high-frequency reference) */}
              <button
                onClick={() => setActiveTab('notes')}
                className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'notes'
                    ? 'border-primary-base text-text-strong font-semibold bg-surface-card/50'
                    : 'border-transparent text-text-muted hover:text-text-base'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>心得备忘</span>
              </button>

              {/* Tab 2: 属性与标签 */}
              <button
                onClick={() => setActiveTab('info')}
                className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'info'
                    ? 'border-primary-base text-text-strong font-semibold bg-surface-card/50'
                    : 'border-transparent text-text-muted hover:text-text-base'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>规格与标签</span>
              </button>

              {/* Tab 3: 素材关联 */}
              <button
                onClick={() => setActiveTab('assets')}
                className={`flex-1 py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'assets'
                    ? 'border-primary-base text-text-strong font-semibold bg-surface-card/50'
                    : 'border-transparent text-text-muted hover:text-text-base'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>素材关联</span>
                {assets.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-semibold bg-surface-card border border-border-base text-text-muted ml-0.5 tabular-nums">
                    {assets.length}
                  </span>
                )}
              </button>
            </div>

        {/* Sheet Content Area */}
        <div className="flex-1 overflow-y-auto">
          {/* Tab 1: Info & Tags */}
          {activeTab === 'info' && (
            <div className="p-5 space-y-5">
              {/* Compact Cover & Visual Identity Strip */}
              <div className="p-3 bg-surface-card rounded-lg border border-border-base flex items-center justify-between gap-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    onClick={() => {
                      setPickerMode('cover');
                      setIsPickerModalOpen(true);
                    }}
                    className="relative w-20 h-14 rounded-md overflow-hidden bg-surface-sunken border border-border-base shrink-0 flex items-center justify-center cursor-pointer group"
                    title="点击更换工作流封面"
                  >
                    {coverAsset && !coverImageFailed ? (
                      <img
                        src={coverAsset.dataUrl}
                        alt="Workflow Cover"
                        onError={() => setCoverImageFailed(true)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : coverAsset && coverImageFailed ? (
                      <div className="flex flex-col items-center justify-center p-1 text-center bg-status-danger-soft text-status-danger-text w-full h-full">
                        <AlertCircle className="w-4 h-4" />
                        <span className="text-[9px] mt-0.5">失效</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center text-text-subtle group-hover:text-primary-text transition-colors">
                        <ImageIcon className="w-4 h-4 mb-0.5" />
                        <span className="text-[9px] font-mono">纯拓扑</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[10px] text-text-on-media font-medium">
                      换封面
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-text-strong">
                        {coverAsset && !coverImageFailed ? '已设视觉封面' : coverAsset ? '封面加载异常' : '默认拓扑蓝图'}
                      </span>
                    </div>
                    <div className="text-[11px] text-text-muted truncate mt-0.5 max-w-[210px]">
                      {coverAsset ? coverAsset.name : '工作流卡片默认展示专属节点拓扑线'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      setPickerMode('cover');
                      setIsPickerModalOpen(true);
                    }}
                    className="px-2.5 py-1 bg-surface-popover hover:bg-state-hover text-text-base border border-border-base rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    从素材库选
                  </button>
                  <button
                    onClick={() => coverFileInputRef.current?.click()}
                    className="p-1.5 bg-surface-sunken hover:bg-state-hover text-text-muted hover:text-text-strong border border-border-base rounded-md transition-colors cursor-pointer"
                    title="上传本地新图片设为封面"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  {coverAsset && (
                    <button
                      onClick={handleRemoveCover}
                      className="p-1.5 text-text-subtle hover:text-status-danger-text hover:bg-status-danger-soft rounded-md transition-colors cursor-pointer"
                      title="清除封面 (恢复默认拓扑图)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </div>

              {/* Title & Desc */}
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-bold text-text-muted uppercase tracking-wider block mb-1">
                    工作流名称
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    onBlur={handleSaveInfo}
                    className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-strong outline-none font-medium"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-text-muted uppercase tracking-wider block mb-1">
                    简短描述
                  </label>
                  <textarea
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    onBlur={handleSaveInfo}
                    rows={2}
                    className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 py-2 text-xs text-text-base outline-none leading-relaxed resize-none"
                  />
                </div>
              </div>

              {/* Topology & Model Stats */}
              <div className="p-3.5 bg-surface-card rounded-lg border border-border-base space-y-2.5">
                <div className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
                  拓扑与模型元数据
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-surface-sunken p-2 rounded-md border border-border-base">
                    <div className="text-text-muted text-[10px]">模型架构</div>
                    <div className="font-semibold text-primary-text truncate">{workflow.modelInfo}</div>
                  </div>
                  <div className="bg-surface-sunken p-2 rounded-md border border-border-base">
                    <div className="text-text-muted text-[10px]">节点与连线</div>
                    <div className="font-semibold text-text-strong tabular-nums">
                      {workflow.nodeCount} 节点 / {workflow.linkCount} 连线
                    </div>
                  </div>
                </div>

                {workflow.extractedMeta?.checkpoints?.length > 0 && (
                  <div className="text-xs pt-1">
                    <div className="text-text-muted text-[10px] mb-1">检测到的 Checkpoint</div>
                    <div className="space-y-1">
                      {workflow.extractedMeta.checkpoints.map((ck, i) => (
                        <div
                          key={i}
                          className="text-[11px] font-mono text-text-base bg-surface-sunken px-2 py-1 rounded-sm border border-border-base truncate"
                          title={ck}
                        >
                          {ck}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Multi-Dimensional Tags */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-1.5">
                    <TagIcon className="w-3.5 h-3.5 text-primary-text" />
                    <span>多维标签库</span>
                  </div>
                  <span className="text-[10px] text-text-subtle">点击切换关联</span>
                </div>

                {categories.map(cat => {
                  const catTags = allTags.filter(t => t.categoryId === cat.id);

                  return (
                    <div key={cat.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-text-base flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-text-subtle" />
                          {cat.name}
                        </span>
                        <button
                          onClick={() => setIsAddingTag(isAddingTag === cat.id ? null : cat.id)}
                          className="text-[11px] text-text-muted hover:text-primary-text transition-colors cursor-pointer flex items-center gap-0.5"
                        >
                          <Plus className="w-3 h-3" />
                          <span>添加</span>
                        </button>
                      </div>

                      {isAddingTag === cat.id && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            placeholder="输入新标签名称..."
                            value={newTagInput[cat.id] || ''}
                            onChange={e => setNewTagInput({ ...newTagInput, [cat.id]: e.target.value })}
                            onKeyDown={e => {
                              if (e.key === 'Enter') handleCreateNewTag(cat.id);
                            }}
                            className="flex-1 bg-surface-sunken border border-border-base focus:border-primary-border rounded-sm px-2 py-1 text-xs text-text-strong outline-none"
                            autoFocus
                          />
                          <button
                            onClick={() => handleCreateNewTag(cat.id)}
                            className="px-2.5 py-1 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-sm text-xs cursor-pointer font-medium transition-colors"
                          >
                            确定
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {catTags.map(tag => {
                          const isLinked = activeTagIds.has(tag.id);
                          const wfTag = workflowTags.find(wt => wt.tag.id === tag.id);

                          return (
                            <button
                              key={tag.id}
                              onClick={() => onToggleTag(tag, wfTag?.isAutoDetected)}
                              className={`text-xs px-2.5 py-1 rounded-md border transition-colors cursor-pointer flex items-center gap-1.5 ${
                                isLinked
                                  ? 'bg-state-selected border-primary-border text-text-strong font-medium'
                                  : 'bg-surface-sunken border-border-base text-text-muted hover:border-border-strong hover:text-text-base'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isLinked ? 'bg-primary-text' : 'bg-text-subtle'
                                }`}
                              />
                              <span>{tag.name}</span>
                              {wfTag?.isAutoDetected && (
                                <span className="text-[9px] bg-primary-soft text-primary-text border border-primary-border px-1 rounded-sm ml-0.5 font-mono">
                                  自动
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tab 2: Notes */}
          {activeTab === 'notes' && (
            <div className="p-5 flex flex-col h-full space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-[10px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-2">
                  <span>心得与经验沉淀</span>
                  {noteSavedBadge && (
                    <span className="text-[10px] text-status-success-text font-normal flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> 已自动保存
                    </span>
                  )}
                </div>

                <button
                  onClick={() => setIsNotePreview(!isNotePreview)}
                  className="px-2.5 py-1 text-xs rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-text-base transition-colors cursor-pointer flex items-center gap-1"
                >
                  <Eye className="w-3 h-3" />
                  <span>{isNotePreview ? '编辑模式' : '预览效果'}</span>
                </button>
              </div>

              <div className="text-[11px] text-text-subtle leading-relaxed">
                记录工作流用途、效果特点、关键配比、避坑经验与保留原因（支持 Markdown）。
              </div>

              {isNotePreview ? (
                <div className="p-3 bg-surface-sunken rounded-lg border border-border-base text-xs text-text-base max-w-none space-y-2 leading-relaxed min-h-[360px]">
                  {noteContent ? (
                    <div dangerouslySetInnerHTML={{ __html: simpleMarkdownToHtml(noteContent) }} />
                  ) : (
                    <div className="text-text-subtle italic">还没有记录心得，随时切换到编辑模式填写！</div>
                  )}
                </div>
              ) : (
                <textarea
                  value={noteContent}
                  onChange={e => handleNoteChange(e.target.value)}
                  placeholder="在此记录关键采样参数、LoRA 强度配比、最佳画幅比例、负面词注意事项..."
                  className="w-full bg-surface-sunken border border-border-base focus:border-primary-border rounded-lg p-3 text-xs text-text-base outline-none leading-relaxed font-mono resize-none min-h-[360px]"
                />
              )}
            </div>
          )}

          {/* Tab 3: Assets */}
          {activeTab === 'assets' && (
            <div className="p-5 space-y-5">
              {/* Asset Pool Integration Banner */}
              <div className="flex items-center justify-between p-3 bg-surface-card border border-border-base rounded-lg">
                <div>
                  <div className="text-xs font-semibold text-text-strong">复用已有素材</div>
                  <div className="text-[10px] text-text-muted">跨工作流无损引用，不占重复存储</div>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenBindModal && (
                    <button
                      onClick={() => onOpenBindModal()}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-sunken hover:bg-state-hover text-text-base border border-border-base rounded-md text-xs font-medium transition-colors cursor-pointer"
                      title="打开节点参数精准绑定中心"
                    >
                      <Link2 className="w-3.5 h-3.5 text-primary-text" />
                      <span>节点参数绑定</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setPickerMode('link');
                      setIsPickerModalOpen(true);
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>素材池选取引用</span>
                  </button>
                </div>
              </div>

              {/* Upload New Asset Section with Node Binding */}
              <div className="p-3.5 bg-surface-card border border-border-base rounded-lg space-y-3">
                <div className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-primary-text" />
                  <span>上传新素材并存入素材池</span>
                </div>

                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-text-muted block mb-1">素材用途</label>
                      <select
                        value={uploadAssetType}
                        onChange={e => setUploadAssetType(e.target.value as AssetType)}
                        className="w-full bg-surface-sunken border border-border-base focus:border-primary-border text-text-base rounded-md px-2 py-1.5 text-xs outline-none cursor-pointer"
                      >
                        <option value="input">输入图片 (Input)</option>
                        <option value="reference">参考图片 (Reference)</option>
                        <option value="showcase">效果示例 (Showcase)</option>
                        <option value="output">生成结果 (Output)</option>
                        <option value="comparison">对比图片 (Comparison)</option>
                        <option value="video">GIF / 视频 (Video)</option>
                        <option value="audio">音频采样 (Audio)</option>
                        <option value="text">提示词 / 文本 (Text)</option>
                        <option value="attachment">其他附件 (Attachment)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] text-text-muted block mb-1">简要说明</label>
                      <input
                        type="text"
                        placeholder="如：原图姿势 / 最终渲染"
                        value={uploadCaption}
                        onChange={e => setUploadCaption(e.target.value)}
                        className="w-full bg-surface-sunken border border-border-base focus:border-primary-border text-text-base rounded-md px-2.5 py-1.5 text-xs outline-none"
                      />
                    </div>
                  </div>

                  {/* Node Binding Selector: Filter out candidate nodes */}
                  <div className="pt-0.5">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] text-text-muted font-medium flex items-center gap-1">
                        <Link2 className="w-3 h-3 text-primary-text" />
                        <span>绑定显示节点 (可选)</span>
                      </label>
                      <span className="text-[9px] text-text-subtle font-mono">同一节点激活唯一样本</span>
                    </div>

                    <select
                      value={uploadTargetNodeId}
                      onChange={e => setUploadTargetNodeId(e.target.value)}
                      className="w-full bg-surface-sunken border border-border-base text-text-base rounded-md px-2.5 py-1.5 text-xs outline-none focus:border-primary-border cursor-pointer"
                    >
                      <option value="">无特定节点 (作为工作流全局素材 / 自由引用)</option>
                      {inputNodes.length > 0 && (
                        <optgroup label="── 推荐输入媒体节点 (LoadImage / 姿势 / 参考等) ──">
                          {inputNodes.map(n => (
                            <option key={n.id} value={n.id}>
                              #{n.id} {n.title} ({n.type}) {n.paramPreview ? `· ${n.paramPreview}` : ''} {n.currentBoundAssetName ? `[已绑: ${n.currentBoundAssetName}]` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {outputNodes.length > 0 && (
                        <optgroup label="── 推荐输出成果节点 (SaveImage / 视频导出等) ──">
                          {outputNodes.map(n => (
                            <option key={n.id} value={n.id}>
                              #{n.id} {n.title} ({n.type}) {n.paramPreview ? `· ${n.paramPreview}` : ''} {n.currentBoundAssetName ? `[已绑: ${n.currentBoundAssetName}]` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherNodes.length > 0 && (
                        <optgroup label="── 其他工作流节点 ──">
                          {otherNodes.map(n => (
                            <option key={n.id} value={n.id}>
                              #{n.id} {n.title} ({n.type})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <p className="text-[10px] text-text-subtle mt-1 leading-normal">
                      绑定节点后，该素材将直接在画布对应节点上渲染显示；若选择已被绑定的节点，将自动替换为新素材。
                    </p>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,audio/*,text/*,.txt,.json"
                    onChange={handleFileSelect}
                    className="hidden"
                  />

                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2 bg-surface-sunken hover:bg-state-hover text-primary-text border border-primary-border rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>选择本地文件上传并绑定</span>
                  </button>
                </div>
              </div>

              {/* Linked Assets Header & Categorized Filters */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-primary-text" />
                    <span className="tabular-nums">已关联素材 ({assets.length})</span>
                  </div>
                </div>

                {/* Sub-Filters and Search */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 bg-surface-sunken p-1.5 rounded-lg border border-border-base">
                  <div className="flex items-center gap-1 text-[11px]">
                    <button
                      onClick={() => setAssetFilter('all')}
                      className={`px-2.5 py-1 rounded-sm transition-colors cursor-pointer tabular-nums ${
                        assetFilter === 'all'
                          ? 'bg-primary-soft text-primary-text border border-primary-border font-medium'
                          : 'border border-transparent text-text-muted hover:text-text-strong'
                      }`}
                    >
                      全部 ({assets.length})
                    </button>
                    <button
                      onClick={() => setAssetFilter('bound')}
                      className={`px-2.5 py-1 rounded-sm transition-colors cursor-pointer flex items-center gap-1 tabular-nums ${
                        assetFilter === 'bound'
                          ? 'bg-primary-soft text-primary-text border border-primary-border font-medium'
                          : 'border border-transparent text-text-muted hover:text-text-strong'
                      }`}
                    >
                      <span>已绑定节点 ({boundCount})</span>
                    </button>
                    <button
                      onClick={() => setAssetFilter('global')}
                      className={`px-2.5 py-1 rounded-sm transition-colors cursor-pointer tabular-nums ${
                        assetFilter === 'global'
                          ? 'bg-primary-soft text-primary-text border border-primary-border font-medium'
                          : 'border border-transparent text-text-muted hover:text-text-strong'
                      }`}
                    >
                      全局素材 ({globalCount})
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-3 h-3 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="搜索素材名或绑定节点..."
                      value={assetSearchQuery}
                      onChange={e => setAssetSearchQuery(e.target.value)}
                      className="bg-surface-card border border-border-base focus:border-primary-border rounded-md pl-7 pr-2 py-1 text-[11px] text-text-base outline-none w-full sm:w-36"
                    />
                  </div>
                </div>

                {filteredAssets.length === 0 ? (
                  <div className="text-xs text-text-muted italic py-8 text-center border border-dashed border-border-base rounded-lg">
                    {assets.length === 0
                      ? '暂无关联素材，可从全局素材池选取或上传新素材'
                      : '没有找到匹配的素材'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredAssets.map(({ link, asset }) => {
                      const isCover = workflow.coverAssetId === asset.id;
                      const boundNode = link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== ''
                        ? candidateNodeMap.get(String(link.nodeId))
                        : null;

                      return (
                        <div
                          key={asset.id}
                          className={`group relative bg-surface-card border rounded-lg overflow-hidden transition-colors shadow-card ${
                            boundNode
                              ? 'border-status-success-border'
                              : isCover
                              ? 'border-status-warning-border'
                              : 'border-border-base hover:border-border-strong'
                          }`}
                        >
                          {/* Media Preview Box */}
                          <div
                            className="relative h-44 w-full bg-surface-sunken flex items-center justify-center cursor-pointer overflow-hidden"
                            onClick={() => setPreviewingAsset(asset)}
                          >
                            {asset.mimeType.startsWith('video/') || asset.type === 'video' ? (
                              <video src={asset.dataUrl} className="max-h-full max-w-full object-contain" controls />
                            ) : asset.mimeType.startsWith('audio/') || asset.type === 'audio' ? (
                              <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-surface-sunken">
                                <Music className="w-8 h-8 text-primary-text mb-2" />
                                <span className="text-xs text-text-base font-semibold mb-2">{asset.name}</span>
                                <audio src={asset.dataUrl} controls className="w-full max-w-xs h-8" />
                              </div>
                            ) : asset.mimeType.startsWith('text/') || asset.type === 'text' ? (
                              <div className="w-full h-full p-4 overflow-y-auto bg-surface-sunken font-mono text-[11px] text-text-base leading-relaxed">
                                <div className="flex items-center gap-1.5 text-primary-text mb-1.5 font-bold">
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>{asset.name}</span>
                                </div>
                                <div className="line-clamp-4 italic text-text-muted">
                                  {asset.dataUrl.length > 300 ? asset.dataUrl.substring(0, 300) + '...' : asset.dataUrl}
                                </div>
                              </div>
                            ) : (
                              <img
                                src={asset.dataUrl}
                                alt={asset.name}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            )}

                            {/* Top Badges */}
                            <div className="absolute top-2 left-2 flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-sm text-[10px] font-semibold bg-media-scrim backdrop-blur-md text-text-on-media border border-border-on-media uppercase font-mono">
                                {link.assetType}
                              </span>
                              {isCover && (
                                <span className="px-2 py-0.5 rounded-sm text-[10px] font-bold bg-status-warning-base text-status-warning-on flex items-center gap-0.5 shadow-card">
                                  <Star className="w-2.5 h-2.5 fill-current" />
                                  <span>代表封面</span>
                                </span>
                              )}
                              {boundNode && (
                                <span className="px-2 py-0.5 rounded-sm text-[10px] font-bold bg-status-success-base text-status-success-on flex items-center gap-1 shadow-card">
                                  <span className="w-1.5 h-1.5 rounded-full bg-status-success-on" />
                                  <span className="tabular-nums">已绑定节点 #{boundNode.id}</span>
                                </span>
                              )}
                            </div>

                            {/* Hover Overlay Actions */}
                            <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                              <button
                                onClick={e => {
                                  e.stopPropagation();
                                  setPreviewingAsset(asset);
                                }}
                                className="p-2 bg-surface-popover hover:bg-state-hover border border-border-base text-text-strong rounded-full transition-colors cursor-pointer"
                                title="查看大图"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {!isCover && (
                                <button
                                  onClick={e => {
                                    e.stopPropagation();
                                    handleSetCover(asset.id);
                                  }}
                                  className="px-2.5 py-1.5 bg-status-warning-base hover:bg-status-warning-base/90 text-status-warning-on text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center gap-1 shadow-card"
                                  title="将此图设为当前工作流的代表封面"
                                >
                                  <Star className="w-3.5 h-3.5 fill-current" />
                                  <span>设为封面</span>
                                </button>
                              )}
                              <button
                                onClick={e => {
                                  e.stopPropagation();
                                  onUnlinkAsset(asset.id);
                                }}
                                className="p-2 bg-status-danger-soft hover:bg-status-danger-base text-status-danger-text hover:text-status-danger-on border border-status-danger-border rounded-full transition-colors cursor-pointer"
                                title="解除与此工作流的关联 (素材仍保存在素材池)"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {/* Asset Name & Meta Info */}
                          <div className="p-2.5 flex items-center justify-between text-xs border-t border-border-base">
                            <div className="min-w-0 pr-2">
                              <div className="font-medium text-text-strong truncate">{asset.name}</div>
                              {link.caption && (
                                <div className="text-[11px] text-text-muted truncate">{link.caption}</div>
                              )}
                            </div>
                            <span className="text-[10px] text-text-subtle font-mono shrink-0 tabular-nums">
                              {Math.round(asset.size / 1024)} KB
                            </span>
                          </div>

                          {/* Dedicated Node Binding Controller Bar */}
                          <div className="px-3 py-2 bg-surface-sunken border-t border-border-base flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {boundNode ? (
                                <div className="flex items-center gap-1.5 text-xs text-status-success-text min-w-0">
                                  <div className="w-2 h-2 rounded-full bg-status-success-text shrink-0" />
                                  <span className="font-mono text-[11px] font-bold shrink-0 tabular-nums">#{boundNode.id}</span>
                                  <span className="truncate text-[11px] text-text-base" title={`${boundNode.title} (${boundNode.type})`}>
                                    {boundNode.title}
                                  </span>
                                  {boundNode.paramPreview && (
                                    <span className="text-[10px] text-text-muted truncate hidden sm:inline">
                                      · {boundNode.paramPreview}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 text-xs text-text-muted min-w-0">
                                  <span className="text-[11px] text-text-muted">全局素材 (未绑定节点)</span>
                                </div>
                              )}
                            </div>

                            {/* Node Re-assignment Dropdown */}
                            <div className="shrink-0 flex items-center gap-1">
                              <select
                                value={link.nodeId !== undefined && link.nodeId !== null ? String(link.nodeId) : ''}
                                onChange={e => handleRebindAsset(asset.id, e.target.value)}
                                className="bg-surface-card hover:bg-state-hover border border-border-base text-text-base rounded-sm px-2 py-0.5 text-[10px] outline-none cursor-pointer max-w-[130px] truncate"
                                title="切换或解绑此素材在工作流中关联的节点"
                              >
                                <option value="">无节点绑定 (全局)</option>
                                {inputNodes.length > 0 && (
                                  <optgroup label="推荐输入媒体节点">
                                    {inputNodes.map(n => (
                                      <option key={n.id} value={n.id}>
                                        #{n.id} {n.title} {n.id === String(link.nodeId) ? '(当前)' : n.currentBoundAssetName ? `(改绑)` : ''}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {outputNodes.length > 0 && (
                                  <optgroup label="推荐输出成果节点">
                                    {outputNodes.map(n => (
                                      <option key={n.id} value={n.id}>
                                        #{n.id} {n.title} {n.id === String(link.nodeId) ? '(当前)' : n.currentBoundAssetName ? `(改绑)` : ''}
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
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </>
      )}
    </aside>

      {/* Asset Picker Modal */}
      {isPickerModalOpen && (
        <AssetPickerModal
          workflowId={workflow.id}
          currentCoverAssetId={workflow.coverAssetId}
          linkedAssetIds={linkedAssetIds}
          onSelectAsCover={handleSetCover}
          onLinkAsset={handleLinkFromPool}
          onUploadNew={onAddAsset}
          onClose={() => setIsPickerModalOpen(false)}
          mode={pickerMode}
        />
      )}

      {/* Standardized Media Viewer Modal */}
      <MediaViewerModal
        isOpen={Boolean(previewingAsset)}
        asset={previewingAsset}
        onClose={() => setPreviewingAsset(null)}
      />
    </>
  );
};

function simpleMarkdownToHtml(md: string): string {
  if (!md) return '';
  return md
    .replace(/^### (.*$)/gim, '<h3 class="text-sm font-bold text-text-strong mt-3 mb-1">$1</h3>')
    .replace(/^## (.*$)/gim, '<h2 class="text-base font-bold text-text-strong mt-4 mb-2">$1</h2>')
    .replace(/^# (.*$)/gim, '<h1 class="text-lg font-bold text-text-strong mt-5 mb-2">$1</h1>')
    .replace(/\*\*(.*?)\*\*/gim, '<strong class="text-text-strong font-semibold">$1</strong>')
    .replace(/\*(.*?)\*/gim, '<em class="text-text-base">$1</em>')
    .replace(/`(.*?)`/gim, '<code class="bg-surface-sunken text-primary-text border border-border-subtle px-1 py-0.5 rounded-sm font-mono text-[11px]">$1</code>')
    .replace(/^\- (.*$)/gim, '<li class="ml-4 list-disc text-text-base">$1</li>')
    .replace(/\n$/gim, '<br />')
    .replace(/\n\n/g, '<p class="my-2"></p>');
}
