/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Check, ChevronDown, ChevronRight, Undo2, Copy, Download } from 'lucide-react';
import type { FocusNodesOptions } from '../../../hooks/useProductAgent';
import type { AgentRichArtifact } from '../../../lib/backend';
import type { ControlParamEdit } from './artifactFormatting';

export const ControlSurfaceCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'control_surface' }>;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onApplyControlEdits?: (edits: ControlParamEdit[]) => Promise<void> | void;
  onUndoControlEdits?: () => Promise<void> | void;
  canUndoControlEdits?: boolean;
  onExportControlJson?: (edits: ControlParamEdit[], mode: 'copy' | 'download') => Promise<void> | void;
}> = ({
  artifact,
  onFocusNodes,
  onApplyControlEdits,
  onUndoControlEdits,
  canUndoControlEdits,
  onExportControlJson
}) => {
  const [showDeps, setShowDeps] = useState(true);
  const [draftValues, setDraftValues] = useState<Record<string, string | number>>(() => {
    const init: Record<string, string | number> = {};
    for (const k of artifact.knobs) {
      if (k.widgetIndex !== undefined) {
        init[k.id] = k.editableValue !== undefined ? k.editableValue : k.currentValue;
      }
    }
    return init;
  });
  const [applyStatus, setApplyStatus] = useState<'idle' | 'applying' | 'applied'>('idle');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied'>('idle');

  useEffect(() => {
    const next: Record<string, string | number> = {};
    for (const k of artifact.knobs) {
      if (k.widgetIndex !== undefined) {
        next[k.id] = k.editableValue !== undefined ? k.editableValue : k.currentValue;
      }
    }
    setDraftValues(next);
    setApplyStatus('idle');
  }, [artifact.knobs]);

  const editableKnobs = artifact.knobs.filter(k => k.widgetIndex !== undefined);
  const dirtyEdits: ControlParamEdit[] = editableKnobs.reduce<ControlParamEdit[]>((acc, knob) => {
    if (knob.widgetIndex === undefined) return acc;
    const initialVal = knob.editableValue !== undefined ? knob.editableValue : knob.currentValue;
    const currentVal = draftValues[knob.id];
    if (currentVal !== undefined && String(currentVal) !== String(initialVal)) {
      const normalized = knob.valueType === 'number' ? Number(currentVal) : String(currentVal);
      if (knob.valueType === 'number' && Number.isNaN(normalized)) {
        return acc;
      }
      acc.push({
        nodeId: knob.nodeId,
        widgetIndex: knob.widgetIndex,
        value: normalized
      });
    }
    return acc;
  }, []);

  const updateDraft = (knobId: string, val: string | number) => {
    setDraftValues(prev => ({ ...prev, [knobId]: val }));
    setApplyStatus('idle');
  };

  const handleApplyToCanvas = async () => {
    if (!onApplyControlEdits || dirtyEdits.length === 0) return;
    setApplyStatus('applying');
    try {
      await onApplyControlEdits(dirtyEdits);
      setApplyStatus('applied');
    } catch {
      setApplyStatus('idle');
    }
  };

  const handleExport = async (mode: 'copy' | 'download') => {
    if (!onExportControlJson) return;
    await onExportControlJson(dirtyEdits, mode);
    if (mode === 'copy') {
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus('idle'), 1800);
    }
  };

  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-strong">
          AI 应用式参数控制面 ({artifact.knobs.length})
        </span>
        <span className="font-mono text-[10px] text-text-muted truncate">
          {artifact.modelFamily} · {artifact.estimatedVramTier}
        </span>
      </div>

      {artifact.dependencies.length > 0 && (
        <div className="border-b border-border-subtle">
          <button
            type="button"
            onClick={() => setShowDeps(prev => !prev)}
            className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-medium text-text-muted hover:text-text-strong cursor-pointer"
          >
            <span>本地权重依赖 ({artifact.dependencies.length} 个文件)</span>
            {showDeps ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
          {showDeps && (
            <div className="px-3 pb-2 space-y-1">
              {artifact.dependencies.map((dep, i) => (
                <button
                  key={`${dep.nodeId}_${i}`}
                  type="button"
                  onClick={() =>
                    onFocusNodes?.([dep.nodeId], { fitGroup: false, spotlight: false })
                  }
                  className="w-full flex items-center justify-between gap-2 text-left py-1 px-2 rounded-sm hover:bg-state-hover border border-transparent hover:border-border-subtle cursor-pointer transition-colors"
                >
                  <span className="text-[11px] text-text-muted shrink-0">{dep.role}</span>
                  <span className="font-mono text-[10px] text-text-strong truncate">{dep.fileName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="divide-y divide-border-subtle">
        {artifact.knobs.length === 0 ? (
          <div className="px-3 py-2.5 text-[11px] text-text-subtle">
            未检测到标准提示词或采样参数控件。
          </div>
        ) : (
          artifact.knobs.map(knob => {
            const isEditable = Boolean(onApplyControlEdits && knob.widgetIndex !== undefined);
            const draftVal = draftValues[knob.id] ?? knob.editableValue ?? knob.currentValue;
            const initialVal =
              knob.editableValue !== undefined ? knob.editableValue : knob.currentValue;
            const isDirty = isEditable && String(draftVal) !== String(initialVal);

            return (
              <div key={knob.id} className="px-3 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-text-strong truncate">
                    {knob.categoryLabel} · {knob.paramLabel}
                    {isDirty && (
                      <span className="ml-1.5 font-mono text-[10px] text-primary-text">已改</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNodes?.([knob.nodeId], { fitGroup: false, spotlight: false })
                    }
                    className="font-mono text-[10px] text-primary-text hover:underline shrink-0 cursor-pointer"
                    title="在画布中定位该节点"
                  >
                    #{knob.nodeId} {knob.nodeTitle}
                  </button>
                </div>

                {isEditable ? (
                  knob.valueType === 'text' ? (
                    <textarea
                      rows={2}
                      value={String(draftVal)}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1.5 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono text-text-strong outline-none resize-y leading-snug"
                    />
                  ) : knob.valueType === 'select' && knob.options && knob.options.length > 0 ? (
                    <select
                      value={String(draftVal)}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono text-text-strong outline-none cursor-pointer"
                    >
                      {!knob.options.includes(String(draftVal)) && (
                        <option value={String(draftVal)}>{String(draftVal)}</option>
                      )}
                      {knob.options.map(opt => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : knob.valueType === 'number' ? (
                    <input
                      type="number"
                      step={
                        /cfg|strength|scale|denoise|weight/i.test(knob.paramLabel) ||
                        String(draftVal).includes('.')
                          ? 0.05
                          : 1
                      }
                      value={draftVal}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono tabular-nums text-text-strong outline-none"
                    />
                  ) : (
                    <input
                      type="text"
                      value={String(draftVal)}
                      onChange={e => updateDraft(knob.id, e.target.value)}
                      className="w-full px-2 py-1 rounded-sm bg-surface-sunken border border-border-base focus:border-primary-border text-[11px] font-mono text-text-strong outline-none"
                    />
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNodes?.([knob.nodeId], { fitGroup: false, spotlight: false })
                    }
                    className="w-full text-left font-mono text-[11px] text-text-muted hover:text-text-strong break-all leading-snug cursor-pointer"
                  >
                    {knob.currentValue}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {(onApplyControlEdits || onExportControlJson) && artifact.knobs.length > 0 && (
        <div className="px-3 py-2 border-t border-border-subtle bg-surface-sunken flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10px] text-text-muted">
            {dirtyEdits.length > 0 ? (
              <span className="text-primary-text font-medium">待应用 {dirtyEdits.length} 项调参</span>
            ) : applyStatus === 'applied' ? (
              <span className="text-status-success-text font-medium">已同步到画布</span>
            ) : (
              <span>直接修改上方参数并同步画布或导出</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {canUndoControlEdits && onUndoControlEdits && (
              <button
                type="button"
                onClick={() => void onUndoControlEdits()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[10px] text-text-muted hover:text-text-strong cursor-pointer transition-colors"
                title="撤回最近一次参数面板写入"
              >
                <Undo2 className="w-2.5 h-2.5" />
                <span>撤回改参</span>
              </button>
            )}

            {onExportControlJson && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExport('copy')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[10px] text-text-base hover:text-text-strong cursor-pointer transition-colors"
                  title="复制含当前表单参数的可运行 ComfyUI JSON"
                >
                  {copyStatus === 'copied' ? (
                    <>
                      <Check className="w-2.5 h-2.5 text-status-success-text" />
                      <span className="text-status-success-text">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-2.5 h-2.5" />
                      <span>复制 JSON</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('download')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-base text-[10px] text-text-base hover:text-text-strong cursor-pointer transition-colors"
                  title="导出调参后的 ComfyUI JSON 文件"
                >
                  <Download className="w-2.5 h-2.5" />
                  <span>导出 JSON</span>
                </button>
              </>
            )}

            {onApplyControlEdits && (
              <button
                type="button"
                disabled={dirtyEdits.length === 0 || applyStatus === 'applying'}
                onClick={() => void handleApplyToCanvas()}
                className={`px-2.5 py-1 rounded-sm text-[10px] font-medium transition-colors ${
                  dirtyEdits.length > 0 && applyStatus !== 'applying'
                    ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
                    : 'bg-surface-card text-text-subtle border border-border-subtle cursor-not-allowed'
                }`}
              >
                {applyStatus === 'applying' ? '写入中...' : '应用到画布'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
