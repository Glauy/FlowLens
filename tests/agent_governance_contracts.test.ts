/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAgentPack,
  type AgentPackManifest,
  type AgentPromptDefinition,
  type AgentSkillFrontmatter,
  type AgentToolManifest,
  type AgentWorkflowDefinition
} from '../packages/agent-governance/src/index.ts';

const tool: AgentToolManifest = {
  schemaVersion: '1.0',
  name: 'inspect_workflow_graph',
  version: '1.0.0',
  description: '读取工作流图摘要',
  capabilities: ['graph.read', 'node.inspect'],
  readonly: true,
  inputSchema: { type: 'object' },
  outputSchema: { type: 'object' }
};

const prompt: AgentPromptDefinition = {
  schemaVersion: '1.0',
  id: 'preflight_report',
  version: '1.0.0',
  scope: 'workflow',
  coreContract: 'Return a PreflightReport JSON object. Do not invent node ids.',
  defaultPolicy: 'Explain findings in Chinese, ordered by severity.'
};

const skill: AgentSkillFrontmatter = {
  schemaVersion: '1.0',
  id: 'comfy-preflight-diagnostics',
  name: '运行体检与显存避坑',
  version: '1.0.0',
  description: '识别显存、量化与采样冲突。',
  capabilities: ['node.inspect']
};

const workflow: AgentWorkflowDefinition = {
  schemaVersion: '1.0',
  id: 'comfy.preflight_audit',
  version: '1.0.0',
  title: '运行前体检',
  requires: {
    context: ['snapshot'],
    capabilities: ['graph.read', 'node.inspect'],
    tools: ['inspect_workflow_graph'],
    skills: ['comfy-preflight-diagnostics'],
    prompts: ['preflight_report']
  },
  stages: [
    { id: 'scan', kind: 'tool', tool: 'inspect_workflow_graph' },
    { id: 'audit', kind: 'deterministic', handler: 'preflightAudit' },
    {
      id: 'explain',
      kind: 'llm',
      prompt: 'preflight_report',
      skills: ['comfy-preflight-diagnostics']
    }
  ],
  completion: {
    requiredStages: ['scan', 'audit', 'explain'],
    requiredArtifacts: ['preflight_audit'],
    requiredChecks: ['all_node_ids_valid']
  }
};

const pack: AgentPackManifest = {
  schemaVersion: '1.0',
  id: 'flowlens',
  version: '1.0.0',
  entry: './pack.ts',
  workflows: [workflow.id],
  skills: [skill.id],
  tools: [tool.name],
  prompts: [prompt.id]
};

function validContext() {
  return {
    workflows: [workflow],
    skills: [skill],
    tools: [tool],
    prompts: [prompt],
    runtimeCapabilities: ['graph.read', 'node.inspect', 'proposal.write']
  };
}

test('governance pack validator accepts a complete pack', () => {
  assert.deepEqual(validateAgentPack(pack, validContext()), { ok: true, errors: [] });
});

test('governance pack validator reports missing loaded resources', () => {
  const result = validateAgentPack(pack, {
    ...validContext(),
    skills: []
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('pack.skills: missing loaded resource')));
  assert.ok(result.errors.some(error => error.includes('missing skill')));
});

test('governance pack validator reports missing stage tools and prompts', () => {
  const brokenWorkflow: AgentWorkflowDefinition = {
    ...workflow,
    stages: [
      { id: 'scan', kind: 'tool', tool: 'missing_tool' },
      { id: 'explain', kind: 'llm', prompt: 'missing_prompt' }
    ],
    completion: {
      ...workflow.completion,
      requiredStages: ['scan', 'explain']
    }
  };
  const result = validateAgentPack(
    { ...pack, workflows: [brokenWorkflow.id] },
    { ...validContext(), workflows: [brokenWorkflow] }
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('missing tool "missing_tool"')));
  assert.ok(result.errors.some(error => error.includes('missing prompt "missing_prompt"')));
});

test('governance pack validator reports missing runtime capabilities', () => {
  const capabilityWorkflow: AgentWorkflowDefinition = {
    ...workflow,
    requires: {
      ...workflow.requires,
      capabilities: ['env.verify']
    }
  };
  const result = validateAgentPack(
    { ...pack, workflows: [capabilityWorkflow.id] },
    {
      ...validContext(),
      workflows: [capabilityWorkflow],
      runtimeCapabilities: ['graph.read']
    }
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('missing capability "env.verify"')));
});

test('governance pack validator reports duplicate resource ids', () => {
  const result = validateAgentPack(
    { ...pack, tools: [tool.name, tool.name] },
    validContext()
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('duplicate id')));
});

test('governance pack validator rejects unknown completion stages', () => {
  const brokenWorkflow: AgentWorkflowDefinition = {
    ...workflow,
    completion: {
      ...workflow.completion,
      requiredStages: ['scan', 'missing_stage']
    }
  };
  const result = validateAgentPack(
    { ...pack, workflows: [brokenWorkflow.id] },
    { ...validContext(), workflows: [brokenWorkflow] }
  );
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('unknown stage "missing_stage"')));
});
