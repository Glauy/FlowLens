/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Crosshair, FileCode2, X } from 'lucide-react';
import { GuidedPipelineStep } from '../../../lib/workflowOrganizer';

interface GuidedStepPanelProps {
  steps: GuidedPipelineStep[];
  activeStepIndex: number;
  onSelectStep: (index: number) => void;
  onFocusStepOnCanvas: (index: number) => void;
  onFocusNodeOnCanvas: (nodeId: string) => void;
  onClosePanel: () => void;
}

export const GuidedStepPanel: React.FC<GuidedStepPanelProps> = ({
  steps,
  activeStepIndex,
  onSelectStep,
  onFocusStepOnCanvas,
  onFocusNodeOnCanvas,
  onClosePanel
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setCopiedKey(null);
  }, [activeStepIndex]);

  const step = steps[activeStepIndex];
  if (!step) {
    return (
      <aside className="w-[340px] shrink-0 h-full bg-surface-card border-l border-border-base flex flex-col items-center justify-center p-6 text-center select-none">
        <p className="text-sm font-semibold text-text-strong">当前画布暂无可导览节点</p>
        <p className="text-xs text-text-muted mt-1.5 leading-relaxed">
          请先通过右上角「智能副驾」生成节点，或导入包含节点的工作流后开启分步导览。
        </p>
        <button
          type="button"
          onClick={onClosePanel}
          className="mt-4 px-3 py-1.5 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-xs font-medium text-text-strong cursor-pointer"
        >
          收起面板
        </button>
      </aside>
    );
  }

  const canPrev = activeStepIndex > 0;
  const canNext = activeStepIndex < steps.length - 1;

  const handleCopyPrompt = (key: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey(prev => (prev === key ? null : prev));
    }, 1500);
  };

  return (
    <aside className="w-[360px] shrink-0 h-full bg-surface-card border-l border-border-base flex flex-col overflow-hidden select-none z-20">
      <div className="px-4 py-3 border-b border-border-base flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-text-muted">
            <span className="font-semibold text-primary-text">
              步骤 {String(activeStepIndex + 1).padStart(2, '0')} / {String(steps.length).padStart(2, '0')}
            </span>
            <span>{step.nodes.length} 节点</span>
            {step.allModelsCount > 0 && <span>{step.allModelsCount} 模型</span>}
            {step.allPromptsCount > 0 && <span>{step.allPromptsCount} 提示词</span>}
          </div>
          <h2 className="text-sm font-semibold text-text-strong mt-1 truncate" title={step.title}>
            {step.title}
          </h2>
          <p className="text-xs text-text-muted mt-0.5 leading-relaxed">{step.description}</p>
        </div>

        <button
          type="button"
          onClick={onClosePanel}
          className="p-1.5 rounded-md text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer shrink-0"
          title="收起阶段详情面板"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {(step.incomingSteps.length > 0 || step.outgoingSteps.length > 0) && (
        <div className="px-4 py-2.5 bg-surface-sunken border-b border-border-subtle space-y-1.5 text-xs shrink-0">
          {step.incomingSteps.length > 0 && (
            <div className="flex items-start gap-2">
              <span className="text-text-subtle shrink-0 w-12">输入自</span>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                {step.incomingSteps.map(conn => (
                  <button
                    key={conn.stepIndex}
                    type="button"
                    onClick={() => onSelectStep(conn.stepIndex)}
                    className="inline-flex items-center gap-1 text-text-base hover:text-primary-text hover:underline cursor-pointer font-medium"
                    title={`跳转到第 ${conn.stepIndex + 1} 步（传递 ${conn.types.join(', ')}）`}
                  >
                    <span className="font-mono tabular-nums text-[10px] text-text-subtle">
                      {String(conn.stepIndex + 1).padStart(2, '0')}
                    </span>
                    <span>{conn.stepTitle}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step.outgoingSteps.length > 0 && (
            <div className="flex items-start gap-2">
              <span className="text-text-subtle shrink-0 w-12">输出至</span>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                {step.outgoingSteps.map(conn => (
                  <button
                    key={conn.stepIndex}
                    type="button"
                    onClick={() => onSelectStep(conn.stepIndex)}
                    className="inline-flex items-center gap-1 text-text-base hover:text-primary-text hover:underline cursor-pointer font-medium"
                    title={`跳转到第 ${conn.stepIndex + 1} 步（传递 ${conn.types.join(', ')}）`}
                  >
                    <ArrowRight className="w-3 h-3 text-text-subtle" />
                    <span className="font-mono tabular-nums text-[10px] text-text-subtle">
                      {String(conn.stepIndex + 1).padStart(2, '0')}
                    </span>
                    <span>{conn.stepTitle}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
        {step.nodes.map(node => (
          <div key={node.id} className="px-4 py-3 space-y-2 hover:bg-state-hover/40 transition-colors">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onFocusNodeOnCanvas(node.id)}
                className="flex items-center gap-1.5 min-w-0 text-left group cursor-pointer"
                title="点击在左侧画布居中定位此节点"
              >
                <span className="text-xs font-semibold text-text-strong group-hover:text-primary-text truncate transition-colors">
                  {node.title}
                </span>
                <Crosshair className="w-3 h-3 text-text-subtle opacity-0 group-hover:opacity-100 text-primary-text shrink-0 transition-opacity" />
              </button>
              <span className="text-[10px] font-mono tabular-nums text-text-subtle shrink-0">#{node.id}</span>
            </div>

            {node.title !== node.type && <div className="text-[11px] font-mono text-text-muted truncate">{node.type}</div>}

            {node.models.length > 0 && (
              <div className="space-y-1">
                {node.models.map((m, i) => (
                  <div key={i} className="flex items-center gap-1.5 text-[11px] font-mono text-primary-text truncate" title={m}>
                    <FileCode2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{m}</span>
                  </div>
                ))}
              </div>
            )}

            {node.prompts.length > 0 && (
              <div className="space-y-1.5">
                {node.prompts.map((promptText, i) => {
                  const key = `${node.id}_p_${i}`;
                  return (
                    <div
                      key={key}
                      className="relative bg-surface-sunken border border-border-subtle rounded-md px-2.5 py-2 pr-8 text-xs text-text-base leading-relaxed select-text"
                    >
                      <p className="line-clamp-5 break-words">{promptText}</p>
                      <button
                        type="button"
                        onClick={() => handleCopyPrompt(key, promptText)}
                        className="absolute top-1.5 right-1.5 p-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-subtle text-text-muted hover:text-text-strong cursor-pointer transition-colors"
                        title="复制提示词"
                      >
                        {copiedKey === key ? <Check className="w-3 h-3 text-status-success-text" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {node.params.length > 0 && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums pt-0.5">
                {node.params.map((p, i) => (
                  <div key={i} className="flex items-baseline justify-between gap-1.5 min-w-0 border-b border-border-subtle/50 pb-0.5">
                    <span className="text-text-subtle truncate">{p.label}</span>
                    <span className="text-text-strong font-medium truncate text-right" title={p.value}>
                      {p.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="px-4 py-2.5 border-t border-border-base bg-surface-card flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          disabled={!canPrev}
          onClick={() => canPrev && onSelectStep(activeStepIndex - 1)}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
            canPrev
              ? 'bg-surface-sunken hover:bg-state-hover border-border-base text-text-strong cursor-pointer'
              : 'border-transparent text-text-subtle opacity-40 cursor-not-allowed'
          }`}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>上一步</span>
        </button>

        <button
          type="button"
          onClick={() => onFocusStepOnCanvas(activeStepIndex)}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-surface-sunken hover:bg-state-hover border border-border-base text-text-base hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
          title="重新在左侧画布居中放大当前阶段"
        >
          <Crosshair className="w-3.5 h-3.5 text-primary-text" />
          <span>聚焦本步</span>
        </button>

        <button
          type="button"
          disabled={!canNext}
          onClick={() => canNext && onSelectStep(activeStepIndex + 1)}
          className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            canNext
              ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
              : 'bg-surface-sunken text-text-subtle opacity-45 cursor-not-allowed'
          }`}
        >
          <span>{canNext ? '下一步' : '已结束'}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </aside>
  );
};
