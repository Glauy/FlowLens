/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { ComfyWorkflowRaw } from '../../../../src/types/workflow.ts';
import type {
  ComfyArtifactKind,
  ComfyInterruptResult,
  ComfyObjectInfoSummaryPayload,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiQueuedOutputDescriptor,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload,
  ComfyUploadImageResult
} from '../../../../src/lib/backend/comfyProtocol.ts';
import type {
  ComfyEventSubscriptionOptions,
  ComfyHttpActionResult,
  ComfyOutputBinaryResult,
  IComfyUiGateway
} from '../gatewayInterface.ts';
import {
  SAFE_CLIENT_ID_RE,
  SAFE_PROMPT_ID_RE,
  inferComfyArtifactKind,
  sanitizeComfyOutputParams,
  sanitizeUploadImageInput
} from '../urlValidation.ts';
import { SimComfyEventBus } from './simEventBus.ts';
import { buildSimExecutionPlan, type PlannedSimNode, type SimApiPromptNode } from './simGraphPlanner.ts';
import { renderSimulatedOutputPng } from './simPngRenderer.ts';
import { renderSimulatedOutputWav } from './simWavRenderer.ts';
import { renderSimulatedOutputGif } from './simGifRenderer.ts';

interface StoredSimArtifact {
  mimeType: string;
  kind: ComfyArtifactKind;
  buffer: Buffer;
}

interface SimPromptJob {
  promptId: string;
  clientId: string;
  number: number;
  speed: number;
  useCache: boolean;
  plan: ReturnType<typeof buildSimExecutionPlan>;
  status: 'queued' | 'running' | 'completed' | 'error';
  outputs: ComfyUiQueuedOutputDescriptor[];
  error?: string;
  aborted: boolean;
}

const SIM_BASE_URL = 'sim://flowlens-comfy-runtime';
const MAX_STORED_ARTIFACTS = 64;
const MAX_PROMPT_HISTORY = 32;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function classifySimOutputArtifact(classType: string): {
  kind: ComfyArtifactKind;
  extension: string;
  mimeType: string;
} {
  const type = classType.toLowerCase();
  if (type.includes('audio')) {
    return { kind: 'audio', extension: 'wav', mimeType: 'audio/wav' };
  }
  if (
    type.includes('video') ||
    type.includes('videocombine') ||
    type.includes('animatediff') ||
    type.includes('animatedwebp') ||
    type.includes('gif')
  ) {
    return { kind: 'video', extension: 'gif', mimeType: 'image/gif' };
  }
  if (type.includes('text')) {
    return { kind: 'text', extension: 'txt', mimeType: 'text/plain' };
  }
  if (type.includes('latent')) {
    return { kind: 'latent', extension: 'json', mimeType: 'application/json' };
  }
  if (type.includes('image') || type.includes('save') || type.includes('preview')) {
    return { kind: 'image', extension: 'png', mimeType: 'image/png' };
  }
  return { kind: 'file', extension: 'json', mimeType: 'application/json' };
}

function setBoundedMap<K, V>(map: Map<K, V>, key: K, val: V, maxSize: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

function sleepAbortable(ms: number, job: SimPromptJob): Promise<boolean> {
  if (job.aborted) return Promise.resolve(false);
  return new Promise<boolean>(resolve => {
    const timer = setTimeout(() => resolve(!job.aborted), Math.max(25, ms));
    // Polling aborted fast check is unnecessary; interrupt only toggles flag and resolves cleanly via interval check on next tick if short,
    // or we attach a wake hook on the job for instant abort response.
    void timer;
  });
}

/**
 * Backend ComfyUI Simulation Gateway (`IComfyUiGateway`).
 * Emulates ComfyUI's real HTTP (`/prompt`, `/upload/image`, `/history`, `/queue`, `/view`, `/interrupt`)
 * and WebSocket (`status`, `execution_start`, `execution_cached`, `executing`, `progress`, `executed`, `execution_success`)
 * protocols 1:1 in-process so Live and Simulated canvas runs share one unified dimension.
 */
export class SimulatedComfyUiGateway implements IComfyUiGateway {
  private readonly eventBus = new SimComfyEventBus();
  private readonly inputImages = new Map<string, StoredSimArtifact>();
  private readonly outputArtifacts = new Map<string, StoredSimArtifact>();
  private readonly jobs = new Map<string, SimPromptJob>();
  private readonly pendingQueue: SimPromptJob[] = [];
  private readonly completedNodeHashes = new Map<string, ComfyUiQueuedOutputDescriptor[]>();

  private activeJob: SimPromptJob | null = null;
  private isProcessingQueue = false;
  private promptCounter = 0;

  async probeStatus(): Promise<ComfyUiStatusPayload> {
    return {
      connected: true,
      mode: 'sim',
      baseUrl: SIM_BASE_URL,
      allowCustomComfyUrl: true,
      installedNodeCount: 128,
      installedModelCounts: {
        checkpoints: 1,
        loras: 1,
        vae: 1,
        controlnet: 1
      },
      deviceSummary: 'FlowLens 后端模拟引擎 (Virtual GPU · ComfyUI WS 协议)',
      comfyVersion: 'sim-0.3.14'
    };
  }

  async getObjectInfoSummary(): Promise<ComfyHttpActionResult<ComfyObjectInfoSummaryPayload>> {
    return {
      statusCode: 200,
      payload: {
        connected: true,
        mode: 'sim',
        baseUrl: SIM_BASE_URL,
        totalNodeCount: 12,
        categories: ['loaders', 'conditioning', 'latent', 'sampling', 'image', 'audio', 'video', 'text'],
        nodes: [
          { name: 'CheckpointLoaderSimple', displayName: 'Load Checkpoint', category: 'loaders' },
          { name: 'LoraLoader', displayName: 'Load LoRA', category: 'loaders' },
          { name: 'CLIPTextEncode', displayName: 'CLIP Text Encode (Prompt)', category: 'conditioning' },
          { name: 'EmptyLatentImage', displayName: 'Empty Latent Image', category: 'latent' },
          { name: 'KSampler', displayName: 'KSampler', category: 'sampling' },
          { name: 'VAEDecode', displayName: 'VAE Decode', category: 'latent' },
          { name: 'LoadImage', displayName: 'Load Image', category: 'image' },
          { name: 'SaveImage', displayName: 'Save Image', category: 'image' },
          { name: 'SaveAudio', displayName: 'Save Audio', category: 'audio' },
          { name: 'VHS_VideoCombine', displayName: 'Video Combine', category: 'video' },
          { name: 'ShowText', displayName: 'Show Text', category: 'text' },
          { name: 'SaveLatent', displayName: 'Save Latent', category: 'latent' }
        ]
      }
    };
  }

  async verifyWorkflow(rawWorkflow: ComfyWorkflowRaw): Promise<ComfyUiVerificationPayload> {
    const activeNodes = (rawWorkflow.nodes || []).filter(n => n.mode === undefined || n.mode === 0);
    const uniqueTypes = Array.from(new Set(activeNodes.map(n => n.type).filter(Boolean)));
    return {
      connected: true,
      mode: 'sim',
      baseUrl: SIM_BASE_URL,
      deviceSummary: 'FlowLens 后端模拟引擎',
      comfyVersion: 'sim-0.3.14',
      totalUniqueNodeTypes: uniqueTypes.length,
      installedNodes: uniqueTypes,
      missingNodes: [],
      installedModels: [],
      missingModels: [],
      summary: `后端模拟引擎已就绪：可模拟执行 ${activeNodes.length} 个活动节点并实时推送 ComfyUI WS 事件流。`
    };
  }

  async uploadInputImage(params: {
    filename: unknown;
    dataUrl: unknown;
    subfolder?: unknown;
    overwrite?: unknown;
    comfyUrl?: string;
  }): Promise<ComfyHttpActionResult<ComfyUploadImageResult>> {
    const sanitized = sanitizeUploadImageInput({
      filename: params.filename,
      dataUrl: params.dataUrl,
      subfolder: params.subfolder
    });
    if (!sanitized.ok) {
      return {
        statusCode: 400,
        payload: { ok: false, mode: 'sim', baseUrl: SIM_BASE_URL, error: sanitized.reason }
      };
    }

    const comfyRef = sanitized.subfolder
      ? `${sanitized.subfolder}/${sanitized.filename}`
      : sanitized.filename;
    const key = `input:${sanitized.subfolder}:${sanitized.filename}`;
    setBoundedMap(
      this.inputImages,
      key,
      { mimeType: sanitized.mimeType, kind: 'image', buffer: sanitized.buffer },
      MAX_STORED_ARTIFACTS
    );

    return {
      statusCode: 200,
      payload: {
        ok: true,
        mode: 'sim',
        baseUrl: SIM_BASE_URL,
        name: sanitized.filename,
        subfolder: sanitized.subfolder,
        type: 'input',
        comfyRef
      }
    };
  }

  async queuePrompt(
    prompt: unknown,
    options?: {
      overrideUrl?: string;
      clientId?: string;
      speed?: number;
      useCache?: boolean;
      signal?: AbortSignal;
    }
  ): Promise<ComfyHttpActionResult<ComfyUiQueuePromptPayload>> {
    if (options?.clientId !== undefined && !SAFE_CLIENT_ID_RE.test(options.clientId)) {
      return {
        statusCode: 400,
        payload: { ok: false, mode: 'sim', error: 'clientId 格式无效。' }
      };
    }

    if (!isPlainObject(prompt)) {
      return {
        statusCode: 400,
        payload: { ok: false, mode: 'sim', error: 'prompt 必须为 ComfyUI API Prompt 节点映射对象。' }
      };
    }

    const nodeEntries = Object.entries(prompt);
    if (nodeEntries.length === 0 || nodeEntries.length > 800) {
      return {
        statusCode: 400,
        payload: {
          ok: false,
          mode: 'sim',
          error:
            nodeEntries.length === 0 ? '工作流缺少可执行节点。' : '单次提交节点数量超过 800 上限。'
        }
      };
    }

    const cleanPrompt: Record<string, SimApiPromptNode> = {};
    for (const [nodeId, nodeDef] of nodeEntries) {
      if (
        !nodeId.trim() ||
        !isPlainObject(nodeDef) ||
        typeof nodeDef.class_type !== 'string' ||
        !nodeDef.class_type.trim()
      ) {
        return {
          statusCode: 400,
          payload: {
            ok: false,
            mode: 'sim',
            error: `节点 #${nodeId || '?'} 缺少合法的 class_type 定义。`
          }
        };
      }
      cleanPrompt[nodeId] = {
        class_type: nodeDef.class_type,
        inputs: isPlainObject(nodeDef.inputs) ? nodeDef.inputs : {},
        ...(isPlainObject(nodeDef._meta) ? { _meta: nodeDef._meta as { title?: string } } : {})
      };
    }

    const plan = buildSimExecutionPlan(cleanPrompt);
    const clientId = options?.clientId || `flowlens_${crypto.randomUUID().replace(/-/g, '')}`;
    const promptId = `sim_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    this.promptCounter += 1;

    const rawSpeed = typeof options?.speed === 'number' && Number.isFinite(options.speed) ? options.speed : 1;
    const speed = Math.max(0.5, Math.min(4, rawSpeed));

    const job: SimPromptJob = {
      promptId,
      clientId,
      number: this.promptCounter,
      speed,
      useCache: Boolean(options?.useCache),
      plan,
      status: 'queued',
      outputs: [],
      aborted: false
    };

    setBoundedMap(this.jobs, promptId, job, MAX_PROMPT_HISTORY);
    this.pendingQueue.push(job);

    this.eventBus.publishNativeWsMessage(
      {
        type: 'status',
        data: {
          prompt_id: promptId,
          status: { exec_info: { queue_remaining: this.pendingQueue.length + (this.activeJob ? 1 : 0) } }
        }
      },
      { targetClientId: clientId, promptId }
    );

    void this.drainQueue();

    return {
      statusCode: 200,
      payload: {
        ok: true,
        mode: 'sim',
        baseUrl: SIM_BASE_URL,
        promptId,
        clientId,
        number: job.number,
        nodeErrors: {}
      }
    };
  }

  async interrupt(
    _overrideUrl?: string,
    _signal?: AbortSignal,
    promptId?: string
  ): Promise<ComfyHttpActionResult<ComfyInterruptResult>> {
    if (promptId) {
      const idx = this.pendingQueue.findIndex(j => j.promptId === promptId);
      if (idx >= 0) {
        const [removed] = this.pendingQueue.splice(idx, 1);
        removed.aborted = true;
        removed.status = 'error';
        removed.error = '任务已被用户中断执行';
      }
      if (this.activeJob && this.activeJob.promptId === promptId) {
        this.activeJob.aborted = true;
      }
    } else {
      for (const queued of this.pendingQueue.splice(0)) {
        queued.aborted = true;
        queued.status = 'error';
        queued.error = '任务已被用户中断执行';
      }
      if (this.activeJob) {
        this.activeJob.aborted = true;
      }
    }

    return {
      statusCode: 200,
      payload: {
        ok: true,
        mode: 'sim',
        baseUrl: SIM_BASE_URL
      }
    };
  }

  async getPromptStatus(promptId: string): Promise<ComfyHttpActionResult<ComfyUiPromptStatusPayload>> {
    if (!SAFE_PROMPT_ID_RE.test(promptId)) {
      return {
        statusCode: 400,
        payload: {
          ok: false,
          mode: 'sim',
          baseUrl: SIM_BASE_URL,
          promptId,
          status: 'error',
          outputs: [],
          error: '非法的 promptId 参数格式。'
        }
      };
    }

    const job = this.jobs.get(promptId);
    if (!job) {
      return {
        statusCode: 200,
        payload: {
          ok: true,
          mode: 'sim',
          baseUrl: SIM_BASE_URL,
          promptId,
          status: 'unknown',
          outputs: []
        }
      };
    }

    const pendingIdx = this.pendingQueue.findIndex(j => j.promptId === promptId);
    return {
      statusCode: 200,
      payload: {
        ok: true,
        mode: 'sim',
        baseUrl: SIM_BASE_URL,
        promptId,
        status: job.status,
        ...(job.status === 'queued' && pendingIdx >= 0 ? { queuePosition: pendingIdx + 1 } : {}),
        ...(job.status === 'running' ? { queuePosition: 0 } : {}),
        outputs: job.outputs,
        ...(job.error ? { error: job.error } : {})
      }
    };
  }

  async fetchOutputArtifact(params: {
    filename?: unknown;
    subfolder?: unknown;
    type?: unknown;
    kind?: unknown;
    comfyUrl?: string;
  }): Promise<ComfyOutputBinaryResult> {
    const sanitized = sanitizeComfyOutputParams(params);
    if (!sanitized.ok) {
      return { ok: false, statusCode: 400, error: sanitized.reason };
    }

    const key = `${sanitized.type}:${sanitized.subfolder}:${sanitized.filename}`;
    const stored =
      sanitized.type === 'input' ? this.inputImages.get(key) : this.outputArtifacts.get(key);
    if (!stored) {
      return { ok: false, statusCode: 404, error: '未找到对应的模拟输出文件。' };
    }

    return {
      ok: true,
      mimeType: stored.mimeType,
      kind: stored.kind,
      buffer: stored.buffer
    };
  }

  subscribeEvents(options: ComfyEventSubscriptionOptions): { ok: true } | { ok: false; error: string } {
    if (!SAFE_CLIENT_ID_RE.test(options.clientId)) {
      return { ok: false, error: 'clientId 格式无效，必须以 flowlens_ 开头。' };
    }
    if (options.promptId && !SAFE_PROMPT_ID_RE.test(options.promptId)) {
      return { ok: false, error: 'promptId 格式无效。' };
    }
    this.eventBus.subscribe({
      clientId: options.clientId,
      promptId: options.promptId,
      signal: options.signal,
      onEvent: options.onEvent,
      onClose: options.onClose
    });
    return { ok: true };
  }

  private async drainQueue(): Promise<void> {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      while (this.pendingQueue.length > 0) {
        const nextJob = this.pendingQueue.shift()!;
        if (nextJob.aborted) continue;
        this.activeJob = nextJob;
        await this.executeSimulatedJob(nextJob);
        this.activeJob = null;
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  private async executeSimulatedJob(job: SimPromptJob): Promise<void> {
    job.status = 'running';
    const { promptId, clientId, plan, speed, useCache } = job;

    // Tiny initial tick so HTTP POST /queue-prompt returns before WS bursts
    await sleepAbortable(60, job);
    if (job.aborted) {
      this.markJobInterrupted(job);
      return;
    }

    this.eventBus.publishNativeWsMessage(
      { type: 'execution_start', data: { prompt_id: promptId } },
      { targetClientId: clientId, promptId }
    );

    const cachedNodes: PlannedSimNode[] = [];
    const nodesToRun: PlannedSimNode[] = [];
    for (const node of plan.orderedNodes) {
      if (useCache && this.completedNodeHashes.has(node.signatureHash)) {
        cachedNodes.push(node);
      } else {
        nodesToRun.push(node);
      }
    }

    if (cachedNodes.length > 0) {
      this.eventBus.publishNativeWsMessage(
        {
          type: 'execution_cached',
          data: {
            prompt_id: promptId,
            nodes: cachedNodes.map(n => n.nodeId)
          }
        },
        { targetClientId: clientId, promptId }
      );
      for (const cachedNode of cachedNodes) {
        const prevOut = this.completedNodeHashes.get(cachedNode.signatureHash) || [];
        for (const item of prevOut) {
          job.outputs.push(item);
        }
      }
    }

    let firstSamplerSeed: number | undefined;
    for (const node of nodesToRun) {
      if (job.aborted) {
        this.markJobInterrupted(job);
        return;
      }

      if (node.seed !== undefined && firstSamplerSeed === undefined) {
        firstSamplerSeed = node.seed;
      }

      this.eventBus.publishNativeWsMessage(
        {
          type: 'executing',
          data: { prompt_id: promptId, node: node.nodeId }
        },
        { targetClientId: clientId, promptId }
      );

      if (node.isSampler) {
        const steps = Math.max(4, node.samplerSteps || 16);
        const stepDelay = Math.max(45, Math.round(node.baseDurationMs / speed / steps));
        for (let step = 1; step <= steps; step++) {
          const ok = await sleepAbortable(stepDelay, job);
          if (!ok || job.aborted) {
            this.markJobInterrupted(job);
            return;
          }
          this.eventBus.publishNativeWsMessage(
            {
              type: 'progress',
              data: {
                prompt_id: promptId,
                node: node.nodeId,
                value: step,
                max: steps
              }
            },
            { targetClientId: clientId, promptId }
          );
        }
      } else {
        const nodeDelay = Math.max(80, Math.round(node.baseDurationMs / speed));
        const ok = await sleepAbortable(nodeDelay, job);
        if (!ok || job.aborted) {
          this.markJobInterrupted(job);
          return;
        }
      }

      if (node.isOutputNode) {
        const profile = classifySimOutputArtifact(node.classType);
        const filename = `FlowLens_Sim_${String(job.number).padStart(4, '0')}_n${node.nodeId}.${profile.extension}`;
        const subfolder = 'sim';
        const seed = firstSamplerSeed ?? job.number * 97;
        let buffer: Buffer;
        let text: string | undefined;

        if (profile.kind === 'image') {
          buffer = renderSimulatedOutputPng({
            seed,
            nodeCount: plan.orderedNodes.length,
            labelSeed: `${promptId}_${node.nodeId}_${plan.promptHash}`,
            width: plan.outputWidth,
            height: plan.outputHeight
          });
        } else if (profile.kind === 'audio') {
          buffer = renderSimulatedOutputWav({ seed, durationSec: 0.9 });
        } else if (profile.kind === 'video') {
          buffer = renderSimulatedOutputGif({
            seed,
            width: plan.outputWidth,
            height: plan.outputHeight,
            frames: 4
          });
        } else if (profile.kind === 'text') {
          text = [
            'FlowLens simulated text artifact',
            `node: #${node.nodeId} ${node.title}`,
            `promptHash: ${plan.promptHash}`,
            `nodes: ${plan.orderedNodes.length}`,
            `seed: ${seed}`,
            'note: simulation does not execute model inference.'
          ].join('\n');
          buffer = Buffer.from(text, 'utf8');
        } else {
          buffer = Buffer.from(
            JSON.stringify(
              {
                simulated: true,
                kind: profile.kind,
                nodeId: node.nodeId,
                nodeType: node.classType,
                title: node.title,
                promptHash: plan.promptHash,
                nodeCount: plan.orderedNodes.length,
                seed,
                width: plan.outputWidth,
                height: plan.outputHeight
              },
              null,
              2
            ),
            'utf8'
          );
        }

        const descriptor: ComfyUiQueuedOutputDescriptor = {
          filename,
          subfolder,
          type: 'output',
          nodeId: node.nodeId,
          kind: profile.kind,
          mimeType: profile.mimeType,
          ...(text !== undefined ? { text } : {})
        };
        setBoundedMap(
          this.outputArtifacts,
          `output:${subfolder}:${filename}`,
          { mimeType: profile.mimeType, kind: profile.kind, buffer },
          MAX_STORED_ARTIFACTS
        );
        job.outputs.push(descriptor);
        this.completedNodeHashes.set(node.signatureHash, [descriptor]);

        const outputPayload =
          profile.kind === 'image'
            ? { images: [descriptor] }
            : profile.kind === 'video'
              ? { gifs: [descriptor] }
              : profile.kind === 'audio'
                ? { audio: [descriptor] }
                : profile.kind === 'text'
                  ? { text: [text || ''] }
                  : profile.kind === 'latent'
                    ? { latent: [descriptor] }
                    : { files: [descriptor] };

        this.eventBus.publishNativeWsMessage(
          {
            type: 'executed',
            data: {
              prompt_id: promptId,
              node: node.nodeId,
              output: outputPayload
            }
          },
          { targetClientId: clientId, promptId }
        );
      } else {
        this.completedNodeHashes.set(node.signatureHash, []);
      }
    }

    job.status = 'completed';

    this.eventBus.publishNativeWsMessage(
      {
        type: 'executing',
        data: { prompt_id: promptId, node: null }
      },
      { targetClientId: clientId, promptId }
    );
    this.eventBus.publishNativeWsMessage(
      {
        type: 'execution_success',
        data: { prompt_id: promptId }
      },
      { targetClientId: clientId, promptId }
    );
    this.eventBus.publishNativeWsMessage(
      {
        type: 'status',
        data: {
          prompt_id: promptId,
          status: { exec_info: { queue_remaining: this.pendingQueue.length } }
        }
      },
      { targetClientId: clientId, promptId }
    );
  }

  private markJobInterrupted(job: SimPromptJob): void {
    job.status = 'error';
    job.error = '模拟执行已被中断';
    this.eventBus.publishNativeWsMessage(
      {
        type: 'execution_error',
        data: {
          prompt_id: job.promptId,
          exception_message: job.error
        }
      },
      { targetClientId: job.clientId, promptId: job.promptId }
    );
  }
}

export const defaultSimulatedComfyUiGateway = new SimulatedComfyUiGateway();
