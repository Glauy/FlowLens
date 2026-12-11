/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentRuntimeRegistry,
  KeyedSerialQueue,
  PiRuntime,
  OpenCodeRuntime,
  compareEvalRuns
} from '@agent-core/core';

test('agent-core package exports runtime building blocks', () => {
  assert.equal(typeof AgentRuntimeRegistry, 'function');
  assert.equal(typeof KeyedSerialQueue, 'function');
  assert.equal(typeof PiRuntime, 'function');
  assert.equal(typeof OpenCodeRuntime, 'function');
  assert.equal(typeof compareEvalRuns, 'function');
});
