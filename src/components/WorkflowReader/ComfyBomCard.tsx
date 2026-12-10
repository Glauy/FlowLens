/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { Check, Copy, Cpu, AlertTriangle, Package } from 'lucide-react';
import type { ComfyWorkflowRaw } from '../../types/workflow';
import type { ComfyUiVerificationPayload } from '../../lib/backend/comfyProtocol';
import { buildComfyBomReport, formatComfyBomAsMarkdown } from '../../lib/comfyBom';

interface ComfyBomCardProps {
  raw: ComfyWorkflowRaw;
  workflowName: string;
  modelInfo: string;
  liveVerification?: ComfyUiVerificationPayload | null;
  onFocusNodeId?: (nodeId: string) => void;
}

export const ComfyBomCard: React.FC<ComfyBomCardProps> = ({
  raw,
  workflowName,
  modelInfo,
  liveVerification,
  onFocusNodeId
}) => {
  const [copied, setCopied] = useState(false);

  const report = useMemo(
    () =>
      buildComfyBomReport({
        raw,
        workflowName,
        modelInfo,
        liveVerification
      }),
    [raw, workflowName, modelInfo, liveVerification]
  );

  const handleCopyMarkdown = async () => {
    const md = formatComfyBomAsMarkdown(report);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  if (report.models.length === 0 && report.customPackages.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 pt-3 border-t border-border-subtle">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-text-muted">节点与模型装机清单</div>
          <div className="text-[11px] text-text-subtle font-mono tabular-nums mt-0.5">
            {report.models.length} 权重 · {report.customPackages.length} 扩展包 · {report.coreNodeCount} 核心节点
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyMarkdown()}
          className="h-6 px-2 rounded bg-surface-card hover:bg-state-hover border border-border-base text-[11px] font-medium text-text-strong inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
          title="复制 Markdown 格式装机清单到剪贴板"
        >
          {copied ? <Check className="w-3 h-3 text-status-success-text" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? '已复制' : '复制清单'}</span>
        </button>
      </div>

      {/* Model Weights List */}
      {report.models.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-base">
            <Cpu className="w-3.5 h-3.5 text-text-muted shrink-0" />
            <span>所需模型权重 ({report.models.length})</span>
          </div>
          <div className="divide-y divide-border-subtle rounded-md border border-border-base bg-surface-sunken/50 overflow-hidden">
            {report.models.map(item => (
              <div key={`${item.targetDir}_${item.fileName}`} className="px-2.5 py-2 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-text-strong break-all">
                      {item.status === 'installed' && (
                        <span title="本机已就绪" className="inline-flex shrink-0">
                          <Check className="w-3 h-3 text-status-success-text" />
                        </span>
                      )}
                      {item.status === 'missing' && (
                        <span title="本机未检出" className="inline-flex shrink-0">
                          <AlertTriangle className="w-3 h-3 text-status-warning-text" />
                        </span>
                      )}
                      <span className="select-text">{item.fileName}</span>
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span>{item.role}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-text-subtle select-text">{item.targetDir}</span>
                      {item.status === 'missing' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-status-warning-text font-medium">缺失权重</span>
                        </>
                      )}
                    </div>
                  </div>

                  {onFocusNodeId && item.nodeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onFocusNodeId(item.nodeIds[0])}
                      className="text-[10px] font-mono text-primary-text hover:underline shrink-0 cursor-pointer"
                    >
                      #{item.nodeIds.join(', #')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom Node Packages */}
      {report.customPackages.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-base">
            <Package className="w-3.5 h-3.5 text-text-muted shrink-0" />
            <span>第三方扩展节点包 ({report.customPackages.length})</span>
          </div>
          <div className="divide-y divide-border-subtle rounded-md border border-border-base bg-surface-sunken/50 overflow-hidden">
            {report.customPackages.map(pkg => (
              <div key={pkg.packageName} className="px-2.5 py-2 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-strong">
                      {pkg.status === 'installed' && (
                        <span title="本机已安装" className="inline-flex shrink-0">
                          <Check className="w-3 h-3 text-status-success-text" />
                        </span>
                      )}
                      {pkg.status === 'missing' && (
                        <span title="存在缺失节点" className="inline-flex shrink-0">
                          <AlertTriangle className="w-3 h-3 text-status-warning-text" />
                        </span>
                      )}
                      <span className="truncate select-text">{pkg.packageName}</span>
                    </div>
                    <div className="text-[10px] font-mono text-text-subtle mt-0.5 truncate select-text" title={pkg.nodeTypes.join(', ')}>
                      {pkg.nodeTypes.join(' · ')}
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5 leading-relaxed">
                      {pkg.installHint}
                    </div>
                  </div>

                  {onFocusNodeId && pkg.nodeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onFocusNodeId(pkg.nodeIds[0])}
                      className="text-[10px] font-mono text-primary-text hover:underline shrink-0 cursor-pointer"
                    >
                      #{pkg.nodeIds[0]}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
