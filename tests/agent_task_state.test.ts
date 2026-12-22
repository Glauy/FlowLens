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
  FlowLensTaskStore,
  applyTaskProposalOutcome,
  createFlowLensTaskStageTracker
} from '../server/agent/hosts/flowlens/observability/taskStore.ts';

function createStoreFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-task-store-'));
  const filePath = path.join(dir, 'agent_tasks.json');
  return {
    dir,
    filePath,
    store: new FlowLensTaskStore(filePath),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

test('FlowLens task store persists workflow task state and stage progress', () => {
  const fixture = createStoreFixture();
  try {
    const task = fixture.store.createTask({
      id: 'task_preflight_1',
      productId: 'flowlens',
      workflowId: 'preflight_audit',
      workflowName: '运行前体检',
      workflowVersion: '1.0.0',
      taskType: 'preflight_audit',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded',
      traceId: 'task_preflight_1',
      skillIds: ['comfy-preflight-diagnostics'],
      promptIds: ['pi_copilot_core'],
      stages: [
        { id: 'scan', title: '扫描图与输入槽位' },
        { id: 'rules', title: '执行确定性体检规则' },
        { id: 'report', title: '生成体检卡与聚焦提案' }
      ],
      inputSummary: {
        workflowId: 'wf_1',
        userIntent: '体检这个工作流',
        selectedNodeCount: 0,
        attachedImageCount: 0
      },
      versions: { product: '2026.12.13' }
    });

    assert.equal(task.status, 'running');
    assert.equal(task.stages.length, 3);
    assert.ok(task.stages.every(stage => stage.status === 'pending'));

    const tracker = createFlowLensTaskStageTracker(fixture.store, task.id);
    tracker.onStageStart('scan', '扫描图与输入槽位');
    assert.equal(fixture.store.getTask(task.id)?.stages[0]?.status, 'running');
    tracker.onStageFinish('scan', { status: 'completed' });
    tracker.onStageStart('rules', '执行确定性体检规则');
    tracker.onStageFinish('rules', { status: 'completed' });
    tracker.onStageStart('report', '生成体检卡与聚焦提案');
    tracker.onStageFinish('report', { status: 'completed' });

    fixture.store.updateTask(task.id, record => {
      record.artifacts.push({ kind: 'preflight_audit', title: 'Z-Image 文生图' });
      record.proposals.push({ type: 'DRAFT_NOTE', count: 1 });
      record.status = 'awaiting_approval';
    });

    const reloaded = new FlowLensTaskStore(fixture.filePath);
    const persisted = reloaded.getTask(task.id);
    assert.ok(persisted);
    assert.equal(persisted.status, 'awaiting_approval');
    assert.ok(persisted.endedAt);
    assert.deepEqual(
      persisted.stages.map(stage => stage.status),
      ['completed', 'completed', 'completed']
    );
    assert.equal(persisted.artifacts[0]?.kind, 'preflight_audit');
    assert.equal(persisted.proposals[0]?.type, 'DRAFT_NOTE');
    assert.equal(persisted.skillIds[0], 'comfy-preflight-diagnostics');
    assert.equal(persisted.versions.product, '2026.12.13');
    assert.equal(persisted.versions.workflow, '1.0.0');
  } finally {
    fixture.cleanup();
  }
});

test('FlowLens task store records stage and task failures', () => {
  const fixture = createStoreFixture();
  try {
    fixture.store.createTask({
      id: 'task_failed_1',
      productId: 'flowlens',
      workflowId: 'create_workflow',
      workflowName: '创建标准骨架工作流',
      workflowVersion: '1.0.0',
      taskType: 'create_workflow',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded',
      stages: [{ id: 'resolve', title: '解析模型与任务' }]
    });

    const tracker = createFlowLensTaskStageTracker(fixture.store, 'task_failed_1');
    tracker.onStageStart('resolve', '解析模型与任务');
    tracker.onStageFinish('resolve', { status: 'error', error: 'unsupported model' });

    fixture.store.updateTask('task_failed_1', record => {
      record.status = 'failed';
      record.error = { code: 'WORKFLOW_COMPILE_ERROR', message: 'unsupported model' };
    });

    const reloaded = new FlowLensTaskStore(fixture.filePath);
    const task = reloaded.getTask('task_failed_1');
    assert.ok(task);
    assert.equal(task.status, 'failed');
    assert.equal(task.error?.code, 'WORKFLOW_COMPILE_ERROR');
    assert.equal(task.stages[0]?.status, 'failed');
    assert.equal(task.stages[0]?.error, 'unsupported model');
    assert.ok(task.endedAt);
  } finally {
    fixture.cleanup();
  }
});

test('FlowLens task store derives applied status from proposal outcomes', () => {
  const fixture = createStoreFixture();
  try {
    fixture.store.createTask({
      id: 'task_proposal_1',
      productId: 'flowlens',
      workflowId: 'preflight_audit',
      workflowName: '运行前体检',
      workflowVersion: '1.0.0',
      taskType: 'preflight_audit',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded',
      traceId: 'task_proposal_1'
    });
    fixture.store.updateTask('task_proposal_1', task => {
      task.status = 'awaiting_approval';
      task.proposals.push(
        { type: 'DRAFT_NOTE', count: 1 },
        { type: 'SUGGEST_TAGS', count: 2 }
      );
    });

    const first = applyTaskProposalOutcome(fixture.store, 'task_proposal_1', {
      actionIndex: 0,
      type: 'DRAFT_NOTE',
      status: 'applied',
      message: '已写入工作流备忘'
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.task.status, 'awaiting_approval');
    assert.equal(first.task.proposalResults?.length, 1);
    assert.equal(first.task.proposalResults?.[0]?.message, '已写入工作流备忘');
    assert.ok(first.task.proposalResults?.[0]?.at);

    const second = applyTaskProposalOutcome(fixture.store, 'task_proposal_1', {
      actionIndex: 1,
      type: 'SUGGEST_TAGS',
      status: 'applied'
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.task.status, 'awaiting_approval');

    const third = applyTaskProposalOutcome(fixture.store, 'task_proposal_1', {
      actionIndex: 2,
      type: 'SUGGEST_TAGS',
      status: 'applied'
    });
    assert.equal(third.ok, true);
    if (!third.ok) return;
    assert.equal(third.task.status, 'applied');
    assert.equal(third.task.proposalResults?.length, 3);

    const undone = applyTaskProposalOutcome(fixture.store, 'task_proposal_1', {
      actionIndex: 1,
      type: 'SUGGEST_TAGS',
      status: 'undone',
      message: '已撤销标签建议'
    });
    assert.equal(undone.ok, true);
    if (!undone.ok) return;
    assert.equal(undone.task.status, 'awaiting_approval');
    assert.equal(undone.task.proposalResults?.length, 3);

    const failed = applyTaskProposalOutcome(fixture.store, 'task_proposal_1', {
      actionIndex: 2,
      type: 'SUGGEST_TAGS',
      status: 'error',
      message: '标签写入失败'
    });
    assert.equal(failed.ok, true);
    if (!failed.ok) return;
    assert.equal(failed.task.status, 'awaiting_approval');

    const reloaded = new FlowLensTaskStore(fixture.filePath);
    const persisted = reloaded.getTask('task_proposal_1');
    assert.ok(persisted);
    assert.equal(persisted.status, 'awaiting_approval');
    assert.deepEqual(
      persisted.proposalResults?.map(item => [item.actionIndex, item.type, item.status]),
      [
        [0, 'DRAFT_NOTE', 'applied'],
        [1, 'SUGGEST_TAGS', 'undone'],
        [2, 'SUGGEST_TAGS', 'error']
      ]
    );
  } finally {
    fixture.cleanup();
  }
});

test('FlowLens task proposal outcomes reject invalid states and indices', () => {
  const fixture = createStoreFixture();
  try {
    const missing = applyTaskProposalOutcome(fixture.store, 'task_missing', {
      actionIndex: 0,
      type: 'DRAFT_NOTE',
      status: 'applied'
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.reason, 'not_found');

    fixture.store.createTask({
      id: 'task_completed_1',
      productId: 'flowlens',
      workflowId: 'guided_tour',
      workflowName: '画布导览',
      workflowVersion: '1.0.0',
      taskType: 'guided_tour',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded'
    });
    fixture.store.updateTask('task_completed_1', task => {
      task.status = 'completed';
    });
    const completed = applyTaskProposalOutcome(fixture.store, 'task_completed_1', {
      actionIndex: 0,
      type: 'DRAFT_NOTE',
      status: 'applied'
    });
    assert.equal(completed.ok, false);
    if (!completed.ok) assert.equal(completed.reason, 'invalid_state');

    fixture.store.createTask({
      id: 'task_failed_proposal_1',
      productId: 'flowlens',
      workflowId: 'preflight_audit',
      workflowName: '运行前体检',
      workflowVersion: '1.0.0',
      taskType: 'preflight_audit',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded'
    });
    fixture.store.updateTask('task_failed_proposal_1', task => {
      task.status = 'failed';
      task.proposals.push({ type: 'DRAFT_NOTE', count: 1 });
    });
    const failedTask = applyTaskProposalOutcome(fixture.store, 'task_failed_proposal_1', {
      actionIndex: 0,
      type: 'DRAFT_NOTE',
      status: 'applied'
    });
    assert.equal(failedTask.ok, false);
    if (!failedTask.ok) assert.equal(failedTask.reason, 'invalid_state');

    fixture.store.createTask({
      id: 'task_proposal_range_1',
      productId: 'flowlens',
      workflowId: 'preflight_audit',
      workflowName: '运行前体检',
      workflowVersion: '1.0.0',
      taskType: 'preflight_audit',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded'
    });
    fixture.store.updateTask('task_proposal_range_1', task => {
      task.status = 'awaiting_approval';
      task.proposals.push({ type: 'DRAFT_NOTE', count: 1 });
    });

    const outOfRange = applyTaskProposalOutcome(fixture.store, 'task_proposal_range_1', {
      actionIndex: 1,
      type: 'DRAFT_NOTE',
      status: 'applied'
    });
    assert.equal(outOfRange.ok, false);
    if (!outOfRange.ok) assert.equal(outOfRange.reason, 'out_of_range');

    const unknownType = applyTaskProposalOutcome(fixture.store, 'task_proposal_range_1', {
      actionIndex: 0,
      type: 'SUGGEST_TAGS',
      status: 'applied'
    });
    assert.equal(unknownType.ok, false);
    if (!unknownType.ok) assert.equal(unknownType.reason, 'unknown_type');

    const untouched = fixture.store.getTask('task_proposal_range_1');
    assert.equal(untouched?.status, 'awaiting_approval');
    assert.equal(untouched?.proposalResults?.length ?? 0, 0);
  } finally {
    fixture.cleanup();
  }
});

test('FlowLens task store merges governance engine checks, attempts and versions', () => {
  const fixture = createStoreFixture();
  try {
    fixture.store.createTask({
      id: 'task_engine_1',
      productId: 'flowlens',
      workflowId: 'create_workflow',
      workflowName: '创建标准骨架工作流',
      workflowVersion: '1.0.0',
      taskType: 'create_workflow',
      profileId: 'pi-comfy-copilot',
      runtimeId: 'pi-embedded',
      stages: [
        { id: 'resolve', title: '解析模型与任务' },
        { id: 'guard', title: '校验任务定义' },
        { id: 'compile', title: '编译节点拓扑' },
        { id: 'proposal', title: '生成创建提案' }
      ],
      versions: { product: '2026.12.13', workflow: '1.0.0' }
    });
    const tracker = createFlowLensTaskStageTracker(fixture.store, 'task_engine_1');
    for (const stageId of ['resolve', 'guard', 'compile', 'proposal']) {
      tracker.onStageStart(stageId);
      tracker.onStageFinish(stageId, { status: 'completed' });
    }
    tracker.onEngineRun({
      taskId: 'task_engine_1',
      workflowId: 'create_workflow',
      workflowVersion: '1.0.0',
      status: 'verified',
      stages: [
        { stageId: 'resolve', status: 'completed', attempts: 1 },
        { stageId: 'guard', status: 'completed', attempts: 1 },
        { stageId: 'compile', status: 'completed', attempts: 2 },
        { stageId: 'proposal', status: 'completed', attempts: 1 }
      ],
      checks: [
        {
          id: 'create_proposal_emitted',
          status: 'pass',
          detail: '生成 1 项创建提案'
        }
      ],
      versions: { workflow: '1.0.0', knowledge: '2026.12.12.4' }
    });
    fixture.store.updateTask('task_engine_1', task => {
      task.status = 'awaiting_approval';
    });

    const reloaded = new FlowLensTaskStore(fixture.filePath);
    const persisted = reloaded.getTask('task_engine_1');
    assert.ok(persisted);
    assert.equal(persisted.engine?.engine, 'governance-workflow-engine');
    assert.equal(persisted.engine?.taskId, 'task_engine_1');
    assert.equal(persisted.engine?.workflowId, 'create_workflow');
    assert.equal(persisted.engine?.workflowVersion, '1.0.0');
    assert.equal(persisted.engine?.status, 'verified');
    assert.ok(persisted.engine?.updatedAt);
    assert.deepEqual(persisted.checks, [
      {
        id: 'create_proposal_emitted',
        status: 'pass',
        detail: '生成 1 项创建提案'
      }
    ]);
    assert.equal(
      persisted.stages.find(stage => stage.stageId === 'compile')?.attempts,
      2
    );
    assert.equal(persisted.versions.product, '2026.12.13');
    assert.equal(persisted.versions.knowledge, '2026.12.12.4');
    assert.equal(persisted.versions.workflow, '1.0.0');
  } finally {
    fixture.cleanup();
  }
});

test('FlowLens task store lists newest tasks first and bounds history', () => {
  const fixture = createStoreFixture();
  try {
    for (let index = 0; index < 82; index += 1) {
      fixture.store.createTask({
        id: `task_${String(index).padStart(3, '0')}`,
        productId: 'flowlens',
        workflowId: 'preflight_audit',
        workflowName: '运行前体检',
        workflowVersion: '1.0.0',
        taskType: 'preflight_audit',
        profileId: 'pi-comfy-copilot',
        runtimeId: 'pi-embedded'
      });
    }
    const list = fixture.store.listTasks(100);
    assert.equal(list.length, 80);
    assert.equal(list[0]?.id, 'task_081');
  } finally {
    fixture.cleanup();
  }
});
