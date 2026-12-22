/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic trace store interface and InMemory implementation with payload
 * sanitization, deterministic sampling and bounded retention.
 */

import type {
  AgentSpanError,
  AgentTokenUsage,
  AgentTraceRecord,
  AgentTraceSpan
} from '../contracts/index.ts';
import {
  resolvePayloadSanitizePolicy,
  sanitizePayload,
  type PayloadSanitizePolicy,
  type ResolvedPayloadSanitizePolicy
} from './sanitize.ts';

export interface TraceRetentionPolicy {
  /** Maximum number of retained traces. Defaults to 100. */
  maxTraces?: number;
  /** Drop traces older than this many milliseconds. Defaults to 7 days. */
  maxAgeMs?: number;
  /** Deterministic sampling rate in [0, 1]. Defaults to 1 (keep all). */
  samplingRate?: number;
  /** Keep failed/cancelled traces regardless of sampling rate. Defaults to true. */
  alwaysKeepErrors?: boolean;
  /** Optional custom sampler overriding samplingRate. */
  sampler?: (trace: AgentTraceRecord) => boolean;
}

export interface InMemoryTraceStoreOptions {
  retention?: TraceRetentionPolicy;
  sanitize?: PayloadSanitizePolicy;
  now?: () => number;
}

export interface AgentTraceQuery {
  productId?: string;
  workflowId?: string;
  taskId?: string;
  status?: AgentTraceRecord['status'];
  limit?: number;
}

export interface AgentTraceStore {
  /** Upserts a sanitized trace; returns the stored trace or null when sampled out. */
  save(trace: AgentTraceRecord): AgentTraceRecord | null;
  get(traceId: string): AgentTraceRecord | undefined;
  list(query?: AgentTraceQuery): AgentTraceRecord[];
  prune(): number;
  clear(): void;
}

interface ResolvedTraceRetentionPolicy {
  maxTraces: number;
  maxAgeMs: number;
  samplingRate: number;
  alwaysKeepErrors: boolean;
  sampler?: (trace: AgentTraceRecord) => boolean;
}

const DEFAULT_MAX_TRACES = 100;
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function resolveRetentionPolicy(
  policy?: TraceRetentionPolicy
): ResolvedTraceRetentionPolicy {
  const rawRate = policy?.samplingRate ?? 1;
  return {
    maxTraces: Math.max(1, policy?.maxTraces ?? DEFAULT_MAX_TRACES),
    maxAgeMs: Math.max(0, policy?.maxAgeMs ?? DEFAULT_MAX_AGE_MS),
    samplingRate: Number.isFinite(rawRate) ? Math.min(1, Math.max(0, rawRate)) : 1,
    alwaysKeepErrors: policy?.alwaysKeepErrors ?? true,
    sampler: policy?.sampler
  };
}

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function hashTraceId(traceId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < traceId.length; index += 1) {
    hash ^= traceId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function shouldSample(
  trace: AgentTraceRecord,
  retention: ResolvedTraceRetentionPolicy
): boolean {
  if (retention.sampler) return retention.sampler(trace);
  if (retention.samplingRate >= 1) return true;
  if (
    retention.alwaysKeepErrors &&
    (trace.status === 'failed' || trace.status === 'cancelled')
  ) {
    return true;
  }
  if (retention.samplingRate <= 0) return false;
  const bucket = hashTraceId(trace.traceId) % 1_000_000;
  return bucket < Math.round(retention.samplingRate * 1_000_000);
}

function sanitizeTokenUsage(
  usage: AgentTokenUsage | undefined
): AgentTokenUsage | undefined {
  if (!usage) return undefined;
  const out: AgentTokenUsage = {};
  const numericFields: Array<keyof Omit<AgentTokenUsage, 'cache'>> = [
    'input',
    'output',
    'reasoning',
    'promptTokens',
    'completionTokens',
    'totalTokens'
  ];
  for (const field of numericFields) {
    const value = usage[field];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      out[field] = value;
    }
  }
  if (usage.cache) {
    const cache: NonNullable<AgentTokenUsage['cache']> = {};
    if (typeof usage.cache.read === 'number' && usage.cache.read >= 0) {
      cache.read = usage.cache.read;
    }
    if (typeof usage.cache.write === 'number' && usage.cache.write >= 0) {
      cache.write = usage.cache.write;
    }
    if (Object.keys(cache).length > 0) out.cache = cache;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeSpanError(
  error: AgentSpanError,
  policy: ResolvedPayloadSanitizePolicy
): AgentSpanError {
  return {
    code: String(sanitizePayload(error.code, policy)),
    message: String(sanitizePayload(error.message, policy))
  };
}

function sanitizeSpan(
  span: AgentTraceSpan,
  policy: ResolvedPayloadSanitizePolicy
): AgentTraceSpan {
  const out: AgentTraceSpan = {
    spanId: span.spanId,
    name: span.name,
    kind: span.kind,
    status: span.status,
    startedAt: span.startedAt
  };
  if (span.parentSpanId) out.parentSpanId = span.parentSpanId;
  if (span.endedAt) out.endedAt = span.endedAt;
  if (span.summary !== undefined) {
    out.summary = String(sanitizePayload(span.summary, policy));
  }
  if (span.input !== undefined) out.input = sanitizePayload(span.input, policy);
  if (span.output !== undefined) out.output = sanitizePayload(span.output, policy);
  if (span.attributes !== undefined) {
    out.attributes = sanitizePayload(span.attributes, policy) as Record<string, unknown>;
  }
  const usage = sanitizeTokenUsage(span.usage);
  if (usage) out.usage = usage;
  if (typeof span.cost === 'number' && Number.isFinite(span.cost) && span.cost >= 0) {
    out.cost = span.cost;
  }
  if (span.error) out.error = sanitizeSpanError(span.error, policy);
  if (span.metadata !== undefined) {
    out.metadata = sanitizePayload(span.metadata, policy) as Record<string, unknown>;
  }
  return out;
}

export function sanitizeTraceRecord(
  trace: AgentTraceRecord,
  policy?: PayloadSanitizePolicy | ResolvedPayloadSanitizePolicy
): AgentTraceRecord {
  const resolved =
    policy && 'redactedKeys' in policy && policy.redactedKeys instanceof Set
      ? (policy as ResolvedPayloadSanitizePolicy)
      : resolvePayloadSanitizePolicy(policy as PayloadSanitizePolicy | undefined);
  const out: AgentTraceRecord = {
    schemaVersion: '1.0',
    traceId: trace.traceId,
    productId: trace.productId,
    status: trace.status,
    startedAt: trace.startedAt,
    spans: trace.spans.map(span => sanitizeSpan(span, resolved))
  };
  if (trace.taskId) out.taskId = trace.taskId;
  if (trace.workflowId) out.workflowId = trace.workflowId;
  if (trace.workflowVersion) out.workflowVersion = trace.workflowVersion;
  if (trace.sessionId) out.sessionId = trace.sessionId;
  if (trace.endedAt) out.endedAt = trace.endedAt;
  const usage = sanitizeTokenUsage(trace.usage);
  if (usage) out.usage = usage;
  if (typeof trace.cost === 'number' && Number.isFinite(trace.cost) && trace.cost >= 0) {
    out.cost = trace.cost;
  }
  if (trace.metadata !== undefined) {
    out.metadata = sanitizePayload(trace.metadata, resolved) as Record<string, unknown>;
  }
  return out;
}

export class InMemoryTraceStore implements AgentTraceStore {
  private traces: AgentTraceRecord[] = [];
  private retention: ResolvedTraceRetentionPolicy;
  private sanitizePolicy: ResolvedPayloadSanitizePolicy;
  private now: () => number;

  constructor(options: InMemoryTraceStoreOptions = {}) {
    this.retention = resolveRetentionPolicy(options.retention);
    this.sanitizePolicy = resolvePayloadSanitizePolicy(options.sanitize);
    this.now = options.now ?? (() => Date.now());
  }

  updateOptions(options: InMemoryTraceStoreOptions): void {
    if (options.retention) {
      this.retention = resolveRetentionPolicy(options.retention);
    }
    if (options.sanitize) {
      this.sanitizePolicy = resolvePayloadSanitizePolicy(options.sanitize);
    }
    if (options.now) {
      this.now = options.now;
    }
    this.prune();
  }

  save(trace: AgentTraceRecord): AgentTraceRecord | null {
    this.prune();
    const existingIndex = this.traces.findIndex(item => item.traceId === trace.traceId);
    if (!shouldSample(trace, this.retention)) {
      if (existingIndex >= 0) this.traces.splice(existingIndex, 1);
      return null;
    }

    const sanitized = sanitizeTraceRecord(trace, this.sanitizePolicy);
    if (existingIndex >= 0) {
      this.traces[existingIndex] = sanitized;
    } else {
      this.traces.unshift(sanitized);
      if (this.traces.length > this.retention.maxTraces) {
        this.traces = this.traces.slice(0, this.retention.maxTraces);
      }
    }
    return cloneRecord(sanitized);
  }

  get(traceId: string): AgentTraceRecord | undefined {
    this.prune();
    const trace = this.traces.find(item => item.traceId === traceId);
    return trace ? cloneRecord(trace) : undefined;
  }

  list(query: AgentTraceQuery = {}): AgentTraceRecord[] {
    this.prune();
    const filtered = this.traces.filter(trace => {
      if (query.productId && trace.productId !== query.productId) return false;
      if (query.workflowId && trace.workflowId !== query.workflowId) return false;
      if (query.taskId && trace.taskId !== query.taskId) return false;
      if (query.status && trace.status !== query.status) return false;
      return true;
    });
    const limit = query.limit !== undefined ? Math.max(0, query.limit) : undefined;
    return filtered.slice(0, limit ?? filtered.length).map(cloneRecord);
  }

  prune(): number {
    const before = this.traces.length;
    if (this.retention.maxAgeMs > 0) {
      const cutoff = this.now() - this.retention.maxAgeMs;
      this.traces = this.traces.filter(trace => {
        const stamp = Date.parse(trace.endedAt ?? trace.startedAt);
        return !Number.isFinite(stamp) || stamp >= cutoff;
      });
    }
    if (this.traces.length > this.retention.maxTraces) {
      this.traces = this.traces.slice(0, this.retention.maxTraces);
    }
    return before - this.traces.length;
  }

  clear(): void {
    this.traces = [];
  }
}
