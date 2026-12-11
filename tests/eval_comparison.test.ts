/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AgentEvalCaseResult,
  AgentEvalRunSummary
} from '../src/lib/backend/evalProtocol.ts';
import {
  compareEvalRuns,
  formatEvalComparisonMarkdown
} from '@agent-core/core';

function result(
  caseId: string,
  caseName: string,
  passed: boolean,
  failedLabels: string[],
  durationMs: number,
  totalTokens?: number
): AgentEvalCaseResult {
  return {
    caseId,
    caseName,
    passed,
    status: passed ? 'completed' : 'error',
    durationMs,
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    replayedTraceId: `trace_${caseId}`,
    assertions: failedLabels.map(label => ({
      assertion: { kind: 'status_completed' as const, label },
      passed: false,
      actual: 'failed'
    })),
    executedAt: 1
  };
}

function summary(
  runId: string,
  results: AgentEvalCaseResult[]
): AgentEvalRunSummary {
  return {
    runId,
    startedAt: 1,
    completedAt: 2,
    total: results.length,
    passed: results.filter(item => item.passed).length,
    failed: results.filter(item => !item.passed).length,
    totalDurationMs: results.reduce((sum, item) => sum + item.durationMs, 0),
    results
  };
}

test('compareEvalRuns tracks regressions, improvements, duration and token deltas', () => {
  const left = summary('run_pi', [
    result('case_a', 'Guided tour', true, [], 1000, 100),
    result('case_b', 'Preflight', false, ['tool'], 1200, 200),
    result('case_c', 'Explain', true, [], 800, 50)
  ]);
  const right = summary('run_opencode', [
    result('case_a', 'Guided tour', true, [], 700, 80),
    result('case_b', 'Preflight', true, [], 900, 150),
    result('case_c', 'Explain', false, ['artifact'], 1100, 90)
  ]);

  const comparison = compareEvalRuns(
    { runtimeId: 'pi-embedded', summary: left },
    { runtimeId: 'opencode', summary: right }
  );

  assert.equal(comparison.summary.total, 3);
  assert.equal(comparison.summary.bothPassed, 1);
  assert.equal(comparison.summary.leftOnlyPassed, 1);
  assert.equal(comparison.summary.rightOnlyPassed, 1);
  assert.equal(comparison.summary.bothFailed, 0);
  assert.equal(comparison.summary.durationDeltaMs, -300);
  assert.equal(comparison.summary.tokenDelta, -30);

  const preflight = comparison.cases.find(item => item.caseId === 'case_b');
  assert.equal(preflight?.verdict, 'right_only');
  assert.deepEqual(preflight?.improvements, ['status_completed:tool']);

  const explain = comparison.cases.find(item => item.caseId === 'case_c');
  assert.equal(explain?.verdict, 'left_only');
  assert.deepEqual(explain?.regressions, ['status_completed:artifact']);

  assert.match(formatEvalComparisonMarkdown(comparison), /pi-embedded → opencode/);
});
