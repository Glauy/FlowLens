/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Read-only ComfyUI capability catalog.
 *
 * This is intentionally read-only: recipes decide node topology and must be
 * validated/versioned before they can be changed.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Boxes,
  Database,
  HardDrive,
  Puzzle,
  RefreshCw,
  Search,
  Workflow,
  X
} from 'lucide-react';
import { fetchComfyKnowledgeCatalog } from '../../lib/backend/comfyKnowledgeClient';
import type {
  ComfyKnowledgeCatalogResponse,
  ComfyKnowledgeModel,
  ComfyKnowledgeRecipe
} from '../../lib/backend/comfyKnowledgeProtocol';

type CatalogTab = 'models' | 'recipes';

const SOURCE_LABELS: Record<ComfyKnowledgeModel['provenance']['source'], string> = {
  builtin: '内置',
  imported: '导入',
  user: '自定义'
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ComfyKnowledgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
}

export const ComfyKnowledgeModal: React.FC<ComfyKnowledgeModalProps> = ({
  isOpen,
  onClose,
  returnFocusRef
}) => {
  const [catalog, setCatalog] = useState<ComfyKnowledgeCatalogResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CatalogTab>('models');
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const load = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setCatalog(await fetchComfyKnowledgeCatalog({ refresh }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取 ComfyUI 能力目录失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('models');
    setQuery('');
    void load(false);
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const returnTarget = returnFocusRef?.current ?? previouslyFocused;
    const initial =
      dialogRef.current?.querySelector<HTMLElement>('[data-knowledge-initial-focus]') ??
      dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    initial?.focus();
    return () => {
      returnTarget?.focus?.();
    };
  }, [isOpen, returnFocusRef]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen]);

  const taskLabel = (taskId: string): string =>
    catalog?.tasks.find(task => task.id === taskId)?.label || taskId;

  const modelName = (modelId: string): string =>
    catalog?.models.find(model => model.id === modelId)?.displayName || modelId;

  const filteredModels = useMemo(() => {
    if (!catalog) return [];
    const keyword = query.trim().toLowerCase();
    if (!keyword) return catalog.models;
    return catalog.models.filter(model => {
      const haystack = [
        model.id,
        model.family,
        model.displayName,
        ...model.aliases,
        ...model.tasks,
        ...(model.requirements.modelFiles || []),
        ...(model.requirements.customNodes || [])
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [catalog, query]);

  const filteredRecipes = useMemo(() => {
    if (!catalog) return [];
    const keyword = query.trim().toLowerCase();
    if (!keyword) return catalog.recipes;
    return catalog.recipes.filter(recipe => {
      const haystack = [
        recipe.id,
        recipe.displayName,
        recipe.modelId,
        modelName(recipe.modelId),
        recipe.task,
        taskLabel(recipe.task)
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [catalog, query, modelName, taskLabel]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="comfy-knowledge-title"
      onWheel={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-scrim flex items-center justify-center p-2 sm:p-4 select-text"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        onClick={e => e.stopPropagation()}
        className="w-[min(94vw,1080px)] h-[min(88vh,760px)] bg-surface-dialog border border-border-strong rounded-xl shadow-dialog flex flex-col overflow-hidden"
      >
        <header className="px-4 py-3 border-b border-border-base bg-surface-sidebar flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-primary-text shrink-0" />
            <div className="min-w-0">
              <h2
                id="comfy-knowledge-title"
                className="text-sm font-semibold text-text-strong"
              >
                ComfyUI 能力目录
              </h2>
              <p className="text-[11px] text-text-muted truncate">
                模型能力、任务矩阵与工作流配方 · 只读
              </p>
            </div>
            {catalog && (
              <span className="hidden sm:inline-flex items-center h-6 px-2 rounded-full border border-border-subtle bg-surface-sunken text-[10px] font-mono text-text-muted">
                {catalog.knowledgeVersion}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loading}
              aria-label="刷新能力目录"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-text-muted hover:text-text-strong transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              data-knowledge-initial-focus
              onClick={onClose}
              aria-label="关闭能力目录"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-text-muted hover:text-text-strong transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {catalog && (
          <div className="px-4 py-3 border-b border-border-subtle bg-surface-canvas flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-surface-card border border-border-subtle text-[11px] text-text-strong">
              <Boxes className="w-3.5 h-3.5 text-primary-text" />
              {catalog.models.length} 个模型
            </span>
            <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-surface-card border border-border-subtle text-[11px] text-text-strong">
              <Workflow className="w-3.5 h-3.5 text-primary-text" />
              {catalog.recipes.length} 份配方
            </span>
            <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-surface-card border border-border-subtle text-[11px] text-text-strong">
              {catalog.tasks.map(task => task.label).join(' / ')}
            </span>
            <div className="flex-1" />
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="搜索模型、任务、文件..."
                className="h-7 w-56 pl-8 pr-2 rounded-md border border-border-base bg-surface-card text-[11px] text-text-strong placeholder:text-text-subtle outline-none focus:border-primary-border"
              />
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 flex">
          <nav className="w-36 shrink-0 border-r border-border-subtle bg-surface-sidebar p-2 space-y-1">
            {(
              [
                { id: 'models' as const, label: '模型能力', icon: Boxes, count: catalog?.models.length },
                { id: 'recipes' as const, label: '工作流配方', icon: Workflow, count: catalog?.recipes.length }
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full flex items-center gap-2 h-8 px-2.5 rounded-md text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-surface-card text-text-strong shadow-card'
                      : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="flex-1 text-left">{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span className="font-mono tabular-nums text-[10px] opacity-70">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex-1 min-w-0 overflow-y-auto p-4">
            {loading && !catalog && (
              <div className="h-full flex items-center justify-center gap-2 text-xs text-text-muted">
                <RefreshCw className="w-4 h-4 animate-spin" />
                正在读取能力目录...
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-md border border-status-danger-border bg-status-danger-soft text-xs text-status-danger-text">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div>{error}</div>
                  {catalog && (
                    <div className="mt-1 text-[11px] opacity-80">
                      当前展示的是上一次成功读取的能力目录。
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void load(true)}
                    className="mt-2 text-[11px] underline underline-offset-2 cursor-pointer"
                  >
                    重新读取
                  </button>
                </div>
              </div>
            )}

            {catalog && activeTab === 'models' && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {filteredModels.map(model => (
                  <ModelCard key={model.id} model={model} taskLabel={taskLabel} />
                ))}
                {filteredModels.length === 0 && (
                  <div className="col-span-full py-12 text-center text-xs text-text-muted">
                    没有匹配的模型。
                  </div>
                )}
              </div>
            )}

            {catalog && activeTab === 'recipes' && (
              <div className="overflow-x-auto">
                <div className="min-w-[620px] space-y-2">
                  <div className="grid grid-cols-[1fr_160px_110px_90px] gap-3 px-3 py-1.5 text-[10px] font-mono uppercase tracking-wide text-text-subtle">
                    <span>配方</span>
                    <span>模型</span>
                    <span>任务</span>
                    <span className="text-right">节点 / 连线</span>
                  </div>
                  {filteredRecipes.map(recipe => (
                    <RecipeRow
                      key={recipe.id}
                      recipe={recipe}
                      modelName={modelName}
                      taskLabel={taskLabel}
                    />
                  ))}
                  {filteredRecipes.length === 0 && (
                    <div className="py-12 text-center text-xs text-text-muted">
                      没有匹配的配方。
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="px-4 py-2.5 border-t border-border-subtle bg-surface-sidebar text-[10px] text-text-subtle flex items-center justify-between gap-3 shrink-0">
          <span>只读目录：修改模型或配方需要更新能力目录数据并通过校验。</span>
          <span className="font-mono">schema v{catalog?.schemaVersion ?? 2}</span>
        </footer>
      </div>
    </div>,
    document.body
  );
};

const ModelCard: React.FC<{
  model: ComfyKnowledgeModel;
  taskLabel: (taskId: string) => string;
}> = ({ model, taskLabel }) => {
  const modelFiles = model.requirements.modelFiles || [];
  const customNodes = model.requirements.customNodes || [];
  return (
    <article className="rounded-lg border border-border-base bg-surface-card p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-text-strong truncate">
            {model.displayName}
          </h3>
          <p className="text-[10px] font-mono text-text-subtle truncate">{model.id}</p>
        </div>
        <span className="shrink-0 h-5 px-1.5 rounded-sm border border-border-subtle bg-surface-sunken text-[9px] font-mono text-text-muted">
          {SOURCE_LABELS[model.provenance.source] || model.provenance.source}
        </span>
      </div>

      <div className="flex flex-wrap gap-1">
        {model.tasks.map(task => (
          <span
            key={task}
            className="inline-flex items-center h-5 px-1.5 rounded-sm bg-primary-soft border border-primary-border text-[10px] text-primary-text"
          >
            {taskLabel(task)}
          </span>
        ))}
      </div>

      {model.aliases.length > 0 && (
        <p className="text-[10px] text-text-muted leading-relaxed">
          <span className="text-text-subtle">别名：</span>
          {model.aliases.join(' / ')}
        </p>
      )}

      {model.unsupportedAliases && model.unsupportedAliases.length > 0 && (
        <p className="text-[10px] text-status-warning-text leading-relaxed">
          <span className="text-text-subtle">未支持变体：</span>
          {model.unsupportedAliases.join(' / ')}
        </p>
      )}

      <div className="space-y-1.5 pt-1 border-t border-border-subtle">
        {modelFiles.length > 0 && (
          <div className="flex items-start gap-1.5 text-[10px] text-text-muted">
            <HardDrive className="w-3 h-3 shrink-0 mt-0.5 text-text-subtle" />
            <span className="min-w-0 break-all font-mono">
              {modelFiles.slice(0, 3).join(' · ')}
              {modelFiles.length > 3 ? ` · +${modelFiles.length - 3}` : ''}
            </span>
          </div>
        )}
        {customNodes.length > 0 && (
          <div className="flex items-start gap-1.5 text-[10px] text-text-muted">
            <Puzzle className="w-3 h-3 shrink-0 mt-0.5 text-text-subtle" />
            <span className="min-w-0">{customNodes.join(', ')}</span>
          </div>
        )}
        {model.requirements.minVramGb !== undefined && (
          <div className="text-[10px] text-text-subtle">
            建议显存 ≥ {model.requirements.minVramGb} GB
          </div>
        )}
      </div>
    </article>
  );
};

const RecipeRow: React.FC<{
  recipe: ComfyKnowledgeRecipe;
  modelName: (modelId: string) => string;
  taskLabel: (taskId: string) => string;
}> = ({ recipe, modelName, taskLabel }) => (
  <div className="grid grid-cols-[1fr_160px_110px_90px] gap-3 items-center px-3 py-2 rounded-md border border-border-subtle bg-surface-card hover:border-border-base transition-colors">
    <div className="min-w-0">
      <div className="text-xs font-medium text-text-strong truncate">
        {recipe.displayName}
      </div>
      <div className="text-[10px] font-mono text-text-subtle truncate">{recipe.id}</div>
    </div>
    <span className="text-[11px] text-text-muted truncate">{modelName(recipe.modelId)}</span>
    <span className="inline-flex items-center h-5 px-1.5 rounded-sm bg-surface-sunken border border-border-subtle text-[10px] text-text-muted w-fit">
      {taskLabel(recipe.task)}
    </span>
    <span className="text-right font-mono tabular-nums text-[10px] text-text-muted">
      {recipe.nodeCount} / {recipe.linkCount}
    </span>
  </div>
);
