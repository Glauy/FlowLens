/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentRuntimeRegistry,
  AgentSessionCache,
  type AgentRuntime,
  type AgentSession,
  type AgentStreamEvent
} from '@agent-core/core';

function fakeSession(id: string): AgentSession {
  return {
    id,
    async *run(): AsyncIterable<AgentStreamEvent> {
      yield { type: 'completed', sessionId: id };
    },
    async interrupt() {},
    async close() {}
  };
}

function fakeRuntime(id: string): AgentRuntime {
  return {
    id,
    capabilities: () => ({
      streaming: true,
      tools: false,
      images: false,
      sessions: true
    }),
    async createSession() {
      return fakeSession(`${id}-session`);
    }
  };
}

test('AgentRuntimeRegistry resolves runtimes and rejects duplicates/unknown ids', () => {
  const registry = new AgentRuntimeRegistry('pi-embedded');
  registry.register(fakeRuntime('pi-embedded'));
  registry.register(fakeRuntime('opencode'));

  assert.equal(registry.resolve().id, 'pi-embedded');
  assert.equal(registry.resolve('opencode').id, 'opencode');
  assert.deepEqual(registry.ids().sort(), ['opencode', 'pi-embedded']);
  assert.throws(() => registry.register(fakeRuntime('opencode')), /already registered/);
  assert.throws(() => registry.resolve('missing'), /Unknown agent runtime/);

  const noFallback = new AgentRuntimeRegistry();
  assert.throws(() => noFallback.resolve(), /No agent runtime selected/);
});

test('AgentSessionCache respects runtime identity, TTL and LRU capacity', () => {
  let now = 1_000;
  const cache = new AgentSessionCache(2, 100, () => now);
  const pi = fakeRuntime('pi-embedded');
  const opencode = fakeRuntime('opencode');

  const session = fakeSession('s1');
  cache.set('scope-a', pi.id, session);
  assert.equal(cache.get('scope-a', pi.id), session);
  assert.equal(cache.get('scope-a', opencode.id), null, 'runtime change invalidates cache');

  cache.set('scope-a', pi.id, session);
  now += 101;
  assert.equal(cache.get('scope-a', pi.id), null, 'expired session is evicted');

  cache.set('scope-a', pi.id, fakeSession('s2'));
  cache.set('scope-b', pi.id, fakeSession('s3'));
  cache.set('scope-c', pi.id, fakeSession('s4'));
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('scope-c', pi.id)?.id, 's4');
  assert.equal(cache.get('scope-a', pi.id), null);
});
