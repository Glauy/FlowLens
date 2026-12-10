/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, PanelRight } from 'lucide-react';
import { GuidedPipelineStep } from '../../../lib/workflowOrganizer';

interface GuidedStepBarProps {
  steps: GuidedPipelineStep[];
  activeStepIndex: number;
  onSelectStep: (index: number) => void;
  onOverviewAll: () => void;
  isPanelOpen: boolean;
  onTogglePanel: () => void;
}

const COMPACT_STAGE_LABEL: Record<string, string> = {
  loaders: '加载',
  inputs: '输入',
  conditioning: '引导',
  sampling: '采样',
  decode_upscale: '解码',
  output: '输出',
  utility: '辅助'
};

export const GuidedStepBar: React.FC<GuidedStepBarProps> = ({
  steps,
  activeStepIndex,
  onSelectStep,
  onOverviewAll,
  isPanelOpen,
  onTogglePanel
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  if (steps.length === 0) return null;

  const canPrev = activeStepIndex > 0;
  const canNext = activeStepIndex < steps.length - 1;
  const activeStep = steps[activeStepIndex];

  const handleMouseEnter = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
      closeTimerRef.current = null;
    }, 180);
  };

  return (
    <div
      data-canvas-overlay="true"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={() => {
        if (!isHovered) handleMouseEnter();
      }}
      title={!isHovered ? '悬停展开分步导览导航条（可用 ← / → 键快速切换步骤）' : undefined}
      className={`absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center justify-center py-1.5 rounded-lg bg-surface-popover/95 backdrop-blur-md border shadow-popover max-w-[calc(100%-22rem)] select-none transition-[border-color,padding] duration-200 ${
        isHovered ? 'px-2.5 min-w-[220px] border-border-strong' : 'px-2.5 border-border-base hover:border-primary-border cursor-pointer'
      }`}
    >
      {!isHovered && (
        <div className="flex items-center gap-2 whitespace-nowrap text-xs">
          <span className="font-mono tabular-nums font-bold text-primary-text px-1.5 py-0.5 rounded-sm bg-primary-soft border border-primary-border text-[11px]">
            {String(activeStepIndex + 1).padStart(2, '0')}/{String(steps.length).padStart(2, '0')}
          </span>
          <span className="font-semibold text-text-strong truncate max-w-[180px]">{activeStep?.title}</span>
          {isPanelOpen && <span className="w-1.5 h-1.5 rounded-full bg-primary-text shrink-0" title="已打开右侧阶段详情" />}
          <ChevronRight className="w-3.5 h-3.5 text-text-subtle shrink-0" />
        </div>
      )}

      <div
        className={`flex items-center gap-1.5 overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 ease-out ${
          isHovered ? 'max-w-[920px] opacity-100 pointer-events-auto' : 'max-w-0 opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          disabled={!canPrev}
          onClick={() => canPrev && onSelectStep(activeStepIndex - 1)}
          className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            canPrev
              ? 'bg-surface-card hover:bg-state-hover border-border-base text-text-strong cursor-pointer'
              : 'border-transparent text-text-subtle opacity-40 cursor-not-allowed'
          }`}
          title="上一步 (←)"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden md:inline">上一步</span>
        </button>

        <div className="flex items-center gap-1 overflow-x-auto px-0.5">
          {steps.map((step, idx) => {
            const isActive = idx === activeStepIndex;
            const isVisited = idx < activeStepIndex;
            const compactLabel = COMPACT_STAGE_LABEL[step.stage] || step.shortTitle;
            return (
              <React.Fragment key={step.id}>
                <button
                  type="button"
                  onClick={() => onSelectStep(idx)}
                  title={`第 ${idx + 1} 步：${step.title}（${step.nodeIds.length} 节点）`}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'bg-primary-soft text-primary-text border-primary-border font-semibold'
                      : isVisited
                      ? 'bg-surface-sunken/70 hover:bg-state-hover text-text-base border-transparent'
                      : 'hover:bg-state-hover text-text-muted border-transparent'
                  }`}
                >
                  <span className={`font-mono tabular-nums text-[10px] ${isActive ? 'text-primary-text font-bold' : 'text-text-subtle'}`}>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {isActive ? <span>{step.title}</span> : <span className="hidden lg:inline">{compactLabel}</span>}
                </button>
                {idx < steps.length - 1 && (
                  <span aria-hidden="true" className="text-border-strong text-[10px] shrink-0">
                    /
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!canNext}
          onClick={() => canNext && onSelectStep(activeStepIndex + 1)}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            canNext
              ? 'bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer'
              : 'bg-surface-sunken text-text-subtle opacity-45 cursor-not-allowed'
          }`}
          title={canNext ? '下一步 (→)' : `已完成最后一步：${activeStep?.title || ''}`}
        >
          <span className="hidden md:inline">{canNext ? '下一步' : '已结束'}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>

        <div className="w-[1px] h-4 bg-border-base shrink-0" />

        <button
          type="button"
          onClick={onOverviewAll}
          className="flex items-center gap-1 px-2 py-1 rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-xs text-text-base hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="全览整张工作流（不退出导览）"
        >
          <Maximize2 className="w-3 h-3" />
          <span className="hidden xl:inline">全览</span>
        </button>

        <button
          type="button"
          onClick={onTogglePanel}
          className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isPanelOpen
              ? 'bg-primary-soft text-primary-text border-primary-border'
              : 'bg-surface-sunken hover:bg-state-hover border-border-base text-text-base hover:text-text-strong'
          }`}
          title={isPanelOpen ? '收起右侧阶段详情摘要' : '展开右侧阶段详情摘要（查看提示词、模型与参数）'}
        >
          <PanelRight className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">详情</span>
        </button>
      </div>
    </div>
  );
};
