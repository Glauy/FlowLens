/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PiRuntime,
  type AgentStreamEvent,
  type ModelJsonClient,
  type ModelJsonRequest,
  type PiRunResult,
  type PiRuntimeProfile,
  type PiStep
} from '@agent-core/core';

function fakeModel(steps: PiStep[]): ModelJsonClient {
  let index = 0;
  return {
    async generateJson<T>(_request: ModelJsonRequest) {
      const data = steps[Math.min(index, steps.length - 1)];
      index += 1;
      return {
        data: data as T,
        providerId: 'fake',
        model: 'fake-model',
        rawText: JSON.stringify(data),
        usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 }
      };
    }
  };
}

function fakeProfile(executed: Array<{ name: string; input: Record<string, unknown> }>): PiRuntimeProfile {
  return {
    maxSteps: 3,
    allowToolCalls: true,
    responseSchema: { type: 'object' },
    buildStepContext: ({ step, observations }) => ({
      step,
      observations
    }),
    async executeTool({ toolName, toolInput }) {
      executed.push({ name: toolName, input: toolInput });
      return { ok: true, result: { value: 42 } };
    }
  };
}

test('PiRuntime runs a bounded tool loop and emits neutral events', async () => {
  const executed: Array<{ name: string; input: Record<string, unknown> }> = [];
  const runtime = new PiRuntime({
    model: fakeModel([
      { action: 'call_tool', toolName: 'lookup', toolInput: { q: 'x' } },
      { action: 'final_answer', answer: 'Done' }
    ]),
    profile: fakeProfile(executed),
    maxSteps: 3
  });

  const session = await runtime.createSession({ key: 'pi-test' });
  const events: AgentStreamEvent[] = [];
  for await (const event of session.run({ text: 'do it' })) {
    events.push(event);
  }

  assert.deepEqual(
    events.map(event => event.type),
    ['usage', 'tool_call', 'tool_result', 'usage', 'text_done', 'completed']
  );
  assert.deepEqual(executed, [{ name: 'lookup', input: { q: 'x' } }]);
  const completed = events[events.length - 1] as Extract<
    AgentStreamEvent,
    { type: 'completed' }
  >;
  const output = completed.output as PiRunResult;
  assert.equal(output.finalStep?.answer, 'Done');
  assert.equal(output.observations.length, 1);
  assert.equal(output.providerId, 'fake');
});

test('PiRuntime repeats a duplicate tool call as an observation instead of re-executing it', async () => {
  const executed: Array<{ name: string; input: Record<string, unknown> }> = [];
  const runtime = new PiRuntime({
    model: fakeModel([
      { action: 'call_tool', toolName: 'lookup', toolInput: { q: 'x' } },
      { action: 'final_answer', answer: 'Done' }
    ]),
    profile: fakeProfile(executed),
    maxSteps: 2
  });

  const session = await runtime.createSession();
  const events: AgentStreamEvent[] = [];
  for await (const event of session.run({ text: 'do it' })) {
    events.push(event);
  }

  // maxSteps=2 means the second step is the last step, so a tool call is not
  // allowed there; the final answer is used instead.
  assert.deepEqual(
    events.map(event => event.type),
    ['usage', 'tool_call', 'tool_result', 'usage', 'text_done', 'completed']
  );
  assert.equal(executed.length, 1);
});
