/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createVisunaPiRuntime,
  VISUNA_PACK_ID,
  visunaProductPack
} from '../examples/agent-pack-visuna/visunaPack.ts';
import type {
  AgentStreamEvent,
  ModelJsonClient,
  ModelJsonRequest,
  PiRunResult,
  PiStep
} from '@agent-core/core';

test('Visuna pack runs on Agent Core without FlowLens imports', async () => {
  const steps: PiStep[] = [
    {
      action: 'call_tool',
      toolName: 'visuna_lookup_brief',
      toolInput: { briefId: 'brief-42' }
    },
    {
      action: 'final_answer',
      answer: 'Quiet editorial direction with soft key light and a three-angle shot list.'
    }
  ];
  let index = 0;
  const model: ModelJsonClient = {
    async generateJson<T>(_request: ModelJsonRequest) {
      const data = steps[Math.min(index, steps.length - 1)];
      index += 1;
      return {
        data: data as T,
        providerId: 'visuna-fake',
        model: 'visuna-fake-model',
        rawText: JSON.stringify(data),
        usage: { totalTokens: 20 }
      };
    }
  };

  const runtime = createVisunaPiRuntime(model, { maxSteps: 3 });
  const session = await runtime.createSession({ key: 'visuna-demo' });
  const events: AgentStreamEvent[] = [];
  for await (const event of session.run({ text: 'Explore a concept direction' })) {
    events.push(event);
  }

  assert.equal(visunaProductPack.id, VISUNA_PACK_ID);
  assert.deepEqual(
    events.map(event => event.type),
    ['usage', 'tool_call', 'tool_result', 'usage', 'text_done', 'completed']
  );
  const toolResult = events.find(event => event.type === 'tool_result') as Extract<
    AgentStreamEvent,
    { type: 'tool_result' }
  >;
  assert.equal(toolResult.ok, true);
  const output = (events[events.length - 1] as Extract<AgentStreamEvent, { type: 'completed' }>)
    .output as PiRunResult;
  assert.match(String(output.finalStep?.answer), /Quiet editorial/);
  assert.equal(output.observations.length, 1);
});
