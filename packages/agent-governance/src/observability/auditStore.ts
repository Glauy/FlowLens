/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Append-only audit store interface and InMemory implementation with payload
 * sanitization and bounded retention.
 */

import type {
  AgentAuditDecision,
  AgentAuditRecord
} from '../contracts/index.ts';
import {
  resolvePayloadSanitizePolicy,
  sanitizePayload,
  type PayloadSanitizePolicy,
  type ResolvedPayloadSanitizePolicy
} from './sanitize.ts';

export interface AuditRetentionPolicy {
  /** Maximum number of retained audit records. Defaults to 1000. */
  maxRecords?: number;
  /** Drop records older than this many milliseconds. Defaults to 30 days. */
  maxAgeMs?: number;
}

export interface InMemoryAuditStoreOptions {
  retention?: AuditRetentionPolicy;
  sanitize?: PayloadSanitizePolicy;
  now?: () => number;
}

export interface AgentAuditQuery {
  productId?: string;
  taskId?: string;
  traceId?: string;
  actor?: string;
  action?: string;
  resource?: string;
  decision?: AgentAuditDecision;
  since?: string;
  until?: string;
  limit?: number;
}

export interface AgentAuditStore {
  append(record: AgentAuditRecord): AgentAuditRecord;
  get(id: string): AgentAuditRecord | undefined;
  list(query?: AgentAuditQuery): AgentAuditRecord[];
  prune(): number;
  clear(): void;
}

interface ResolvedAuditRetentionPolicy {
  maxRecords: number;
  maxAgeMs: number;
}

const DEFAULT_MAX_RECORDS = 1000;
const DEFAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolveRetentionPolicy(
  policy?: AuditRetentionPolicy
): ResolvedAuditRetentionPolicy {
  return {
    maxRecords: Math.max(1, policy?.maxRecords ?? DEFAULT_MAX_RECORDS),
    maxAgeMs: Math.max(0, policy?.maxAgeMs ?? DEFAULT_MAX_AGE_MS)
  };
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Audit record requires non-empty "${field}".`);
  }
  return value.trim();
}

function sanitizeAuditRecord(
  record: AgentAuditRecord,
  policy: ResolvedPayloadSanitizePolicy
): AgentAuditRecord {
  if (!record || record.schemaVersion !== '1.0') {
    throw new Error('Audit record requires schemaVersion "1.0".');
  }
  const id = requireText(record.id, 'id');
  const productId = requireText(record.productId, 'productId');
  const action = requireText(record.action, 'action');
  const timestamp = requireText(record.timestamp, 'timestamp');
  if (!Number.isFinite(Date.parse(timestamp))) {
    throw new Error('Audit record requires a valid ISO timestamp.');
  }

  const out: AgentAuditRecord = {
    schemaVersion: '1.0',
    id,
    productId,
    action,
    timestamp
  };
  if (record.taskId?.trim()) out.taskId = record.taskId.trim();
  if (record.traceId?.trim()) out.traceId = record.traceId.trim();
  if (record.actor?.trim()) out.actor = record.actor.trim();
  if (record.resource?.trim()) out.resource = record.resource.trim();
  if (record.decision) out.decision = record.decision;
  if (record.details !== undefined) {
    out.details = sanitizePayload(record.details, policy) as Record<string, unknown>;
  }
  if (record.metadata !== undefined) {
    out.metadata = sanitizePayload(record.metadata, policy) as Record<string, unknown>;
  }
  return out;
}

export class InMemoryAuditStore implements AgentAuditStore {
  private records: AgentAuditRecord[] = [];
  private retention: ResolvedAuditRetentionPolicy;
  private sanitizePolicy: ResolvedPayloadSanitizePolicy;
  private now: () => number;

  constructor(options: InMemoryAuditStoreOptions = {}) {
    this.retention = resolveRetentionPolicy(options.retention);
    this.sanitizePolicy = resolvePayloadSanitizePolicy(options.sanitize);
    this.now = options.now ?? (() => Date.now());
  }

  updateOptions(options: InMemoryAuditStoreOptions): void {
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

  append(record: AgentAuditRecord): AgentAuditRecord {
    this.prune();
    const sanitized = sanitizeAuditRecord(record, this.sanitizePolicy);
    if (this.records.some(item => item.id === sanitized.id)) {
      throw new Error(`Duplicate audit record id "${sanitized.id}".`);
    }
    this.records.push(sanitized);
    if (this.records.length > this.retention.maxRecords) {
      this.records = this.records.slice(this.records.length - this.retention.maxRecords);
    }
    return cloneRecord(sanitized);
  }

  get(id: string): AgentAuditRecord | undefined {
    this.prune();
    const found = this.records.find(item => item.id === id);
    return found ? cloneRecord(found) : undefined;
  }

  list(query: AgentAuditQuery = {}): AgentAuditRecord[] {
    this.prune();
    const sinceMs = query.since ? Date.parse(query.since) : undefined;
    const untilMs = query.until ? Date.parse(query.until) : undefined;
    const filtered = this.records.filter(record => {
      if (query.productId && record.productId !== query.productId) return false;
      if (query.taskId && record.taskId !== query.taskId) return false;
      if (query.traceId && record.traceId !== query.traceId) return false;
      if (query.actor && record.actor !== query.actor) return false;
      if (query.action && record.action !== query.action) return false;
      if (query.resource && record.resource !== query.resource) return false;
      if (query.decision && record.decision !== query.decision) return false;
      const stamp = Date.parse(record.timestamp);
      if (sinceMs !== undefined && Number.isFinite(sinceMs) && stamp < sinceMs) return false;
      if (untilMs !== undefined && Number.isFinite(untilMs) && stamp > untilMs) return false;
      return true;
    });
    const newestFirst = [...filtered].reverse();
    const limit = query.limit !== undefined ? Math.max(0, query.limit) : undefined;
    return newestFirst.slice(0, limit ?? newestFirst.length).map(cloneRecord);
  }

  prune(): number {
    const before = this.records.length;
    if (this.retention.maxAgeMs > 0) {
      const cutoff = this.now() - this.retention.maxAgeMs;
      this.records = this.records.filter(record => {
        const stamp = Date.parse(record.timestamp);
        return !Number.isFinite(stamp) || stamp >= cutoff;
      });
    }
    if (this.records.length > this.retention.maxRecords) {
      this.records = this.records.slice(this.records.length - this.retention.maxRecords);
    }
    return before - this.records.length;
  }

  clear(): void {
    this.records = [];
  }
}
