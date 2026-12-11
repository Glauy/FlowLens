/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Runtime-agnostic Golden Eval comparison.
 *
 * The same eval cases can be executed with different runtimes (for example
 * `pi-embedded` and `opencode`); this module compares the summaries without
 * knowing anything about providers or products.
 */

export interface EvalAssertionOutcome {
  assertion: {
    kind: string;
    label: string;
  };
  passed: boolean;
}

export interface EvalCaseResult {
  caseId: string;
  caseName: string;
  passed: boolean;
  status: 'completed' | 'error';
  durationMs: number;
  totalTokens?: number;
  assertions: EvalAssertionOutcome[];
  errorMessage?: string;
}

export interface EvalRunSummary {
  results: EvalCaseResult[];
}

export interface EvalRuntimeRun {
  runtimeId: string;
  summary: EvalRunSummary;
}

export interface EvalCaseSide {
  runtimeId: string;
  present: boolean;
  passed: boolean;
  status: 'completed' | 'error' | 'missing';
  durationMs: number;
  totalTokens?: number;
  failedAssertions: string[];
  errorMessage?: string;
}

export type EvalCaseVerdict =
  | 'both_passed'
  | 'left_only'
  | 'right_only'
  | 'both_failed';

export interface EvalCaseComparison {
  caseId: string;
  caseName: string;
  verdict: EvalCaseVerdict;
  left: EvalCaseSide;
  right: EvalCaseSide;
  regressions: string[];
  improvements: string[];
  durationDeltaMs?: number;
  tokenDelta?: number;
}

export interface EvalRunComparison {
  generatedAt: number;
  leftRuntimeId: string;
  rightRuntimeId: string;
  summary: {
    total: number;
    bothPassed: number;
    leftOnlyPassed: number;
    rightOnlyPassed: number;
    bothFailed: number;
    durationDeltaMs: number;
    tokenDelta?: number;
  };
  cases: EvalCaseComparison[];
}

function assertionKey(result: EvalAssertionOutcome): string {
  return `${result.assertion.kind}:${result.assertion.label}`;
}

function failedAssertions(result: EvalCaseResult | undefined): string[] {
  if (!result) return [];
  return result.assertions
    .filter(assertion => !assertion.passed)
    .map(assertionKey);
}

function toSide(
  runtimeId: string,
  result: EvalCaseResult | undefined
): EvalCaseSide {
  if (!result) {
    return {
      runtimeId,
      present: false,
      passed: false,
      status: 'missing',
      durationMs: 0,
      failedAssertions: []
    };
  }
  return {
    runtimeId,
    present: true,
    passed: result.passed,
    status: result.status,
    durationMs: result.durationMs,
    totalTokens: result.totalTokens,
    failedAssertions: failedAssertions(result),
    errorMessage: result.errorMessage
  };
}

export function compareEvalRuns(
  left: EvalRuntimeRun,
  right: EvalRuntimeRun
): EvalRunComparison {
  const leftById = new Map(left.summary.results.map(result => [result.caseId, result]));
  const rightById = new Map(right.summary.results.map(result => [result.caseId, result]));
  const caseIds = Array.from(new Set([...leftById.keys(), ...rightById.keys()]));

  const cases = caseIds.map(caseId => {
    const leftResult = leftById.get(caseId);
    const rightResult = rightById.get(caseId);
    const leftSide = toSide(left.runtimeId, leftResult);
    const rightSide = toSide(right.runtimeId, rightResult);

    const verdict: EvalCaseVerdict = leftSide.passed
      ? rightSide.passed
        ? 'both_passed'
        : 'left_only'
      : rightSide.passed
      ? 'right_only'
      : 'both_failed';

    const leftFailed = new Set(leftSide.failedAssertions);
    const rightFailed = new Set(rightSide.failedAssertions);
    const regressions = Array.from(rightFailed).filter(key => !leftFailed.has(key));
    const improvements = Array.from(leftFailed).filter(key => !rightFailed.has(key));

    const durationDeltaMs =
      leftSide.present && rightSide.present
        ? rightSide.durationMs - leftSide.durationMs
        : undefined;
    const tokenDelta =
      leftSide.totalTokens !== undefined && rightSide.totalTokens !== undefined
        ? rightSide.totalTokens - leftSide.totalTokens
        : undefined;

    return {
      caseId,
      caseName: leftResult?.caseName || rightResult?.caseName || caseId,
      verdict,
      left: leftSide,
      right: rightSide,
      regressions,
      improvements,
      durationDeltaMs,
      tokenDelta
    };
  });

  const totalDurationDelta = cases.reduce(
    (sum, item) => sum + (item.durationDeltaMs || 0),
    0
  );
  const totalTokenDelta = cases.reduce((sum, item) => sum + (item.tokenDelta || 0), 0);
  const hasTokenData = cases.some(item => item.tokenDelta !== undefined);

  return {
    generatedAt: Date.now(),
    leftRuntimeId: left.runtimeId,
    rightRuntimeId: right.runtimeId,
    summary: {
      total: cases.length,
      bothPassed: cases.filter(item => item.verdict === 'both_passed').length,
      leftOnlyPassed: cases.filter(item => item.verdict === 'left_only').length,
      rightOnlyPassed: cases.filter(item => item.verdict === 'right_only').length,
      bothFailed: cases.filter(item => item.verdict === 'both_failed').length,
      durationDeltaMs: totalDurationDelta,
      ...(hasTokenData ? { tokenDelta: totalTokenDelta } : {})
    },
    cases
  };
}

export function formatEvalComparisonMarkdown(comparison: EvalRunComparison): string {
  const lines = [
    `# Agent Eval Comparison: ${comparison.leftRuntimeId} → ${comparison.rightRuntimeId}`,
    '',
    `- Cases: ${comparison.summary.total}`,
    `- Both passed: ${comparison.summary.bothPassed}`,
    `- ${comparison.leftRuntimeId} only: ${comparison.summary.leftOnlyPassed}`,
    `- ${comparison.rightRuntimeId} only: ${comparison.summary.rightOnlyPassed}`,
    `- Both failed: ${comparison.summary.bothFailed}`,
    `- Total duration delta: ${comparison.summary.durationDeltaMs}ms`,
    ...(comparison.summary.tokenDelta !== undefined
      ? [`- Total token delta: ${comparison.summary.tokenDelta}`]
      : []),
    '',
    '| Case | Verdict | Left ms | Right ms | Regressions |',
    '| :--- | :--- | ---: | ---: | :--- |'
  ];

  for (const item of comparison.cases) {
    const regressions = item.regressions.length > 0 ? item.regressions.join('<br>') : '-';
    lines.push(
      `| ${item.caseName} | ${item.verdict} | ${item.left.durationMs} | ${item.right.durationMs} | ${regressions} |`
    );
  }
  return lines.join('\n');
}
