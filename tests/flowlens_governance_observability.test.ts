/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FlowLensObservabilityManager,
  projectFlowLensTraceToGovernance
} from '../server/agent/hosts/flowlens/observability/governanceObservability.ts';
import {
  FlowLensReleaseStore,
  normalizeObservabilityConfig
} from '../server/agent/hosts/flowlens/observability/releaseStore.ts';
import type { AgentTraceRecord as FlowLensTraceRecord } from '../src/lib/backend/traceProtocol.ts';
import type { AgentRegistryOverridesFile } from '../server/agent/packs/flowlens/registry/overrideStore.ts';

function makeFlowLensTrace(
  traceId: string,
  overrides?: Partial<FlowLensTraceRecord>
): FlowLensTraceRecord {
  const now = Date.parse('2026-12-23T00:00:00.000Z');
  return {
    traceId,
    runtimeId: 'pi-embedded',
    profileId: 'pi-comfy-copilot',
    taskType: 'preflight_audit',
    workflowId: 'wf_1',
    workflowName: 'Test Workflow',
    agentWorkflowId: 'preflight_audit',
    agentWorkflowName: '运行前体检',
    agentWorkflowVersion: '1.0.0',
    userIntent: '体检这个工作流',
    status: 'completed',
    startedAt: now - 500,
    endedAt: now,
    durationMs: 500,
    spanCount: 1,
    toolCallCount: 0,
    llmCallCount: 0,
    spans: [
      {
        spanId: 'span_1',
        name: 'workflow.stage.scan',
        label: '扫描',
        kind: 'stage',
        status: 'completed',
        startedAt: now - 500,
        endedAt: now,
        durationMs: 500,
        summary: '扫描完成',
        input: {
          apiKey: 'secret-key',
          note: 'n'.repeat(200)
        },
        attributes: { workflowId: 'wf_1' }
      }
    ],
    ...overrides
  };
}

test('FlowLens trace projection maps to governance trace contract', () => {
  const trace = makeFlowLensTrace('trace_projection');
  const projected = projectFlowLensTraceToGovernance(trace);
  assert.equal(projected.schemaVersion, '1.0');
  assert.equal(projected.productId, 'flowlens');
  assert.equal(projected.traceId, 'trace_projection');
  assert.equal(projected.workflowId, 'preflight_audit');
  assert.equal(projected.workflowVersion, '1.0.0');
  assert.equal(projected.status, 'completed');
  assert.equal(projected.spans[0]?.kind, 'stage');
  assert.equal(projected.spans[0]?.status, 'completed');
  assert.equal(
    (projected.metadata as { flowlens?: { taskType?: string } })?.flowlens?.taskType,
    'preflight_audit'
  );
});

test('FlowLensObservabilityManager sanitizes traces, evaluates alerts and persists audits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-observability-'));
  const auditFile = path.join(dir, 'agent_audit.jsonl');
  const now = () => Date.parse('2026-12-23T00:00:00.000Z');
  try {
    const manager = new FlowLensObservabilityManager({
      auditFilePath: auditFile,
      now,
      config: {
        traceMaxTraces: 2,
        traceMaxAgeMs: 60_000,
        redactedKeys: ['customField'],
        latencyAlertMs: 200,
        alertOnError: true
      }
    });
    const stored = manager.recordTrace(
      makeFlowLensTrace('trace_alert', {
        durationMs: 500,
        spans: [
          {
            ...makeFlowLensTrace('trace_alert').spans[0],
            input: {
              apiKey: 'secret-key',
              customField: 'private-field',
              note: 'n'.repeat(5000)
            }
          }
        ]
      })
    );
    assert.ok(stored);
    const spanInput = stored.spans[0]?.input as Record<string, unknown>;
    assert.equal(spanInput.apiKey, '[REDACTED]');
    assert.equal(spanInput.customField, '[REDACTED]');
    assert.match(String(spanInput.note), /truncated/);
    assert.equal(JSON.stringify(stored).includes('secret-key'), false);

    const alerts = manager.listAlerts();
    assert.equal(alerts.some(alert => alert.kind === 'latency' && alert.traceId === 'trace_alert'), true);

    manager.recordTrace(
      makeFlowLensTrace('trace_error', {
        status: 'error',
        errorMessage: 'workflow failed',
        durationMs: 50
      })
    );
    assert.equal(
      manager.listAlerts().some(alert => alert.kind === 'error' && alert.traceId === 'trace_error'),
      true
    );

    const audit = manager.recordAudit({
      action: 'prompt.update',
      resource: 'prompt:pi_copilot_core',
      actor: 'tester',
      decision: 'allow',
      details: {
        apiKey: 'audit-secret',
        customField: 'private-field',
        note: 'x'.repeat(100)
      }
    });
    assert.equal(audit.details?.apiKey, '[REDACTED]');
    assert.equal(audit.details?.customField, '[REDACTED]');
    assert.equal(manager.listAudit().length, 1);
    const text = fs.readFileSync(auditFile, 'utf8');
    assert.match(text, /prompt\.update/);
    assert.equal(text.includes('audit-secret'), false);

    // A fresh manager reloads persisted audit JSONL.
    const reloaded = new FlowLensObservabilityManager({
      auditFilePath: auditFile,
      now
    });
    assert.equal(reloaded.listAudit().length, 1);
    assert.equal(reloaded.listAudit()[0]?.id, audit.id);

    // Sampling rate 0 drops successful traces but keeps errors.
    manager.configure({ ...manager.getConfig(), traceSamplingRate: 0 });
    assert.equal(manager.recordTrace(makeFlowLensTrace('trace_dropped')), null);
    assert.ok(
      manager.recordTrace(
        makeFlowLensTrace('trace_failed_kept', {
          status: 'error',
          errorMessage: 'kept'
        })
      )
    );
    const state = manager.getState();
    assert.equal(state.config.traceSamplingRate, 0);
    assert.equal(state.governanceTraceCount >= 1, true);
    assert.equal(state.auditRecordCount, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('FlowLensReleaseStore publishes, rolls back and persists snapshots + observability', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-release-'));
  const filePath = path.join(dir, 'agent_releases.json');
  try {
    const store = new FlowLensReleaseStore(filePath);
    const product = { id: 'flowlens', name: 'FlowLens Agent', version: '2026.12.13' };
    const overrides: AgentRegistryOverridesFile = {
      schemaVersion: 1,
      prompts: {
        pi_copilot_core: { policy: 'policy v1', updatedAt: 1 }
      },
      skills: {}
    };
    const baseInput = {
      product,
      workflows: [],
      prompts: [],
      skills: [],
      tools: [],
      overrides
    };
    const first = store.publish({ ...baseInput, label: 'first release', createdBy: 'tester' });
    assert.equal(first.active, true);
    assert.equal(first.label, 'first release');

    const second = store.publish({
      ...baseInput,
      label: 'second release',
      overrides: {
        schemaVersion: 1,
        prompts: {
          pi_copilot_core: { policy: 'policy v2', updatedAt: 2 }
        },
        skills: {}
      }
    });
    assert.equal(store.getState().activeReleaseId, second.id);

    const rolled = store.rollback(first.id);
    assert.equal(rolled.summary.id, first.id);
    assert.equal(rolled.snapshot.overrides.prompts.pi_copilot_core.policy, 'policy v1');
    assert.equal(store.getState().activeReleaseId, first.id);

    const saved = store.saveObservabilityConfig({
      traceSamplingRate: 2,
      traceMaxTraces: 0,
      traceMaxAgeMs: -10,
      auditMaxRecords: 5,
      auditMaxAgeMs: 1000,
      redactedKeys: [' apiKey ', 'apiKey', 'billingSecret'],
      alertOnError: false,
      latencyAlertMs: -5
    });
    assert.equal(saved.traceSamplingRate, 1);
    assert.equal(saved.traceMaxTraces, 1);
    assert.equal(saved.traceMaxAgeMs, 0);
    assert.deepEqual(saved.redactedKeys, ['apiKey', 'billingSecret']);
    assert.equal(saved.alertOnError, false);
    assert.equal(saved.latencyAlertMs, 0);

    const reloaded = new FlowLensReleaseStore(filePath);
    const state = reloaded.getState();
    assert.equal(state.activeReleaseId, first.id);
    assert.equal(state.releases.length, 2);
    assert.equal(state.releases.find(item => item.id === first.id)?.active, true);
    assert.equal(state.observability.auditMaxRecords, 5);

    assert.deepEqual(
      normalizeObservabilityConfig({ traceSamplingRate: -1 }),
      {
        traceSamplingRate: 0,
        traceMaxTraces: 50,
        traceMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
        auditMaxRecords: 1000,
        auditMaxAgeMs: 30 * 24 * 60 * 60 * 1000,
        redactedKeys: [],
        alertOnError: true,
        latencyAlertMs: 30_000
      }
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
