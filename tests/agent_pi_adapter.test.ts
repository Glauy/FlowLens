/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { PiEmbeddedAgentAdapter } from '../server/agent/hosts/flowlens/adapters/piEmbeddedAdapter.ts';
import type { LlmClientAdapter } from '../server/llm/types.ts';
import type { WorkflowAssistRequest } from '../src/lib/backend/protocol.ts';

test('Pi adapter completes a final-answer turn through the core PiRuntime', async () => {
  const llm: LlmClientAdapter = {
    providerId: 'deepseek',
    defaultModel: 'fake-model',
    isConfigured: () => true,
    async generateJson<T>() {
      return {
        data: {
          action: 'final_answer',
          answer: 'Pi Runtime 测试回答'
        } as T,
        providerId: 'deepseek',
        model: 'fake-model',
        rawText: JSON.stringify({ action: 'final_answer', answer: 'Pi Runtime 测试回答' }),
        usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14 }
      };
    }
  };

  const adapter = new PiEmbeddedAgentAdapter(() => llm);
  const request: WorkflowAssistRequest = {
    requestId: 'req_pi_adapter',
    taskType: 'explain_workflow',
    workflowId: 'wf_pi_adapter',
    userIntent: '解释这个工作流的设计思路',
    llmPreference: { providerId: 'deepseek', model: 'fake-model' },
    snapshot: {
      schemaVersion: '1.0',
      workflowId: 'wf_pi_adapter',
      workflowName: 'Pi Adapter Test',
      nodeCount: 1,
      linkCount: 0,
      nodes: [
        {
          id: '1',
          type: 'KSampler',
          connectedInputs: [],
          connectedOutputs: [],
          summaryParams: []
        }
      ],
      links: [],
      existingGroups: []
    }
  };

  const events = [];
  for await (const event of adapter.executeTask({ request })) {
    events.push(event);
  }

  const text = events
    .filter(event => event.event === 'delta_text')
    .map(event => (event as { text: string }).text)
    .join('');
  assert.match(text, /Pi Runtime 测试回答/);
  assert.ok(events.some(event => event.event === 'done'));
});
