/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Link2, ArrowRight } from 'lucide-react';
import {
  ComfyWorkflowRaw,
  AssetRecord,
  WorkflowAssetRecord
} from '../../types/workflow';
import { StorageService } from '../../lib/storage';
import { filterCandidateNodes, isInputSlotBindable, isWidgetBindable, isNodeBindable } from '../../utils/nodeCandidateUtils';
import { BindTargetContextBar } from './bind/BindTargetContextBar';
import { BindAssetGallery } from './bind/BindAssetGallery';

export interface BindAssetModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflowId: string;
  raw: ComfyWorkflowRaw;
  initialNodeId?: string | null;
  initialParamName?: string | null;
  initialSlotIndex?: number | null;
  workflowAssetLinks: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onBindingComplete: () => Promise<void>;
}

export const BindAssetModal: React.FC<BindAssetModalProps> = ({
  isOpen,
  onClose,
  workflowId,
  raw,
  initialNodeId,
  initialParamName,
  initialSlotIndex,
  workflowAssetLinks,
  onBindingComplete
}) => {
  const [hubAssets, setHubAssets] = useState<AssetRecord[]>([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [assetsLoadError, setAssetsLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [assetsReloadKey, setAssetsReloadKey] = useState(0);

  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => {
    if (initialNodeId) return initialNodeId;
    const firstBindable = raw.nodes.find(isNodeBindable);
    return firstBindable ? String(firstBindable.id) : (raw.nodes[0] ? String(raw.nodes[0].id) : '');
  });

  const [targetType, setTargetType] = useState<'input_slot' | 'widget_param' | 'node_primary'>('node_primary');
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(initialSlotIndex ?? null);
  const [selectedParamName, setSelectedParamName] = useState<string>(initialParamName || '');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  const [isNodePickerOpen, setIsNodePickerOpen] = useState(false);
  const [isSlotPickerOpen, setIsSlotPickerOpen] = useState(false);
  const nodeDropdownRef = useRef<HTMLDivElement>(null);
  const slotDropdownRef = useRef<HTMLDivElement>(null);

  const [nodeCategoryFilter, setNodeCategoryFilter] = useState<'all' | 'input' | 'output'>('input');
  const [nodeSearchQuery, setNodeSearchQuery] = useState('');
  const [assetSearchQuery, setAssetSearchQuery] = useState('');
  const [assetTypeFilter, setAssetTypeFilter] = useState<'all' | 'image' | 'video' | 'audio'>('all');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    const load = async () => {
      setIsLoadingAssets(true);
      setAssetsLoadError(null);
      try {
        await StorageService.initialize();
        const list = await StorageService.getAllAssets();
        if (isMounted) {
          setHubAssets(list.sort((a, b) => b.createdAt - a.createdAt));
        }
      } catch (err: unknown) {
        if (isMounted) {
          setAssetsLoadError(err instanceof Error ? err.message : '素材库读取失败，请重试。');
        }
      } finally {
        if (isMounted) setIsLoadingAssets(false);
      }
    };
    void load();
    return () => {
      isMounted = false;
    };
  }, [isOpen, assetsReloadKey]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialNodeId) {
      setSelectedNodeId(initialNodeId);
    }
    if (initialParamName) {
      setSelectedParamName(initialParamName);
      setTargetType('widget_param');
    } else if (initialSlotIndex !== undefined && initialSlotIndex !== null) {
      setSelectedSlotIndex(initialSlotIndex);
      setTargetType('input_slot');
    } else {
      setSelectedParamName('');
      setSelectedSlotIndex(null);
      setTargetType('node_primary');
    }
  }, [isOpen, initialNodeId, initialParamName, initialSlotIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (isNodePickerOpen || isSlotPickerOpen) {
          setIsNodePickerOpen(false);
          setIsSlotPickerOpen(false);
        } else if (!isSubmitting) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isNodePickerOpen, isSlotPickerOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (!selectedNodeId) return;
    const currentBound = workflowAssetLinks.find(
      l => l.link.nodeId !== undefined && l.link.nodeId !== null && String(l.link.nodeId) === String(selectedNodeId)
    );
    if (currentBound) {
      setSelectedAssetId(currentBound.asset.id);
      if (currentBound.link.paramName) {
        setSelectedParamName(currentBound.link.paramName);
      }
      if (currentBound.link.slotIndex !== undefined) {
        setSelectedSlotIndex(currentBound.link.slotIndex);
      }
    } else {
      setSelectedAssetId(null);
    }
  }, [selectedNodeId, workflowAssetLinks]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (nodeDropdownRef.current && !nodeDropdownRef.current.contains(e.target as Node)) {
        setIsNodePickerOpen(false);
      }
      if (slotDropdownRef.current && !slotDropdownRef.current.contains(e.target as Node)) {
        setIsSlotPickerOpen(false);
      }
    };
    if (isNodePickerOpen || isSlotPickerOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isNodePickerOpen, isSlotPickerOpen]);

  const boundMap = useMemo(() => {
    const map = new Map<string, { assetId: string; assetName: string }>();
    workflowAssetLinks.forEach(({ link, asset }) => {
      if (link.nodeId !== undefined && link.nodeId !== null && String(link.nodeId).trim() !== '') {
        map.set(String(link.nodeId), { assetId: asset.id, assetName: asset.name });
      }
    });
    return map;
  }, [workflowAssetLinks]);

  const { inputNodes, outputNodes, allCandidates } = useMemo(() => {
    return filterCandidateNodes(raw.nodes, boundMap);
  }, [raw.nodes, boundMap]);

  const currentNode = useMemo(() => {
    return raw.nodes.find(n => String(n.id) === String(selectedNodeId));
  }, [raw.nodes, selectedNodeId]);

  const filteredNodes = useMemo(() => {
    let pool = allCandidates;
    if (nodeCategoryFilter === 'input') pool = inputNodes;
    else if (nodeCategoryFilter === 'output') pool = outputNodes;

    if (!nodeSearchQuery.trim()) return pool;
    const q = nodeSearchQuery.toLowerCase();
    return pool.filter(
      n =>
        n.title.toLowerCase().includes(q) ||
        n.type.toLowerCase().includes(q) ||
        n.id.includes(q) ||
        (n.paramPreview && n.paramPreview.toLowerCase().includes(q))
    );
  }, [allCandidates, inputNodes, outputNodes, nodeCategoryFilter, nodeSearchQuery]);

  const filteredAssets = useMemo(() => {
    return hubAssets.filter(asset => {
      if (assetTypeFilter === 'image' && !asset.mimeType.startsWith('image/')) return false;
      if (assetTypeFilter === 'video' && !asset.mimeType.startsWith('video/')) return false;
      if (assetTypeFilter === 'audio' && !asset.mimeType.startsWith('audio/')) return false;

      if (!assetSearchQuery.trim()) return true;
      const q = assetSearchQuery.toLowerCase();
      return asset.name.toLowerCase().includes(q);
    });
  }, [hubAssets, assetTypeFilter, assetSearchQuery]);

  const currentlyBoundToThisNode = useMemo(() => {
    return workflowAssetLinks.find(
      l => l.link.nodeId !== undefined && l.link.nodeId !== null && String(l.link.nodeId) === String(selectedNodeId)
    );
  }, [workflowAssetLinks, selectedNodeId]);

  const eligibleInputs = useMemo(() => {
    if (!currentNode?.inputs) return [];
    return currentNode.inputs
      .map((inp, idx) => ({ inp, idx }))
      .filter(({ inp }) => isInputSlotBindable(inp));
  }, [currentNode]);

  const eligibleWidgets = useMemo(() => {
    if (!currentNode?.widgets_values) return [];
    return currentNode.widgets_values
      .map((w, idx) => ({ w, idx }))
      .filter(({ w, idx }) => isWidgetBindable(w, idx, currentNode));
  }, [currentNode]);

  if (!isOpen) return null;

  const handleConfirmBind = async () => {
    if (!selectedNodeId || !selectedAssetId) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      const paramToStore =
        selectedParamName ||
        (targetType === 'input_slot' && selectedSlotIndex !== null ? `slot_${selectedSlotIndex}` : 'primary_input');
      await StorageService.bindAssetToNode(
        workflowId,
        selectedAssetId,
        selectedNodeId,
        paramToStore,
        selectedSlotIndex ?? undefined
      );

      if (currentNode && currentNode.widgets_values && currentNode.widgets_values.length > 0) {
        const pickedAsset = hubAssets.find(a => a.id === selectedAssetId);
        if (pickedAsset) {
          const targetIdx =
            targetType === 'widget_param' &&
            selectedSlotIndex !== null &&
            isWidgetBindable(currentNode.widgets_values[selectedSlotIndex], selectedSlotIndex, currentNode)
              ? selectedSlotIndex
              : currentNode.widgets_values.findIndex((w, idx) => isWidgetBindable(w, idx, currentNode));

          if (targetIdx !== -1) {
            currentNode.widgets_values[targetIdx] = pickedAsset.name;
            const wf = await StorageService.getWorkflowById(workflowId);
            if (wf) {
              wf.rawJson = JSON.stringify(raw);
              await StorageService.saveWorkflow(wf);
            }
          }
        }
      }

      await onBindingComplete();
      onClose();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '绑定失败，请检查服务端存储后重试。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnbindCurrentNode = async () => {
    if (!selectedNodeId) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await StorageService.unbindNodeAsset(workflowId, selectedNodeId);
      setSelectedAssetId(null);
      await onBindingComplete();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '解绑失败，请检查服务端存储后重试。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUploadAndBind = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    e.target.value = '';
    setActionError(null);
    setIsSubmitting(true);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = reader.result as string;
        const newAssetId = 'asset_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
        const newAsset: AssetRecord = {
          id: newAssetId,
          name: file.name,
          type: file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'input',
          mimeType: file.type || 'image/png',
          dataUrl,
          size: file.size,
          createdAt: Date.now()
        };

        await StorageService.saveAsset(newAsset);
        setHubAssets(prev => [newAsset, ...prev]);

        const paramToStore =
          selectedParamName ||
          (targetType === 'input_slot' && selectedSlotIndex !== null ? `slot_${selectedSlotIndex}` : 'primary_input');
        await StorageService.bindAssetToNode(
          workflowId,
          newAssetId,
          selectedNodeId,
          paramToStore,
          selectedSlotIndex ?? undefined
        );

        setSelectedAssetId(newAssetId);
        await onBindingComplete();
        onClose();
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : '上传并绑定失败，请检查服务端存储后重试。');
      } finally {
        setIsSubmitting(false);
      }
    };
    reader.onerror = () => {
      setActionError('读取本地文件失败');
      setIsSubmitting(false);
    };
    reader.readAsDataURL(file);
  };

  const selectedAsset = hubAssets.find(a => a.id === selectedAssetId);

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[85vh] max-h-[760px] bg-surface-dialog border border-border-strong rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        <div className="h-14 px-5 border-b border-border-base flex items-center justify-between bg-surface-sidebar shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-text-strong tracking-wide">节点素材绑定 (Bind Asset)</h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-sm bg-surface-sunken text-text-muted border border-border-subtle">
                  单一节点激活唯一素材
                </span>
              </div>
              <p className="text-[11px] text-text-muted">
                从素材库挑选素材挂载至目标节点，在画布中直接预览生效
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <BindTargetContextBar
          currentNode={currentNode}
          selectedNodeId={selectedNodeId}
          onSelectNode={nodeId => {
            setSelectedNodeId(nodeId);
            setSelectedParamName('');
            setSelectedSlotIndex(null);
            setTargetType('node_primary');
            setIsNodePickerOpen(false);
          }}
          targetType={targetType}
          onSelectTarget={(type, slotIdx, paramName) => {
            setTargetType(type);
            setSelectedSlotIndex(slotIdx);
            setSelectedParamName(paramName);
            setIsSlotPickerOpen(false);
          }}
          selectedSlotIndex={selectedSlotIndex}
          selectedParamName={selectedParamName}
          isNodePickerOpen={isNodePickerOpen}
          setIsNodePickerOpen={setIsNodePickerOpen}
          isSlotPickerOpen={isSlotPickerOpen}
          setIsSlotPickerOpen={setIsSlotPickerOpen}
          nodeDropdownRef={nodeDropdownRef}
          slotDropdownRef={slotDropdownRef}
          nodeCategoryFilter={nodeCategoryFilter}
          setNodeCategoryFilter={setNodeCategoryFilter}
          nodeSearchQuery={nodeSearchQuery}
          setNodeSearchQuery={setNodeSearchQuery}
          inputNodesCount={inputNodes.length}
          outputNodesCount={outputNodes.length}
          allCandidatesCount={allCandidates.length}
          filteredNodes={filteredNodes}
          eligibleInputs={eligibleInputs}
          eligibleWidgets={eligibleWidgets}
          currentlyBoundToThisNode={currentlyBoundToThisNode}
          onUnbindCurrentNode={handleUnbindCurrentNode}
        />

        {assetsLoadError && (
          <div className="mx-3.5 mt-3 flex items-center justify-between gap-3 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-[11px] text-status-danger-text">
            <span className="break-words flex-1">{assetsLoadError}</span>
            <button
              type="button"
              onClick={() => setAssetsReloadKey(k => k + 1)}
              className="shrink-0 h-7 px-2.5 rounded-md bg-surface-card border border-border-base text-text-base text-[11px] font-medium hover:bg-state-hover cursor-pointer"
            >
              重新加载
            </button>
          </div>
        )}

        <BindAssetGallery
          assetTypeFilter={assetTypeFilter}
          onChangeTypeFilter={setAssetTypeFilter}
          assetSearchQuery={assetSearchQuery}
          onChangeSearchQuery={setAssetSearchQuery}
          fileInputRef={fileInputRef}
          onUploadAndBind={handleUploadAndBind}
          isLoadingAssets={isLoadingAssets}
          filteredAssets={filteredAssets}
          selectedAssetId={selectedAssetId}
          onSelectAsset={setSelectedAssetId}
          currentlyBoundToThisNode={currentlyBoundToThisNode}
          workflowAssetLinks={workflowAssetLinks}
        />

        {actionError && (
          <div className="mx-3.5 mt-2 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-[11px] text-status-danger-text break-words">
            {actionError}
          </div>
        )}

        <div className="p-3.5 border-t border-border-base bg-surface-sidebar flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-text-muted flex items-center gap-2 truncate max-w-xl">
            {currentNode && selectedAsset ? (
              <span className="flex items-center gap-1.5 text-text-base truncate">
                <span>将素材</span>
                <span className="text-primary-text font-semibold truncate max-w-[150px]">
                  「{selectedAsset.name}」
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-text-subtle shrink-0" />
                <span>挂载至节点</span>
                <span className="text-primary-text font-mono tabular-nums font-bold shrink-0">
                  #{currentNode.id} ({currentNode.title})
                </span>
                <span className="text-text-subtle shrink-0">[{selectedParamName || '主输入'}]</span>
              </span>
            ) : (
              <span className="text-text-subtle">
                请在上方素材库挑选素材，点击「确认绑定至此节点」生效
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-1.5 bg-surface-card hover:bg-state-hover border border-border-base text-text-base rounded-md text-xs font-medium transition-colors cursor-pointer"
            >
              取消
            </button>

            <button
              type="button"
              onClick={handleConfirmBind}
              disabled={!selectedNodeId || !selectedAssetId || isSubmitting}
              className="px-5 py-1.5 bg-primary-base hover:bg-primary-hover disabled:opacity-40 disabled:hover:bg-primary-base text-text-on-primary font-semibold rounded-md text-xs transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{isSubmitting ? '正在绑定...' : '确认绑定至此节点'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
