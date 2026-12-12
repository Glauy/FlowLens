/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  File,
  FileText,
  Maximize2,
  Pause,
  Play,
  Plus,
  Video as VideoIcon,
  Volume2
} from 'lucide-react';
import type { AssetRecord, ComfyNode } from '../../../types/workflow';
import { getSlotColor } from '../../../utils/theme';

interface RerouteNodeViewProps {
  idStr: string;
  node: ComfyNode;
  position: { x: number; y: number };
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed: boolean;
  onMouseDown: (e: React.MouseEvent, nodeId: string) => void;
  onSelect: (nodeId: string, isShift: boolean) => void;
  onDoubleClick: (nodeId: string) => void;
}

export const RerouteNodeView: React.FC<RerouteNodeViewProps> = ({
  idStr,
  node,
  position,
  isSelected,
  isUpstream,
  isDownstream,
  isDimmed,
  onMouseDown,
  onSelect,
  onDoubleClick
}) => {
  const isLit = isSelected || isUpstream || isDownstream;
  return (
    <div
      className={`absolute rounded-full cursor-move transition-[border-color,box-shadow,opacity] select-none flex items-center justify-center border ${
        isDimmed ? 'opacity-20 hover:opacity-80' : ''
      } ${
        isSelected
          ? 'ring-2 ring-primary-text border-primary-border bg-primary-soft shadow-[var(--canvas-node-shadow-active)]'
          : isLit
          ? 'ring-2 ring-status-info-text border-status-info-border bg-[var(--canvas-node-bg)] shadow-[var(--canvas-node-shadow-active)]'
          : 'border-[var(--canvas-node-border)] bg-[var(--canvas-node-bg)] hover:border-border-strong shadow-[var(--canvas-node-shadow)]'
      }`}
      style={{
        left: Math.round(position.x),
        top: Math.round(position.y),
        width: 80,
        height: 36,
        borderWidth: 'var(--canvas-lod-border-w, 1px)'
      }}
      onMouseDown={e => onMouseDown(e, idStr)}
      onClick={e => {
        e.stopPropagation();
        onSelect(idStr, e.shiftKey);
      }}
      onDoubleClick={e => {
        e.stopPropagation();
        onDoubleClick(idStr);
      }}
    >
      <div
        className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full ring-2 ring-[var(--canvas-node-bg)] shadow-[0_0_0_1px_rgba(15,23,42,0.18)]"
        style={{ backgroundColor: getSlotColor(node.inputs?.[0]?.type || 'ANY') }}
      />
      <span className="text-[10px] font-mono font-medium text-text-muted">Reroute</span>
      <div
        className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full ring-2 ring-[var(--canvas-node-bg)] shadow-[0_0_0_1px_rgba(15,23,42,0.18)]"
        style={{ backgroundColor: getSlotColor(node.outputs?.[0]?.type || 'ANY') }}
      />
    </div>
  );
};

interface NodeAssetPreviewProps {
  node: ComfyNode;
  matchedAsset: AssetRecord | null;
  explicitBoundAsset: AssetRecord | null;
  isMediaNode: boolean;
  isOutputNode?: boolean;
  runOutputLabel?: string;
  hasDividerAbove: boolean;
  onBindAsset?: (node: ComfyNode) => void;
  onPreviewAsset?: (asset: AssetRecord) => void;
}

function decodeTextDataUrl(dataUrl: string): string {
  if (!dataUrl.startsWith('data:')) return '';
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return '';
  const meta = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  try {
    return meta.includes(';base64') ? atob(payload) : decodeURIComponent(payload);
  } catch {
    return '';
  }
}

export const NodeAssetPreview: React.FC<NodeAssetPreviewProps> = ({
  node,
  matchedAsset,
  explicitBoundAsset,
  isMediaNode,
  isOutputNode = false,
  runOutputLabel,
  hasDividerAbove,
  onBindAsset,
  onPreviewAsset
}) => {
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) audioRef.current.pause();
    };
  }, []);

  if (!matchedAsset) {
    if (!isMediaNode) return null;
    if (isOutputNode) {
      return (
        <div
          className={`${hasDividerAbove ? 'mt-2' : ''} border border-dashed border-border-base bg-surface-sunken rounded-md p-2.5 flex flex-col items-center justify-center text-center`}
          title="模拟占位或真实运行结果会自动显示在这里"
        >
          <div className="flex items-center gap-1.5 text-text-muted mb-0.5">
            <Play className="w-3 h-3 text-primary-text" />
            <span className="text-[10px] font-semibold">运行后在此显示输出</span>
          </div>
          <span className="text-[9px] text-text-subtle">模拟占位或真实结果</span>
        </div>
      );
    }
    return (
      <div
        onClick={e => {
          e.stopPropagation();
          onBindAsset?.(node);
        }}
        className={`${hasDividerAbove ? 'mt-2' : ''} border border-dashed border-border-base hover:border-primary-border bg-surface-sunken hover:bg-primary-soft rounded-md p-2.5 flex flex-col items-center justify-center text-center transition-colors cursor-pointer group/upload`}
        title="为此节点关联或上传素材"
      >
        <div className="flex items-center gap-1.5 text-text-muted group-hover/upload:text-primary-text mb-0.5">
          <Plus className="w-3 h-3 text-primary-text" />
          <span className="text-[10px] font-semibold">关联或上传素材</span>
        </div>
        <span className="text-[9px] text-text-subtle">图片 / 视频 / 音频</span>
      </div>
    );
  }

  return (
    <div className={hasDividerAbove ? 'mt-2 pt-2 border-t border-border-subtle' : ''}>
      {(matchedAsset.mimeType.startsWith('image/') ||
        ['cover', 'showcase', 'input', 'reference', 'output', 'comparison'].includes(matchedAsset.type)) && (
        <div
          className="relative rounded-md overflow-hidden border border-border-base bg-surface-sunken group/img cursor-pointer"
          onClick={e => {
            e.stopPropagation();
            onPreviewAsset?.(matchedAsset);
          }}
          title={
            runOutputLabel?.startsWith('模拟')
              ? '模拟模式不执行真实推理，此图为确定性占位预览；真实结果请切换到「真实」'
              : '点击查看高精原图'
          }
        >
          <img
            src={matchedAsset.dataUrl}
            alt={matchedAsset.name}
            className="w-full h-36 object-cover group-hover/img:scale-105 transition-transform duration-300"
          />
          {runOutputLabel && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-surface-popover/95 text-text-strong border border-border-base z-10 select-none">
              {runOutputLabel}
            </span>
          )}
          {explicitBoundAsset && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-status-success-base text-status-success-on flex items-center gap-1 z-10 select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-status-success-on" />
              <span>已绑定显示</span>
            </span>
          )}
          <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover/img:opacity-100 transition-opacity flex items-end justify-between p-2">
            <div className="min-w-0 pr-1">
              <span className="text-[10px] text-text-on-media truncate block font-medium">
                {matchedAsset.name}
              </span>
              {explicitBoundAsset && (
                <span className="text-[9px] text-text-on-media-muted font-mono">专属绑定素材</span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={e => {
                  e.stopPropagation();
                  onBindAsset?.(node);
                }}
                className="text-[10px] text-text-base hover:text-text-strong bg-surface-popover border border-border-base hover:bg-state-hover px-1.5 py-0.5 rounded-sm transition-colors cursor-pointer"
                title="更换此节点绑定的素材"
              >
                更换
              </button>
              <span className="text-[10px] text-primary-text font-mono flex items-center gap-0.5 bg-surface-sunken border border-border-base px-1.5 py-0.5 rounded-sm">
                <Maximize2 className="w-2.5 h-2.5" /> 放大
              </span>
            </div>
          </div>
        </div>
      )}

      {(matchedAsset.type === 'text' || matchedAsset.mimeType.startsWith('text/')) && (
        <div className="p-2.5 bg-surface-sunken rounded-md border border-border-base space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-text-strong">
            <FileText className="w-3 h-3 text-primary-text shrink-0" />
            <span className="truncate">{matchedAsset.name}</span>
            {runOutputLabel && (
              <span className="ml-auto shrink-0 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-surface-popover text-text-strong border border-border-base">
                {runOutputLabel}
              </span>
            )}
          </div>
          <pre className="max-h-24 overflow-hidden whitespace-pre-wrap break-words text-[10px] leading-relaxed text-text-muted font-mono">
            {decodeTextDataUrl(matchedAsset.dataUrl) || '（空文本）'}
          </pre>
        </div>
      )}

      {matchedAsset.type !== 'text' &&
        (matchedAsset.type === 'attachment' ||
          matchedAsset.mimeType === 'application/octet-stream' ||
          matchedAsset.mimeType === 'application/json') && (
        <div className="p-2.5 bg-surface-sunken rounded-md border border-border-base flex items-center gap-2">
          <File className="w-4 h-4 text-text-muted shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold text-text-strong truncate">
              {matchedAsset.name}
            </div>
            <div className="text-[9px] text-text-subtle font-mono truncate">
              {matchedAsset.mimeType || 'application/octet-stream'}
            </div>
          </div>
          {runOutputLabel && (
            <span className="shrink-0 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-surface-popover text-text-strong border border-border-base">
              {runOutputLabel}
            </span>
          )}
        </div>
      )}

      {(matchedAsset.type === 'audio' || matchedAsset.mimeType.startsWith('audio/')) && (
        <div
          className="p-2.5 bg-surface-sunken rounded-md border border-border-base flex items-center justify-between gap-2"
          onClick={e => e.stopPropagation()}
        >
          <audio
            ref={audioRef}
            src={matchedAsset.dataUrl}
            onEnded={() => setIsPlayingAudio(false)}
            onPause={() => setIsPlayingAudio(false)}
            onPlay={() => setIsPlayingAudio(true)}
          />
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => {
                if (audioRef.current) {
                  if (isPlayingAudio) audioRef.current.pause();
                  else audioRef.current.play().catch(() => setIsPlayingAudio(false));
                }
              }}
              className="w-7 h-7 rounded-full bg-primary-base hover:bg-primary-hover text-text-on-primary flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <div className="text-[10px] font-semibold text-text-strong truncate">{matchedAsset.name}</div>
                {runOutputLabel && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-surface-popover text-text-strong border border-border-base">
                    {runOutputLabel}
                  </span>
                )}
              </div>
              <div className="text-[9px] text-text-muted flex items-center gap-1">
                <Volume2 className="w-2.5 h-2.5 text-primary-text" />
                <span>{isPlayingAudio ? '播放中...' : '音频素材采样'}</span>
              </div>
            </div>
          </div>
          {isPlayingAudio && (
            <div className="flex items-center gap-0.5 shrink-0">
              <span className="w-1 h-3 bg-primary-text rounded-sm" />
              <span className="w-1 h-4 bg-primary-text rounded-sm" />
              <span className="w-1 h-2 bg-primary-text rounded-sm" />
            </div>
          )}
        </div>
      )}

      {(matchedAsset.type === 'video' || matchedAsset.mimeType.startsWith('video/')) && (
        <div
          className="relative rounded-md overflow-hidden border border-border-base bg-surface-media group/vid cursor-pointer"
          onClick={e => {
            e.stopPropagation();
            onPreviewAsset?.(matchedAsset);
          }}
          title="点击全屏播放高清视频"
        >
          <video
            src={matchedAsset.dataUrl}
            muted
            loop
            playsInline
            className="w-full h-36 object-contain"
            onMouseEnter={e => {
              try {
                (e.target as HTMLVideoElement).play();
              } catch {}
            }}
            onMouseLeave={e => {
              try {
                const v = e.target as HTMLVideoElement;
                v.pause();
                v.currentTime = 0;
              } catch {}
            }}
          />
          <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-sm bg-media-scrim text-[9px] text-text-on-media font-mono flex items-center gap-1 border border-border-on-media">
            <VideoIcon className="w-2.5 h-2.5 text-text-on-media-muted" />
            <span>视频</span>
          </div>
          {runOutputLabel && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold bg-surface-popover/95 text-text-strong border border-border-base z-10 select-none">
              {runOutputLabel}
            </span>
          )}
          <div className="absolute inset-0 bg-media-scrim opacity-0 group-hover/vid:opacity-100 flex items-center justify-center transition-opacity pointer-events-none">
            <span className="text-[10px] text-primary-text font-mono flex items-center gap-1 bg-surface-popover border border-border-strong px-2 py-1 rounded-md">
              <Maximize2 className="w-3 h-3" /> 全屏播放
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
