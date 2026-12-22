/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryAuditStore,
  InMemoryTraceStore,
  sanitizePayload,
  type AgentAuditRecord,
  type AgentTraceRecord
} from '../packages/agent-governance/src/index.ts';

function makeTrace(
  traceId: string,
  overrides?: Partial<AgentTraceRecord> & { spanName?: string }
): AgentTraceRecord {
  return {
    schemaVersion: '1.0',
    traceId,
    productId: overrides?.productId ?? 'flowlens',
    workflowId: overrides?.workflowId ?? 'preflight_audit',
    taskId: overrides?.taskId ?? 'task_1',
    status: overrides?.status ?? 'completed',
    startedAt: overrides?.startedAt ?? '2026-12-13T00:55:00.000Z',
    endedAt: overrides?.endedAt ?? '2026-12-13T00:59:00.000Z',
    spans: overrides?.spans ?? [
      {
        spanId: 'span_1',
        name: overrides?.spanName ?? 'root',
        kind: 'workflow',
        status: 'completed',
        startedAt: '2026-12-13T00:55:00.000Z',
        endedAt: '2026-12-13T00:59:00.000Z',
        summary: 'summary',
        input: {
          apiKey: 'secret-key',
          prompt: 'p'.repeat(60)
        },
        output: { ok: true },
        metadata: { token: 'hidden-token' }
      }
    ],
    metadata: overrides?.metadata
  };
}

test('sanitizePayload redacts secrets, truncates payloads and handles cycles', () => {
  const cyclic: Record<string, unknown> = { ok: true };
  cyclic.self = cyclic;
  const input = {
    authorization: 'Bearer super-secret',
    nested: {
      apiKey: 'key-123',
      promptTokens: 12,
      geminiApiKey: 'gemini-key',
      customField: 'hide-me',
      'x-api-key': 'header-key'
    },
    longText: 'a'.repeat(40),
    dataUrl: `data:image/png;base64,${'A'.repeat(40)}`,
    items: [1, 2, 3, 4],
    deep: { a: { b: { c: 1 } } },
    cyclic,
    createdAt: new Date('2026-12-13T00:00:00.000Z')
  };

  const output = sanitizePayload(input, {
    maxStringLength: 20,
    maxArrayLength: 2,
    maxDepth: 2,
    redactedKeys: ['custom_field']
  }) as Record<string, unknown>;
  const nested = output.nested as Record<string, unknown>;

  assert.equal(output.authorization, '[REDACTED]');
  assert.equal(nested.apiKey, '[REDACTED]');
  assert.equal(nested.geminiApiKey, '[REDACTED]');
  assert.equal(nested['x-api-key'], '[REDACTED]');
  assert.equal(nested.customField, '[REDACTED]');
  assert.equal(nested.promptTokens, 12);
  assert.match(String(output.longText), /truncated 20 chars/);
  assert.equal(
    output.dataUrl,
    `[omitted data URL (${input.dataUrl.length} chars)]`
  );
  assert.deepEqual(output.items, [1, 2, '[+2 more items truncated]']);
  assert.equal(
    ((output.deep as Record<string, unknown>).a as Record<string, unknown>).b,
    '[Max depth exceeded]'
  );
  assert.equal((output.cyclic as Record<string, unknown>).self, '[Circular]');
  assert.equal(output.createdAt, '2026-12-13T00:00:00.000Z');
  assert.equal(JSON.stringify(output).includes('super-secret'), false);
  assert.equal(JSON.stringify(output).includes('hidden'), false);
});

test('InMemoryTraceStore sanitizes traces, upserts and filters records', () => {
  const nowMs = Date.parse('2026-12-13T01:00:00.000Z');
  const store = new InMemoryTraceStore({
    sanitize: { maxStringLength: 30 },
    retention: { maxTraces: 5, maxAgeMs: 60 * 60 * 1000 },
    now: () => nowMs
  });

  const saved = store.save(makeTrace('trace_1'));
  assert.ok(saved);
  const span = saved.spans[0];
  assert.equal((span.input as Record<string, unknown>).apiKey, '[REDACTED]');
  assert.match(
    JSON.stringify(span.input),
    /truncated/
  );
  assert.equal(
    (span.metadata as Record<string, unknown>).token,
    '[REDACTED]'
  );
  assert.equal(JSON.stringify(saved).includes('secret-key'), false);

  // Returned objects are clones; mutating them cannot corrupt the store.
  span.name = 'MUTATED';
  assert.equal(store.get('trace_1')?.spans[0]?.name, 'root');

  // Upsert replaces in place rather than duplicating.
  store.save(makeTrace('trace_1', { spanName: 'updated' }));
  assert.equal(store.list().length, 1);
  assert.equal(store.get('trace_1')?.spans[0]?.name, 'updated');

  store.save(makeTrace('trace_2', { workflowId: 'create_workflow', status: 'failed' }));
  store.save(makeTrace('trace_3', { productId: 'visuna', workflowId: 'other' }));
  assert.deepEqual(
    store.list({ workflowId: 'create_workflow', status: 'failed' }).map(trace => trace.traceId),
    ['trace_2']
  );
  assert.deepEqual(
    store.list({ productId: 'visuna', limit: 1 }).map(trace => trace.traceId),
    ['trace_3']
  );
});

test('InMemoryTraceStore applies sampling and retention policies', () => {
  const nowMs = Date.parse('2026-12-13T01:00:00.000Z');
  let clock = nowMs;

  const sampled = new InMemoryTraceStore({
    retention: {
      maxTraces: 10,
      maxAgeMs: 60 * 60 * 1000,
      samplingRate: 0,
      alwaysKeepErrors: true
    },
    now: () => clock
  });
  assert.equal(sampled.save(makeTrace('ok_trace')), null);
  assert.ok(sampled.save(makeTrace('failed_trace', { status: 'failed' })));
  assert.deepEqual(sampled.list().map(trace => trace.traceId), ['failed_trace']);

  const customSampler = new InMemoryTraceStore({
    retention: {
      maxTraces: 10,
      maxAgeMs: 60 * 60 * 1000,
      sampler: trace => trace.traceId === 'keep_me'
    },
    now: () => clock
  });
  assert.equal(customSampler.save(makeTrace('drop_me')), null);
  assert.ok(customSampler.save(makeTrace('keep_me')));

  const bounded = new InMemoryTraceStore({
    retention: { maxTraces: 2, maxAgeMs: 60 * 60 * 1000 },
    now: () => clock
  });
  bounded.save(makeTrace('one'));
  bounded.save(makeTrace('two'));
  bounded.save(makeTrace('three'));
  assert.deepEqual(bounded.list().map(trace => trace.traceId), ['three', 'two']);

  clock = nowMs + 2 * 60 * 60 * 1000;
  assert.equal(bounded.prune(), 2);
  assert.equal(bounded.list().length, 0);
});

test('InMemoryAuditStore appends sanitized immutable records and filters', () => {
  const nowMs = Date.parse('2026-12-13T01:00:00.000Z');
  const store = new InMemoryAuditStore({
    sanitize: { maxStringLength: 24 },
    retention: { maxRecords: 10, maxAgeMs: 60 * 60 * 1000 },
    now: () => nowMs
  });
  const base: AgentAuditRecord = {
    schemaVersion: '1.0',
    id: 'audit_1',
    productId: 'flowlens',
    taskId: 'task_1',
    traceId: 'trace_1',
    actor: 'user:alice',
    action: 'prompt.update',
    resource: 'prompt:pi_copilot_core',
    decision: 'allow',
    timestamp: '2026-12-13T00:50:00.000Z',
    details: {
      apiKey: 'secret',
      note: 'n'.repeat(60),
      promptTokens: 12
    },
    metadata: { password: 'hidden' }
  };

  const stored = store.append(base);
  assert.equal(stored.details?.apiKey, '[REDACTED]');
  assert.match(String(stored.details?.note), /truncated/);
  assert.equal(stored.details?.promptTokens, 12);
  assert.equal(stored.metadata?.password, '[REDACTED]');
  assert.equal(base.details?.apiKey, 'secret');

  stored.action = 'mutated';
  assert.equal(store.get('audit_1')?.action, 'prompt.update');

  store.append({
    ...base,
    id: 'audit_2',
    action: 'skill.update',
    timestamp: '2026-12-13T00:55:00.000Z'
  });
  store.append({
    ...base,
    id: 'audit_3',
    action: 'registry.publish',
    decision: 'ask',
    timestamp: '2026-12-13T00:59:00.000Z'
  });

  assert.deepEqual(store.list().map(item => item.id), ['audit_3', 'audit_2', 'audit_1']);
  assert.deepEqual(
    store.list({ action: 'registry.publish' }).map(item => item.id),
    ['audit_3']
  );
  assert.deepEqual(
    store.list({ decision: 'allow' }).map(item => item.id),
    ['audit_2', 'audit_1']
  );
  assert.deepEqual(
    store.list({ since: '2026-12-13T00:54:00.000Z' }).map(item => item.id),
    ['audit_3', 'audit_2']
  );
  assert.deepEqual(store.list({ limit: 1 }).map(item => item.id), ['audit_3']);

  assert.throws(() => store.append(base), /Duplicate audit record id/);
  assert.throws(
    () => store.append({ ...base, id: 'audit_bad', action: '   ' }),
    /action/
  );
  assert.throws(
    () => store.append({ ...base, id: 'audit_bad', timestamp: 'not-a-date' }),
    /timestamp/
  );
});

test('InMemoryAuditStore enforces retention bounds', () => {
  const nowMs = Date.parse('2026-12-13T01:00:00.000Z');
  let clock = nowMs;
  const store = new InMemoryAuditStore({
    retention: { maxRecords: 2, maxAgeMs: 60 * 60 * 1000 },
    now: () => clock
  });
  const record = (id: string, timestamp: string): AgentAuditRecord => ({
    schemaVersion: '1.0',
    id,
    productId: 'flowlens',
    action: 'workflow.update',
    timestamp
  });
  store.append(record('audit_1', '2026-12-13T00:30:00.000Z'));
  store.append(record('audit_2', '2026-12-13T00:40:00.000Z'));
  store.append(record('audit_3', '2026-12-13T00:50:00.000Z'));
  assert.deepEqual(store.list().map(item => item.id), ['audit_3', 'audit_2']);

  clock = nowMs + 2 * 60 * 60 * 1000;
  assert.equal(store.prune(), 2);
  assert.equal(store.list().length, 0);
});
