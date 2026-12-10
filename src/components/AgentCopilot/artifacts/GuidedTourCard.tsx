/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ChevronRight, ChevronLeft } from 'lucide-react';
import type { FocusNodesOptions } from '../../../hooks/useProductAgent';
import type { AgentRichArtifact } from '../../../lib/backend';

export const GuidedTourCard: React.FC<{
  artifact: Extract<AgentRichArtifact, { kind: 'guided_tour' }>;
  onFocusNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onClearSpotlight?: () => void;
}> = ({ artifact, onFocusNodes, onClearSpotlight }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const chapters = artifact.chapters;
  const activeChapter = chapters[activeIdx];

  const activateChapter = (idx: number) => {
    if (idx < 0 || idx >= chapters.length) return;
    setActiveIdx(idx);
    const ch = chapters[idx];
    if (ch && ch.nodeIds.length > 0 && onFocusNodes) {
      onFocusNodes(ch.nodeIds, { fitGroup: true, spotlight: true });
    }
  };

  if (chapters.length === 0) return null;

  return (
    <div className="border border-border-base rounded-md bg-surface-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-text-strong truncate">
            画布分步导览 · 第 <span className="font-mono tabular-nums">{activeIdx + 1}/{chapters.length}</span> 章
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={activeIdx === 0}
            onClick={() => activateChapter(activeIdx - 1)}
            className={`p-1 rounded-sm border border-border-base transition-colors ${
              activeIdx === 0
                ? 'text-text-subtle opacity-40 cursor-not-allowed'
                : 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
            }`}
            title="上一章"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={activeIdx >= chapters.length - 1}
            onClick={() => activateChapter(activeIdx + 1)}
            className={`p-1 rounded-sm border border-border-base transition-colors ${
              activeIdx >= chapters.length - 1
                ? 'text-text-subtle opacity-40 cursor-not-allowed'
                : 'text-text-base hover:text-text-strong hover:bg-state-hover cursor-pointer'
            }`}
            title="下一章"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {onClearSpotlight && (
            <button
              type="button"
              onClick={onClearSpotlight}
              className="px-1.5 py-0.5 rounded-sm border border-border-base text-[10px] text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer transition-colors"
              title="取消画布聚光遮罩"
            >
              全览
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-border-subtle">
        {chapters.map((ch, idx) => {
          const isCurrent = idx === activeIdx;
          return (
            <div key={ch.id} className={isCurrent ? 'bg-primary-soft/40' : 'hover:bg-state-hover/60'}>
              <button
                type="button"
                onClick={() => activateChapter(idx)}
                className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-mono tabular-nums text-[10px] w-4 shrink-0 ${
                      isCurrent ? 'text-primary-text font-bold' : 'text-text-subtle'
                    }`}
                  >
                    0{idx + 1}
                  </span>
                  <span
                    className={`text-xs truncate ${
                      isCurrent ? 'font-semibold text-text-strong' : 'text-text-base'
                    }`}
                  >
                    {ch.title}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[10px] text-text-subtle shrink-0">
                  {ch.nodeIds.length} 节点
                </span>
              </button>

              {isCurrent && activeChapter && (
                <div className="px-3 pb-2.5 pt-0.5 space-y-2">
                  <p className="text-[11px] text-text-base leading-relaxed">{activeChapter.summary}</p>
                  <div className="font-mono text-[10px] text-text-muted bg-surface-sunken px-2 py-1 rounded-sm border border-border-subtle truncate">
                    {activeChapter.signalFlow}
                  </div>
                  {activeChapter.keyKnobs.length > 0 && (
                    <div className="space-y-1 pt-0.5">
                      <div className="text-[10px] text-text-subtle font-medium">
                        本阶段可调关键节点（点击单点定位）：
                      </div>
                      {activeChapter.keyKnobs.map((k, kIdx) => (
                        <button
                          key={`${k.nodeId}_${kIdx}`}
                          type="button"
                          onClick={() =>
                            onFocusNodes?.([k.nodeId], { fitGroup: false, spotlight: false })
                          }
                          className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-sm bg-surface-card hover:bg-state-hover border border-border-subtle hover:border-primary-border text-left cursor-pointer transition-colors"
                        >
                          <span className="text-[11px] text-text-strong truncate">
                            <span className="font-mono text-primary-text">#{k.nodeId}</span>{' '}
                            {k.nodeTitle} · {k.paramLabel}
                          </span>
                          <span className="font-mono text-[10px] text-text-muted truncate max-w-[140px]">
                            {k.value}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
