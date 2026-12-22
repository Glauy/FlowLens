/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateEvalAssertions,
  evaluateEvalCase,
  runEvalHarness,
  type AgentEvalCase,
  type AgentEvalObservation
} from '../packages/agent-governance/src/index.ts';

const evalCase: AgentEvalCase = {
  schemaVersion: '1.0',
  id: 'case_preflight',
  productId: 'flowlens',
  workflowId: 'preflight_audit',
  skillIds: ['comfy-preflight-diagnostics'],
  input: { workflowId: 'wf_1' },
  assertions: [
    { kind: 'status_completed' },
    { kind: 'must_emit_artifact', expected: 'preflight_audit' },
    { kind: 'must_emit_proposal', expected: ['FOCUS_NODES', 'DRAFT_NOTE'] },
    { kind: 'must_call_tool', expected: 'inspect_workflow_graph' },
    { kind: 'must_emit_check', expected: { id: 'preflight_ok', status: 'pass' } },
    { kind: 'max_tokens', expected: 100 },
    { kind: 'max_cost', expected: 0.5 }
  ]
};

test('governance eval harness evaluates all assertion kinds', () => {
  const observation: AgentEvalObservation = {
    status: 'completed',
    durationMs: 300,
    usage: { promptTokens: 40, completionTokens: 20, totalTokens: 60 },
    cost: 0.12,
    artifactKinds: ['preflight_audit'],
    proposalTypes: ['FOCUS_NODES', 'DRAFT_NOTE'],
    toolNames: ['inspect_workflow_graph'],
    skillIds: ['comfy-preflight-diagnostics'],
    checks: [{ id: 'preflight_ok', status: 'pass' }]
  };
  const results = evaluateEvalAssertions(evalCase.assertions, observation);
  assert.equal(results.length, 7);
  assert.equal(results.every(result => result.status === 'pass'), true);

  const failed = evaluateEvalAssertions(
    [
      { kind: 'status_completed' },
      { kind: 'must_emit_artifact', expected: 'missing' },
      { kind: 'must_emit_check', expected: 'missing_check' },
      { kind: 'max_tokens', expected: 10 },
      { kind: 'max_cost', expected: 0.01 }
    ],
    observation
  );
  assert.deepEqual(
    failed.map(result => result.status),
    ['pass', 'fail', 'fail', 'fail', 'fail']
  );
  assert.equal(failed[3]?.actual, 60);
  assert.equal(failed[4]?.actual, 0.12);
});

test('governance eval harness executes cases and records failures', async () => {
  const fixedNow = () => new Date('2026-12-23T00:00:00.000Z');
  const run = evaluateEvalCase(
    evalCase,
    {
      status: 'completed',
      usage: { totalTokens: 50 },
      cost: 0.1,
      artifactKinds: ['preflight_audit'],
      proposalTypes: ['FOCUS_NODES', 'DRAFT_NOTE'],
      toolNames: ['inspect_workflow_graph'],
      checks: [{ id: 'preflight_ok', status: 'pass' }],
      traceId: 'trace_eval_1'
    },
    { now: fixedNow, generateRunId: () => 'eval_run_fixed' }
  );
  assert.equal(run.id, 'eval_run_fixed');
  assert.equal(run.status, 'completed');
  assert.equal(run.traceId, 'trace_eval_1');
  assert.equal(run.results.every(result => result.status === 'pass'), true);

  const secondCase: AgentEvalCase = {
    ...evalCase,
    id: 'case_throws',
    assertions: [{ kind: 'status_completed' }]
  };
  const result = await runEvalHarness(
    [evalCase, secondCase],
    async current => {
      if (current.id === 'case_throws') {
        throw new Error('executor exploded');
      }
      return {
        status: 'completed',
        usage: { totalTokens: 50 },
        cost: 0.1,
        artifactKinds: ['preflight_audit'],
        proposalTypes: ['FOCUS_NODES', 'DRAFT_NOTE'],
        toolNames: ['inspect_workflow_graph'],
        checks: [{ id: 'preflight_ok', status: 'pass' }]
      };
    },
    { now: fixedNow }
  );
  assert.equal(result.runs.length, 2);
  assert.equal(result.passed, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.runs[1]?.status, 'failed');
  assert.equal(result.runs[1]?.error?.code, 'EVAL_EXECUTION_FAILED');
}
);
