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
import {
  COMPOUND_FULL_ORGANIZE_WORKFLOW,
  SEMANTIC_GROUP_WORKFLOW
} from '../server/agent/packs/flowlens/workflows/semanticGroupWorkflow.ts';
import {
  COMPOUND_CREATE_LINK_WORKFLOW,
  CREATE_WORKFLOW_DEFINITION
} from '../server/agent/packs/flowlens/workflows/createWorkflow.ts';
import { listSkills } from '../server/agent/packs/flowlens/registry/skillRegistry.ts';
import { listPromptTemplates } from '../server/agent/packs/flowlens/registry/promptRegistry.ts';
import { getBuiltinEvalCases } from '../server/agent/hosts/flowlens/observability/evalFixtures.ts';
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

test('semantic group workflows match the product catalog and engine completion', () => {
  for (const workflow of [SEMANTIC_GROUP_WORKFLOW, COMPOUND_FULL_ORGANIZE_WORKFLOW]) {
    const catalogEntry = getWorkflowCatalogEntry(workflow.id);
    assert.ok(catalogEntry, `missing catalog entry for ${workflow.id}`);
    assert.equal(workflow.version, catalogEntry.version);
    assert.deepEqual(
      workflow.stages.map(stage => ({ id: stage.id, title: stage.title })),
      catalogEntry.stages.map(stage => ({ id: stage.id, title: stage.title }))
    );
    assert.deepEqual(
      workflow.output?.proposals ?? [],
      catalogEntry.outputs.proposals
    );
    assert.deepEqual(workflow.completion.requiredStages, [
      'classify',
      'group',
      'proposal'
    ]);
    assert.deepEqual(workflow.completion.requiredChecks, ['group_plan_emitted']);
  }
});

test('create workflow definitions match the product catalog and engine completion', () => {
  for (const workflow of [
    CREATE_WORKFLOW_DEFINITION,
    COMPOUND_CREATE_LINK_WORKFLOW
  ]) {
    const catalogEntry = getWorkflowCatalogEntry(workflow.id);
    assert.ok(catalogEntry, `missing catalog entry for ${workflow.id}`);
    assert.equal(workflow.version, catalogEntry.version);
    assert.deepEqual(
      workflow.stages.map(stage => ({ id: stage.id, title: stage.title })),
      catalogEntry.stages.map(stage => ({ id: stage.id, title: stage.title }))
    );
    assert.deepEqual(
      workflow.output?.proposals ?? [],
      catalogEntry.outputs.proposals
    );
    assert.deepEqual(workflow.completion.requiredChecks, [
      'create_proposal_emitted'
    ]);
    if (workflow.id === 'compound_create_and_link') {
      assert.deepEqual(
        workflow.stages.map(stage => stage.id),
        ['resolve', 'guard', 'compile', 'match', 'proposal']
      );
    } else {
      assert.deepEqual(
        workflow.stages.map(stage => stage.id),
        ['resolve', 'guard', 'compile', 'proposal']
      );
    }
  }
});

test('workflow catalog eval bindings reference builtin eval cases', () => {
  const builtinCases = getBuiltinEvalCases();
  const byId = new Map(builtinCases.map(item => [item.id, item]));
  let boundWorkflows = 0;
  for (const workflow of listWorkflowCatalog()) {
    for (const evalId of workflow.evals ?? []) {
      const evalCase = byId.get(evalId);
      assert.ok(evalCase, `${workflow.id} references missing eval ${evalId}`);
      assert.equal(evalCase?.workflowId, workflow.id);
      boundWorkflows += 1;
    }
  }
  assert.ok(boundWorkflows >= 5);
  for (const evalCase of builtinCases) {
    if (!evalCase.workflowId) continue;
    const workflow = getWorkflowCatalogEntry(evalCase.workflowId);
    assert.ok(workflow, `eval ${evalCase.id} references missing workflow`);
    assert.ok(workflow?.evals?.includes(evalCase.id));
  }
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
