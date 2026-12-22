/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentEvalCase,
  AgentEvalCaseResult,
  AgentEvalRunSummary,
  EvalAssertion,
  EvalAssertionResult
} from '../../../../../src/lib/backend/evalProtocol.ts';
import { isDevelopmentEnv } from '../../../../config/runtimeEnv.ts';
import { resolveAgentRuntime } from '../runtimeRegistry.ts';
import type { ExtendedWorkflowAssistRequest } from '../types.ts';
import { getBuiltinEvalCases, type StoredEvalCaseRecord } from './evalFixtures.ts';
import { TRACE_SPANS } from './traceNames.ts';
import {
  appendEvalHistory,
  getEvalStoreLabel,
  loadCustomEvalCases,
  loadEvalHistory,
  saveCustomEvalCases,
  toPublicEvalCase
} from './evalStorage.ts';
import { AgentTraceRecorder, agentTraceStore } from './traceStore.ts';

export { getEvalStoreLabel };

let lastRunSummary: AgentEvalRunSummary | null = null;
let evalSuiteRunning = false;

export function listEvalCases(): AgentEvalCase[] {
  if (!isDevelopmentEnv()) return [];
  const all = [...loadCustomEvalCases(), ...getBuiltinEvalCases()];
  return all.map(toPublicEvalCase);
}

export function getEvalHistory(): AgentEvalRunSummary[] {
  if (!isDevelopmentEnv()) return [];
  return loadEvalHistory();
}

export function getLastEvalRun(): AgentEvalRunSummary | null {
  if (!isDevelopmentEnv()) return null;
  if (lastRunSummary) return lastRunSummary;
  const hist = loadEvalHistory();
  return hist[0] || null;
}

export function getPreviousEvalRun(): AgentEvalRunSummary | null {
  if (!isDevelopmentEnv()) return null;
  const hist = loadEvalHistory();
  return hist.length > 1 ? hist[1] : null;
}

export function isEvalSuiteRunning(): boolean {
  return evalSuiteRunning;
}

export function pinTraceAsEvalCase(
  traceId: string,
  options?: { name?: string; description?: string; assertions?: EvalAssertion[] }
): AgentEvalCase {
  if (!isDevelopmentEnv()) {
    throw new Error('回归评测仅在开发环境启用。');
  }
  const trace = agentTraceStore.getTrace(traceId);
  const payload = agentTraceStore.getReplayPayload(traceId);
  if (!trace || !payload) {
    throw new Error('未找到该 Trace 的可重放请求快照，无法固化为回归用例。');
  }

  let assertions: EvalAssertion[] =
    Array.isArray(options?.assertions) && options!.assertions.length > 0
      ? options!.assertions
      : [];

  if (assertions.length === 0) {
    assertions.push({ kind: 'status_completed', label: '执行成功且无异常' });

    for (const span of trace.spans) {
      if (span.kind === 'tool' && span.status === 'completed' && span.name.startsWith('tool.')) {
        const toolName = span.name.slice('tool.'.length);
        if (!assertions.some(a => a.kind === 'must_call_tool' && a.expected === toolName)) {
          assertions.push({
            kind: 'must_call_tool',
            expected: toolName,
            label: `调用工具 ${toolName}`
          });
        }
      }
      if (span.name === TRACE_SPANS.workflowFastPath && span.status === 'completed') {
        const out = span.output as { artifactKinds?: string[]; proposalActions?: string[] } | undefined;
        for (const artKind of out?.artifactKinds || []) {
          if (!assertions.some(a => a.kind === 'must_emit_artifact' && a.expected === artKind)) {
            assertions.push({
              kind: 'must_emit_artifact',
              expected: artKind,
              label: `产出结构卡片 (${artKind})`
            });
          }
        }
      }
      if (span.name === TRACE_SPANS.proposalValidate && span.status === 'completed') {
        const out = span.output as { proposalTypes?: string[] } | undefined;
        for (const pType of (out?.proposalTypes || []).slice(0, 2)) {
          if (!assertions.some(a => a.kind === 'must_emit_proposal' && a.expected === pType)) {
            assertions.push({
              kind: 'must_emit_proposal',
              expected: pType,
              label: `产出可撤销提案 (${pType})`
            });
          }
        }
      }
    }
  }

  const cleanPayload: ExtendedWorkflowAssistRequest = {
    ...payload,
    ...(payload.imageAttachments
      ? {
          imageAttachments: payload.imageAttachments.filter(img => (img.dataUrl || '').length <= 400_000)
        }
      : {})
  };

  const name =
    (options?.name || '').trim().slice(0, 80) ||
    `[用例] ${(trace.userIntent || trace.taskType).slice(0, 42)}`;

  const record: StoredEvalCaseRecord = {
    id: `eval_case_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    description:
      (options?.description || '').trim().slice(0, 200) ||
      `固化自 Trace ${trace.traceId} (${trace.workflowName || '全局资产库'})`,
    source: 'trace',
    sourceTraceId: trace.traceId,
    taskType: trace.taskType,
    userIntent: trace.userIntent || '',
    workflowName: trace.workflowName,
    assertions,
    createdAt: Date.now(),
    requestPayload: cleanPayload
  };

  const existing = loadCustomEvalCases();
  saveCustomEvalCases([record, ...existing]);
  return toPublicEvalCase(record);
}

export function deleteEvalCase(id: string): boolean {
  if (!isDevelopmentEnv()) {
    throw new Error('回归评测仅在开发环境启用。');
  }
  const existing = loadCustomEvalCases();
  const next = existing.filter(c => c.id !== id);
  if (next.length === existing.length) return false;
  saveCustomEvalCases(next);
  return true;
}

export function evaluateAssertions(
  assertions: EvalAssertion[],
  observed: {
    status: 'completed' | 'error';
    durationMs: number;
    totalTokens?: number;
    answerText: string;
    artifactKinds: Set<string>;
    proposalTypes: Set<string>;
    calledTools: Set<string>;
    matchedSkills: Set<string>;
  }
): EvalAssertionResult[] {
  return assertions.map(assertion => {
    switch (assertion.kind) {
      case 'status_completed':
        return {
          assertion,
          passed: observed.status === 'completed',
          actual: observed.status
        };
      case 'status_error':
        return {
          assertion,
          passed: observed.status === 'error',
          actual: observed.status
        };
      case 'must_emit_artifact': {
        const expected = String(assertion.expected || '');
        const passed = expected ? observed.artifactKinds.has(expected) : observed.artifactKinds.size > 0;
        return {
          assertion,
          passed,
          actual: observed.artifactKinds.size > 0 ? Array.from(observed.artifactKinds).join(', ') : '无卡片'
        };
      }
      case 'must_emit_proposal': {
        const expected = String(assertion.expected || '');
        const passed = expected ? observed.proposalTypes.has(expected) : observed.proposalTypes.size > 0;
        return {
          assertion,
          passed,
          actual: observed.proposalTypes.size > 0 ? Array.from(observed.proposalTypes).join(', ') : '无提案'
        };
      }
      case 'must_call_tool': {
        const expected = String(assertion.expected || '');
        const passed = expected ? observed.calledTools.has(expected) : observed.calledTools.size > 0;
        return {
          assertion,
          passed,
          actual: observed.calledTools.size > 0 ? Array.from(observed.calledTools).join(', ') : '未调用工具'
        };
      }
      case 'must_use_skill': {
        const expected = String(assertion.expected || '');
        const passed = expected ? observed.matchedSkills.has(expected) : observed.matchedSkills.size > 0;
        return {
          assertion,
          passed,
          actual: observed.matchedSkills.size > 0 ? Array.from(observed.matchedSkills).join(', ') : '未命中 Skill'
        };
      }
      case 'answer_contains': {
        const expected = String(assertion.expected || '');
        const passed = !expected || observed.answerText.toLowerCase().includes(expected.toLowerCase());
        return {
          assertion,
          passed,
          actual: passed ? `包含 "${expected}"` : `未命中 "${expected}"`
        };
      }
      case 'max_duration_ms': {
        const limit = Number(assertion.expected || 10000);
        const passed = observed.durationMs <= limit;
        return {
          assertion,
          passed,
          actual: `${observed.durationMs}ms (阈值 ${limit}ms)`
        };
      }
      case 'max_tokens': {
        const limit = Number(assertion.expected || 8000);
        const used = observed.totalTokens ?? 0;
        const passed = used <= limit;
        return {
          assertion,
          passed,
          actual: `${used} tokens (阈值 ${limit})`
        };
      }
    }
  });
}

export async function runEvalSuite(options?: {
  caseIds?: string[];
}): Promise<AgentEvalRunSummary> {
  if (!isDevelopmentEnv()) {
    throw new Error('回归评测仅在开发环境启用。');
  }
  if (evalSuiteRunning) {
    throw new Error('已有回归评测正在运行中，请等待本轮完成。');
  }

  const allRecords = [...loadCustomEvalCases(), ...getBuiltinEvalCases()];
  const selected =
    options?.caseIds && options.caseIds.length > 0
      ? allRecords.filter(c => options.caseIds!.includes(c.id))
      : allRecords;

  if (selected.length === 0) {
    throw new Error('未匹配到可执行的回归评测用例。');
  }

  evalSuiteRunning = true;
  const runId = `eval_run_${Date.now().toString(36)}`;
  const startedAt = Date.now();
  const results: AgentEvalCaseResult[] = [];

  try {
    const runtime = resolveAgentRuntime();

    for (const evalCase of selected) {
      const caseStart = Date.now();
      const replayedTraceId = `eval_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const reqPayload: ExtendedWorkflowAssistRequest = {
        ...evalCase.requestPayload,
        requestId: replayedTraceId
      };

      agentTraceStore.registerReplayPayload(replayedTraceId, reqPayload);
      const trace = new AgentTraceRecorder({
        traceId: replayedTraceId,
        runtimeId: runtime.runtimeId,
        profileId: reqPayload.profileId || 'default',
        taskType: reqPayload.taskType,
        workflowId: reqPayload.workflowId,
        workflowName: reqPayload.snapshot?.workflowName || evalCase.workflowName,
        userIntent: `[Eval] ${evalCase.name}`,
        providerId: reqPayload.llmPreference?.providerId,
        model: reqPayload.llmPreference?.model,
        catalogWorkflows: reqPayload.workspaceCatalog?.workflows.length || 0,
        catalogAssets: reqPayload.workspaceCatalog?.assets.length || 0,
        canReplay: true,
        replayedFromTraceId: evalCase.sourceTraceId
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60_000);

      let answerText = '';
      const artifactKinds = new Set<string>();
      const proposalTypes = new Set<string>();
      const calledTools = new Set<string>();
      let sawErrorMessage: string | undefined;

      try {
        for await (const ev of runtime.executeTask({
          request: reqPayload,
          signal: controller.signal,
          trace
        })) {
          trace.recordSseEvent(ev.event);
          if (ev.event === 'delta_text') answerText += ev.text;
          else if (ev.event === 'artifact') artifactKinds.add(ev.artifact.kind);
          else if (ev.event === 'proposal') {
            for (const act of ev.actions) proposalTypes.add(act.type);
          } else if (ev.event === 'tool_call') {
            calledTools.add(ev.toolName);
          } else if (ev.event === 'error') {
            sawErrorMessage = ev.message;
          }
        }
        trace.completeTrace(sawErrorMessage ? 'error' : 'completed', sawErrorMessage);
      } catch (err: unknown) {
        sawErrorMessage = controller.signal.aborted
          ? '用例执行超时（>60s）'
          : err instanceof Error
          ? err.message
          : '用例执行异常';
        trace.completeTrace('error', sawErrorMessage);
      } finally {
        clearTimeout(timer);
      }

      const durationMs = Math.max(0, Date.now() - caseStart);
      const savedTrace = agentTraceStore.getTrace(replayedTraceId);
      const matchedSkills = new Set<string>();
      for (const s of savedTrace?.spans || []) {
        if (s.kind === 'skill' && s.output && typeof s.output === 'object') {
          const out = s.output as { matchedSkills?: { id?: string }[] };
          for (const item of out.matchedSkills || []) {
            if (item.id) matchedSkills.add(item.id);
          }
        }
      }

      const finalStatus: 'completed' | 'error' = sawErrorMessage ? 'error' : 'completed';
      const caseTokens = savedTrace?.tokenUsage?.totalTokens;
      const assertionResults = evaluateAssertions(evalCase.assertions, {
        status: finalStatus,
        durationMs,
        totalTokens: caseTokens,
        answerText,
        artifactKinds,
        proposalTypes,
        calledTools,
        matchedSkills
      });

      results.push({
        caseId: evalCase.id,
        caseName: evalCase.name,
        passed: assertionResults.every(a => a.passed),
        status: finalStatus,
        durationMs,
        ...(caseTokens !== undefined ? { totalTokens: caseTokens } : {}),
        replayedTraceId,
        assertions: assertionResults,
        ...(sawErrorMessage ? { errorMessage: sawErrorMessage } : {}),
        executedAt: Date.now()
      });
    }

    const totalDurationMs = results.reduce((sum, r) => sum + r.durationMs, 0);
    const totalTokens = results.reduce((sum, r) => sum + (r.totalTokens || 0), 0);
    const summary: AgentEvalRunSummary = {
      runId,
      startedAt,
      completedAt: Date.now(),
      total: results.length,
      passed: results.filter(r => r.passed).length,
      failed: results.filter(r => !r.passed).length,
      totalDurationMs,
      ...(totalTokens > 0 ? { totalTokens } : {}),
      results
    };
    lastRunSummary = summary;
    if (!options?.caseIds || options.caseIds.length === 0) {
      appendEvalHistory(summary);
    }
    return summary;
  } finally {
    evalSuiteRunning = false;
  }
}
