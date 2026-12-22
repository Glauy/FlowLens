/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens host bridge to the generic governance Trace/Audit stores.
 * Keeps the development Trace UI shape intact while projecting traces into the
 * sanitized governance store and recording durable audit records.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  InMemoryAuditStore,
  InMemoryTraceStore,
  type AgentAuditQuery,
  type AgentAuditRecord,
  type AgentTraceRecord as GovernanceTraceRecord,
  type AgentTraceSpan as GovernanceTraceSpan
} from '../../../../../packages/agent-governance/src/index.ts';
import type {
  AgentObservabilityAlert,
  AgentObservabilityConfig,
  AgentObservabilityState
} from '../../../../../src/lib/backend/agentRegistryProtocol.ts';
import type {
  AgentTraceRecord as FlowLensTraceRecord,
  AgentTraceSpan as FlowLensTraceSpan,
  TraceSpanKind
} from '../../../../../src/lib/backend/traceProtocol.ts';
import { getWorkspaceRuntimeConfig } from '../../../../storage/workspaceRuntime.ts';
import {
  DEFAULT_OBSERVABILITY_CONFIG,
  normalizeObservabilityConfig
} from './releaseStore.ts';

export interface AuditWriteInput {
  action: string;
  resource?: string;
  taskId?: string;
  traceId?: string;
  actor?: string;
  decision?: AgentAuditRecord['decision'];
  details?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  productId?: string;
  id?: string;
  timestamp?: string;
}

export interface FlowLensObservabilityManagerOptions {
  config?: Partial<AgentObservabilityConfig>;
  auditFilePath?: string;
  now?: () => number;
}

function defaultAuditFilePath(): string {
  const wsCfg = getWorkspaceRuntimeConfig();
  if (wsCfg.configured && wsCfg.workspaceDir) {
    return path.join(wsCfg.workspaceDir, '.flowlens', 'agent_audit.jsonl');
  }
  return path.resolve(process.cwd(), '.flowlens-dev', 'agent_audit.jsonl');
}

function compactRecord(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function mapSpanKind(
  kind: TraceSpanKind
): GovernanceTraceSpan['kind'] {
  return kind === 'sse' ? 'other' : kind;
}

function mapSpanStatus(
  status: FlowLensTraceSpan['status']
): GovernanceTraceSpan['status'] {
  return status === 'error' ? 'failed' : status;
}

function iso(timestamp: number): string {
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime())
    ? date.toISOString()
    : new Date(0).toISOString();
}

export function projectFlowLensTraceToGovernance(
  trace: FlowLensTraceRecord
): GovernanceTraceRecord {
  const flowLensMeta = compactRecord({
    runtimeId: trace.runtimeId,
    profileId: trace.profileId,
    taskType: trace.taskType,
    workflowId: trace.workflowId,
    workflowName: trace.workflowName,
    agentWorkflowId: trace.agentWorkflowId,
    agentWorkflowName: trace.agentWorkflowName,
    agentWorkflowVersion: trace.agentWorkflowVersion,
    skillIds: trace.skillIds,
    promptIds: trace.promptIds,
    userIntent: trace.userIntent,
    providerId: trace.providerId,
    model: trace.model,
    durationMs: trace.durationMs,
    spanCount: trace.spanCount,
    toolCallCount: trace.toolCallCount,
    llmCallCount: trace.llmCallCount,
    errorMessage: trace.errorMessage,
    sseEventsSummary: trace.sseEventsSummary,
    canReplay: trace.canReplay,
    replayedFromTraceId: trace.replayedFromTraceId
  });

  return {
    schemaVersion: '1.0',
    traceId: trace.traceId,
    productId: 'flowlens',
    taskId: trace.traceId,
    ...(trace.agentWorkflowId || trace.workflowId
      ? { workflowId: trace.agentWorkflowId ?? trace.workflowId }
      : {}),
    ...(trace.agentWorkflowVersion
      ? { workflowVersion: trace.agentWorkflowVersion }
      : {}),
    status:
      trace.status === 'error'
        ? 'failed'
        : trace.status === 'running'
          ? 'running'
          : 'completed',
    startedAt: iso(trace.startedAt),
    ...(trace.endedAt !== undefined ? { endedAt: iso(trace.endedAt) } : {}),
    spans: trace.spans.map(span => {
      const metadata = compactRecord({
        label: span.label,
        dependsOnSpanIds: span.dependsOnSpanIds,
        durationMs: span.durationMs
      });
      return {
        spanId: span.spanId,
        ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
        name: span.name,
        kind: mapSpanKind(span.kind),
        status: mapSpanStatus(span.status),
        startedAt: iso(span.startedAt),
        ...(span.endedAt !== undefined ? { endedAt: iso(span.endedAt) } : {}),
        ...(span.summary ? { summary: span.summary } : {}),
        ...(span.input !== undefined ? { input: span.input } : {}),
        ...(span.output !== undefined ? { output: span.output } : {}),
        ...(span.attributes ? { attributes: span.attributes } : {}),
        ...(span.usage ? { usage: span.usage } : {}),
        ...(span.error
          ? { error: { code: 'SPAN_ERROR', message: span.error } }
          : {}),
        ...(Object.keys(metadata).length > 0
          ? { metadata: { flowlens: metadata } }
          : {})
      };
    }),
    ...(trace.tokenUsage ? { usage: trace.tokenUsage } : {}),
    metadata: { flowlens: flowLensMeta }
  };
}

export class FlowLensObservabilityManager {
  private config: AgentObservabilityConfig;
  private readonly traceStore: InMemoryTraceStore;
  private readonly auditStore: InMemoryAuditStore;
  private readonly auditFilePath: string;
  private readonly now: () => number;
  private alerts: AgentObservabilityAlert[] = [];

  constructor(options: FlowLensObservabilityManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.config = normalizeObservabilityConfig(
      { ...DEFAULT_OBSERVABILITY_CONFIG, ...(options.config ?? {}) },
      DEFAULT_OBSERVABILITY_CONFIG
    );
    this.auditFilePath = options.auditFilePath ?? defaultAuditFilePath();
    this.traceStore = new InMemoryTraceStore({
      retention: this.traceRetention(),
      sanitize: { redactedKeys: this.config.redactedKeys },
      now: this.now
    });
    this.auditStore = new InMemoryAuditStore({
      retention: this.auditRetention(),
      sanitize: { redactedKeys: this.config.redactedKeys },
      now: this.now
    });
    this.loadAuditFile();
  }

  private traceRetention() {
    return {
      samplingRate: this.config.traceSamplingRate,
      maxTraces: this.config.traceMaxTraces,
      maxAgeMs: this.config.traceMaxAgeMs,
      alwaysKeepErrors: true
    };
  }

  private auditRetention() {
    return {
      maxRecords: this.config.auditMaxRecords,
      maxAgeMs: this.config.auditMaxAgeMs
    };
  }

  private loadAuditFile(): void {
    if (!this.auditFilePath || !fs.existsSync(this.auditFilePath)) return;
    try {
      const lines = fs.readFileSync(this.auditFilePath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as AgentAuditRecord;
          this.auditStore.append(parsed);
        } catch {
          // Ignore malformed or duplicate persisted lines.
        }
      }
    } catch (error) {
      console.warn(
        `[AgentAudit] failed to read audit log ${this.auditFilePath}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  private appendAuditFile(record: AgentAuditRecord): void {
    try {
      fs.mkdirSync(path.dirname(this.auditFilePath), { recursive: true });
      fs.appendFileSync(this.auditFilePath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (error) {
      console.warn(
        `[AgentAudit] failed to append audit log ${this.auditFilePath}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  getConfig(): AgentObservabilityConfig {
    return {
      ...this.config,
      redactedKeys: [...this.config.redactedKeys]
    };
  }

  configure(config: unknown): AgentObservabilityConfig {
    this.config = normalizeObservabilityConfig(config, this.config);
    this.traceStore.updateOptions({
      retention: this.traceRetention(),
      sanitize: { redactedKeys: this.config.redactedKeys },
      now: this.now
    });
    this.auditStore.updateOptions({
      retention: this.auditRetention(),
      sanitize: { redactedKeys: this.config.redactedKeys },
      now: this.now
    });
    return this.getConfig();
  }

  recordAudit(input: AuditWriteInput): AgentAuditRecord {
    const timestamp = input.timestamp ?? new Date(this.now()).toISOString();
    if (!Number.isFinite(Date.parse(timestamp))) {
      throw new Error('审计记录 timestamp 无效。');
    }
    const record: AgentAuditRecord = {
      schemaVersion: '1.0',
      id:
        input.id ??
        `audit_${this.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      productId: input.productId ?? 'flowlens',
      action: input.action,
      timestamp,
      ...(input.resource ? { resource: input.resource } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
      ...(input.traceId ? { traceId: input.traceId } : {}),
      ...(input.actor ? { actor: input.actor } : {}),
      ...(input.decision ? { decision: input.decision } : {}),
      ...(input.details ? { details: input.details } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {})
    };
    const stored = this.auditStore.append(record);
    this.appendAuditFile(stored);
    return stored;
  }

  recordAuditSafe(input: AuditWriteInput): AgentAuditRecord | undefined {
    try {
      return this.recordAudit(input);
    } catch (error) {
      console.warn(
        `[AgentAudit] failed to record ${input.action}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return undefined;
    }
  }

  listAudit(query: AgentAuditQuery = {}): AgentAuditRecord[] {
    return this.auditStore.list(query);
  }

  recordTrace(trace: FlowLensTraceRecord): GovernanceTraceRecord | null {
    try {
      const projected = projectFlowLensTraceToGovernance(trace);
      const stored = this.traceStore.save(projected);
      this.evaluateAlerts(trace);
      return stored;
    } catch (error) {
      console.warn(
        `[AgentTrace] failed to project trace ${trace.traceId}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return null;
    }
  }

  private evaluateAlerts(trace: FlowLensTraceRecord): void {
    const hasError = trace.status === 'error' || Boolean(trace.errorMessage);
    if (this.config.alertOnError && hasError) {
      this.addAlert({
        id: `alert_${trace.traceId}_error`,
        ...(trace.traceId ? { traceId: trace.traceId } : {}),
        kind: 'error',
        message:
          trace.errorMessage ||
          `Trace ${trace.traceId} 执行失败`,
        createdAt: new Date(this.now()).toISOString()
      });
    }
    if (
      this.config.latencyAlertMs > 0 &&
      trace.durationMs !== undefined &&
      trace.durationMs > this.config.latencyAlertMs
    ) {
      this.addAlert({
        id: `alert_${trace.traceId}_latency`,
        ...(trace.traceId ? { traceId: trace.traceId } : {}),
        kind: 'latency',
        message: `Trace ${trace.traceId} 耗时 ${trace.durationMs}ms，超过阈值 ${this.config.latencyAlertMs}ms`,
        createdAt: new Date(this.now()).toISOString()
      });
    }
  }

  private addAlert(alert: AgentObservabilityAlert): void {
    const existing = this.alerts.findIndex(item => item.id === alert.id);
    if (existing >= 0) this.alerts.splice(existing, 1);
    this.alerts.unshift(alert);
    this.alerts = this.alerts.slice(0, 50);
  }

  listAlerts(): AgentObservabilityAlert[] {
    return this.alerts.map(alert => ({ ...alert }));
  }

  getState(): AgentObservabilityState {
    return {
      config: this.getConfig(),
      alerts: this.listAlerts(),
      governanceTraceCount: this.traceStore.list().length,
      auditRecordCount: this.auditStore.list().length
    };
  }

  clear(): void {
    this.traceStore.clear();
    this.auditStore.clear();
    this.alerts = [];
  }
}

let activeManager: FlowLensObservabilityManager | undefined;

export function getFlowLensObservabilityManager(): FlowLensObservabilityManager {
  if (!activeManager) {
    activeManager = new FlowLensObservabilityManager();
  }
  return activeManager;
}

export function configureFlowLensObservability(
  config: AgentObservabilityConfig
): AgentObservabilityConfig {
  const manager = getFlowLensObservabilityManager();
  return manager.configure(config);
}

export function resetFlowLensObservabilityForTests(): void {
  activeManager = undefined;
}

export const flowLensObservability = {
  recordAudit(input: AuditWriteInput): AgentAuditRecord {
    return getFlowLensObservabilityManager().recordAudit(input);
  },
  recordAuditSafe(input: AuditWriteInput): AgentAuditRecord | undefined {
    return getFlowLensObservabilityManager().recordAuditSafe(input);
  },
  listAudit(query?: AgentAuditQuery): AgentAuditRecord[] {
    return getFlowLensObservabilityManager().listAudit(query);
  },
  recordTrace(trace: FlowLensTraceRecord): GovernanceTraceRecord | null {
    return getFlowLensObservabilityManager().recordTrace(trace);
  },
  getState(): AgentObservabilityState {
    return getFlowLensObservabilityManager().getState();
  },
  getConfig(): AgentObservabilityConfig {
    return getFlowLensObservabilityManager().getConfig();
  },
  configure(config: unknown): AgentObservabilityConfig {
    return getFlowLensObservabilityManager().configure(config);
  }
};
