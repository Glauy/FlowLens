/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { StorageService } from '../../../lib/storage';
import { usePreferences } from '../../../lib/preferences';
import type { ComfyUiVerificationPayload } from '../../../lib/backend/comfyUiClient';
import { filterCandidateNodes, CandidateNode } from '../../../utils/nodeCandidateUtils';
import type {
  AssetRecord,
  AssetType,
  ComfyNode,
  Tag,
  TagCategory,
  WorkflowAssetRecord,
  WorkflowPreviewMode,
  WorkflowRecord
} from '../../../types/workflow';
import type { SheetTab } from '../WorkflowSheet';

interface UseWorkflowSheetControllerOptions {
  workflow: WorkflowRecord;
  onUpdateWorkflow: (updated: Partial<WorkflowRecord>) => void;
  onCreateTag: (categoryId: string, tagName: string) => Promise<void>;
  noteText: string;
  onSaveNote: (note: string) => void;
  assets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  workflowTags: { tag: Tag; category: TagCategory; isAutoDetected: boolean }[];
  onAddAsset: (file: File, type: AssetType, caption?: string, targetNodeId?: string) => Promise<void>;
  onBindAssetToNode?: (assetId: string, nodeId?: string | null) => Promise<void>;
  onRefreshAssets?: () => Promise<void> | void;
  initialTab: SheetTab;
}

export function useWorkflowSheetController({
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
}: UseWorkflowSheetControllerOptions) {
  const { preferences } = usePreferences();
  const [activeTab, setActiveTab] = useState<SheetTab>(initialTab);
  const [liveComfyVerification, setLiveComfyVerification] =
    useState<ComfyUiVerificationPayload | null>(null);

  useEffect(() => {
    setLiveComfyVerification(null);
  }, [workflow.id]);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description);
  useEffect(() => {
    setName(workflow.name);
    setDescription(workflow.description);
  }, [workflow.name, workflow.description]);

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
    void loadCover();
  }, [workflow.coverAssetId, assets]);

  const [noteContent, setNoteContent] = useState(noteText);
  const [isNotePreview, setIsNotePreview] = useState(false);
  const [noteSavedBadge, setNoteSavedBadge] = useState(false);
  useEffect(() => {
    setNoteContent(noteText);
  }, [noteText]);

  const [newTagInput, setNewTagInput] = useState<{ [catId: string]: string }>({});
  const [isAddingTag, setIsAddingTag] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadExpanded, setIsUploadExpanded] = useState(false);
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

  const parsedNodes: ComfyNode[] = useMemo(() => {
    try {
      const parsed = JSON.parse(workflow.rawJson);
      return parsed?.nodes || [];
    } catch {
      return [];
    }
  }, [workflow.rawJson]);

  const boundMap = useMemo(() => {
    const map = new Map<string, { assetId: string; assetName: string }>();
    assets.forEach(({ link, asset }) => {
      if (link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '') {
        map.set(String(link.nodeId), { assetId: asset.id, assetName: asset.name });
      }
    });
    return map;
  }, [assets]);

  const { inputNodes, outputNodes, otherNodes, allCandidates } = useMemo(
    () => filterCandidateNodes(parsedNodes, boundMap),
    [parsedNodes, boundMap]
  );

  const candidateNodeMap = useMemo(() => {
    const map = new Map<string, CandidateNode>();
    allCandidates.forEach(c => map.set(c.id, c));
    return map;
  }, [allCandidates]);

  const handleNoteChange = (val: string) => {
    setNoteContent(val);
    onSaveNote(val);
    setNoteSavedBadge(true);
    setTimeout(() => setNoteSavedBadge(false), 1800);
  };

  const handleSaveInfo = () => {
    onUpdateWorkflow({ name, description, updatedAt: Date.now() });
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
    setIsUploadExpanded(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRebindAsset = async (assetId: string, targetNodeId: string) => {
    if (onBindAssetToNode) {
      await onBindAssetToNode(assetId, targetNodeId === '' ? null : targetNodeId);
    }
  };

  const filteredAssets = useMemo(() => {
    return assets.filter(({ link, asset }) => {
      if (assetSearchQuery.trim()) {
        const q = assetSearchQuery.toLowerCase();
        const matchesName = asset.name.toLowerCase().includes(q);
        const matchesCaption = (link.caption || '').toLowerCase().includes(q);
        const node =
          link.nodeId !== undefined && link.nodeId !== null
            ? candidateNodeMap.get(String(link.nodeId))
            : undefined;
        const matchesNode = node ? node.title.toLowerCase().includes(q) || node.id.includes(q) : false;
        if (!matchesName && !matchesCaption && !matchesNode) return false;
      }
      const isBound =
        link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '';
      if (assetFilter === 'bound') return isBound;
      if (assetFilter === 'global') return !isBound;
      return true;
    });
  }, [assets, assetFilter, assetSearchQuery, candidateNodeMap]);

  const boundCount = useMemo(
    () =>
      assets.filter(
        a => a.link.nodeId !== undefined && a.link.nodeId !== null && String(a.link.nodeId).trim() !== ''
      ).length,
    [assets]
  );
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
      const curMode = workflow.previewMode || 'inherit';
      const nextMode: WorkflowPreviewMode | undefined =
        curMode === 'topology' ||
        (curMode === 'inherit' && preferences.defaultCardDisplay === 'topology-only')
          ? 'cover'
          : undefined;
      await StorageService.saveAsset(assetRecord);
      await StorageService.setWorkflowCover(workflow.id, assetId, nextMode);
      onUpdateWorkflow({
        coverAssetId: assetId,
        ...(nextMode ? { previewMode: nextMode } : {}),
        updatedAt: Date.now()
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSetCover = async (assetId: string) => {
    const curMode = workflow.previewMode || 'inherit';
    const nextMode: WorkflowPreviewMode | undefined =
      curMode === 'topology' ||
      (curMode === 'inherit' && preferences.defaultCardDisplay === 'topology-only')
        ? 'cover'
        : undefined;
    await StorageService.setWorkflowCover(workflow.id, assetId, nextMode);
    onUpdateWorkflow({
      coverAssetId: assetId,
      ...(nextMode ? { previewMode: nextMode } : {}),
      updatedAt: Date.now()
    });
    setIsPickerModalOpen(false);
  };

  const handleRemoveCover = async () => {
    const nextMode: WorkflowPreviewMode | undefined =
      workflow.previewMode === 'cover' ? 'inherit' : undefined;
    await StorageService.setWorkflowCover(workflow.id, null, nextMode);
    onUpdateWorkflow({
      coverAssetId: undefined,
      ...(nextMode ? { previewMode: undefined } : {}),
      updatedAt: Date.now()
    });
  };

  const handleChangePreviewMode = async (mode: WorkflowPreviewMode) => {
    await StorageService.setWorkflowPreviewMode(workflow.id, mode);
    onUpdateWorkflow({
      previewMode: mode === 'inherit' ? undefined : mode,
      updatedAt: Date.now()
    });
  };

  const handleLinkFromPool = async (assetId: string, type: AssetType) => {
    await StorageService.linkAssetToWorkflow({
      workflowId: workflow.id,
      assetId,
      assetType: type,
      caption: '',
      order: assets.length + 1
    });
    // Refresh the Reader's asset state so the newly linked asset (and its count)
    // appears immediately instead of requiring a workflow re-open.
    await onRefreshAssets?.();
  };

  return {
    preferences,
    activeTab,
    setActiveTab,
    liveComfyVerification,
    setLiveComfyVerification,
    name,
    setName,
    description,
    setDescription,
    coverAsset,
    coverImageFailed,
    setCoverImageFailed,
    noteContent,
    isNotePreview,
    setIsNotePreview,
    noteSavedBadge,
    newTagInput,
    setNewTagInput,
    isAddingTag,
    setIsAddingTag,
    fileInputRef,
    coverFileInputRef,
    isUploadExpanded,
    setIsUploadExpanded,
    uploadAssetType,
    setUploadAssetType,
    uploadCaption,
    setUploadCaption,
    uploadTargetNodeId,
    setUploadTargetNodeId,
    assetFilter,
    setAssetFilter,
    assetSearchQuery,
    setAssetSearchQuery,
    previewingAsset,
    setPreviewingAsset,
    isPickerModalOpen,
    setIsPickerModalOpen,
    pickerMode,
    setPickerMode,
    activeTagIds,
    linkedAssetIds,
    inputNodes,
    outputNodes,
    otherNodes,
    candidateNodeMap,
    filteredAssets,
    boundCount,
    globalCount,
    handleNoteChange,
    handleSaveInfo,
    handleCreateNewTag,
    handleFileSelect,
    handleRebindAsset,
    handleCoverUpload,
    handleSetCover,
    handleRemoveCover,
    handleChangePreviewMode,
    handleLinkFromPool
  };
}
