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
