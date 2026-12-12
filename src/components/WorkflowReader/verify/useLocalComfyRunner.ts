/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssetRecord,
  ComfyWorkflowRaw,
  WorkflowAssetRecord
} from '../../../types/workflow';
import { convertComfyWorkflowToApiPrompt } from '../../../lib/parser';
import { buildComfySimulationPlan } from '../../../lib/comfyEngine/comfyGraphAnalyzer';
import {
  createComfyClientId,
  fetchLocalComfyUiOutputArtifact,
  getLocalComfyUiPromptStatus,
  interruptLocalComfyUi,
  queuePromptToLocalComfyUi,
  resolveAssetInlineDataUrl,
  subscribeComfyUiExecutionEvents,
  uploadInputImageToLocalComfyUi,
  verifyWorkflowWithLocalComfyUi,
  type ComfyArtifactKind,
  type ComfyExecutionMode,
  type ComfyExecutionSseEvent,
  type ComfyUiQueuedOutputDescriptor,
  type ComfyUiVerificationPayload,
  type LiveComfyExecutionState
} from '../../../lib/backend/comfyUiClient';

export interface CapturedComfyOutputAsset {
  filename: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  /** Artifact category; images are only one kind. */
  kind?: ComfyArtifactKind;
  /** Inline text for text artifacts. */
  text?: string;
  /** Output node that produced this asset, when known. */
  nodeId?: string;
  /** sim = deterministic placeholder, live = real ComfyUI output. */
  mode?: ComfyExecutionMode;
}

export type ComfyRunPhase =
  | 'idle'
  | 'uploading'
  | 'submitting'
  | 'queued'
  | 'running'
  | 'capturing'
  | 'done'
  | 'error';

export type SimRunSpeed = 0.5 | 1 | 1.5 | 2;

export interface ComfyRunnerController {
  executionMode: ComfyExecutionMode;
  setExecutionMode: (mode: ComfyExecutionMode) => void;
  simSpeed: SimRunSpeed;
  cycleSimSpeed: () => void;
  autoPan: boolean;
  toggleAutoPan: () => void;
  loading: boolean;
  result: ComfyUiVerificationPayload | null;
  runPhase: ComfyRunPhase;
  runStatusText: string;
  runProgressPct: number;
  runError: string;
  capturedOutputs: CapturedComfyOutputAsset[];
  boundInputCount: number;
  isRunning: boolean;
  liveExecutionState: LiveComfyExecutionState | null;
  handleVerify: (overrideMode?: ComfyExecutionMode) => Promise<void>;
  handleStopRun: () => void;
  handleQueueRun: (overrideMode?: ComfyExecutionMode) => Promise<void>;
  handleDismissRun: () => void;
  handleArchiveCapturedOutputs: () => Promise<void>;
}

const POLL_INTERVAL_MS = 1800;
const MAX_WAIT_MS = 180_000;
const MAX_CAPTURED_ARTIFACTS = 8;
const LOAD_IMAGE_NODE_TYPES = new Set(['LoadImage', 'LoadImageMask']);
const EXEC_MODE_STORAGE_KEY = 'flowlens_comfy_exec_mode';

function loadInitialExecutionMode(comfyUiUrl?: string): ComfyExecutionMode {
  try {
    const saved = localStorage.getItem(EXEC_MODE_STORAGE_KEY);
    if (saved === 'sim' || saved === 'live') {
      if (saved === 'live' && !(comfyUiUrl || '').trim()) {
        return 'sim';
      }
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return (comfyUiUrl || '').trim() ? 'live' : 'sim';
}

interface UseLocalComfyRunnerParams {
  raw: ComfyWorkflowRaw;
  comfyUiUrl?: string;
  workflowAssets: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onVerificationChange?: (result: ComfyUiVerificationPayload | null) => void;
  onLiveExecutionChange?: (state: LiveComfyExecutionState | null) => void;
  onOutputsCaptured?: (captured: CapturedComfyOutputAsset[]) => Promise<void> | void;
}

export function useLocalComfyRunner({
  raw,
  comfyUiUrl,
  workflowAssets,
  onVerificationChange,
  onLiveExecutionChange,
  onOutputsCaptured
}: UseLocalComfyRunnerParams): ComfyRunnerController {
  const [executionMode, setExecutionModeState] = useState<ComfyExecutionMode>(() =>
    loadInitialExecutionMode(comfyUiUrl)
  );
  const [simSpeed, setSimSpeed] = useState<SimRunSpeed>(1);
  const [autoPan, setAutoPan] = useState(true);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ComfyUiVerificationPayload | null>(null);
  const [runPhase, setRunPhase] = useState<ComfyRunPhase>('idle');
  const [runStatusText, setRunStatusText] = useState('');
  const [runProgressPct, setRunProgressPct] = useState<number>(0);
  const [runError, setRunError] = useState('');
  const [capturedOutputs, setCapturedOutputs] = useState<CapturedComfyOutputAsset[]>([]);
  const [liveExecutionState, setLiveExecutionState] = useState<LiveComfyExecutionState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activePromptIdRef = useRef<string | undefined>(undefined);
  const activeRunModeRef = useRef<ComfyExecutionMode>(executionMode);
  const clearHighlightTimerRef = useRef<number | null>(null);

  const publishLiveState = useCallback(
    (next: LiveComfyExecutionState | null) => {
      setLiveExecutionState(next);
      onLiveExecutionChange?.(next);
    },
    [onLiveExecutionChange]
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (clearHighlightTimerRef.current !== null) {
        window.clearTimeout(clearHighlightTimerRef.current);
      }
      onLiveExecutionChange?.(null);
    };
  }, [onLiveExecutionChange]);

  const setExecutionMode = useCallback(
    (nextMode: ComfyExecutionMode) => {
      setExecutionModeState(nextMode);
      try {
        localStorage.setItem(EXEC_MODE_STORAGE_KEY, nextMode);
      } catch {
        // Ignore storage errors
      }
      if (runPhase === 'idle' || runPhase === 'done' || runPhase === 'error') {
        setResult(null);
        onVerificationChange?.(null);
        setRunError('');
      }
    },
    [runPhase, onVerificationChange]
  );

  const cycleSimSpeed = useCallback(() => {
    setSimSpeed(prev => {
      if (prev === 0.5) return 1;
      if (prev === 1) return 1.5;
      if (prev === 1.5) return 2;
      return 0.5;
    });
  }, []);

  const toggleAutoPan = useCallback(() => {
    setAutoPan(prev => !prev);
  }, []);

  const boundInputCount = useMemo(() => {
    const loadNodeIds = new Set(
      raw.nodes.filter(n => LOAD_IMAGE_NODE_TYPES.has(n.type)).map(n => String(n.id))
    );
    return workflowAssets.filter(
      ({ link, asset }) =>
        link.nodeId !== undefined &&
        link.nodeId !== null &&
        loadNodeIds.has(String(link.nodeId)) &&
        asset.mimeType?.startsWith('image/')
    ).length;
  }, [raw.nodes, workflowAssets]);

  const prunedNodeIdList = useMemo(() => {
    if (!raw?.nodes?.length) return [] as string[];
    const plan = buildComfySimulationPlan(raw);
    return Array.from(plan.prunedNodeIds);
  }, [raw]);

  const handleVerify = useCallback(
    async (overrideMode?: ComfyExecutionMode) => {
      const targetMode = overrideMode ?? executionMode;
      setLoading(true);
      try {
        const res = await verifyWorkflowWithLocalComfyUi(raw, comfyUiUrl, targetMode);
        setResult(res);
        onVerificationChange?.(res);
      } finally {
        setLoading(false);
      }
    },
    [executionMode, raw, comfyUiUrl, onVerificationChange]
  );

  const handleDismissRun = useCallback(() => {
    if (clearHighlightTimerRef.current !== null) {
      window.clearTimeout(clearHighlightTimerRef.current);
      clearHighlightTimerRef.current = null;
    }
    publishLiveState(null);
    setRunPhase('idle');
    setRunProgressPct(0);
    setRunStatusText('');
    setRunError('');
    setCapturedOutputs([]);
  }, [publishLiveState]);

  const handleStopRun = useCallback(() => {
    const modeToInterrupt = activeRunModeRef.current;
    const promptIdToInterrupt = activePromptIdRef.current;
    abortRef.current?.abort();
    abortRef.current = null;
    activePromptIdRef.current = undefined;
    publishLiveState(null);
    setRunPhase('idle');
    setRunProgressPct(0);
    setRunStatusText(
      modeToInterrupt === 'sim'
        ? '已停止后端模拟运行'
        : '正在向本机 ComfyUI 发送中断信号...'
    );
    void interruptLocalComfyUi(comfyUiUrl, undefined, {
      mode: modeToInterrupt,
      promptId: promptIdToInterrupt
    }).then(res => {
      setRunStatusText(
        res.ok
          ? modeToInterrupt === 'sim'
            ? '已中断后端模拟执行'
            : '已发送中断指令并停止本机任务监听'
          : res.error || '已停止任务监听'
      );
    });
  }, [comfyUiUrl, publishLiveState]);

  const handleArchiveCapturedOutputs = useCallback(async () => {
    if (capturedOutputs.length === 0 || !onOutputsCaptured) return;
    const toArchive = capturedOutputs;
    // Clear first so a rapid double-click cannot archive the same images twice.
    setCapturedOutputs([]);
    await onOutputsCaptured(toArchive);
    setRunStatusText(`已将 ${toArchive.length} 个输出归档到「素材关联」`);
  }, [capturedOutputs, onOutputsCaptured]);

  const handleQueueRun = useCallback(
    async (overrideMode?: ComfyExecutionMode) => {
      const targetMode = overrideMode ?? executionMode;
      activeRunModeRef.current = targetMode;

      if (clearHighlightTimerRef.current !== null) {
        window.clearTimeout(clearHighlightTimerRef.current);
        clearHighlightTimerRef.current = null;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      activePromptIdRef.current = undefined;

      setCapturedOutputs([]);
      setRunError('');
      setRunProgressPct(0);
      publishLiveState(null);

      try {
        const { prompt } = convertComfyWorkflowToApiPrompt(raw);
        if (Object.keys(prompt).length === 0) {
          setRunPhase('error');
          setRunError('当前工作流暂无可执行节点，无法推送运行。');
          return;
        }

        const loadNodeTypeMap = new Map(raw.nodes.map(n => [String(n.id), n.type]));
        const boundInputUploads = workflowAssets.filter(({ link, asset }) => {
          if (link.nodeId === undefined || link.nodeId === null) return false;
          const nId = String(link.nodeId);
          const nodeType = loadNodeTypeMap.get(nId);
          return (
            Boolean(nodeType && LOAD_IMAGE_NODE_TYPES.has(nodeType)) &&
            Boolean(prompt[nId]) &&
            asset.mimeType?.startsWith('image/') &&
            Boolean(asset.dataUrl)
          );
        });

        if (boundInputUploads.length > 0) {
          setRunPhase('uploading');
          setRunStatusText(
            targetMode === 'sim'
              ? `正在同步 ${boundInputUploads.length} 张绑定底图至模拟环境...`
              : `正在同步 ${boundInputUploads.length} 张绑定输入底图至 ComfyUI...`
          );
          for (const { link, asset } of boundInputUploads) {
            if (controller.signal.aborted) return;
            const nId = String(link.nodeId);
            const inlineDataUrl = await resolveAssetInlineDataUrl(asset.dataUrl, controller.signal);
            const uploaded = await uploadInputImageToLocalComfyUi({
              filename: asset.name || `flowlens_${nId}.png`,
              dataUrl: inlineDataUrl,
              comfyUrl: comfyUiUrl,
              mode: targetMode,
              signal: controller.signal
            });
            if (!uploaded.ok || !uploaded.comfyRef) {
              setRunPhase('error');
              setRunError(uploaded.error || `节点 #${nId} 输入底图上传失败`);
              return;
            }
            prompt[nId].inputs.image = uploaded.comfyRef;
          }
        }

        setRunPhase('submitting');
        setRunStatusText(
          targetMode === 'sim'
            ? '正在建立 WS 事件流并提交后端模拟队列...'
            : '正在建立 WS 实时事件通道并推送 API Prompt...'
        );

        const clientId = createComfyClientId();
        const completedSet = new Set<string>();
        const cachedSet = new Set<string>();
        const sseOutputs: ComfyUiQueuedOutputDescriptor[] = [];
        let activeNodeId: string | null = null;
        let samplerPct = 0;
        let sseDone = false;
        let sseErrorMsg: string | null = null;
        let currentPhase: ComfyRunPhase = 'queued';
        let activePromptId: string | undefined;

        const emitLiveState = (statusText?: string, phaseOverride?: ComfyRunPhase) => {
          const effectivePhase = phaseOverride ?? currentPhase;
          if (effectivePhase === 'idle') {
            publishLiveState(null);
            return;
          }
          publishLiveState({
            mode: targetMode,
            promptId: activePromptId,
            phase: effectivePhase,
            activeNodeId,
            completedNodeIds: Array.from(completedSet),
            cachedNodeIds: Array.from(cachedSet),
            prunedNodeIds: prunedNodeIdList,
            samplerProgress: samplerPct,
            statusText
          });
        };

        const handleWsOrSseEvent = (ev: ComfyExecutionSseEvent) => {
          if (controller.signal.aborted) return;
          if (ev.event === 'execution_start') {
            currentPhase = 'running';
            setRunPhase('running');
            const label = targetMode === 'sim' ? '后端模拟引擎已开始执行...' : '本机 ComfyUI 已开始执行...';
            setRunStatusText(label);
            emitLiveState(label, 'running');
            return;
          }
          if (ev.event === 'execution_cached') {
            for (const nId of ev.nodes) {
              completedSet.add(nId);
              cachedSet.add(nId);
            }
            emitLiveState('命中节点缓存');
            return;
          }
          if (ev.event === 'executing') {
            if (activeNodeId && activeNodeId !== ev.nodeId) completedSet.add(activeNodeId);
            activeNodeId = ev.nodeId;
            samplerPct = 0;
            setRunProgressPct(0);
            if (ev.nodeId) {
              currentPhase = 'running';
              const targetNode = raw.nodes.find(n => String(n.id) === ev.nodeId);
              const nodeLabel = targetNode?.title || targetNode?.type || `#${ev.nodeId}`;
              const prefix = targetMode === 'sim' ? '[模拟] ' : '';
              const statusLine = `${prefix}正在运行节点 #${ev.nodeId} (${nodeLabel})`;
              setRunPhase('running');
              setRunStatusText(statusLine);
              emitLiveState(statusLine, 'running');
            } else {
              currentPhase = 'capturing';
              setRunPhase('capturing');
              setRunStatusText('推理执行完成，正在汇总输出文件...');
              emitLiveState('执行完成', 'capturing');
              sseDone = true;
            }
            return;
          }
          if (ev.event === 'progress') {
            const pct = Math.min(100, Math.max(0, Math.round((ev.value / Math.max(1, ev.max)) * 100)));
            samplerPct = pct;
            setRunProgressPct(pct);
            if (ev.nodeId) activeNodeId = ev.nodeId;
            emitLiveState(`采样进度 ${pct}% (${ev.value}/${ev.max})`);
            return;
          }
          if (ev.event === 'executed') {
            if (ev.nodeId) completedSet.add(ev.nodeId);
            for (const item of ev.outputs) {
              sseOutputs.push({ ...item, nodeId: item.nodeId ?? ev.nodeId });
            }
            emitLiveState();
            return;
          }
          if (ev.event === 'completed') {
            if (activeNodeId) {
              completedSet.add(activeNodeId);
              activeNodeId = null;
            }
            currentPhase = 'done';
            emitLiveState('执行完成', 'done');
            sseDone = true;
            return;
          }
          if (ev.event === 'error') {
            sseErrorMsg = ev.message || 'ComfyUI 节点执行错误';
            sseDone = true;
          }
        };

        const queued = await queuePromptToLocalComfyUi(prompt, comfyUiUrl, controller.signal, clientId, {
          mode: targetMode,
          speed: targetMode === 'sim' ? simSpeed : undefined,
          useCache: false
        });
        if (!queued.ok || !queued.promptId) {
          setRunPhase('error');
          setRunError(queued.error || '推送运行任务失败');
          publishLiveState(null);
          return;
        }

        const promptId = queued.promptId;
        activePromptId = promptId;
        activePromptIdRef.current = promptId;

        const streamAbortController = new AbortController();
        controller.signal.addEventListener('abort', () => streamAbortController.abort(), { once: true });

        void subscribeComfyUiExecutionEvents({
          clientId,
          promptId,
          comfyUrl: comfyUiUrl,
          mode: targetMode,
          signal: streamAbortController.signal,
          onEvent: handleWsOrSseEvent
        });

        currentPhase = 'queued';
        setRunPhase('queued');
        const queuedText =
          targetMode === 'sim'
            ? `模拟任务已入队 (#${promptId.slice(0, 10)})，WS 实时推送中...`
            : `已入队 (#${promptId.slice(0, 8)})，WS 实时监听执行状态...`;
        setRunStatusText(queuedText);
        emitLiveState(queuedText, 'queued');

        let completedOutputs: ComfyUiQueuedOutputDescriptor[] | null = null;
        let unknownStreaks = 0;
        const startedAt = Date.now();
        const pollInterval = targetMode === 'sim' ? 450 : POLL_INTERVAL_MS;

        while (!controller.signal.aborted && Date.now() - startedAt < MAX_WAIT_MS) {
          if (sseErrorMsg) {
            setRunPhase('error');
            setRunError(sseErrorMsg);
            streamAbortController.abort();
            publishLiveState(null);
            return;
          }

          if (sseDone) {
            const finalSt = await getLocalComfyUiPromptStatus(
              promptId,
              comfyUiUrl,
              controller.signal,
              targetMode
            );
            if (finalSt.ok && finalSt.status === 'error') {
              setRunPhase('error');
              setRunError(finalSt.error || 'ComfyUI 执行失败');
              streamAbortController.abort();
              publishLiveState(null);
              return;
            }
            completedOutputs = finalSt.ok && finalSt.outputs.length > 0 ? finalSt.outputs : sseOutputs;
            break;
          }

          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(() => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve();
            }, pollInterval);
            const onAbort = () => {
              window.clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            };
            controller.signal.addEventListener('abort', onAbort, { once: true });
          });

          if (sseDone || sseErrorMsg) continue;

          const st = await getLocalComfyUiPromptStatus(
            promptId,
            comfyUiUrl,
            controller.signal,
            targetMode
          );
          if (controller.signal.aborted) return;

          if (!st.ok) {
            setRunPhase('error');
            setRunError(st.error || '查询运行状态失败');
            streamAbortController.abort();
            publishLiveState(null);
            return;
          }
          if (st.status === 'error') {
            setRunPhase('error');
            setRunError(st.error || 'ComfyUI 执行过程中发生错误');
            streamAbortController.abort();
            publishLiveState(null);
            return;
          }
          if (st.status === 'completed') {
            completedOutputs = st.outputs.length > 0 ? st.outputs : sseOutputs;
            break;
          }
          if (st.status === 'running') {
            unknownStreaks = 0;
            setRunPhase(prev => (prev === 'queued' ? 'running' : prev));
          } else if (st.status === 'queued') {
            unknownStreaks = 0;
            setRunPhase('queued');
            setRunStatusText(st.queuePosition ? `队列排队中（第 ${st.queuePosition} 位）...` : '队列等待执行中...');
          } else {
            unknownStreaks += 1;
            if (unknownStreaks >= 8) {
              setRunPhase('error');
              setRunError('任务未出现在执行队列或历史记录中，请检查服务端状态。');
              streamAbortController.abort();
              publishLiveState(null);
              return;
            }
          }
        }

        streamAbortController.abort();

        if (!completedOutputs) {
          setRunPhase('error');
          setRunError('等待运行超时，请检查 ComfyUI 服务进度。');
          publishLiveState(null);
          return;
        }

        if (completedOutputs.length === 0) {
          setRunPhase('done');
          setRunProgressPct(100);
          setRunStatusText(
            targetMode === 'sim'
              ? '模拟运行已完成（工作流无输出节点）。'
              : '运行已完成，但当前工作流未产出可回流的输出文件。'
          );
          emitLiveState('运行完成', 'done');
          clearHighlightTimerRef.current = window.setTimeout(() => publishLiveState(null), 2400);
          return;
        }

        setRunPhase('capturing');
        const uniqueMap = new Map<string, ComfyUiQueuedOutputDescriptor>();
        for (const o of completedOutputs) {
          uniqueMap.set(`${o.nodeId ?? ''}:${o.kind ?? ''}:${o.type}:${o.subfolder}:${o.filename}`, o);
        }
        const deduped = Array.from(uniqueMap.values());
        const prioritized = [
          ...deduped.filter(o => o.type === 'output'),
          ...deduped.filter(o => o.type !== 'output')
        ].slice(0, MAX_CAPTURED_ARTIFACTS);
        setRunStatusText(`正在回流 ${prioritized.length} 个运行输出...`);

        const downloaded: CapturedComfyOutputAsset[] = [];
        for (const item of prioritized) {
          if (controller.signal.aborted) return;
          const asset = await fetchLocalComfyUiOutputArtifact(
            item,
            comfyUiUrl,
            controller.signal,
            targetMode
          );
          if (asset.dataUrl) {
            downloaded.push({ ...asset, mode: targetMode });
          }
        }

        setCapturedOutputs(downloaded);
        if (targetMode === 'live' && downloaded.length > 0 && onOutputsCaptured) {
          await onOutputsCaptured(downloaded);
        }
        setRunPhase('done');
        setRunProgressPct(100);
        setRunStatusText(
          targetMode === 'sim'
            ? `后端模拟运行完成 · 已生成 ${downloaded.length} 个模拟占位输出`
            : downloaded.length > 0
            ? `已完成真实运行并自动归档 ${downloaded.length} 个输出到「素材关联」`
            : '真实运行完成，但未获取到有效输出数据。'
        );
        emitLiveState('运行完成', 'done');

        clearHighlightTimerRef.current = window.setTimeout(() => publishLiveState(null), 2600);
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        setRunPhase('error');
        setRunError(err instanceof Error ? err.message : '工作流运行失败');
        publishLiveState(null);
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        activePromptIdRef.current = undefined;
      }
    },
    [
      executionMode,
      raw,
      workflowAssets,
      comfyUiUrl,
      simSpeed,
      prunedNodeIdList,
      publishLiveState,
      onOutputsCaptured
    ]
  );

  const isRunning =
    runPhase === 'uploading' ||
    runPhase === 'submitting' ||
    runPhase === 'queued' ||
    runPhase === 'running' ||
    runPhase === 'capturing';

  return {
    executionMode,
    setExecutionMode,
    simSpeed,
    cycleSimSpeed,
    autoPan,
    toggleAutoPan,
    loading,
    result,
    runPhase,
    runStatusText,
    runProgressPct,
    runError,
    capturedOutputs,
    boundInputCount,
    isRunning,
    liveExecutionState,
    handleVerify,
    handleStopRun,
    handleQueueRun,
    handleDismissRun,
    handleArchiveCapturedOutputs
  };
}
