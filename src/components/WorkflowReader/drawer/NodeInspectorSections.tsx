/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Eye, Link2, Music, RefreshCw, Trash2 } from 'lucide-react';
import type { AssetRecord, ComfyLink, ComfyNode, WorkflowAssetRecord } from '../../../types/workflow';
import { getSlotColor } from '../../../utils/theme';
import { isWidgetBindable } from '../../../utils/nodeCandidateUtils';

interface NodeAssetAndWidgetsSectionProps {
  node: ComfyNode;
  isBindable: boolean;
  boundAssetItem?: { link: WorkflowAssetRecord; asset: AssetRecord };
  copiedWidgetIdx: number | null;
  onCopyWidget: (val: unknown, idx: number) => void;
  onOpenBindAssetModal?: (nodeId: string, paramName?: string, slotIndex?: number) => void;
  onUnbindNodeAsset?: (nodeId: string) => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
}

export const NodeAssetAndWidgetsSection: React.FC<NodeAssetAndWidgetsSectionProps> = ({
  node,
  isBindable,
  boundAssetItem,
  copiedWidgetIdx,
  onCopyWidget,
  onOpenBindAssetModal,
  onUnbindNodeAsset,
  onPreviewAsset
}) => {
  return (
    <>
      {isBindable && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-text-strong">画布展示素材</h3>
            {boundAssetItem && (
              <span className="text-[11px] text-status-success-text font-medium">已生效</span>
            )}
          </div>

          {boundAssetItem ? (
            <div className="rounded-lg border border-border-base bg-surface-card p-3 space-y-2.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onPreviewAsset?.(boundAssetItem.asset)}
                  className="w-12 h-12 rounded-md overflow-hidden bg-surface-sunken border border-border-subtle shrink-0 flex items-center justify-center relative group cursor-pointer"
                  title="查看大图或播放"
                >
                  {boundAssetItem.asset.type === 'video' ? (
                    <video src={boundAssetItem.asset.dataUrl} className="w-full h-full object-cover" muted />
                  ) : boundAssetItem.asset.type === 'audio' ? (
                    <Music className="w-5 h-5 text-primary-text" />
                  ) : (
                    <img
                      src={boundAssetItem.asset.dataUrl}
                      alt={boundAssetItem.asset.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Eye className="w-3.5 h-3.5 text-text-on-media" />
                  </div>
                </button>

                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium text-text-strong truncate" title={boundAssetItem.asset.name}>
                    {boundAssetItem.asset.name}
                  </div>
                  <div className="text-[11px] text-text-muted font-mono truncate mt-0.5">
                    {boundAssetItem.asset.type}
                    {boundAssetItem.link.paramName ? ` · ${boundAssetItem.link.paramName}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onOpenBindAssetModal?.(
                      String(node.id),
                      boundAssetItem.link.paramName,
                      boundAssetItem.link.slotIndex
                    )
                  }
                  className="flex-1 h-7 px-2.5 text-xs font-medium rounded-md bg-surface-sunken hover:bg-state-hover border border-border-base text-text-strong transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3 text-text-muted" />
                  <span>更换素材</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUnbindNodeAsset?.(String(node.id))}
                  className="h-7 px-2.5 text-xs font-medium rounded-md text-status-danger-text hover:bg-status-danger-soft border border-border-base transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  title="仅从当前节点解绑，素材保留在库中"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>解绑</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border-base bg-surface-sunken/50 p-3 flex items-center justify-between gap-3">
              <p className="text-xs text-text-muted leading-relaxed">
                绑定素材后可直接在画布节点内预览
              </p>
              <button
                type="button"
                onClick={() => onOpenBindAssetModal?.(String(node.id))}
                className="h-7 px-3 shrink-0 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Link2 className="w-3 h-3" />
                <span>绑定</span>
              </button>
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-text-strong">节点参数</h3>
          <span className="text-[11px] font-mono tabular-nums text-text-subtle">
            {node.widgets_values?.length || 0} 项
          </span>
        </div>

        {node.widgets_values && node.widgets_values.length > 0 ? (
          <div className="rounded-lg border border-border-base bg-surface-card divide-y divide-border-subtle overflow-hidden">
            {node.widgets_values.map((w, idx) => {
              const canBind = isBindable && isWidgetBindable(w, idx, node);
              const formatted = typeof w === 'object' ? JSON.stringify(w) : String(w);
              const isLong = formatted.length > 60;
              const isCopied = copiedWidgetIdx === idx;

              return (
                <div
                  key={idx}
                  className="group px-3 py-2 text-xs flex items-start justify-between gap-2 hover:bg-state-hover/60 transition-colors"
                >
                  <div className="flex-1 min-w-0 font-mono">
                    <span className="text-[10px] text-text-subtle mr-2 tabular-nums select-none">[{idx}]</span>
                    <span className={`text-text-strong break-all ${isLong ? 'leading-relaxed whitespace-pre-wrap' : ''}`}>
                      {formatted}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {canBind && (
                      <button
                        type="button"
                        onClick={() => onOpenBindAssetModal?.(String(node.id), `widget_${idx}`, idx)}
                        className="w-6 h-6 flex items-center justify-center rounded-sm hover:bg-surface-sunken text-primary-text transition-colors cursor-pointer"
                        title="绑定素材至此参数"
                      >
                        <Link2 className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onCopyWidget(w, idx)}
                      className={`w-6 h-6 flex items-center justify-center rounded-sm hover:bg-surface-sunken transition-opacity cursor-pointer ${
                        isCopied
                          ? 'opacity-100 text-status-success-text'
                          : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-text-muted hover:text-text-strong'
                      }`}
                      title={isCopied ? '已复制参数值' : '复制参数值'}
                      aria-label="复制参数值"
                    >
                      {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-text-subtle py-1">无内部参数</div>
        )}
      </section>
    </>
  );
};

interface NodePortsSectionProps {
  node: ComfyNode;
  incomingLinks: ComfyLink[];
  outgoingLinks: ComfyLink[];
  nodeTitleMap: Map<string, string>;
  onSelectNodeById: (nodeId: string) => void;
}

export const NodePortsSection: React.FC<NodePortsSectionProps> = ({
  node,
  incomingLinks,
  outgoingLinks,
  nodeTitleMap,
  onSelectNodeById
}) => {
  return (
    <>
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-text-strong">输入端口</h3>
          <span className="text-[11px] font-mono tabular-nums text-text-subtle">
            {node.inputs?.length || 0}
          </span>
        </div>

        {node.inputs && node.inputs.length > 0 ? (
          <div className="rounded-lg border border-border-base bg-surface-card divide-y divide-border-subtle overflow-hidden">
            {node.inputs.map((inp, idx) => {
              const conn = incomingLinks.find(l => l[4] === idx || l[0] === inp.link);
              const upstreamId = conn ? String(conn[1]) : null;
              const upstreamTitle = upstreamId ? nodeTitleMap.get(upstreamId) : null;

              return (
                <div key={idx} className="px-3 py-2 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: getSlotColor(inp.type) }} />
                    <span className="font-medium text-text-strong truncate">{inp.name}</span>
                    <span className="text-[10px] text-text-subtle font-mono shrink-0">{inp.type}</span>
                  </div>

                  {upstreamId ? (
                    <button
                      type="button"
                      onClick={() => onSelectNodeById(upstreamId)}
                      className="inline-flex items-center gap-1 text-[11px] text-primary-text hover:underline cursor-pointer min-w-0 max-w-[165px]"
                      title={`跳转到上游节点 #${upstreamId} ${upstreamTitle || ''}`}
                    >
                      <ArrowLeft className="w-3 h-3 shrink-0" />
                      <span className="font-mono tabular-nums shrink-0">#{upstreamId}</span>
                      {upstreamTitle && <span className="truncate font-sans text-text-muted">{upstreamTitle}</span>}
                    </button>
                  ) : (
                    <span className="text-[11px] text-text-subtle shrink-0">未连线</span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-text-subtle py-1">无输入端口</div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-text-strong">输出端口</h3>
          <span className="text-[11px] font-mono tabular-nums text-text-subtle">
            {node.outputs?.length || 0}
          </span>
        </div>

        {node.outputs && node.outputs.length > 0 ? (
          <div className="rounded-lg border border-border-base bg-surface-card divide-y divide-border-subtle overflow-hidden">
            {node.outputs.map((out, idx) => {
              const conns = outgoingLinks.filter(l => l[2] === idx);
              return (
                <div key={idx} className="px-3 py-2 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: getSlotColor(out.type) }} />
                      <span className="font-medium text-text-strong truncate">{out.name}</span>
                      <span className="text-[10px] text-text-subtle font-mono shrink-0">{out.type}</span>
                    </div>
                    <span className="text-[11px] text-text-subtle font-mono tabular-nums shrink-0">
                      {conns.length} 连线
                    </span>
                  </div>

                  {conns.length > 0 && (
                    <div className="pl-4 flex flex-wrap gap-1.5">
                      {conns.map((c, cIdx) => {
                        const targetId = String(c[3]);
                        const targetTitle = nodeTitleMap.get(targetId);
                        return (
                          <button
                            key={cIdx}
                            type="button"
                            onClick={() => onSelectNodeById(targetId)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-surface-sunken hover:bg-primary-soft text-primary-text text-[11px] cursor-pointer transition-colors max-w-full"
                            title={`跳转到下游节点 #${targetId} ${targetTitle || ''}`}
                          >
                            <ArrowRight className="w-2.5 h-2.5 shrink-0" />
                            <span className="font-mono tabular-nums shrink-0">#{targetId}</span>
                            {targetTitle && <span className="truncate text-text-muted max-w-[120px]">{targetTitle}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-text-subtle py-1">无输出端口</div>
        )}
      </section>
    </>
  );
};
