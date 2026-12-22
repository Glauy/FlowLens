/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Business-agnostic eval harness for governance eval cases. Executes cases with
 * a host-provided executor and evaluates declarative assertions against neutral
 * observations.
 */

import type {
  AgentCheck,
  AgentEvalAssertion,
  AgentEvalAssertionResult,
  AgentEvalCase,
  AgentEvalRun,
  AgentTokenUsage
} from '../contracts/index.ts';

export interface AgentEvalObservation {
  status: 'completed' | 'failed' | 'cancelled';
  durationMs?: number;
  usage?: AgentTokenUsage;
  cost?: number;
  artifactKinds?: Iterable<string>;
  proposalTypes?: Iterable<string>;
  toolNames?: Iterable<string>;
  skillIds?: Iterable<string>;
  checks?: Iterable<AgentCheck>;
  answerText?: string;
  traceId?: string;
  error?: { code: string; message: string };
  metadata?: Record<string, unknown>;
}

export type AgentEvalCaseExecutor = (
  evalCase: AgentEvalCase
) => Promise<AgentEvalObservation> | AgentEvalObservation;

export interface EvalHarnessOptions {
  now?: () => Date;
  generateRunId?: (evalCase: AgentEvalCase) => string;
}

export interface EvalHarnessResult {
  runs: AgentEvalRun[];
  passed: number;
  failed: number;
}

function totalTokens(usage: AgentTokenUsage | undefined): number {
  if (!usage) return 0;
  if (typeof usage.totalTokens === 'number') return usage.totalTokens;
  const input = usage.promptTokens ?? usage.input ?? 0;
  const output = usage.completionTokens ?? usage.output ?? 0;
  return input + output;
}

function expectedValues(expected: unknown): string[] | undefined {
  if (typeof expected === 'string') return [expected];
  if (typeof expected === 'number') return [String(expected)];
  if (Array.isArray(expected)) {
    return expected
      .filter(item => typeof item === 'string' || typeof item === 'number')
      .map(String);
  }
  return undefined;
}

function evaluateSetAssertion(
  assertion: AgentEvalAssertion,
  values: Set<string>,
  emptyLabel: string
): AgentEvalAssertionResult {
  const expected = expectedValues(assertion.expected);
  const passed =
    expected && expected.length > 0
      ? expected.every(item => values.has(item))
      : values.size > 0;
  const actual = values.size > 0 ? Array.from(values).join(', ') : emptyLabel;
  return {
    kind: assertion.kind,
    status: passed ? 'pass' : 'fail',
    ...(assertion.expected !== undefined ? { expected: assertion.expected } : {}),
    actual,
    ...(assertion.label ? { detail: assertion.label } : {})
  };
}

function evaluateCheckAssertion(
  assertion: AgentEvalAssertion,
  checks: AgentCheck[]
): AgentEvalAssertionResult {
  const expected = assertion.expected;
  let passed = checks.some(check => check.status === 'pass');
  if (typeof expected === 'string') {
    const check = checks.find(item => item.id === expected);
    passed = Boolean(check && check.status === 'pass');
  } else if (expected && typeof expected === 'object') {
    const spec = expected as { id?: unknown; status?: unknown };
    const check =
      typeof spec.id === 'string' ? checks.find(item => item.id === spec.id) : undefined;
    passed = Boolean(
      check &&
        (typeof spec.status === 'string' ? check.status === spec.status : check.status === 'pass')
    );
  }
  const actual = checks.length
    ? checks.map(check => `${check.id}:${check.status}`).join(', ')
    : '无检查项';
  return {
    kind: assertion.kind,
    status: passed ? 'pass' : 'fail',
    ...(assertion.expected !== undefined ? { expected: assertion.expected } : {}),
    actual,
    ...(assertion.label ? { detail: assertion.label } : {})
  };
}

export function evaluateEvalAssertions(
  assertions: AgentEvalAssertion[],
  observation: AgentEvalObservation
): AgentEvalAssertionResult[] {
  const artifactKinds = new Set(observation.artifactKinds ?? []);
  const proposalTypes = new Set(observation.proposalTypes ?? []);
  const toolNames = new Set(observation.toolNames ?? []);
  const skillIds = new Set(observation.skillIds ?? []);
  const checks = Array.from(observation.checks ?? []);

  return assertions.map(assertion => {
    switch (assertion.kind) {
      case 'status_completed': {
        const passed = observation.status === 'completed';
        return {
          kind: assertion.kind,
          status: passed ? 'pass' : 'fail',
          ...(assertion.label ? { detail: assertion.label } : {}),
          actual: observation.status
        };
      }
      case 'must_emit_artifact':
        return evaluateSetAssertion(assertion, artifactKinds, '无产物');
      case 'must_emit_proposal':
        return evaluateSetAssertion(assertion, proposalTypes, '无提案');
      case 'must_call_tool':
        return evaluateSetAssertion(assertion, toolNames, '未调用工具');
      case 'must_emit_check':
        return evaluateCheckAssertion(assertion, checks);
      case 'max_tokens': {
        const limit = Number(assertion.expected ?? 0);
        const used = totalTokens(observation.usage);
        const passed = Number.isFinite(limit) && limit >= 0 && used <= limit;
        return {
          kind: assertion.kind,
          status: passed ? 'pass' : 'fail',
          ...(assertion.expected !== undefined ? { expected: assertion.expected } : {}),
          actual: used,
          ...(assertion.label ? { detail: assertion.label } : {})
        };
      }
      case 'max_cost': {
        const limit = Number(assertion.expected ?? 0);
        const used = observation.cost ?? 0;
        const passed = Number.isFinite(limit) && limit >= 0 && used <= limit;
        return {
          kind: assertion.kind,
          status: passed ? 'pass' : 'fail',
          ...(assertion.expected !== undefined ? { expected: assertion.expected } : {}),
          actual: used,
          ...(assertion.label ? { detail: assertion.label } : {})
        };
      }
      default: {
        const exhaustive: never = assertion.kind;
        return {
          kind: exhaustive,
          status: 'skip',
          detail: 'Unknown assertion kind'
        };
      }
    }
  });
}

export function evaluateEvalCase(
  evalCase: AgentEvalCase,
  observation: AgentEvalObservation,
  options: EvalHarnessOptions = {}
): AgentEvalRun {
  const now = options.now ?? (() => new Date());
  const started = now();
  const ended = now();
  const runId =
    options.generateRunId?.(evalCase) ??
    `eval_${evalCase.id}_${started.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const status =
    observation.status === 'completed'
      ? 'completed'
      : observation.status === 'cancelled'
        ? 'cancelled'
        : 'failed';
  return {
    schemaVersion: '1.0',
    id: runId,
    caseId: evalCase.id,
    status,
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    ...(observation.traceId ? { traceId: observation.traceId } : {}),
    results: evaluateEvalAssertions(evalCase.assertions, observation),
    ...(observation.usage ? { usage: observation.usage } : {}),
    ...(observation.cost !== undefined ? { cost: observation.cost } : {}),
    ...(observation.error ? { error: observation.error } : {}),
    ...(observation.metadata ? { metadata: observation.metadata } : {})
  };
}

export async function runEvalHarness(
  cases: AgentEvalCase[],
  execute: AgentEvalCaseExecutor,
  options: EvalHarnessOptions = {}
): Promise<EvalHarnessResult> {
  const runs: AgentEvalRun[] = [];
  for (const evalCase of cases) {
    let observation: AgentEvalObservation;
    try {
      observation = await execute(evalCase);
    } catch (error) {
      observation = {
        status: 'failed',
        error: {
          code: 'EVAL_EXECUTION_FAILED',
          message: error instanceof Error ? error.message : String(error)
        }
      };
    }
    runs.push(evaluateEvalCase(evalCase, observation, options));
  }
  const passed = runs.filter(run =>
    run.results.every(result => result.status === 'pass')
  ).length;
  return { runs, passed, failed: runs.length - passed };
}
