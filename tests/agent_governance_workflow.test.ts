/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryAgentTaskStore,
  InMemoryStageHandlerRegistry,
  WorkflowEngine,
  type AgentTask,
  type AgentWorkflowDefinition,
  type WorkflowGateEvaluator
} from '../packages/agent-governance/src/index.ts';

const baseWorkflow: AgentWorkflowDefinition = {
  schemaVersion: '1.0',
  id: 'test.preflight',
  version: '1.0.0',
  title: '测试体检流程',
  stages: [
    { id: 'scan', kind: 'tool', tool: 'scan' },
    { id: 'audit', kind: 'deterministic', handler: 'audit', dependsOn: ['scan'] },
    { id: 'report', kind: 'llm', prompt: 'report', dependsOn: ['audit'] }
  ],
  completion: {
    requiredStages: ['scan', 'audit', 'report'],
    requiredArtifacts: ['report'],
    requiredChecks: ['schema_valid']
  }
};

function createHandlers() {
  const handlers = new InMemoryStageHandlerRegistry();
  handlers.register('scan', async () => ({
    output: { nodeCount: 3 },
    artifacts: [{ schemaVersion: '1.0', kind: 'scan', payload: { nodeCount: 3 } }]
  }));
  handlers.register('audit', async () => ({
    output: { issueCount: 1 },
    checks: [{ id: 'schema_valid', status: 'pass' }]
  }));
  handlers.register('report', async () => ({
    artifacts: [{ schemaVersion: '1.0', kind: 'report', payload: { ok: true } }]
  }));
  return handlers;
}

function createEngine(options?: {
  handlers?: InMemoryStageHandlerRegistry;
  gates?: WorkflowGateEvaluator;
  store?: InMemoryAgentTaskStore;
}) {
  return new WorkflowEngine({
    handlers: options?.handlers ?? createHandlers(),
    gates: options?.gates,
    store: options?.store,
    now: () => '2026-12-13T00:00:00.000Z',
    generateTaskId: () => 'task_test'
  });
}

test('workflow engine runs sequential stages and verifies completion', async () => {
  const store = new InMemoryAgentTaskStore();
  const engine = createEngine({ store });
  const result = await engine.run(baseWorkflow, {
    productId: 'flowlens',
    input: { workflowId: 'wf_1' }
  });

  assert.equal(result.paused, false);
  assert.equal(result.task.status, 'verified');
  assert.deepEqual(
    result.task.stages?.map(state => state.status),
    ['completed', 'completed', 'completed']
  );
  assert.equal(result.task.artifacts?.length, 2);
  assert.equal(result.task.checks?.[0]?.id, 'schema_valid');
  assert.equal(result.task.checks?.[0]?.status, 'pass');
  assert.equal((await store.get('task_test'))?.status, 'verified');
});

test('workflow engine retries a failing stage and records attempts', async () => {
  let attempts = 0;
  const handlers = new InMemoryStageHandlerRegistry();
  handlers.register('flaky', async () => {
    attempts += 1;
    if (attempts < 3) throw new Error('temporary failure');
    return { output: { ok: true } };
  });
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.retry',
    stages: [
      { id: 'flaky', kind: 'deterministic', handler: 'flaky', onFailure: 'retry', maxRetries: 2 }
    ],
    completion: {
      requiredStages: ['flaky'],
      requiredArtifacts: [],
      requiredChecks: []
    }
  };

  const result = await createEngine({ handlers }).run(workflow);
  assert.equal(result.task.status, 'verified');
  assert.equal(attempts, 3);
  assert.equal(result.task.stages?.[0]?.attempts, 3);
});

test('workflow engine fails closed when a stage fails', async () => {
  const handlers = new InMemoryStageHandlerRegistry();
  handlers.register('broken', async () => {
    throw new Error('boom');
  });
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.failure',
    stages: [{ id: 'broken', kind: 'deterministic', handler: 'broken' }],
    completion: {
      requiredStages: ['broken'],
      requiredArtifacts: [],
      requiredChecks: []
    }
  };

  const result = await createEngine({ handlers }).run(workflow);
  assert.equal(result.task.status, 'failed');
  assert.equal(result.task.error?.code, 'STAGE_FAILED');
  assert.equal(result.task.stages?.[0]?.status, 'failed');
});

test('workflow engine pauses at a gate and resumes with approval', async () => {
  let allow = false;
  const gates: WorkflowGateEvaluator = () =>
    allow
      ? {
          effect: 'allow',
          approval: {
            id: 'approval_1',
            gateId: 'needs_input',
            decision: 'allow',
            decidedAt: '2026-12-13T00:00:00.000Z'
          }
        }
      : { effect: 'ask', message: '需要用户补充工作流上下文' };
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.gate',
    gates: [
      { id: 'needs_input', type: 'context', when: 'before_start', effect: 'ask' }
    ]
  };
  const engine = createEngine({ gates });

  const first = await engine.run(workflow, { productId: 'flowlens' });
  assert.equal(first.paused, true);
  assert.equal(first.task.status, 'awaiting_input');
  assert.equal(first.task.stages?.every(state => state.status === 'pending'), true);

  allow = true;
  const resumed = await engine.run(workflow, { existingTask: first.task });
  assert.equal(resumed.paused, false);
  assert.equal(resumed.task.status, 'verified');
  assert.equal(
    resumed.task.approvals?.some(approval => approval.gateId === 'needs_input'),
    true
  );
});

test('workflow engine skips already completed stages on resume', async () => {
  let firstStageRuns = 0;
  let secondStageRuns = 0;
  const handlers = new InMemoryStageHandlerRegistry();
  handlers.register('one', async () => {
    firstStageRuns += 1;
    return { output: { ok: true } };
  });
  handlers.register('two', async () => {
    secondStageRuns += 1;
    return { output: { ok: true } };
  });
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.resume',
    stages: [
      { id: 'one', kind: 'deterministic', handler: 'one' },
      { id: 'two', kind: 'deterministic', handler: 'two', dependsOn: ['one'] }
    ],
    completion: {
      requiredStages: ['one', 'two'],
      requiredArtifacts: [],
      requiredChecks: []
    }
  };
  const existingTask: AgentTask = {
    schemaVersion: '1.0',
    id: 'task_existing',
    productId: 'flowlens',
    workflowId: workflow.id,
    workflowVersion: workflow.version,
    status: 'awaiting_input',
    stages: [{ stageId: 'one', status: 'completed', output: { ok: true } }],
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z'
  };

  const result = await createEngine({ handlers }).run(workflow, { existingTask });
  assert.equal(result.task.status, 'verified');
  assert.equal(firstStageRuns, 0);
  assert.equal(secondStageRuns, 1);
});

test('workflow engine fails completion when required artifacts are missing', async () => {
  const handlers = new InMemoryStageHandlerRegistry();
  handlers.register('noop', async () => ({}));
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.incomplete',
    stages: [{ id: 'noop', kind: 'deterministic', handler: 'noop' }],
    completion: {
      requiredStages: ['noop'],
      requiredArtifacts: ['missing_artifact'],
      requiredChecks: []
    }
  };

  const result = await createEngine({ handlers }).run(workflow);
  assert.equal(result.task.status, 'failed');
  assert.equal(result.task.error?.code, 'COMPLETION_FAILED');
  assert.match(result.task.error?.message ?? '', /missing_artifact/);
});

test('workflow engine fails closed when a stage handler is missing', async () => {
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.missing_handler',
    stages: [{ id: 'missing', kind: 'deterministic', handler: 'does_not_exist' }],
    completion: {
      requiredStages: ['missing'],
      requiredArtifacts: [],
      requiredChecks: []
    }
  };

  const result = await createEngine({ handlers: new InMemoryStageHandlerRegistry() }).run(workflow);
  assert.equal(result.task.status, 'failed');
  assert.equal(result.task.error?.code, 'STAGE_HANDLER_NOT_FOUND');
});

test('workflow engine fails closed when a gate denies', async () => {
  const workflow: AgentWorkflowDefinition = {
    ...baseWorkflow,
    id: 'test.gate_denied',
    gates: [
      { id: 'deny_all', type: 'permission', when: 'before_start', effect: 'block' }
    ]
  };
  const result = await createEngine({
    gates: () => ({ effect: 'deny', message: 'not allowed' })
  }).run(workflow);

  assert.equal(result.task.status, 'failed');
  assert.equal(result.task.error?.code, 'GATE_DENIED');
});
