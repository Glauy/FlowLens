/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { X, Copy, Check, Code, Sliders, ArrowRight, Link2, Trash2, Image as ImageIcon, Video as VideoIcon, Music, Sparkles, Eye } from 'lucide-react';
import { ComfyNode, ComfyWorkflowRaw, WorkflowAssetRecord, AssetRecord } from '../../types/workflow';
import { getSlotColor, getNodeHeaderColor } from '../../utils/theme';
import { isNodeBindable, isWidgetBindable, isInputSlotBindable } from '../../utils/nodeCandidateUtils';

interface NodeDetailDrawerProps {
  node: ComfyNode | null;
  raw: ComfyWorkflowRaw;
  onClose: () => void;
  onSelectNodeById: (nodeId: string) => void;
  workflowAssetLinks?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onOpenBindAssetModal?: (nodeId: string, paramName?: string, slotIndex?: number) => void;
  onUnbindNodeAsset?: (nodeId: string) => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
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
  onPreviewAsset,
  isEmbedded = false
}) => {
  const [activeTab, setActiveTab] = useState<'params' | 'json'>('params');
  const [copied, setCopied] = useState(false);

  if (!node) {
    if (isEmbedded) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-text-muted">
          <Sliders className="w-10 h-10 text-text-subtle mb-3" />
          <span className="text-xs font-medium text-text-base">未选择节点</span>
          <span className="text-[11px] text-text-subtle mt-1 max-w-xs">
            在左侧画布中点击或双击任意节点，即可在此实时查看参数、输入端口与连线关系
          </span>
        </div>
      );
    }
    return null;
  }

  const headerColor = node.color || getNodeHeaderColor(node.type);

  // Incoming links to this node
  const incomingLinks = raw.links.filter(l => String(l[3]) === String(node.id));
  // Outgoing links from this node
  const outgoingLinks = raw.links.filter(l => String(l[1]) === String(node.id));

  // Find if an asset is currently bound to this specific node
  const boundAssetItem = workflowAssetLinks.find(
    l => l.link.nodeId !== undefined && l.link.nodeId !== null && String(l.link.nodeId) === String(node.id)
  );

  // Check if node is eligible for media asset binding
  const isBindable = isNodeBindable(node);

  const handleCopyJson = () => {
    navigator.clipboard.writeText(JSON.stringify(node, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className={
        isEmbedded
          ? 'flex-1 flex flex-col min-h-0 bg-transparent text-text-base overflow-hidden'
          : 'absolute inset-y-0 right-0 w-96 sm:w-[400px] bg-surface-dialog border-l border-border-base shadow-dialog flex flex-col z-40 text-text-base'
      }
    >
      {/* Header */}
      <div
        className="p-3.5 border-b border-border-base flex items-start justify-between bg-surface-sidebar"
        style={{ borderTop: `4px solid ${headerColor}` }}
      >
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-text-strong truncate max-w-[220px]">
              {node.title || node.type}
            </h2>
            <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle text-text-muted">
              #{node.id}
            </span>
          </div>
          <div className="text-xs font-mono text-text-muted mt-0.5">{node.type}</div>
        </div>

        {!isEmbedded && (
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-state-hover rounded-md text-text-muted hover:text-text-strong transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border-base text-xs font-medium">
        <button
          onClick={() => setActiveTab('params')}
          className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            activeTab === 'params'
              ? 'border-primary-base text-text-strong bg-surface-card/50 font-semibold'
              : 'border-transparent text-text-muted hover:text-text-base'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>参数与连接</span>
        </button>

        <button
          onClick={() => setActiveTab('json')}
          className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            activeTab === 'json'
              ? 'border-primary-base text-text-strong bg-surface-card/50 font-semibold'
              : 'border-transparent text-text-muted hover:text-text-base'
          }`}
        >
          <Code className="w-3.5 h-3.5" />
          <span>节点原始 JSON</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'params' ? (
          <>
            {/* Node Asset Binding Section - Only displayed for media-capable nodes */}
            {isBindable && (
              <div className="p-3.5 rounded-lg bg-surface-card border border-border-base">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-text-strong">
                    <Link2 className="w-3.5 h-3.5 text-primary-text" />
                    <span>节点展示素材绑定</span>
                  </div>
                  {boundAssetItem && (
                    <span className="text-[10px] px-2 py-0.5 rounded-sm bg-status-success-soft border border-status-success-border text-status-success-text font-medium">
                      画布展示生效中
                    </span>
                  )}
                </div>

                {boundAssetItem ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-3 bg-surface-sunken p-2.5 rounded-md border border-border-base">
                      <div
                        onClick={() => onPreviewAsset?.(boundAssetItem.asset)}
                        className="w-14 h-14 rounded-sm overflow-hidden bg-surface-card border border-border-base shrink-0 flex items-center justify-center relative group cursor-pointer hover:border-primary-border transition-colors"
                        title="点击查看高清大图与播放"
                      >
                        {boundAssetItem.asset.type === 'video' ? (
                          <video src={boundAssetItem.asset.dataUrl} className="w-full h-full object-cover" muted />
                        ) : boundAssetItem.asset.type === 'audio' ? (
                          <Music className="w-6 h-6 text-primary-text" />
                        ) : (
                          <img src={boundAssetItem.asset.dataUrl} alt={boundAssetItem.asset.name} className="w-full h-full object-cover" />
                        )}
                        <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Eye className="w-4 h-4 text-text-on-media" />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-text-strong truncate" title={boundAssetItem.asset.name}>
                          {boundAssetItem.asset.name}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-sm bg-surface-card border border-border-subtle text-text-muted uppercase">
                            {boundAssetItem.asset.type}
                          </span>
                          {boundAssetItem.link.paramName && (
                            <span className="text-[10px] font-mono text-primary-text truncate max-w-[130px]">
                              &rarr; {boundAssetItem.link.paramName}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onOpenBindAssetModal?.(String(node.id), boundAssetItem.link.paramName, boundAssetItem.link.slotIndex)}
                        className="flex-1 py-1.5 px-2 text-xs font-medium rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-text-base transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-primary-text" />
                        <span>更换素材 / 参数</span>
                      </button>
                      <button
                        onClick={() => onUnbindNodeAsset?.(String(node.id))}
                        className="py-1.5 px-2.5 text-xs font-medium rounded-md bg-status-danger-soft hover:bg-status-danger-base text-status-danger-text hover:text-status-danger-on border border-status-danger-border transition-colors flex items-center justify-center gap-1 cursor-pointer"
                        title="解除绑定 (此素材保留在工作流与素材库中，仅从节点解绑)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>解绑</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-surface-sunken border border-dashed border-border-base rounded-md p-3 text-center space-y-2">
                    <p className="text-xs text-text-muted">
                      当前节点尚未绑定展示素材。绑定后将在画布节点内直观预览输入素材图。
                    </p>
                    <button
                      onClick={() => onOpenBindAssetModal?.(String(node.id))}
                      className="w-full py-1.5 px-3 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>从素材库绑定资产至此节点</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Widget Values / Parameters */}
            <div>
              <div className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                节点参数 (Widgets)
              </div>
              {node.widgets_values && node.widgets_values.length > 0 ? (
                <div className="space-y-2">
                  {node.widgets_values.map((w, idx) => {
                    const canBind = isBindable && isWidgetBindable(w, idx, node);
                    return (
                      <div
                        key={idx}
                        className="p-2.5 rounded-md bg-surface-card border border-border-base text-xs font-mono break-all flex items-start justify-between gap-2"
                      >
                        <div className="flex-1 min-w-0">
                          <span className="text-text-subtle mr-2 tabular-nums">[{idx}]:</span>
                          <span className="text-text-base">
                            {typeof w === 'object' ? JSON.stringify(w) : String(w)}
                          </span>
                        </div>
                        {canBind && (
                          <button
                            onClick={() => onOpenBindAssetModal?.(String(node.id), `widget_${idx}`, idx)}
                            className="shrink-0 p-1 rounded-sm hover:bg-state-hover text-primary-text transition-colors cursor-pointer"
                            title="将素材库资产绑定至此素材参数"
                          >
                            <Link2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-text-subtle italic">无内部参数</div>
              )}
            </div>

            {/* Inputs & Connections */}
            <div>
              <div className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                输入端口 ({node.inputs?.length || 0})
              </div>
              {node.inputs && node.inputs.length > 0 ? (
                <div className="space-y-1.5">
                  {node.inputs.map((inp, idx) => {
                    const conn = incomingLinks.find(l => l[4] === idx || l[0] === inp.link);
                    return (
                      <div
                        key={idx}
                        className="p-2 rounded-md bg-surface-card border border-border-base text-xs flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: getSlotColor(inp.type) }}
                          />
                          <span className="font-medium text-text-base">{inp.name}</span>
                          <span className="text-[10px] text-text-subtle font-mono">({inp.type})</span>
                        </div>

                        <div className="flex items-center gap-2">
                          {conn ? (
                            <button
                              onClick={() => onSelectNodeById(String(conn[1]))}
                              className="flex items-center gap-1 text-[11px] text-primary-text hover:underline font-mono tabular-nums cursor-pointer"
                              title={`查看前序节点 #${conn[1]}`}
                            >
                              <span>from #{conn[1]}</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-[10px] text-text-subtle">未连线</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-text-subtle italic">无输入端口</div>
              )}
            </div>

            {/* Outputs & Connections */}
            <div>
              <div className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                输出端口 ({node.outputs?.length || 0})
              </div>
              {node.outputs && node.outputs.length > 0 ? (
                <div className="space-y-1.5">
                  {node.outputs.map((out, idx) => {
                    const conns = outgoingLinks.filter(l => l[2] === idx);
                    return (
                      <div
                        key={idx}
                        className="p-2 rounded-md bg-surface-card border border-border-base text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: getSlotColor(out.type) }}
                            />
                            <span className="font-medium text-text-base">{out.name}</span>
                            <span className="text-[10px] text-text-subtle font-mono">({out.type})</span>
                          </div>
                          <span className="text-[10px] text-text-subtle font-mono tabular-nums">
                            {conns.length} 个连线
                          </span>
                        </div>

                        {conns.length > 0 && (
                          <div className="pl-4 pt-1 flex flex-wrap gap-1.5">
                            {conns.map((c, cIdx) => (
                              <button
                                key={cIdx}
                                onClick={() => onSelectNodeById(String(c[3]))}
                                className="px-1.5 py-0.5 rounded-sm bg-surface-sunken border border-border-subtle text-primary-text hover:border-primary-border text-[10px] font-mono tabular-nums cursor-pointer"
                              >
                                &rarr; to #{c[3]}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-text-subtle italic">无输出端口</div>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex justify-end">
              <button
                onClick={handleCopyJson}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs bg-surface-card hover:bg-state-hover border border-border-base rounded-md text-text-base transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-status-success-text" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? '已复制' : '复制 JSON'}</span>
              </button>
            </div>
            <pre className="text-[11px] font-mono text-primary-text bg-surface-sunken p-3 rounded-md border border-border-base overflow-x-auto whitespace-pre-wrap leading-relaxed">
              {JSON.stringify(node, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
