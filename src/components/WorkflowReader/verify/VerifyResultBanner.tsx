/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertCircle,
  Check,
  File,
  FileText,
  Image as ImageIcon,
  RefreshCw,
  Video,
  Volume2
} from 'lucide-react';
import type { ComfyUiVerificationPayload } from '../../../lib/backend/comfyUiClient';
import type { CapturedComfyOutputAsset, ComfyRunPhase } from './useLocalComfyRunner';

interface VerifyResultBannerProps {
  result: ComfyUiVerificationPayload | null;
  runPhase: ComfyRunPhase;
  runStatusText: string;
  runProgressPct: number;
  runError: string;
  isRunning: boolean;
  capturedOutputs: CapturedComfyOutputAsset[];
  onFocusNodeId?: (nodeId: string) => void;
}

export const VerifyResultBanner: React.FC<VerifyResultBannerProps> = ({
  result,
  runPhase,
  runStatusText,
  runProgressPct,
  runError,
  isRunning,
  capturedOutputs,
  onFocusNodeId
}) => {
  return (
    <>
      {result && (
        <div
          className={`rounded-md border p-2.5 text-[11px] space-y-2 ${
            result.connected && result.missingNodes.length === 0 && result.missingModels.length === 0
              ? 'bg-status-success-soft border-status-success-border text-status-success-text'
              : result.connected
              ? 'bg-status-warning-soft/60 border-status-warning-border text-text-base'
              : 'bg-surface-sunken border-border-base text-text-muted'
          }`}
        >
          <div className="flex items-start gap-1.5 leading-relaxed">
            {result.connected && result.missingNodes.length === 0 && result.missingModels.length === 0 ? (
              <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            <span>{result.summary}</span>
          </div>

          {result.connected && result.missingNodes.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium text-text-strong">
                缺失自定义节点 ({result.missingNodes.length})
              </div>
              <div className="space-y-1 max-h-28 overflow-auto">
                {result.missingNodes.map(item => (
                  <div
                    key={item.nodeType}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-surface-card/80 border border-border-subtle font-mono text-[10px]"
                  >
                    <span className="truncate" title={item.nodeType}>
                      {item.nodeType}
                    </span>
                    {onFocusNodeId && item.nodeIds[0] && (
                      <button
                        type="button"
                        onClick={() => onFocusNodeId(item.nodeIds[0])}
                        className="text-primary-text hover:underline shrink-0 cursor-pointer"
                      >
                        定位 #{item.nodeIds[0]}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {result.connected && result.missingModels.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium text-text-strong">
                本机未检出模型 ({result.missingModels.length})
              </div>
              <div className="space-y-1 max-h-24 overflow-auto">
                {result.missingModels.map(m => (
                  <div
                    key={`${m.nodeId}_${m.modelName}`}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-surface-card/80 border border-border-subtle font-mono text-[10px]"
                  >
                    <span className="truncate" title={m.modelName}>
                      {m.modelName}
                    </span>
                    {onFocusNodeId && (
                      <button
                        type="button"
                        onClick={() => onFocusNodeId(m.nodeId)}
                        className="text-primary-text hover:underline shrink-0 cursor-pointer"
                      >
                        #{m.nodeId}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {runPhase !== 'idle' && (
        <div
          className={`rounded-md border p-2.5 text-[11px] space-y-2 ${
            runPhase === 'error'
              ? 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
              : runPhase === 'done'
              ? 'bg-status-success-soft border-status-success-border text-status-success-text'
              : 'bg-surface-sunken border-border-base text-text-base'
          }`}
        >
          <div className="flex items-start justify-between gap-2 leading-relaxed">
            <div className="flex items-start gap-1.5 min-w-0">
              {runPhase === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : runPhase === 'done' ? (
                <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 shrink-0 mt-0.5 animate-spin text-primary-text" />
              )}
              <span className="break-words">{runPhase === 'error' ? runError : runStatusText}</span>
            </div>
            {isRunning && runProgressPct > 0 && (
              <span className="font-mono tabular-nums text-[10px] font-semibold text-primary-text shrink-0">
                {runProgressPct}%
              </span>
            )}
          </div>

          {isRunning && runProgressPct > 0 && (
            <div className="w-full h-1 rounded-full bg-border-subtle overflow-hidden">
              <div
                className="h-full bg-primary-base transition-all duration-150"
                style={{ width: `${runProgressPct}%` }}
              />
            </div>
          )}

          {capturedOutputs.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              {capturedOutputs.map(item => {
                const kind =
                  item.kind ??
                  (item.mimeType.startsWith('image/')
                    ? 'image'
                    : item.mimeType.startsWith('video/')
                      ? 'video'
                      : item.mimeType.startsWith('audio/')
                        ? 'audio'
                        : 'file');
                const isGif = item.mimeType === 'image/gif';
                const Icon =
                  kind === 'audio'
                    ? Volume2
                    : kind === 'text'
                      ? FileText
                      : kind === 'video'
                        ? Video
                        : kind === 'image'
                          ? ImageIcon
                          : File;
                return (
                  <div
                    key={`${item.nodeId ?? 'node'}_${item.filename}`}
                    className="rounded border border-border-subtle bg-surface-card overflow-hidden"
                  >
                    {kind === 'image' || isGif ? (
                      <img
                        src={item.dataUrl}
                        alt={item.filename}
                        className="w-full h-20 object-cover bg-surface-sunken"
                      />
                    ) : kind === 'video' ? (
                      <video
                        src={item.dataUrl}
                        muted
                        loop
                        playsInline
                        className="w-full h-20 object-cover bg-surface-sunken"
                      />
                    ) : (
                      <div className="w-full h-20 flex items-center justify-center bg-surface-sunken">
                        <Icon className="w-5 h-5 text-text-muted" />
                      </div>
                    )}
                    <div className="px-1.5 py-1 flex items-center gap-1 text-[10px] font-mono text-text-muted truncate">
                      <Icon className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate" title={item.filename}>
                        {item.filename}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
};
