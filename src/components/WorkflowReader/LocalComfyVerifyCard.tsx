/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Activity, BookmarkPlus, Play, Radio, RefreshCw, Settings, Square } from 'lucide-react';
import type { AssetRecord, ComfyWorkflowRaw, WorkflowAssetRecord } from '../../types/workflow';
import { openWorkspaceSettings } from '../../lib/preferences';
import type { ComfyUiVerificationPayload, LiveComfyExecutionState } from '../../lib/backend/comfyUiClient';
import {
  CapturedComfyOutputAsset,
  type ComfyRunnerController,
  useLocalComfyRunner
} from './verify/useLocalComfyRunner';
import { VerifyResultBanner } from './verify/VerifyResultBanner';

export type { CapturedComfyOutputAsset, ComfyRunnerController };

interface LocalComfyVerifyCardProps {
  raw: ComfyWorkflowRaw;
  comfyUiUrl?: string;
  workflowAssets?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onFocusNodeId?: (nodeId: string) => void;
  onVerificationChange?: (result: ComfyUiVerificationPayload | null) => void;
  onLiveExecutionChange?: (state: LiveComfyExecutionState | null) => void;
  onOutputsCaptured?: (captured: CapturedComfyOutputAsset[]) => Promise<void> | void;
  runner?: ComfyRunnerController;
}

export const LocalComfyVerifyCard: React.FC<LocalComfyVerifyCardProps> = ({
  raw,
  comfyUiUrl,
  workflowAssets = [],
  onFocusNodeId,
  onVerificationChange,
  onLiveExecutionChange,
  onOutputsCaptured,
  runner: externalRunner
}) => {
  const internalRunner = useLocalComfyRunner({
    raw,
    comfyUiUrl,
    workflowAssets,
    onVerificationChange,
    onLiveExecutionChange,
    onOutputsCaptured
  });
  const runner = externalRunner ?? internalRunner;

  return (
    <div className="space-y-2 pt-3 border-t border-border-subtle">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-text-muted">ComfyUI 运行与环境核验</span>
            <div className="flex items-center p-0.5 rounded bg-surface-sunken border border-border-subtle text-[10px]">
              <button
                type="button"
                disabled={runner.isRunning}
                onClick={() => runner.setExecutionMode('sim')}
                className={`px-1.5 py-0.5 rounded-sm inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
                  runner.executionMode === 'sim'
                    ? 'bg-surface-card text-text-strong font-medium shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                <Activity className="w-2.5 h-2.5 text-primary-text" />
                <span>模拟</span>
              </button>
              <button
                type="button"
                disabled={runner.isRunning}
                onClick={() => runner.setExecutionMode('live')}
                className={`px-1.5 py-0.5 rounded-sm inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
                  runner.executionMode === 'live'
                    ? 'bg-surface-card text-text-strong font-medium shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                <Radio className="w-2.5 h-2.5 text-status-success-text" />
                <span>真实</span>
              </button>
            </div>
          </div>
          {runner.boundInputCount > 0 && (
            <div className="text-[10px] text-text-subtle mt-0.5">
              已关联 {runner.boundInputCount} 个 LoadImage 底图，运行时自动上传同步
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {runner.executionMode === 'live' && (
            <button
              type="button"
              onClick={() => openWorkspaceSettings('assistant')}
              className="h-6 px-1.5 rounded text-[11px] text-text-subtle hover:text-text-strong hover:bg-state-hover inline-flex items-center gap-1 transition-colors cursor-pointer"
              title="配置本机 ComfyUI 服务地址"
            >
              <Settings className="w-3 h-3" />
              <span>地址</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void runner.handleVerify()}
            disabled={runner.loading || runner.isRunning}
            className="h-6 px-2 rounded bg-surface-card hover:bg-state-hover border border-border-base text-[11px] font-medium text-text-strong inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${runner.loading ? 'animate-spin' : ''}`} />
            <span>{runner.loading ? '核验中...' : '核验环境'}</span>
          </button>
          {runner.isRunning ? (
            <button
              type="button"
              onClick={runner.handleStopRun}
              className="h-6 px-2 rounded bg-status-danger-soft hover:opacity-90 border border-status-danger-border text-[11px] font-medium text-status-danger-text inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>中断执行</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void runner.handleQueueRun()}
              disabled={runner.loading || raw.nodes.length === 0}
              className="h-6 px-2 rounded bg-primary-soft hover:opacity-90 border border-primary-border text-[11px] font-medium text-primary-text inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
              title={
                runner.executionMode === 'sim'
                  ? '提交至后端模拟 ComfyUI 运行并在画布实时追踪'
                  : '将当前参数与输入底图推送至本机 ComfyUI 队列执行，并在画布实时追踪'
              }
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              <span>{runner.executionMode === 'sim' ? '模拟试跑' : '推送试跑'}</span>
            </button>
          )}
        </div>
      </div>

      <VerifyResultBanner
        result={runner.result}
        runPhase={runner.runPhase}
        runStatusText={runner.runStatusText}
        runProgressPct={runner.runProgressPct}
        runError={runner.runError}
        isRunning={runner.isRunning}
        capturedOutputs={runner.capturedOutputs}
        onFocusNodeId={onFocusNodeId}
      />

      {runner.executionMode === 'sim' && runner.capturedOutputs.length > 0 && runner.runPhase === 'done' && (
        <button
          type="button"
          onClick={() => void runner.handleArchiveCapturedOutputs()}
          className="w-full h-7 rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-[11px] font-medium text-text-base hover:text-text-strong inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <BookmarkPlus className="w-3.5 h-3.5 text-primary-text" />
          <span>将本次模拟结果归档至「素材关联」</span>
        </button>
      )}
    </div>
  );
};
