/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  ArrowUpDown,
  BrainCircuit,
  ChevronDown,
  History,
  LayoutGrid,
  Loader2,
  RefreshCw,
  RotateCcw,
  Undo2
} from 'lucide-react';
import type { LayoutDirection, LayoutViewId } from '../../../types/workflow';
import type { LayoutViewSummary } from '../../../hooks/organizer/organizerTypes';
import {
  fetchLlmProviders,
  LLM_PREF_EVENT,
  LlmProviderId,
  LlmProviderPublicInfo,
  loadLlmProviderPreference,
  saveLlmProviderPreference
} from '../../../lib/llm/workflowLlmClient';

interface LayoutStrategyMenuProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  activeViewId: LayoutViewId;
  isModified: boolean;
  isStale: boolean;
  viewSummaries: Record<LayoutViewId, LayoutViewSummary>;
  currentDirection: LayoutDirection;
  onSelectLayoutView: (viewId: LayoutViewId) => void;
  onRecomputeLayoutView: (viewId: LayoutViewId, direction?: LayoutDirection) => void;
  onRestoreViewBaseline: (viewId?: LayoutViewId) => void;
  onChangeDirection: (direction: LayoutDirection) => void;
  isLlmOrganizing?: boolean;
  onOrganizeWithLlm?: (providerId?: LlmProviderId, model?: string) => void;
}

const VIEW_LABELS: Record<LayoutViewId, { label: string; en: string; desc: string }> = {
  original: {
    label: '原始坐标',
    en: 'Original',
    desc: '作者原版节点坐标与分组，随时切回对照原始连线。'
  },
  smart: {
    label: '拓扑整理',
    en: 'Topology',
    desc: '保留原有分组与折叠子图，梳理依赖层级并消除重叠。'
  },
  semantic: {
    label: '规范阶段',
    en: 'Canonical',
    desc: '按模型、提示词、采样、解码等 6 大技术阶段归类重排。'
  },
  functional: {
    label: '本地功能',
    en: 'Functional',
    desc: '零等待本地图拓扑划分，按功能链路打包分组。'
  },
  functional_ai: {
    label: 'AI 语义',
    en: 'AI Semantic',
    desc: '结合提示词、自定义节点与信号流向划分功能模块。'
  }
};

const LOCAL_STRATEGY_ORDER: ('smart' | 'semantic' | 'functional')[] = [
  'smart',
  'semantic',
  'functional'
];

export const LayoutStrategyMenu: React.FC<LayoutStrategyMenuProps> = ({
  isOpen,
  onToggle,
  onClose,
  activeViewId,
  isModified,
  isStale,
  viewSummaries,
  currentDirection,
  onSelectLayoutView,
  onRecomputeLayoutView,
  onRestoreViewBaseline,
  onChangeDirection,
  isLlmOrganizing = false,
  onOrganizeWithLlm
}) => {
  const [llmProviders, setLlmProviders] = useState<LlmProviderPublicInfo[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<LlmProviderId | ''>(
    () => loadLlmProviderPreference().providerId || ''
  );
  const [selectedModel, setSelectedModel] = useState<string>(
    () => loadLlmProviderPreference().model || ''
  );

  useEffect(() => {
    const syncLlmPref = () => {
      const pref = loadLlmProviderPreference();
      if (pref.providerId) setSelectedProviderId(pref.providerId);
      if (pref.model !== undefined) setSelectedModel(pref.model);
    };
    window.addEventListener(LLM_PREF_EVENT, syncLlmPref);
    return () => window.removeEventListener(LLM_PREF_EVENT, syncLlmPref);
  }, []);

  const hasLlmOrganizer = Boolean(onOrganizeWithLlm);
  useEffect(() => {
    if (!hasLlmOrganizer) return;
    let cancelled = false;
    fetchLlmProviders()
      .then(data => {
        if (cancelled || !Array.isArray(data.providers)) return;
        setLlmProviders(data.providers);
        const pref = loadLlmProviderPreference();
        const activeProv =
          data.providers.find(p => p.id === pref.providerId) ||
          data.providers.find(p => p.id === data.defaultProviderId) ||
          data.providers[0];
        if (activeProv) {
          setSelectedProviderId(activeProv.id);
          const validModel = activeProv.models.some(m => m.id === pref.model)
            ? pref.model!
            : activeProv.defaultModel;
          setSelectedModel(validModel);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasLlmOrganizer]);

  const activeProviderMeta = llmProviders.find(p => p.id === selectedProviderId);
  const activeMetaLabel = VIEW_LABELS[activeViewId]?.label || '拓扑整理';
  const originalSummary = viewSummaries.original;
  const aiSummary = viewSummaries.functional_ai;

  const handleSelectProvider = (provider: LlmProviderPublicInfo) => {
    setSelectedProviderId(provider.id);
    setSelectedModel(provider.defaultModel);
    saveLlmProviderPreference({ providerId: provider.id, model: provider.defaultModel });
  };

  const handleSelectModel = (modelId: string) => {
    setSelectedModel(modelId);
    if (!selectedProviderId) return;
    saveLlmProviderPreference({ providerId: selectedProviderId, model: modelId });
  };

  const selectedModelDisplay =
    activeProviderMeta?.models.find(m => m.id === selectedModel)?.label ||
    activeProviderMeta?.displayName.replace(' (默认)', '') ||
    '服务端默认模型';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        className="h-8 flex items-center gap-1.5 px-2.5 bg-surface-card hover:bg-state-hover border border-border-base hover:border-border-strong rounded-md text-xs font-medium text-text-base transition-colors cursor-pointer whitespace-nowrap shrink-0"
        title="切换画布形态视图、手动还原或触发重新排布"
      >
        {isLlmOrganizing ? (
          <Loader2 className="w-3.5 h-3.5 text-primary-text animate-spin shrink-0" />
        ) : activeViewId === 'functional_ai' ? (
          <BrainCircuit className="w-3.5 h-3.5 text-primary-text shrink-0" />
        ) : activeViewId === 'original' ? (
          <History className="w-3.5 h-3.5 text-text-muted shrink-0" />
        ) : (
          <LayoutGrid className="w-3.5 h-3.5 text-primary-text shrink-0" />
        )}
        <span>{isLlmOrganizing ? 'AI 重组中...' : '画布形态'}</span>
        <span className="text-[11px] text-text-strong font-medium">{activeMetaLabel}</span>
        {isModified && !isLlmOrganizing && (
          <span className="text-[11px] text-status-warning-text font-normal">· 已微调</span>
        )}
        {isStale && !isLlmOrganizing && (
          <span className="text-[11px] text-status-danger-text font-normal">· 待适配</span>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-text-subtle shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute top-full mt-1.5 left-0 w-[392px] max-h-[calc(100vh-76px)] overflow-y-auto bg-surface-popover border border-border-strong rounded-lg shadow-popover p-2 z-50 text-xs text-text-base space-y-2">
          {/* 1. Original View */}
          <div>
            <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-text-subtle">
              <span>作者原版形态</span>
              <span className="font-mono text-[10px]">Single Source View</span>
            </div>
            <div
              className={`flex items-start justify-between gap-2 px-2.5 py-2 rounded-md border transition-colors ${
                activeViewId === 'original'
                  ? 'bg-primary-soft/80 border-primary-border'
                  : 'border-border-subtle bg-surface-card/40 hover:bg-state-hover'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectLayoutView('original');
                  onClose();
                }}
                className="flex-1 text-left cursor-pointer min-w-0"
              >
                <div className="flex items-center gap-1.5 font-semibold text-text-strong">
                  <History className="w-3.5 h-3.5 text-text-muted shrink-0" />
                  <span>{VIEW_LABELS.original.label}</span>
                  <span className="text-[10px] font-mono font-normal text-text-subtle">
                    {VIEW_LABELS.original.en}
                  </span>
                </div>
                <div className="text-[11px] text-text-muted mt-0.5 leading-snug">
                  {VIEW_LABELS.original.desc}
                </div>
                <div className="text-[10px] text-text-subtle mt-1 flex items-center gap-1.5 tabular-nums">
                  <span className={activeViewId === 'original' ? 'text-primary-text font-medium' : ''}>
                    {activeViewId === 'original' ? '当前正在查看' : '点击切回对照'}
                  </span>
                  {originalSummary?.isModified && (
                    <span className="text-status-warning-text">· 已本地微调</span>
                  )}
                </div>
              </button>

              {originalSummary?.isModified && (
                <button
                  type="button"
                  onClick={() => {
                    onRestoreViewBaseline('original');
                    onClose();
                  }}
                  className="shrink-0 h-6 px-2 rounded-sm border border-border-base bg-surface-card hover:bg-state-hover text-[11px] font-medium text-text-base flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="还原工作流 JSON 中的作者原始坐标"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>还原原作</span>
                </button>
              )}
            </div>
          </div>

          {/* 2. Local Multi-Morphology Views */}
          <div className="border-t border-border-subtle pt-1.5">
            <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-text-subtle">
              <span>本地排布形态</span>
              <span className="text-[10px]">已缓存视图直接切换 · 零重复重算</span>
            </div>

            <div className="space-y-1.5">
              {LOCAL_STRATEGY_ORDER.map(viewId => {
                const meta = VIEW_LABELS[viewId];
                const summary = viewSummaries[viewId];
                const isActive = activeViewId === viewId;
                const isCached = Boolean(summary?.hasSavedSlot);

                return (
                  <div
                    key={viewId}
                    className={`flex items-start justify-between gap-2 px-2.5 py-2 rounded-md border transition-colors ${
                      isActive
                        ? 'bg-primary-soft/80 border-primary-border'
                        : 'border-transparent hover:bg-state-hover'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectLayoutView(viewId);
                        onClose();
                      }}
                      className="flex-1 text-left cursor-pointer min-w-0"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-text-strong">
                        <span>{meta.label}</span>
                        <span className="text-[10px] font-mono font-normal text-text-subtle">
                          {meta.en}
                        </span>
                      </div>
                      <div className="text-[11px] text-text-muted mt-0.5 leading-snug">
                        {meta.desc}
                      </div>
                      <div className="text-[10px] text-text-subtle mt-1 flex flex-wrap items-center gap-1 tabular-nums">
                        <span className={isActive ? 'text-primary-text font-medium' : ''}>
                          {isActive
                            ? '当前激活'
                            : isCached
                            ? '已保存（点击切换）'
                            : '未生成（点击首次计算）'}
                        </span>
                        {summary?.direction && isCached && (
                          <span>· {summary.direction}</span>
                        )}
                        {summary?.isModified && (
                          <span className="text-status-warning-text">· 已微调</span>
                        )}
                        {summary?.isStale && (
                          <span className="text-status-danger-text">· 拓扑已变</span>
                        )}
                      </div>
                    </button>

                    {isCached && (
                      <div className="flex flex-col items-end gap-1 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onRecomputeLayoutView(viewId);
                            onClose();
                          }}
                          className="h-6 px-2 rounded-sm border border-border-base bg-surface-card hover:bg-state-hover text-[11px] font-medium text-text-base flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          title="按当前工作流拓扑重新排布此视图（覆盖该形态微调）"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>重排</span>
                        </button>

                        {summary?.isModified && (
                          <button
                            type="button"
                            onClick={() => {
                              onRestoreViewBaseline(viewId);
                              onClose();
                            }}
                            className="h-6 px-2 rounded-sm border border-border-subtle bg-surface-sunken hover:bg-state-hover text-[11px] text-text-muted hover:text-text-strong flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            title="撤回手工拖拽与子图修改，恢复此形态生成时的初始排布"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>还原</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. AI Semantic Reorganization View */}
          {onOrganizeWithLlm && (
            <div className="border-t border-border-subtle pt-1.5 space-y-1.5">
              <div className="flex items-center justify-between px-2 py-0.5">
                <span className="text-[11px] font-medium text-primary-text flex items-center gap-1">
                  <BrainCircuit className="w-3.5 h-3.5 shrink-0" />
                  <span>AI 语义智能分组</span>
                </span>
                {activeProviderMeta && (
                  <span
                    className={`text-[10px] font-mono ${
                      activeProviderMeta.configured
                        ? 'text-status-success-text'
                        : 'text-status-warning-text'
                    }`}
                  >
                    {activeProviderMeta.configured
                      ? '服务就绪'
                      : `需配置 ${activeProviderMeta.envKeyName}`}
                  </span>
                )}
              </div>

              {aiSummary?.hasSavedSlot && (
                <div
                  className={`flex items-start justify-between gap-2 px-2.5 py-2 rounded-md border transition-colors ${
                    activeViewId === 'functional_ai'
                      ? 'bg-primary-soft/80 border-primary-border'
                      : 'bg-surface-card/60 border-border-base hover:bg-state-hover'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectLayoutView('functional_ai');
                      onClose();
                    }}
                    className="flex-1 text-left cursor-pointer min-w-0"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-text-strong">
                      <span>已保存的 AI 语义视图</span>
                      <span className="text-[10px] font-mono font-normal text-text-subtle">
                        {aiSummary.direction || currentDirection}
                      </span>
                    </div>
                    <div className="text-[11px] text-text-muted mt-0.5 leading-snug truncate">
                      {aiSummary.aiMeta?.summary || VIEW_LABELS.functional_ai.desc}
                    </div>
                    <div className="text-[10px] text-text-subtle mt-1 flex flex-wrap items-center gap-1 tabular-nums">
                      <span
                        className={
                          activeViewId === 'functional_ai' ? 'text-primary-text font-medium' : ''
                        }
                      >
                        {activeViewId === 'functional_ai'
                          ? '当前正在查看'
                          : '点击零消耗瞬时切换'}
                      </span>
                      {aiSummary.aiMeta?.model && <span>· {aiSummary.aiMeta.model}</span>}
                      {aiSummary.isModified && (
                        <span className="text-status-warning-text">· 已微调</span>
                      )}
                      {aiSummary.isStale && (
                        <span className="text-status-danger-text">· 节点拓扑已变</span>
                      )}
                    </div>
                  </button>

                  {aiSummary.isModified && (
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreViewBaseline('functional_ai');
                        onClose();
                      }}
                      className="shrink-0 h-6 px-2 rounded-sm border border-border-base bg-surface-card hover:bg-state-hover text-[11px] text-text-muted hover:text-text-strong flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title="还原上次 AI 语义生成的初始排布"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>还原</span>
                    </button>
                  )}
                </div>
              )}

              {llmProviders.length > 0 && (
                <div className="px-1 space-y-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    {llmProviders.map(prov => {
                      const isSelected = prov.id === selectedProviderId;
                      return (
                        <button
                          key={prov.id}
                          type="button"
                          onClick={() => handleSelectProvider(prov)}
                          className={`flex items-center justify-between px-2 py-1 rounded-sm text-[11px] font-medium border cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-primary-soft text-primary-text border-primary-border'
                              : 'bg-surface-sunken text-text-muted hover:text-text-strong border-transparent'
                          }`}
                          title={
                            prov.configured
                              ? `${prov.displayName} 已配置（切换仅改草稿，不会自动重跑）`
                              : `需在服务端 Secrets 配置 ${prov.envKeyName}`
                          }
                        >
                          <span className="truncate">
                            {prov.displayName.replace(' (默认)', '')}
                          </span>
                          <span
                            className={`text-[10px] font-mono shrink-0 ml-1 ${
                              prov.configured ? 'text-status-success-text' : 'text-text-subtle'
                            }`}
                          >
                            {prov.configured ? '✓' : '·'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {activeProviderMeta && activeProviderMeta.models.length > 1 && (
                    <select
                      value={selectedModel || activeProviderMeta.defaultModel}
                      onChange={e => handleSelectModel(e.target.value)}
                      className="w-full px-2 py-1 text-[11px] bg-surface-sunken border border-border-base rounded-sm text-text-base outline-none focus:border-primary-border"
                      title="选择用于 AI 语义重组的模型（不会自动触发调用）"
                    >
                      {activeProviderMeta.models.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={isLlmOrganizing}
                onClick={() => {
                  onOrganizeWithLlm(selectedProviderId || undefined, selectedModel || undefined);
                  onClose();
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left transition-colors border ${
                  isLlmOrganizing
                    ? 'opacity-60 cursor-wait bg-surface-sunken border-border-base'
                    : 'bg-primary-soft/60 hover:bg-primary-soft text-primary-text border-primary-border cursor-pointer'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold flex items-center gap-1.5 truncate">
                    {isLlmOrganizing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <BrainCircuit className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {aiSummary?.hasSavedSlot
                        ? `使用 ${selectedModelDisplay} 重建 AI 语义分组`
                        : `使用 ${selectedModelDisplay} 语义重建功能分组`}
                    </span>
                  </div>
                  <div className="text-[11px] text-text-muted mt-0.5 leading-snug">
                    {aiSummary?.hasSavedSlot
                      ? '显式触发大模型重新划分为新模块，不影响其它已缓存本地视图。'
                      : '结合提示词、自定义节点与信号流向理解完整工作流，按子图划分模块。'}
                  </div>
                </div>
              </button>
            </div>
          )}

          {/* 4. Direction Control */}
          <div className="border-t border-border-subtle pt-1.5 pb-0.5">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[11px] font-medium text-text-subtle">当前视图排布方向</span>
              <span className="text-[10px] text-text-subtle">
                {activeViewId === 'original'
                  ? '原版视图保持作者坐标'
                  : activeViewId === 'functional_ai'
                  ? '本地转置，不耗 AI Token'
                  : '实时重排方向'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 px-1">
              <button
                type="button"
                onClick={() => {
                  onChangeDirection('LR');
                  onClose();
                }}
                className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-sm font-medium cursor-pointer border whitespace-nowrap ${
                  currentDirection === 'LR'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'bg-surface-sunken text-text-muted hover:text-text-strong border-transparent'
                }`}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>左右 (LR)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeDirection('TB');
                  onClose();
                }}
                className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-sm font-medium cursor-pointer border whitespace-nowrap ${
                  currentDirection === 'TB'
                    ? 'bg-primary-soft text-primary-text border-primary-border'
                    : 'bg-surface-sunken text-text-muted hover:text-text-strong border-transparent'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>上下 (TB)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
