/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeWorkflowSnapshot } from '../src/lib/backend/contextSerializer.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';
import type { WorkflowAssistRequest } from '../src/lib/backend/protocol.ts';
import {
  handleExtractControls,
  handlePreflightAudit
} from '../server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts';
import type {
  WorkflowStageTraceFinish,
  WorkflowStageTraceInput,
  WorkflowTraceHooks
} from '../server/agent/packs/flowlens/workflowTrace.ts';

const raw: ComfyWorkflowRaw = {
  last_node_id: 2,
  last_link_id: 1,
  nodes: [
    {
      id: 1,
      type: 'CheckpointLoaderSimple',
      pos: [0, 0],
      size: [240, 100],
      flags: {},
      order: 0,
      mode: 0,
      inputs: [],
      outputs: [],
      widgets_values: ['test.safetensors']
    },
    {
      id: 2,
      type: 'SaveImage',
      pos: [320, 0],
      size: [240, 100],
      flags: {},
      order: 1,
      mode: 0,
      inputs: [],
      outputs: [],
      widgets_values: ['FlowLens_Test']
    }
  ],
  links: [[1, 1, 0, 2, 0, 'IMAGE']],
  groups: [],
  version: 0.4
};

test('preflight audit emits stage-level workflow trace hooks', () => {
  const started: WorkflowStageTraceInput[] = [];
  const finished: Array<{
    stageId: string;
    finish: WorkflowStageTraceFinish;
  }> = [];
  const stageBySpan = new Map<string, string>();

  const trace: WorkflowTraceHooks = {
    startStage(input) {
      started.push(input);
      const spanId = `span_${input.stageId}`;
      stageBySpan.set(spanId, input.stageId);
      return spanId;
    },
    finishStage(spanId, input) {
      const stageId = spanId ? stageBySpan.get(spanId) : undefined;
      if (stageId) finished.push({ stageId, finish: input });
    }
  };

  const request: WorkflowAssistRequest = {
    requestId: 'req_preflight_trace',
    taskType: 'preflight_audit',
    workflowId: 'wf_preflight_trace',
    userIntent: '体检这个工作流',
    snapshot: serializeWorkflowSnapshot(raw, {
      workflowId: 'wf_preflight_trace',
      workflowName: 'Preflight Trace Test',
      modelInfo: 'TestModel'
    })
  };

  const events = handlePreflightAudit(
    request,
    {
      targetWfId: 'wf_preflight_trace',
      targetWfName: 'Preflight Trace Test',
      targetModelInfo: 'TestModel',
      targetRaw: raw,
      targetSnapshot: request.snapshot!,
      linkedAssetCount: 0
    },
    trace
  );

  assert.deepEqual(
    started.map(item => item.stageId),
    ['scan', 'rules', 'report']
  );
  assert.deepEqual(
    finished.map(item => [item.stageId, item.finish.status]),
    [
      ['scan', 'completed'],
      ['rules', 'completed'],
      ['report', 'completed']
    ]
  );
  assert.ok(events.some(event => event.event === 'artifact' && event.artifact.kind === 'preflight_audit'));
  assert.ok(events.some(event => event.event === 'proposal'));
});

test('extract controls emits scan/extract/surface stage hooks', () => {
  const started: string[] = [];
  const finished: string[] = [];
  const trace: WorkflowTraceHooks = {
    startStage(input) {
      started.push(input.stageId);
      return `span_${input.stageId}`;
    },
    finishStage(spanId, input) {
      if (spanId) finished.push(`${spanId}:${input.status}`);
    }
  };
  const request: WorkflowAssistRequest = {
    requestId: 'req_controls_trace',
    taskType: 'extract_controls',
    workflowId: 'wf_controls_trace',
    userIntent: '提取控制面',
    snapshot: serializeWorkflowSnapshot(raw, {
      workflowId: 'wf_controls_trace',
      workflowName: 'Controls Trace Test',
      modelInfo: 'TestModel'
    })
  };
  const events = handleExtractControls(
    request,
    {
      targetWfId: 'wf_controls_trace',
      targetWfName: 'Controls Trace Test',
      targetModelInfo: 'TestModel',
      targetRaw: raw,
      targetSnapshot: request.snapshot!,
      linkedAssetCount: 0
    },
    trace
  );
  assert.deepEqual(started, ['scan', 'extract', 'surface']);
  assert.deepEqual(finished, [
    'span_scan:completed',
    'span_extract:completed',
    'span_surface:completed'
  ]);
  assert.ok(events.some(event => event.event === 'artifact' && event.artifact.kind === 'control_surface'));
});
