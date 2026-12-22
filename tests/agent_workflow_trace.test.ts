/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serializeWorkflowSnapshot } from '../src/lib/backend/contextSerializer.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';
import type { WorkflowAssistRequest } from '../src/lib/backend/protocol.ts';
import {
  handleCreateWorkflow,
  handleExtractControls,
  handlePreflightAudit,
  handleSemanticGroup
} from '../server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts';
import { loadComfyKnowledge } from '../server/agent/hosts/flowlens/knowledgeLoader.ts';
import { organizeWorkflowWithLlm } from '../server/services/workflowSemanticOrganizer.ts';
import { startSemanticGroupLlmRun } from '../server/agent/hosts/flowlens/observability/semanticGroupLlmRun.ts';
import { FlowLensTaskStore } from '../server/agent/hosts/flowlens/observability/taskStore.ts';
import { LlmApiError, type LlmClientAdapter } from '../server/llm/types.ts';
import type { AgentTraceRecord } from '../src/lib/backend/traceProtocol.ts';
import { runFlowLensWorkflow } from '../server/agent/packs/flowlens/workflows/workflowRunner.ts';
import type { AgentWorkflowDefinition } from '../packages/agent-governance/src/index.ts';
import type {
  WorkflowEngineRunSummary,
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
  let reported: WorkflowEngineRunSummary | undefined;
  const trace: WorkflowTraceHooks = {
    startStage(input) {
      return input.stageId;
    },
    finishStage(spanId, input) {
      if (spanId) finished.push(`${spanId}:${input.status}`);
    },
    reportEngineRun(summary) {
      reported = summary;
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
  assert.equal(reported?.status, 'failed');
  assert.equal(reported?.workflowId, 'test_preflight_failure');
  assert.equal(
    reported?.stages.find(stage => stage.stageId === 'rules')?.attempts,
    1
  );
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

test('create workflow emits engine stage trace hooks and records compilation metadata', async () => {
  const started: WorkflowStageTraceInput[] = [];
  const finished: Array<{ stageId: string; finish: WorkflowStageTraceFinish }> = [];
  const stageBySpan = new Map<string, string>();
  let reported: WorkflowEngineRunSummary | undefined;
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
    },
    reportEngineRun(summary) {
      reported = summary;
    }
  };
  const request: WorkflowAssistRequest = {
    requestId: 'req_create_trace',
    taskType: 'create_workflow',
    userIntent: '创建一个 Z-Image 文生图工作流'
  };
  const knowledge = loadComfyKnowledge();
  const events = await handleCreateWorkflow(
    request,
    request.userIntent || '',
    false,
    { knowledge },
    trace
  );

  assert.deepEqual(
    started.map(item => [item.stageId, item.title]),
    [
      ['resolve', '解析模型与任务'],
      ['guard', '校验任务定义'],
      ['compile', '编译节点拓扑'],
      ['proposal', '生成创建提案']
    ]
  );
  assert.deepEqual(
    finished.map(item => [item.stageId, item.finish.status]),
    [
      ['resolve', 'completed'],
      ['guard', 'completed'],
      ['compile', 'completed'],
      ['proposal', 'completed']
    ]
  );
  const compileFinish = finished.find(item => item.stageId === 'compile')?.finish;
  const compileOutput = compileFinish?.output as
    | { modelId?: string; recipeId?: string; knowledgeVersion?: string }
    | undefined;
  assert.equal(compileOutput?.modelId, 'z-image-turbo');
  assert.ok(compileOutput?.recipeId);
  assert.equal(compileOutput?.knowledgeVersion, knowledge.knowledgeVersion);
  assert.equal(reported?.status, 'verified');
  assert.equal(reported?.workflowId, 'create_workflow');
  assert.equal(reported?.checks[0]?.id, 'create_proposal_emitted');
  assert.equal(reported?.checks[0]?.status, 'pass');
  assert.equal(reported?.versions.knowledge, knowledge.knowledgeVersion);
  assert.equal(
    reported?.stages.find(stage => stage.stageId === 'compile')?.attempts,
    1
  );
  assert.deepEqual(
    events.map(event => event.event),
    ['plan', 'tool_call', 'delta_text', 'proposal', 'stage', 'done']
  );
});

test('compound create workflow runs the match stage and emits link/open actions', async () => {
  const started: string[] = [];
  const finished: Array<{ stageId: string; finish: WorkflowStageTraceFinish }> = [];
  const stageBySpan = new Map<string, string>();
  const trace: WorkflowTraceHooks = {
    startStage(input) {
      started.push(input.stageId);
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
    requestId: 'req_compound_create',
    taskType: 'create_workflow',
    userIntent: '创建一个 Flux 工作流并绑定参考图',
    workspaceCatalog: {
      activeView: 'canvas',
      workflows: [],
      assets: [
        {
          id: 'asset_ref_1',
          name: 'portrait_ref.png',
          type: 'reference',
          mimeType: 'image/png'
        }
      ],
      availableCategories: []
    }
  };
  const events = await handleCreateWorkflow(
    request,
    request.userIntent || '',
    true,
    { knowledge: loadComfyKnowledge() },
    trace
  );

  assert.deepEqual(started, ['resolve', 'guard', 'compile', 'match', 'proposal']);
  const matchFinish = finished.find(item => item.stageId === 'match')?.finish;
  assert.equal(matchFinish?.summary, '匹配素材 asset_ref_1');
  assert.deepEqual(matchFinish?.output, {
    matchedAssetId: 'asset_ref_1',
    actionCount: 3
  });
  const proposal = events.find(
    (event): event is Extract<typeof event, { event: 'proposal' }> =>
      event.event === 'proposal'
  );
  assert.deepEqual(
    proposal?.actions.map(action => action.type),
    ['CREATE_WORKFLOW', 'LINK_ASSET', 'OPEN_WORKFLOW']
  );
});

test('create workflow returns structured resolution errors through the engine', async () => {
  const started: string[] = [];
  const finished: string[] = [];
  const trace: WorkflowTraceHooks = {
    startStage(input) {
      started.push(input.stageId);
      return input.stageId;
    },
    finishStage(spanId, input) {
      if (spanId) finished.push(`${spanId}:${input.status}`);
    }
  };
  const request: WorkflowAssistRequest = {
    requestId: 'req_create_error',
    taskType: 'create_workflow',
    userIntent: '创建一个 MiniMax H3 文生图工作流'
  };
  const events = await handleCreateWorkflow(
    request,
    request.userIntent || '',
    false,
    { knowledge: loadComfyKnowledge() },
    trace
  );

  const error = events.find(event => event.event === 'error');
  assert.ok(error && error.event === 'error');
  assert.equal(error.code, 'UNSUPPORTED_MODEL');
  assert.equal(events.some(event => event.event === 'proposal'), false);
  assert.equal(events[events.length - 1]?.event, 'done');
  assert.deepEqual(started, ['resolve']);
  assert.deepEqual(finished, ['resolve:error']);
});

test('semantic group llm emits compact/organize/repair/proposal stage hooks', async () => {
  const started: WorkflowStageTraceInput[] = [];
  const finished: Array<{ stageId: string; finish: WorkflowStageTraceFinish }> = [];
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
  const adapter: LlmClientAdapter = {
    providerId: 'gemini',
    defaultModel: 'gemini-test',
    isConfigured: () => true,
    async generateJson<T>() {
      return {
        data: {
          workflowSummary: '测试语义分组',
          groups: [
            { title: '模型加载', stage: 'loaders', nodeIds: ['1'] },
            { title: '输出保存', stage: 'output', nodeIds: ['2'] }
          ]
        } as T,
        providerId: 'gemini',
        model: 'gemini-test',
        rawText: '{}',
        usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 }
      };
    }
  };
  const input = {
    workflowId: 'wf_semantic_llm',
    workflowName: 'Semantic LLM Test',
    modelInfo: 'TestModel',
    nodes: [
      { id: '1', type: 'CheckpointLoaderSimple' },
      { id: '2', type: 'SaveImage' }
    ],
    links: [{ from: '1', to: '2' }]
  };

  const result = await organizeWorkflowWithLlm(input, { adapter, trace });
  assert.deepEqual(
    started.map(item => [item.stageId, item.title]),
    [
      ['compact', '压缩节点上下文'],
      ['organize', 'LLM 语义分组'],
      ['repair', '确定性修复与排他校验'],
      ['proposal', '生成分组提案']
    ]
  );
  assert.deepEqual(
    finished.map(item => [item.stageId, item.finish.status]),
    [
      ['compact', 'completed'],
      ['organize', 'completed'],
      ['repair', 'completed'],
      ['proposal', 'completed']
    ]
  );
  const organizeFinish = finished.find(item => item.stageId === 'organize')?.finish;
  assert.equal(
    (organizeFinish?.output as { providerId?: string } | undefined)?.providerId,
    'gemini'
  );
  assert.equal(
    (organizeFinish?.output as { rawGroupCount?: number } | undefined)?.rawGroupCount,
    2
  );
  assert.equal(result.groups.length, 2);
});

test('semantic group llm run persists task state and workflow trace', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-semantic-llm-'));
  const filePath = path.join(dir, 'agent_tasks.json');
  try {
    const store = new FlowLensTaskStore(filePath);
    let latest: AgentTraceRecord | undefined;
    const run = startSemanticGroupLlmRun({
      userWorkflowId: 'wf_semantic_llm',
      workflowName: 'Semantic LLM Test',
      modelInfo: 'TestModel',
      nodeCount: 2,
      linkCount: 1,
      providerId: 'gemini',
      model: 'gemini-test',
      taskStore: store,
      traceId: 'sem_req_test',
      traceSink: {
        onTraceUpsert(trace) {
          latest = JSON.parse(JSON.stringify(trace)) as AgentTraceRecord;
        },
        onClear() {}
      }
    });
    const adapter: LlmClientAdapter = {
      providerId: 'gemini',
      defaultModel: 'gemini-test',
      isConfigured: () => true,
      async generateJson<T>() {
        return {
          data: {
            workflowSummary: '测试语义分组',
            groups: [
              { title: '模型加载', stage: 'loaders', nodeIds: ['1'] },
              { title: '输出保存', stage: 'output', nodeIds: ['2'] }
            ]
          } as T,
          providerId: 'gemini',
          model: 'gemini-test',
          rawText: '{}'
        };
      }
    };
    const input = {
      workflowId: 'wf_semantic_llm',
      workflowName: 'Semantic LLM Test',
      modelInfo: 'TestModel',
      nodes: [
        { id: '1', type: 'CheckpointLoaderSimple' },
        { id: '2', type: 'SaveImage' }
      ],
      links: [{ from: '1', to: '2' }]
    };
    const result = await organizeWorkflowWithLlm(input, {
      adapter,
      trace: run.hooks
    });
    run.completeSuccess({
      groupCount: result.groups.length,
      providerId: result.providerId,
      model: result.model,
      durationMs: result.durationMs,
      workflowSummary: result.workflowSummary
    });

    const reloaded = new FlowLensTaskStore(filePath);
    const task = reloaded.getTask('sem_req_test');
    assert.ok(task);
    assert.equal(task.workflowId, 'semantic_group_llm');
    assert.equal(task.status, 'completed');
    assert.deepEqual(
      task.stages.map(stage => `${stage.stageId}:${stage.status}`),
      [
        'compact:completed',
        'organize:completed',
        'repair:completed',
        'proposal:completed'
      ]
    );
    assert.deepEqual(task.proposals, [{ type: 'ASSIGN_GROUPS', count: 1 }]);
    assert.equal(task.inputSummary?.workflowId, 'wf_semantic_llm');
    assert.ok(latest);
    assert.equal(latest.status, 'completed');
    assert.equal(latest.agentWorkflowId, 'semantic_group_llm');
    assert.equal(latest.taskType, 'semantic_group_llm');
    const spans = latest.spans ?? [];
    assert.ok(
      spans.some(
        span =>
          span.kind === 'workflow' &&
          span.name === 'workflow.semantic_group_llm' &&
          span.status === 'completed'
      )
    );
    assert.deepEqual(
      spans.filter(span => span.kind === 'stage').map(span => span.name),
      [
        'workflow.stage.compact',
        'workflow.stage.organize',
        'workflow.stage.repair',
        'workflow.stage.proposal'
      ]
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('semantic group llm run records failure state and trace error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-semantic-fail-'));
  const filePath = path.join(dir, 'agent_tasks.json');
  try {
    const store = new FlowLensTaskStore(filePath);
    let latest: AgentTraceRecord | undefined;
    const run = startSemanticGroupLlmRun({
      userWorkflowId: 'wf_semantic_llm',
      workflowName: 'Semantic LLM Test',
      nodeCount: 2,
      linkCount: 1,
      providerId: 'gemini',
      taskStore: store,
      traceId: 'sem_req_fail',
      traceSink: {
        onTraceUpsert(trace) {
          latest = JSON.parse(JSON.stringify(trace)) as AgentTraceRecord;
        },
        onClear() {}
      }
    });
    const adapter: LlmClientAdapter = {
      providerId: 'gemini',
      defaultModel: 'gemini-test',
      isConfigured: () => true,
      async generateJson<T>(): Promise<never> {
        throw new LlmApiError('rate limited', {
          statusCode: 429,
          code: 'RATE_LIMITED',
          providerId: 'gemini'
        });
      }
    };
    let caught: unknown;
    try {
      await organizeWorkflowWithLlm(
        {
          nodes: [
            { id: '1', type: 'CheckpointLoaderSimple' },
            { id: '2', type: 'SaveImage' }
          ],
          links: [{ from: '1', to: '2' }]
        },
        { adapter, trace: run.hooks }
      );
    } catch (error) {
      caught = error;
      run.completeError(error, false);
    }
    assert.ok(caught instanceof LlmApiError);

    const reloaded = new FlowLensTaskStore(filePath);
    const task = reloaded.getTask('sem_req_fail');
    assert.ok(task);
    assert.equal(task.status, 'failed');
    assert.equal(task.error?.code, 'RATE_LIMITED');
    assert.deepEqual(
      task.stages.map(stage => `${stage.stageId}:${stage.status}`),
      [
        'compact:completed',
        'organize:failed',
        'repair:pending',
        'proposal:pending'
      ]
    );
    assert.equal(latest?.status, 'error');
    assert.ok(
      (latest?.spans ?? []).some(
        span =>
          span.kind === 'workflow' &&
          span.name === 'workflow.semantic_group_llm' &&
          span.status === 'error'
      )
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
