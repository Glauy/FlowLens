/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Durable FlowLens registry release history, rollback snapshots and
 * observability configuration. Lives under the configured workspace
 * (`.flowlens/agent_releases.json`).
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentObservabilityConfig,
  AgentProductInfo,
  AgentRegistryReleaseState,
  AgentRegistryReleaseSummary,
  AgentRegistrySnapshot,
  PromptTemplateRecord,
  AgentSkillRecord,
  AgentToolPublicMeta,
  AgentWorkflowCatalogRecord
} from '../../../../../src/lib/backend/agentRegistryProtocol.ts';
import type { AgentRegistryOverridesFile } from '../../../packs/flowlens/registry/overrideStore.ts';
import { getWorkspaceRuntimeConfig } from '../../../../storage/workspaceRuntime.ts';

export interface RegistryReleaseSnapshot {
  product: AgentProductInfo;
  workflows: AgentWorkflowCatalogRecord[];
  prompts: PromptTemplateRecord[];
  skills: AgentSkillRecord[];
  tools: AgentToolPublicMeta[];
  overrides: AgentRegistryOverridesFile;
}

export interface PublishRegistryReleaseInput extends RegistryReleaseSnapshot {
  label?: string;
  createdBy?: string;
}

export interface StoredRegistryRelease {
  id: string;
  productId: string;
  productVersion: string;
  label: string;
  createdAt: string;
  createdBy?: string;
  snapshot: RegistryReleaseSnapshot;
}

interface ReleaseStoreFile {
  schemaVersion: 1;
  activeReleaseId: string | null;
  observability: AgentObservabilityConfig;
  releases: StoredRegistryRelease[];
}

export const DEFAULT_OBSERVABILITY_CONFIG: AgentObservabilityConfig = {
  traceSamplingRate: 1,
  traceMaxTraces: 50,
  traceMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  auditMaxRecords: 1000,
  auditMaxAgeMs: 30 * 24 * 60 * 60 * 1000,
  redactedKeys: [],
  alertOnError: true,
  latencyAlertMs: 30_000
};

const MAX_RELEASES = 20;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolveReleaseFilePath(fixedFilePath?: string): string {
  if (fixedFilePath) return path.resolve(fixedFilePath);
  const wsCfg = getWorkspaceRuntimeConfig();
  if (wsCfg.configured && wsCfg.workspaceDir) {
    return path.join(wsCfg.workspaceDir, '.flowlens', 'agent_releases.json');
  }
  return path.resolve(process.cwd(), '.flowlens-dev', 'agent_releases.json');
}

function normalizeNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

export function normalizeObservabilityConfig(
  input: unknown,
  base: AgentObservabilityConfig = DEFAULT_OBSERVABILITY_CONFIG
): AgentObservabilityConfig {
  const raw = input && typeof input === 'object'
    ? (input as Partial<Record<keyof AgentObservabilityConfig, unknown>>)
    : {};
  const redactedKeys = Array.isArray(raw.redactedKeys)
    ? Array.from(
        new Set(
          raw.redactedKeys
            .filter((item): item is string => typeof item === 'string')
            .map(item => item.trim())
            .filter(Boolean)
        )
      ).slice(0, 50)
    : [...base.redactedKeys];
  return {
    traceSamplingRate: normalizeNumber(
      raw.traceSamplingRate,
      base.traceSamplingRate,
      0,
      1
    ),
    traceMaxTraces: Math.round(
      normalizeNumber(raw.traceMaxTraces, base.traceMaxTraces, 1, 500)
    ),
    traceMaxAgeMs: Math.round(
      normalizeNumber(raw.traceMaxAgeMs, base.traceMaxAgeMs, 0, 90 * 24 * 60 * 60 * 1000)
    ),
    auditMaxRecords: Math.round(
      normalizeNumber(raw.auditMaxRecords, base.auditMaxRecords, 1, 10000)
    ),
    auditMaxAgeMs: Math.round(
      normalizeNumber(raw.auditMaxAgeMs, base.auditMaxAgeMs, 0, 365 * 24 * 60 * 60 * 1000)
    ),
    redactedKeys,
    alertOnError:
      typeof raw.alertOnError === 'boolean' ? raw.alertOnError : base.alertOnError,
    latencyAlertMs: Math.round(
      normalizeNumber(raw.latencyAlertMs, base.latencyAlertMs, 0, 600_000)
    )
  };
}

function toSummary(
  release: StoredRegistryRelease,
  activeReleaseId: string | null
): AgentRegistryReleaseSummary {
  return {
    id: release.id,
    productId: release.productId,
    productVersion: release.productVersion,
    label: release.label,
    createdAt: release.createdAt,
    ...(release.createdBy ? { createdBy: release.createdBy } : {}),
    active: release.id === activeReleaseId,
    workflowCount: release.snapshot.workflows.length,
    promptCount: release.snapshot.prompts.length,
    skillCount: release.snapshot.skills.length,
    toolCount: release.snapshot.tools.length
  };
}

export class FlowLensReleaseStore {
  private state: ReleaseStoreFile = {
    schemaVersion: 1,
    activeReleaseId: null,
    observability: clone(DEFAULT_OBSERVABILITY_CONFIG),
    releases: []
  };
  private loadedPath: string | null = null;

  constructor(private readonly fixedFilePath?: string) {}

  private ensureLoaded(): void {
    const filePath = resolveReleaseFilePath(this.fixedFilePath);
    if (this.loadedPath === filePath) return;
    this.loadedPath = filePath;
    this.state = {
      schemaVersion: 1,
      activeReleaseId: null,
      observability: clone(DEFAULT_OBSERVABILITY_CONFIG),
      releases: []
    };
    try {
      if (!fs.existsSync(filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ReleaseStoreFile>;
      this.state.observability = normalizeObservabilityConfig(
        parsed.observability,
        DEFAULT_OBSERVABILITY_CONFIG
      );
      this.state.activeReleaseId =
        typeof parsed.activeReleaseId === 'string' ? parsed.activeReleaseId : null;
      this.state.releases = Array.isArray(parsed.releases)
        ? parsed.releases.filter(
            release => release && typeof release.id === 'string' && release.snapshot
          )
        : [];
    } catch (error) {
      console.warn(
        `[AgentRelease] failed to read release store ${filePath}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  private persist(): void {
    const filePath = resolveReleaseFilePath(this.fixedFilePath);
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tempPath = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tempPath, filePath);
    } catch (error) {
      console.warn(
        `[AgentRelease] failed to persist release store ${filePath}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  getState(): AgentRegistryReleaseState {
    this.ensureLoaded();
    return {
      activeReleaseId: this.state.activeReleaseId,
      releases: this.state.releases.map(release =>
        toSummary(release, this.state.activeReleaseId)
      ),
      observability: {
        ...this.state.observability,
        redactedKeys: [...this.state.observability.redactedKeys]
      }
    };
  }

  publish(input: PublishRegistryReleaseInput): AgentRegistryReleaseSummary {
    this.ensureLoaded();
    const now = new Date();
    const id = `rel_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const label =
      (input.label || '').trim().slice(0, 120) ||
      `发布 ${now.toISOString().slice(0, 16).replace('T', ' ')}`;
    const release: StoredRegistryRelease = {
      id,
      productId: input.product.id,
      productVersion: input.product.version,
      label,
      createdAt: now.toISOString(),
      ...(input.createdBy ? { createdBy: input.createdBy.slice(0, 120) } : {}),
      snapshot: clone({
        product: input.product,
        workflows: input.workflows,
        prompts: input.prompts,
        skills: input.skills,
        tools: input.tools,
        overrides: input.overrides
      })
    };
    this.state.releases = [release, ...this.state.releases].slice(0, MAX_RELEASES);
    this.state.activeReleaseId = id;
    this.persist();
    return toSummary(release, this.state.activeReleaseId);
  }

  rollback(releaseId: string): {
    summary: AgentRegistryReleaseSummary;
    snapshot: RegistryReleaseSnapshot;
  } {
    this.ensureLoaded();
    const release = this.state.releases.find(item => item.id === releaseId);
    if (!release) {
      throw new Error(`未找到发布版本: ${releaseId}`);
    }
    this.state.activeReleaseId = release.id;
    this.persist();
    return {
      summary: toSummary(release, this.state.activeReleaseId),
      snapshot: clone(release.snapshot)
    };
  }

  getSnapshot(releaseId: string): RegistryReleaseSnapshot | undefined {
    this.ensureLoaded();
    const release = this.state.releases.find(item => item.id === releaseId);
    return release ? clone(release.snapshot) : undefined;
  }

  getObservabilityConfig(): AgentObservabilityConfig {
    this.ensureLoaded();
    return {
      ...this.state.observability,
      redactedKeys: [...this.state.observability.redactedKeys]
    };
  }

  saveObservabilityConfig(input: unknown): AgentObservabilityConfig {
    this.ensureLoaded();
    const next = normalizeObservabilityConfig(input, this.state.observability);
    this.state.observability = next;
    this.persist();
    return {
      ...next,
      redactedKeys: [...next.redactedKeys]
    };
  }
}

export const flowLensReleaseStore = new FlowLensReleaseStore();
