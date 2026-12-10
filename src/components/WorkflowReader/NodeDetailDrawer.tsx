/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  BotMessageSquare,
  Check,
  Code,
  Copy,
  Crosshair,
  Paintbrush,
  RotateCcw,
  Sliders,
  X
} from 'lucide-react';
import { AssetRecord, ComfyNode, ComfyWorkflowRaw, WorkflowAssetRecord } from '../../types/workflow';
import type { WorkflowAssistTaskType } from '../../lib/backend';
import { isNodeBindable } from '../../utils/nodeCandidateUtils';
import { NodeAssetAndWidgetsSection, NodePortsSection } from './drawer/NodeInspectorSections';
import {
  CANVAS_SETTINGS_EVENT,
  loadCanvasSettings,
  type CanvasSettings
} from '../../types/canvasSettings';
import { openWorkspaceSettings } from '../../lib/preferences';
import {
  getCategoryLabel,
  NODE_COLOR_SWATCHES,
  resolveNodeColor
} from '../../utils/nodeColorRules';

interface NodeDetailDrawerProps {
  node: ComfyNode | null;
  raw: ComfyWorkflowRaw;
  onClose: () => void;
  onSelectNodeById: (nodeId: string) => void;
  workflowAssetLinks?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onOpenBindAssetModal?: (nodeId: string, paramName?: string, slotIndex?: number) => void;
  onUnbindNodeAsset?: (nodeId: string) => void;
  onUpdateNodeColor?: (nodeId: string, color: string | null) => Promise<void> | void;
  onPreviewAsset?: (asset: AssetRecord) => void;
  onAskAgent?: (
    intent: string,
    taskType?: WorkflowAssistTaskType,
    overrideNodeIds?: string[]
  ) => void;
  isEmbedded?: boolean;
}

export const NodeDetailDrawer: React.FC<NodeDetailDrawerProps> = ({
  node,
  raw,
  onClose,
  onSelectNodeById,
  workflowAssetLinks = [],
  onOpenBindAssetModal,
  onUnbindNodeAsset,
  onUpdateNodeColor,
  onPreviewAsset,
  onAskAgent,
  isEmbedded = false
}) => {
  const [activeTab, setActiveTab] = useState<'params' | 'json'>('params');
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedWidgetIdx, setCopiedWidgetIdx] = useState<number | null>(null);
  const [canvasSettings, setCanvasSettings] = useState<CanvasSettings>(loadCanvasSettings);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<CanvasSettings>).detail;
      if (detail) setCanvasSettings(detail);
    };
    window.addEventListener(CANVAS_SETTINGS_EVENT, handleSync);
    return () => window.removeEventListener(CANVAS_SETTINGS_EVENT, handleSync);
  }, []);

  const nodeTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of raw.nodes) map.set(String(n.id), n.title || n.type);
    return map;
  }, [raw.nodes]);

  if (!node) {
    if (isEmbedded) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-text-muted">
          <div className="w-10 h-10 rounded-lg bg-surface-sunken border border-border-base flex items-center justify-center mb-3">
            <Sliders className="w-5 h-5 text-text-subtle" />
          </div>
          <span className="text-xs font-semibold text-text-strong">未选择节点</span>
          <span className="text-[11px] text-text-muted mt-1 max-w-xs leading-relaxed">
            在左侧画布中点击任意节点，即可在此查看参数值、上下游连线及绑定素材
          </span>
        </div>
      );
    }
    return null;
  }

  const resolvedColor = resolveNodeColor(node, canvasSettings.nodeColorConfig);
  const headerColor = resolvedColor.color;
  const incomingLinks = raw.links.filter(l => String(l[3]) === String(node.id));
  const outgoingLinks = raw.links.filter(l => String(l[1]) === String(node.id));
  const boundAssetItem = workflowAssetLinks.find(
    l => l.link.nodeId !== undefined && l.link.nodeId !== null && String(l.link.nodeId) === String(node.id)
  );
  const isBindable = isNodeBindable(node);
  const colorPickerValue = headerColor.startsWith('#') && headerColor.length === 7 ? headerColor : '#6366f1';

  const colorSourceText =
    resolvedColor.source === 'subgraph'
      ? '子图容器专属色'
      : resolvedColor.source === 'node_override'
      ? '当前节点已单独覆盖'
      : resolvedColor.source === 'custom_rule'
      ? `命中规则：${resolvedColor.matchedRule?.pattern}`
      : resolvedColor.source === 'category_custom'
      ? `分类配色：${getCategoryLabel(resolvedColor.category)}`
      : `主题默认：${getCategoryLabel(resolvedColor.category)}`;

  const handleCopyJson = () => {
    navigator.clipboard.writeText(JSON.stringify(node, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleCopyWidget = (val: unknown, idx: number) => {
    const text = typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
    navigator.clipboard.writeText(text);
    setCopiedWidgetIdx(idx);
    setTimeout(() => setCopiedWidgetIdx(prev => (prev === idx ? null : prev)), 1500);
  };

  return (
    <div
      className={
        isEmbedded
          ? 'flex-1 flex flex-col min-h-0 bg-transparent text-text-base overflow-hidden'
          : 'absolute inset-y-0 right-0 w-96 sm:w-[400px] bg-surface-dialog border-l border-border-base shadow-dialog flex flex-col z-40 text-text-base'
      }
    >
      <div className="px-4 py-3 border-b border-border-subtle flex items-start justify-between gap-2 bg-surface-sidebar/60 shrink-0">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: headerColor }} aria-hidden="true" />
            <h2 className="text-[13px] font-semibold text-text-strong truncate" title={node.title || node.type}>
              {node.title || node.type}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-text-subtle shrink-0">#{node.id}</span>
          </div>
          <div className="text-[11px] font-mono text-text-muted mt-0.5 pl-4.5 truncate">{node.type}</div>
        </div>

        {!isEmbedded && (
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center hover:bg-state-hover rounded-md text-text-muted hover:text-text-strong transition-colors cursor-pointer shrink-0"
            aria-label="关闭节点详情"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {onAskAgent && (
        <div className="px-4 py-2 border-b border-border-subtle bg-surface-canvas flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onAskAgent(
                `请结合当前工作流上下文，详细解释节点 #${node.id}（${node.title || node.type}，类型 ${node.type}）的核心作用、关键参数含义及调优建议`,
                'product_command',
                [String(node.id)]
              )
            }
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-primary-border text-[11px] font-medium text-text-base hover:text-primary-text transition-colors cursor-pointer whitespace-nowrap"
          >
            <BotMessageSquare className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span>AI 解释此节点</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onAskAgent(
                `溯源节点 #${node.id}（${node.title || node.type}）的上下游信号流向、依赖参数及可能存在的连线风险`,
                'inspect_selection',
                [String(node.id)]
              )
            }
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover hover:border-border-strong text-[11px] font-medium text-text-muted hover:text-text-strong transition-colors cursor-pointer whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span>溯源上下游</span>
          </button>
        </div>
      )}

      <div className="h-9 px-4 flex items-center gap-5 border-b border-border-subtle text-xs shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('params')}
          className={`relative h-full flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'params' ? 'text-text-strong font-semibold' : 'text-text-muted hover:text-text-strong font-medium'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>参数与连接</span>
          {activeTab === 'params' && <span className="absolute bottom-0 inset-x-0 h-[2px] bg-primary-base rounded-t-full" />}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('json')}
          className={`relative h-full flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'json' ? 'text-text-strong font-semibold' : 'text-text-muted hover:text-text-strong font-medium'
          }`}
        >
          <Code className="w-3.5 h-3.5" />
          <span>原始 JSON</span>
          {activeTab === 'json' && <span className="absolute bottom-0 inset-x-0 h-[2px] bg-primary-base rounded-t-full" />}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'params' ? (
          <>
            <div className="rounded-lg border border-border-base bg-surface-card p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-text-strong">
                    <Paintbrush className="w-3.5 h-3.5 text-text-muted shrink-0" />
                    <span>节点配色</span>
                  </div>
                  <div className="text-[11px] text-text-muted mt-0.5 truncate" title={colorSourceText}>
                    {colorSourceText}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openWorkspaceSettings('node_colors')}
                  className="text-[11px] font-medium text-primary-text hover:underline cursor-pointer shrink-0"
                >
                  站点配色规则
                </button>
              </div>

              {onUpdateNodeColor && node.type !== 'Subgraph' && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border-subtle">
                  <div className="flex items-center gap-1.5">
                    {NODE_COLOR_SWATCHES.slice(0, 7).map(swatch => {
                      const isActive =
                        resolvedColor.source === 'node_override' &&
                        headerColor.toLowerCase() === swatch.toLowerCase();
                      return (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => void onUpdateNodeColor(String(node.id), swatch)}
                          className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                            isActive
                              ? 'ring-2 ring-primary-text ring-offset-2 ring-offset-[var(--color-surface-card)] scale-105'
                              : 'hover:scale-110 opacity-90 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: swatch }}
                          title={`设置节点覆盖色 ${swatch}`}
                        />
                      );
                    })}

                    <label
                      className="relative w-5 h-5 rounded-md border border-border-base bg-surface-sunken flex items-center justify-center cursor-pointer overflow-hidden hover:border-border-strong ml-0.5"
                      title="自定义单独覆盖色"
                    >
                      <span className="w-3 h-3 rounded-xs" style={{ backgroundColor: headerColor }} />
                      <input
                        type="color"
                        value={colorPickerValue}
                        onChange={e => void onUpdateNodeColor(String(node.id), e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        aria-label="自定义节点覆盖色"
                      />
                    </label>
                  </div>

                  {resolvedColor.source === 'node_override' ? (
                    <button
                      type="button"
                      onClick={() => void onUpdateNodeColor(String(node.id), null)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted hover:text-text-strong cursor-pointer shrink-0"
                      title="清除此节点的单独覆盖色，恢复遵循站点规则"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>清除覆盖</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-text-subtle shrink-0">点击色点可单独覆盖</span>
                  )}
                </div>
              )}
            </div>

            <NodeAssetAndWidgetsSection
              node={node}
              isBindable={isBindable}
              boundAssetItem={boundAssetItem}
              copiedWidgetIdx={copiedWidgetIdx}
              onCopyWidget={handleCopyWidget}
              onOpenBindAssetModal={onOpenBindAssetModal}
              onUnbindNodeAsset={onUnbindNodeAsset}
              onPreviewAsset={onPreviewAsset}
            />
            <NodePortsSection
              node={node}
              incomingLinks={incomingLinks}
              outgoingLinks={outgoingLinks}
              nodeTitleMap={nodeTitleMap}
              onSelectNodeById={onSelectNodeById}
            />
          </>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-text-muted">ComfyUI 原始节点定义</span>
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs bg-surface-card hover:bg-state-hover border border-border-base rounded-md text-text-strong transition-colors cursor-pointer"
              >
                {copiedJson ? <Check className="w-3.5 h-3.5 text-status-success-text" /> : <Copy className="w-3.5 h-3.5 text-text-muted" />}
                <span>{copiedJson ? '已复制' : '复制 JSON'}</span>
              </button>
            </div>
            <pre className="text-[11px] font-mono text-text-base bg-surface-sunken p-3 rounded-lg border border-border-base overflow-x-auto whitespace-pre-wrap leading-relaxed select-text">
              {JSON.stringify(node, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
