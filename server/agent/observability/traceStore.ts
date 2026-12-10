/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentTraceRecord,
  AgentTraceSpan,
  TraceSpanKind,
  TraceSpanStatus,
  TraceStreamEvent,
  TraceTokenUsage
} from '../../../src/lib/backend/traceProtocol.ts';
import { isDevelopmentEnv } from '../../config/runtimeEnv.ts';
import type { ExtendedWorkflowAssistRequest } from '../types.ts';

const MAX_TRACES = 50;
const MAX_STRING_CHARS = 16000;
const MAX_ARRAY_ITEMS = 60;
const MAX_REPLAY_IMAGE_DATAURL_CHARS = 280_000; // Keep replay memory bounded (~200KB per inline image)

/**
 * Pluggable Observability Sink interface (OpenTelemetry / Langfuse / In-Memory ready).
 * Future Python or external OTLP exporters can implement this exact interface.
 */
export interface IAgentTraceSink {
  onTraceUpsert(trace: AgentTraceRecord): void;
  onClear(): void;
}

function sanitizeTracePayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.length <= MAX_STRING_CHARS) return value;
    return `${value.slice(0, MAX_STRING_CHARS)}\n... [已截断，原长 ${value.length} 字符]`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (depth >= 5) {
    return '[Nested Object]';
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS).map(item => sanitizeTracePayload(item, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) {
      sliced.push(`... (+${value.length - MAX_ARRAY_ITEMS} more items)`);
    }
    return sliced;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Never dump huge raw ComfyUI workflow blobs inside trace input
      if (k === 'activeRawWorkflow' || k === 'peerWorkflows' || k === 'patchedRaw') {
        out[k] = `[Omitted large workflow graph payload (${Array.isArray(v) ? `${v.length} items` : 'object'})]`;
        continue;
      }
      out[k] = sanitizeTracePayload(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

class AgentTraceCollectorStore implements IAgentTraceSink {
  private traces: AgentTraceRecord[] = [];
  private replayPayloads = new Map<string, ExtendedWorkflowAssistRequest>();
  private subscribers = new Set<(ev: TraceStreamEvent) => void>();

  listTraces(): AgentTraceRecord[] {
    if (!isDevelopmentEnv()) return [];
    return this.traces;
  }

  getTrace(traceId: string): AgentTraceRecord | undefined {
    return this.traces.find(t => t.traceId === traceId);
  }

  registerReplayPayload(traceId: string, payload: ExtendedWorkflowAssistRequest): void {
    if (!isDevelopmentEnv()) return;
    // Slim down oversized binary image attachments & redundant peer graphs so dev memory stays bounded
    const slimImages = Array.isArray(payload.imageAttachments)
      ? payload.imageAttachments
          .slice(0, 3)
          .filter(
            img =>
              img &&
              typeof img.dataUrl === 'string' &&
              img.dataUrl.length <= MAX_REPLAY_IMAGE_DATAURL_CHARS
          )
      : undefined;
    const slimPeers = Array.isArray(payload.peerWorkflows)
      ? payload.peerWorkflows.slice(0, 4)
      : undefined;

    const compactPayload: ExtendedWorkflowAssistRequest = {
      ...payload,
      ...(payload.imageAttachments !== undefined ? { imageAttachments: slimImages } : {}),
      ...(payload.peerWorkflows !== undefined ? { peerWorkflows: slimPeers } : {})
    };

    this.replayPayloads.set(traceId, compactPayload);
    if (this.replayPayloads.size > MAX_TRACES) {
      const activeIds = new Set(this.traces.map(t => t.traceId));
      for (const key of this.replayPayloads.keys()) {
        if (!activeIds.has(key) && key !== traceId) {
          this.replayPayloads.delete(key);
        }
      }
    }
  }

  getReplayPayload(traceId: string): ExtendedWorkflowAssistRequest | undefined {
    if (!isDevelopmentEnv()) return undefined;
    return this.replayPayloads.get(traceId);
  }

  onTraceUpsert(trace: AgentTraceRecord): void {
    if (!isDevelopmentEnv()) return;

    const cloned: AgentTraceRecord = {
      ...trace,
      canReplay: trace.canReplay ?? this.replayPayloads.has(trace.traceId),
      spans: trace.spans.map(s => ({ ...s })),
      sseEventsSummary: trace.sseEventsSummary ? [...trace.sseEventsSummary] : undefined
    };

    const existingIdx = this.traces.findIndex(t => t.traceId === cloned.traceId);
    if (existingIdx >= 0) {
      this.traces[existingIdx] = cloned;
    } else {
      this.traces.unshift(cloned);
      if (this.traces.length > MAX_TRACES) {
        const dropped = this.traces.slice(MAX_TRACES);
        this.traces = this.traces.slice(0, MAX_TRACES);
        for (const item of dropped) {
          this.replayPayloads.delete(item.traceId);
        }
      }
    }

    this.broadcast({ type: 'upsert', trace: cloned });
  }

  onClear(): void {
    this.traces = [];
    this.replayPayloads.clear();
    this.broadcast({ type: 'clear' });
  }

  subscribe(listener: (ev: TraceStreamEvent) => void): () => void {
    this.subscribers.add(listener);
    listener({ type: 'snapshot', traces: this.listTraces() });
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private broadcast(ev: TraceStreamEvent): void {
    for (const listener of this.subscribers) {
      try {
        listener(ev);
      } catch {
        // Ignore dead listener
      }
    }
  }
}

export const agentTraceStore = new AgentTraceCollectorStore();

export interface StartSpanOptions {
  name: string;
  label?: string;
  kind: TraceSpanKind;
  summary: string;
  parentSpanId?: string;
  dependsOnSpanIds?: string[];
  attributes?: Record<string, string | number | boolean | null>;
  input?: unknown;
}

export interface FinishSpanOptions {
  status?: TraceSpanStatus;
  summary?: string;
  usage?: TraceTokenUsage;
  attributes?: Record<string, string | number | boolean | null>;
  output?: unknown;
  error?: string;
}

/**
 * Per-request Agent Trace Recorder (inspired by OpenTelemetry GenAI / Pi Trace).
 * Automatically becomes a zero-cost no-op in production mode (`NODE_ENV=production`).
 */
export class AgentTraceRecorder {
  private readonly enabled: boolean;
  private trace: AgentTraceRecord;
  private rootSpanId: string;
  private sseCounts = new Map<string, number>();
  private finalized = false;

  constructor(params: {
    traceId: string;
    runtimeId: string;
    profileId: string;
    taskType: string;
    workflowId?: string;
    workflowName?: string;
    userIntent: string;
    providerId?: string;
    model?: string;
    catalogWorkflows?: number;
    catalogAssets?: number;
    canReplay?: boolean;
    replayedFromTraceId?: string;
  }) {
    this.enabled = isDevelopmentEnv();
    const now = Date.now();
    this.rootSpanId = `span_${now.toString(36)}_root`;

    const rootSpan: AgentTraceSpan = {
      spanId: this.rootSpanId,
      name: 'agent.request',
      label: params.replayedFromTraceId ? '请求入口 (重放)' : '请求入口',
      kind: 'request',
      status: 'running',
      startedAt: now,
      summary: `${params.taskType} · “${(params.userIntent || '').slice(0, 60)}”`,
      attributes: {
        runtimeId: params.runtimeId,
        profileId: params.profileId,
        taskType: params.taskType,
        workflowScope: params.workflowName || '全局工作流知识库',
        catalogWorkflows: params.catalogWorkflows ?? 0,
        catalogAssets: params.catalogAssets ?? 0,
        ...(params.replayedFromTraceId ? { replayedFromTraceId: params.replayedFromTraceId } : {})
      },
      input: {
        userIntent: params.userIntent,
        workflowId: params.workflowId || null,
        workflowName: params.workflowName || null
      }
    };

    this.trace = {
      traceId: params.traceId,
      runtimeId: params.runtimeId,
      profileId: params.profileId,
      taskType: params.taskType,
      workflowId: params.workflowId,
      workflowName: params.workflowName,
      userIntent: params.userIntent,
      providerId: params.providerId,
      model: params.model,
      status: 'running',
      startedAt: now,
      spanCount: 1,
      toolCallCount: 0,
      llmCallCount: 0,
      spans: [rootSpan],
      sseEventsSummary: [],
      canReplay: params.canReplay,
      replayedFromTraceId: params.replayedFromTraceId
    };

    if (this.enabled) {
      agentTraceStore.onTraceUpsert(this.trace);
    }
  }

  getRootSpanId(): string {
    return this.rootSpanId;
  }

  setModelInfo(providerId: string, model: string): void {
    if (!this.enabled) return;
    this.trace.providerId = providerId;
    this.trace.model = model;
    this.syncCountersAndPublish();
  }

  startSpan(opts: StartSpanOptions): string {
    const spanId = `span_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (!this.enabled) return spanId;

    const span: AgentTraceSpan = {
      spanId,
      parentSpanId: opts.parentSpanId || this.rootSpanId,
      dependsOnSpanIds: opts.dependsOnSpanIds,
      name: opts.name,
      label: opts.label,
      kind: opts.kind,
      status: 'running',
      startedAt: Date.now(),
      summary: opts.summary,
      attributes: opts.attributes,
      input: opts.input !== undefined ? sanitizeTracePayload(opts.input) : undefined
    };

    this.trace.spans.push(span);
    this.syncCountersAndPublish();
    return spanId;
  }

  finishSpan(spanId: string, opts: FinishSpanOptions = {}): void {
    if (!this.enabled) return;
    const span = this.trace.spans.find(s => s.spanId === spanId);
    if (!span) return;

    const endedAt = Date.now();
    span.endedAt = endedAt;
    span.durationMs = Math.max(0, endedAt - span.startedAt);
    span.status = opts.status || (opts.error ? 'error' : 'completed');
    if (opts.summary) span.summary = opts.summary;
    if (opts.usage) {
      span.usage = { ...opts.usage };
    }
    if (opts.attributes) {
      span.attributes = { ...(span.attributes || {}), ...opts.attributes };
    }
    if (opts.output !== undefined) {
      span.output = sanitizeTracePayload(opts.output);
    }
    if (opts.error) {
      span.error = opts.error;
    }

    this.syncCountersAndPublish();
  }

  recordInstantSpan(opts: StartSpanOptions & FinishSpanOptions): string {
    const spanId = `span_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (!this.enabled) return spanId;

    const now = Date.now();
    const span: AgentTraceSpan = {
      spanId,
      parentSpanId: opts.parentSpanId || this.rootSpanId,
      dependsOnSpanIds: opts.dependsOnSpanIds,
      name: opts.name,
      label: opts.label,
      kind: opts.kind,
      status: opts.status || (opts.error ? 'error' : 'completed'),
      startedAt: now,
      endedAt: now,
      durationMs: 0,
      summary: opts.summary,
      attributes: opts.attributes,
      input: opts.input !== undefined ? sanitizeTracePayload(opts.input) : undefined,
      output: opts.output !== undefined ? sanitizeTracePayload(opts.output) : undefined,
      error: opts.error
    };

    this.trace.spans.push(span);
    this.syncCountersAndPublish();
    return spanId;
  }

  recordSseEvent(eventType: string): void {
    if (!this.enabled) return;
    this.sseCounts.set(eventType, (this.sseCounts.get(eventType) || 0) + 1);
    this.trace.sseEventsSummary = Array.from(this.sseCounts.entries()).map(([event, count]) => ({
      event,
      count
    }));
  }

  completeTrace(status: 'completed' | 'error' = 'completed', errorMessage?: string): void {
    if (!this.enabled || this.finalized) return;
    this.finalized = true;

    const endedAt = Date.now();
    this.trace.status = status;
    this.trace.endedAt = endedAt;
    this.trace.durationMs = Math.max(0, endedAt - this.trace.startedAt);
    if (errorMessage) {
      this.trace.errorMessage = errorMessage;
    }

    const rootSpan = this.trace.spans.find(s => s.spanId === this.rootSpanId);
    if (rootSpan && rootSpan.status === 'running') {
      rootSpan.status = status;
      rootSpan.endedAt = endedAt;
      rootSpan.durationMs = this.trace.durationMs;
      if (errorMessage) rootSpan.error = errorMessage;
      rootSpan.output = {
        status,
        sseEventsSummary: this.trace.sseEventsSummary || []
      };
    }

    // Close any dangling running spans if stream aborted/errored unexpectedly
    for (const s of this.trace.spans) {
      if (s.status === 'running') {
        s.status = status === 'error' ? 'error' : 'completed';
        s.endedAt = endedAt;
        s.durationMs = Math.max(0, endedAt - s.startedAt);
      }
    }

    // Add terminal SSE output summary span so execution DAG closes cleanly
    const sseList = this.trace.sseEventsSummary || [];
    if (sseList.length > 0 && !this.trace.spans.some(s => s.kind === 'sse')) {
      const prevNonRoot = [...this.trace.spans]
        .reverse()
        .find(s => s.spanId !== this.rootSpanId && s.status !== 'skipped');
      this.trace.spans.push({
        spanId: `span_${endedAt.toString(36)}_sse`,
        parentSpanId: this.rootSpanId,
        dependsOnSpanIds: prevNonRoot ? [prevNonRoot.spanId] : [this.rootSpanId],
        name: 'sse.stream_output',
        label: 'SSE 流式响应',
        kind: 'sse',
        status,
        startedAt: endedAt,
        endedAt,
        durationMs: 0,
        summary: sseList.map(i => `${i.event}×${i.count}`).join(' · '),
        attributes: {
          totalEvents: sseList.reduce((sum, i) => sum + i.count, 0)
        },
        output: {
          status,
          sseEventsSummary: sseList
        },
        ...(errorMessage ? { error: errorMessage } : {})
      });
    }

    this.syncCountersAndPublish();
    console.info(
      `[AgentTrace] id=${this.trace.traceId} status=${this.trace.status} duration=${this.trace.durationMs}ms spans=${this.trace.spanCount} tools=${this.trace.toolCallCount} llm=${this.trace.llmCallCount}`
    );
  }

  private syncCountersAndPublish(): void {
    this.trace.spanCount = this.trace.spans.length;
    this.trace.toolCallCount = this.trace.spans.filter(s => s.kind === 'tool').length;
    this.trace.llmCallCount = this.trace.spans.filter(s => s.kind === 'llm').length;

    let promptSum = 0;
    let completionSum = 0;
    let totalSum = 0;
    let hasUsage = false;
    for (const span of this.trace.spans) {
      if (!span.usage) continue;
      const p = span.usage.promptTokens || 0;
      const c = span.usage.completionTokens || 0;
      const t = span.usage.totalTokens ?? p + c;
      if (p > 0 || c > 0 || t > 0) {
        hasUsage = true;
        promptSum += p;
        completionSum += c;
        totalSum += t;
      }
    }
    this.trace.tokenUsage = hasUsage
      ? {
          promptTokens: promptSum,
          completionTokens: completionSum,
          totalTokens: totalSum
        }
      : undefined;

    agentTraceStore.onTraceUpsert(this.trace);
  }
}
