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
  handlePreflightAudit,
  handleSemanticGroup
} from '../server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts';
import { runFlowLensWorkflow } from '../server/agent/packs/flowlens/workflows/workflowRunner.ts';
import type { AgentWorkflowDefinition } from '../packages/agent-governance/src/index.ts';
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

test('preflight audit emits stage-level workflow trace hooks', async () => {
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

  const events = await handlePreflightAudit(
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
    started.map(item => item.title),
    ['扫描图与输入槽位', '执行确定性体检规则', '生成体检卡与聚焦提案']
  );
  assert.deepEqual(
    finished.map(item => [item.stageId, item.finish.status]),
    [
      ['scan', 'completed'],
      ['rules', 'completed'],
      ['report', 'completed']
    ]
  );
  const scanFinish = finished.find(item => item.stageId === 'scan')?.finish;
  assert.equal(scanFinish?.summary, '2 节点 / 1 连线');
  const rulesFinish = finished.find(item => item.stageId === 'rules')?.finish;
  assert.match(rulesFinish?.summary ?? '', /^执行 \d+ 项规则校验$/);
  const reportFinish = finished.find(item => item.stageId === 'report')?.finish;
  assert.equal(
    (reportFinish?.output as { artifactKind?: string } | undefined)?.artifactKind,
    'preflight_audit'
  );
  assert.deepEqual(
    events.map(event => event.event),
    ['plan', 'tool_call', 'artifact', 'delta_text', 'proposal', 'stage', 'done']
  );
  assert.ok(events.some(event => event.event === 'artifact' && event.artifact.kind === 'preflight_audit'));
  assert.ok(events.some(event => event.event === 'proposal'));
});

test('workflow runner fails closed and marks stage trace error', async () => {
  const finished: string[] = [];
  const trace: WorkflowTraceHooks = {
    startStage(input) {
      return input.stageId;
    },
    finishStage(spanId, input) {
      if (spanId) finished.push(`${spanId}:${input.status}`);
    }
  };
  const workflow: AgentWorkflowDefinition = {
    schemaVersion: '1.0',
    id: 'test_preflight_failure',
    version: '1.0.0',
    title: '失败闭合测试',
    stages: [
      { id: 'scan', kind: 'deterministic', handler: 'scan' },
      {
        id: 'rules',
        kind: 'deterministic',
        handler: 'rules',
        dependsOn: ['scan']
      },
      {
        id: 'report',
        kind: 'deterministic',
        handler: 'report',
        dependsOn: ['rules']
      }
    ],
    completion: {
      requiredStages: ['scan', 'rules', 'report'],
      requiredArtifacts: ['preflight_audit'],
      requiredChecks: []
    }
  };

  const run = await runFlowLensWorkflow({
    workflow,
    handlers: {
      scan: () => ({ output: { ok: true } }),
      rules: () => {
        throw new Error('audit exploded');
      },
      report: () => ({
        artifacts: [
          { schemaVersion: '1.0', kind: 'preflight_audit', payload: {} }
        ]
      })
    },
    trace
  });

  assert.equal(run.task.status, 'failed');
  assert.equal(run.task.error?.code, 'STAGE_FAILED');
  assert.equal(run.task.error?.message, 'audit exploded');
  assert.equal(
    run.task.stages?.find(stage => stage.stageId === 'rules')?.status,
    'failed'
  );
  assert.equal(
    run.task.stages?.find(stage => stage.stageId === 'report')?.status,
    'pending'
  );
  assert.deepEqual(finished, ['scan:completed', 'rules:error']);
});

test('semantic group emits stage trace hooks through the workflow engine', async () => {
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
    requestId: 'req_semantic_trace',
    taskType: 'semantic_group',
    workflowId: 'wf_semantic_trace',
    userIntent: '按阶段分组',
    snapshot: serializeWorkflowSnapshot(raw, {
      workflowId: 'wf_semantic_trace',
      workflowName: 'Semantic Trace Test',
      modelInfo: 'TestModel'
    })
  };
  const ctx = {
    targetWfId: 'wf_semantic_trace',
    targetWfName: 'Semantic Trace Test',
    targetModelInfo: 'TestModel',
    targetRaw: raw,
    targetSnapshot: request.snapshot!,
    linkedAssetCount: 0
  };

  const events = await handleSemanticGroup(request, ctx, false, trace);
  assert.deepEqual(
    started.map(item => [item.stageId, item.title]),
    [
      ['classify', '按阶段分类节点'],
      ['group', '生成排他分组与报告'],
      ['proposal', '生成分组提案']
    ]
  );
  assert.deepEqual(
    finished.map(item => [item.stageId, item.finish.status]),
    [
      ['classify', 'completed'],
      ['group', 'completed'],
      ['proposal', 'completed']
    ]
  );
  const proposalFinish = finished.find(item => item.stageId === 'proposal')?.finish;
  assert.match(proposalFinish?.summary ?? '', /^生成 \d+ 组、\d+ 项提案$/);
  assert.deepEqual(
    events.map(event => event.event),
    ['tool_call', 'delta_text', 'proposal', 'stage', 'done']
  );
  const proposal = events.find(
    (event): event is Extract<typeof event, { event: 'proposal' }> =>
      event.event === 'proposal'
  );
  assert.deepEqual(
    proposal?.actions.map(action => action.type),
    ['ASSIGN_GROUPS']
  );

  const compoundEvents = await handleSemanticGroup(request, ctx, true);
  const compoundProposal = compoundEvents.find(
    (event): event is Extract<typeof event, { event: 'proposal' }> =>
      event.event === 'proposal'
  );
  assert.deepEqual(
    compoundProposal?.actions.slice(0, 2).map(action => action.type),
    ['ASSIGN_GROUPS', 'DRAFT_NOTE']
  );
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
