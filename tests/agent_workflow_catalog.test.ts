/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOWLENS_AGENT_PRODUCT,
  getWorkflowCatalogEntry,
  listWorkflowCatalog,
  resolveWorkflowCatalogEntry
} from '../server/agent/packs/flowlens/registry/workflowRegistry.ts';
import { PREFLIGHT_AUDIT_WORKFLOW } from '../server/agent/packs/flowlens/workflows/preflightAuditWorkflow.ts';
import { listSkills } from '../server/agent/packs/flowlens/registry/skillRegistry.ts';
import { listPromptTemplates } from '../server/agent/packs/flowlens/registry/promptRegistry.ts';
import type { WorkflowAssistRequest } from '../src/lib/backend/protocol.ts';

function request(overrides: Partial<WorkflowAssistRequest>): WorkflowAssistRequest {
  return {
    requestId: 'req_catalog',
    taskType: 'product_command',
    userIntent: '',
    ...overrides
  };
}

test('workflow catalog exposes the current FlowLens product inventory', () => {
  const workflows = listWorkflowCatalog();
  assert.ok(workflows.length >= 10);
  assert.equal(new Set(workflows.map(workflow => workflow.id)).size, workflows.length);
  assert.equal(FLOWLENS_AGENT_PRODUCT.id, 'flowlens');
  assert.ok(workflows.some(workflow => workflow.id === 'preflight_audit'));
  assert.ok(workflows.some(workflow => workflow.id === 'create_workflow'));
  assert.ok(workflows.some(workflow => workflow.id === 'semantic_group_llm'));
});

test('workflow catalog references existing skills and prompts only', () => {
  const skillIds = new Set(listSkills().map(skill => skill.id));
  const promptIds = new Set<string>(listPromptTemplates().map(prompt => prompt.id));
  for (const workflow of listWorkflowCatalog()) {
    for (const skillId of workflow.skills) {
      assert.ok(skillIds.has(skillId), `${workflow.id} references missing skill ${skillId}`);
    }
    for (const promptId of workflow.prompts) {
      assert.ok(promptIds.has(promptId), `${workflow.id} references missing prompt ${promptId}`);
    }
  }
});

test('workflow catalog aliases point to existing workflows', () => {
  for (const workflow of listWorkflowCatalog()) {
    if (!workflow.aliasOf) continue;
    assert.ok(
      getWorkflowCatalogEntry(workflow.aliasOf),
      `${workflow.id} aliases missing workflow ${workflow.aliasOf}`
    );
  }
});

test('preflight audit workflow definition matches the product catalog', () => {
  const catalogEntry = getWorkflowCatalogEntry('preflight_audit');
  assert.ok(catalogEntry);
  assert.equal(PREFLIGHT_AUDIT_WORKFLOW.id, catalogEntry.id);
  assert.equal(PREFLIGHT_AUDIT_WORKFLOW.version, catalogEntry.version);
  assert.deepEqual(
    PREFLIGHT_AUDIT_WORKFLOW.stages.map(stage => stage.id),
    catalogEntry.stages.map(stage => stage.id)
  );
  assert.deepEqual(PREFLIGHT_AUDIT_WORKFLOW.completion.requiredArtifacts, [
    'preflight_audit'
  ]);
  assert.deepEqual(
    PREFLIGHT_AUDIT_WORKFLOW.stages.find(stage => stage.id === 'rules')?.dependsOn,
    ['scan']
  );
  assert.deepEqual(
    PREFLIGHT_AUDIT_WORKFLOW.stages.find(stage => stage.id === 'report')?.dependsOn,
    ['rules']
  );
  assert.deepEqual(catalogEntry.outputs.proposals, ['FOCUS_NODES', 'DRAFT_NOTE']);
});

test('workflow catalog resolves explicit task types and free-form intents', () => {
  assert.equal(resolveWorkflowCatalogEntry(request({ taskType: 'preflight_audit' }))?.id, 'preflight_audit');
  assert.equal(
    resolveWorkflowCatalogEntry(
      request({ taskType: 'product_command', userIntent: '对比两个工作流版本差异' })
    )?.id,
    'compare_workflows'
  );
  assert.equal(
    resolveWorkflowCatalogEntry(request({ taskType: 'not_a_real_task' as never }))?.id,
    'product_command'
  );
});
