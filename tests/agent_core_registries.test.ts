/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryPromptRegistry,
  InMemoryToolRegistry,
  KeywordSkillRegistry,
  ToolExecutor
} from '@agent-core/core';
import type { AgentTool, PromptProfile, SkillDefinition } from '@agent-core/core';

const echoTool: AgentTool = {
  name: 'echo',
  description: 'echo input',
  async execute(input) {
    return input;
  }
};

test('InMemoryToolRegistry and ToolExecutor enforce names and shape errors', async () => {
  const registry = new InMemoryToolRegistry();
  registry.register(echoTool);
  assert.equal(registry.get('echo'), echoTool);
  assert.deepEqual(registry.list().map(tool => tool.name), ['echo']);
  assert.throws(() => registry.register(echoTool), /already registered/);

  const executor = new ToolExecutor(registry);
  assert.deepEqual(await executor.execute('echo', { ok: true }), {
    ok: true,
    result: { ok: true }
  });
  assert.deepEqual(await executor.execute('missing', {}), {
    ok: false,
    error: 'Unknown tool: missing'
  });

  const failing: AgentTool = {
    name: 'failing',
    description: 'fails',
    async execute() {
      throw new Error('boom');
    }
  };
  registry.register(failing);
  assert.deepEqual(await executor.execute('failing', {}), { ok: false, error: 'boom' });
});

test('InMemoryPromptRegistry supports register, get, upsert and list', () => {
  const registry = new InMemoryPromptRegistry();
  const prompt: PromptProfile = {
    id: 'core',
    version: '1',
    systemInstruction: 'hello'
  };
  registry.register(prompt);
  assert.deepEqual(registry.get('core'), prompt);
  registry.upsert({ ...prompt, systemInstruction: 'updated' });
  assert.equal(registry.get('core')?.systemInstruction, 'updated');
  assert.equal(registry.list().length, 1);
  assert.equal(registry.unregister('core'), true);
  assert.equal(registry.get('core'), undefined);
});

test('KeywordSkillRegistry selects by triggers with deterministic ordering', () => {
  const registry = new KeywordSkillRegistry({ maxSelected: 2 });
  const skills: SkillDefinition[] = [
    {
      id: 'graph',
      name: 'Graph',
      content: 'graph',
      triggers: ['解释', '节点']
    },
    {
      id: 'audit',
      name: 'Audit',
      content: 'audit',
      triggers: ['体检', '报错']
    },
    {
      id: 'bom',
      name: 'BOM',
      content: 'bom',
      triggers: ['装机', '依赖']
    }
  ];
  skills.forEach(skill => registry.register(skill));

  assert.deepEqual(
    registry.select({ userIntent: '解释这个节点' }).map(skill => skill.id),
    ['graph']
  );
  assert.deepEqual(
    registry.select({ userIntent: '解释节点并做体检报错排查' }).map(skill => skill.id),
    ['graph', 'audit']
  );
  assert.deepEqual(registry.select({ userIntent: '无关问题' }), []);
});
