/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Minimal, transport-agnostic workflow engine for Agent Governance Kit.
 *
 * It executes a declarative workflow sequentially, invokes host-provided stage
 * handlers, evaluates gates, persists task state and verifies completion.
 * It intentionally does not know about LLMs, HTTP, SQLite or product domains.
 */

import type {
  AgentApproval,
  AgentCheck,
  AgentTask,
  AgentTaskStageState,
  AgentWorkflowDefinition,
  AgentWorkflowStage,
  AgentWorkflowStageCondition
} from '../contracts/index.ts';
import { defaultGateEvaluator } from './gates.ts';
import type {
  WorkflowGateEvaluator,
  WorkflowGatePhase,
  WorkflowRunOptions,
  WorkflowRunResult,
  WorkflowStageContext,
  WorkflowStageHandlerRegistry,
  WorkflowStageResult
} from './types.ts';
import type { AgentTaskStore } from './taskStore.ts';

export interface WorkflowEngineOptions {
  handlers: WorkflowStageHandlerRegistry;
  gates?: WorkflowGateEvaluator;
  store?: AgentTaskStore;
  now?: () => string;
  generateTaskId?: () => string;
}

function cloneTask(task: AgentTask): AgentTask {
  return JSON.parse(JSON.stringify(task)) as AgentTask;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isTerminal(status: AgentTask['status']): boolean {
  return status === 'verified' || status === 'failed' || status === 'cancelled';
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    left === null ||
    right === null
  ) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((item, index) => valuesEqual(item, right[index]));
  }
  const leftKeys = Object.keys(left as Record<string, unknown>);
  const rightKeys = Object.keys(right as Record<string, unknown>);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(
    key =>
      Object.prototype.hasOwnProperty.call(right, key) &&
      valuesEqual(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key]
      )
  );
}

function resolveInputPath(
  input: Record<string, unknown>,
  pathText: string
): { exists: boolean; value: unknown } {
  const parts = pathText.split('.').filter(Boolean);
  let current: unknown = input;
  for (const part of parts) {
    if (
      current === null ||
      current === undefined ||
      typeof current !== 'object' ||
      !(part in (current as Record<string, unknown>))
    ) {
      return { exists: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[part];
  }
  return { exists: true, value: current };
}

function handlerKeyForStage(stage: AgentWorkflowStage): string {
  if (stage.kind === 'tool') return stage.tool ?? stage.id;
  return stage.handler ?? stage.id;
}

export class WorkflowEngine {
  private readonly handlers: WorkflowStageHandlerRegistry;
  private readonly gateEvaluator: WorkflowGateEvaluator;
  private readonly store?: AgentTaskStore;
  private readonly now: () => string;
  private readonly generateTaskId: () => string;

  constructor(options: WorkflowEngineOptions) {
    this.handlers = options.handlers;
    this.gateEvaluator = options.gates ?? defaultGateEvaluator;
    this.store = options.store;
    this.now = options.now ?? (() => new Date().toISOString());
    this.generateTaskId =
      options.generateTaskId ??
      (() => `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  }

  async run(
    workflow: AgentWorkflowDefinition,
    options: WorkflowRunOptions = {}
  ): Promise<WorkflowRunResult> {
    const task = options.existingTask
      ? cloneTask(options.existingTask)
      : this.createTask(workflow, options);

    if (options.existingTask && options.existingTask.workflowId !== workflow.id) {
      throw new Error(
        `Task "${options.existingTask.id}" belongs to workflow "${options.existingTask.workflowId}", not "${workflow.id}".`
      );
    }

    if (isTerminal(task.status)) {
      return { task, paused: false };
    }

    task.workflowId = workflow.id;
    task.workflowVersion = workflow.version;
    task.status = 'running';
    task.updatedAt = this.now();
    task.versions = {
      ...(task.versions ?? {}),
      ...(options.versions ?? {}),
      workflow: workflow.version
    };
    this.ensureStageStates(task, workflow);
    await this.save(task);

    const beforeStart = await this.evaluateGates(workflow, task, 'before_start');
    if (beforeStart.paused || beforeStart.failed) {
      await this.save(task);
      return { task, paused: beforeStart.paused };
    }

    const outputs = this.collectOutputs(task);

    for (const stage of workflow.stages) {
      const state = this.getStageState(task, stage.id);
      if (!state) {
        this.failTask(task, 'STAGE_STATE_MISSING', `Missing state for stage "${stage.id}".`);
        await this.save(task);
        return { task, paused: false };
      }
      if (state.status === 'completed' || state.status === 'skipped') {
        continue;
      }

      const missingDependencies = (stage.dependsOn ?? []).filter(dependency => {
        const dependencyStatus = this.getStageState(task, dependency)?.status;
        return dependencyStatus !== 'completed' && dependencyStatus !== 'skipped';
      });
      if (missingDependencies.length > 0) {
        this.failStage(
          task,
          state,
          'WORKFLOW_DEPENDENCY',
          `Stage "${stage.id}" is waiting for incomplete stages: ${missingDependencies.join(', ')}.`
        );
        await this.save(task);
        return { task, paused: false };
      }

      if (stage.when && !this.matchesCondition(stage.when, task.input ?? {})) {
        state.status = 'skipped';
        state.startedAt = this.now();
        state.endedAt = state.startedAt;
        state.output = { skippedByCondition: true };
        task.updatedAt = this.now();
        await this.save(task);
        continue;
      }

      const beforeStage = await this.evaluateGates(
        workflow,
        task,
        'before_stage',
        stage
      );
      if (beforeStage.paused || beforeStage.failed) {
        await this.save(task);
        return { task, paused: beforeStage.paused };
      }

      const handlerKey = handlerKeyForStage(stage);
      const handler = this.handlers.get(handlerKey);
      if (!handler) {
        this.failStage(
          task,
          state,
          'STAGE_HANDLER_NOT_FOUND',
          `No handler registered for stage "${stage.id}" (key "${handlerKey}").`
        );
        await this.save(task);
        return { task, paused: false };
      }

      const maxAttempts =
        stage.onFailure === 'retry'
          ? Math.max(1, (stage.maxRetries ?? 1) + 1)
          : 1;

      state.status = 'running';
      state.startedAt = this.now();
      state.endedAt = undefined;
      state.error = undefined;
      state.attempts = 0;
      task.stageId = stage.id;
      task.updatedAt = this.now();
      await this.save(task);

      let result: WorkflowStageResult | undefined;
      let lastError: unknown;
      const stageContext = this.buildStageContext(workflow, task, stage, outputs);

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        state.attempts = attempt;
        try {
          result = await handler(stageContext);
          break;
        } catch (error) {
          lastError = error;
          if (attempt < maxAttempts) {
            task.updatedAt = this.now();
            await this.save(task);
          }
        }
      }

      if (!result) {
        const message = errorMessage(lastError);
        if (stage.onFailure === 'ask') {
          state.status = 'pending';
          state.error = { code: 'STAGE_FAILED', message };
          task.status = 'awaiting_input';
          task.updatedAt = this.now();
          await this.save(task);
          return { task, paused: true };
        }
        if (stage.onFailure === 'fallback') {
          const fallback = await this.runFallbackStage(stage, stageContext);
          if (fallback.ok) {
            result = fallback.result;
          } else {
            this.failStage(task, state, 'STAGE_FALLBACK_FAILED', fallback.message);
            await this.save(task);
            return { task, paused: false };
          }
        } else {
          this.failStage(task, state, 'STAGE_FAILED', message);
          await this.save(task);
          return { task, paused: false };
        }
      }

      if (result.artifacts?.length) {
        task.artifacts = [...(task.artifacts ?? []), ...result.artifacts];
      }
      if (result.proposals?.length) {
        task.proposals = [...(task.proposals ?? []), ...result.proposals];
      }
      for (const check of result.checks ?? []) {
        this.upsertCheck(task, check);
      }
      if (result.output !== undefined) {
        state.output = result.output;
        outputs[stage.id] = result.output;
      }

      state.status = 'completed';
      state.endedAt = this.now();
      task.updatedAt = this.now();
      await this.save(task);
    }

    const afterCompletion = await this.evaluateGates(workflow, task, 'after_completion');
    if (afterCompletion.paused || afterCompletion.failed) {
      await this.save(task);
      return { task, paused: afterCompletion.paused };
    }

    if (
      workflow.completion.requiresUserAcceptance &&
      !this.hasApproval(task, 'user_acceptance')
    ) {
      task.status = 'awaiting_approval';
      task.updatedAt = this.now();
      await this.save(task);
      return { task, paused: true };
    }

    const completionErrors = this.checkCompletion(workflow, task);
    if (completionErrors.length > 0) {
      this.failTask(task, 'COMPLETION_FAILED', completionErrors.join('; '));
      await this.save(task);
      return { task, paused: false };
    }

    task.status = 'verified';
    task.updatedAt = this.now();
    await this.save(task);
    return { task, paused: false };
  }

  private createTask(
    workflow: AgentWorkflowDefinition,
    options: WorkflowRunOptions
  ): AgentTask {
    const createdAt = this.now();
    return {
      schemaVersion: '1.0',
      id: options.taskId ?? this.generateTaskId(),
      productId: options.productId ?? 'unknown',
      workflowId: workflow.id,
      workflowVersion: workflow.version,
      status: 'pending',
      stages: workflow.stages.map(stage => ({
        stageId: stage.id,
        status: 'pending'
      })),
      input: options.input ?? {},
      artifacts: [],
      proposals: [],
      approvals: [],
      checks: [],
      versions: {
        ...(options.versions ?? {}),
        workflow: workflow.version
      },
      createdAt,
      updatedAt: createdAt
    };
  }

  private ensureStageStates(task: AgentTask, workflow: AgentWorkflowDefinition): void {
    const existing = new Map(
      (task.stages ?? []).map(state => [state.stageId, state])
    );
    task.stages = workflow.stages.map(stage => {
      const prior = existing.get(stage.id);
      if (!prior) {
        return { stageId: stage.id, status: 'pending' };
      }
      // A previous process may have died mid-stage. Re-run it on resume.
      if (prior.status === 'running') {
        return { ...prior, status: 'pending', endedAt: undefined };
      }
      return prior;
    });
  }

  private getStageState(task: AgentTask, stageId: string): AgentTaskStageState | undefined {
    return (task.stages ?? []).find(state => state.stageId === stageId);
  }

  private collectOutputs(task: AgentTask): Record<string, unknown> {
    const outputs: Record<string, unknown> = {};
    for (const state of task.stages ?? []) {
      if (state.output !== undefined) {
        outputs[state.stageId] = state.output;
      }
    }
    return outputs;
  }

  private buildStageContext(
    workflow: AgentWorkflowDefinition,
    task: AgentTask,
    stage: AgentWorkflowStage,
    outputs: Record<string, unknown>
  ): WorkflowStageContext {
    return {
      workflow,
      task,
      stage,
      input: task.input ?? {},
      outputs: { ...outputs },
      artifacts: [...(task.artifacts ?? [])],
      proposals: [...(task.proposals ?? [])]
    };
  }

  private matchesCondition(
    condition: AgentWorkflowStageCondition,
    input: Record<string, unknown>
  ): boolean {
    const { exists, value } = resolveInputPath(input, condition.input);
    if (condition.exists !== undefined) {
      if (exists !== condition.exists) return false;
      if (condition.exists === false) return true;
    }
    if (condition.equals !== undefined) {
      return exists && valuesEqual(value, condition.equals);
    }
    if (condition.exists === true) return true;
    return exists && Boolean(value);
  }

  private async runFallbackStage(
    stage: AgentWorkflowStage,
    context: WorkflowStageContext
  ): Promise<
    | { ok: true; result: WorkflowStageResult }
    | { ok: false; message: string }
  > {
    const fallback = stage.fallback;
    if (!fallback) {
      return {
        ok: false,
        message: `Stage "${stage.id}" failed and no fallback is configured.`
      };
    }
    try {
      if (fallback.handler) {
        const fallbackHandler = this.handlers.get(fallback.handler);
        if (!fallbackHandler) {
          return {
            ok: false,
            message: `No fallback handler registered for stage "${stage.id}" (key "${fallback.handler}").`
          };
        }
        return { ok: true, result: await fallbackHandler(context) };
      }
      const hasStatic =
        fallback.output !== undefined ||
        fallback.artifacts !== undefined ||
        fallback.proposals !== undefined ||
        fallback.checks !== undefined;
      if (!hasStatic) {
        return {
          ok: false,
          message: `Stage "${stage.id}" failed and its fallback is empty.`
        };
      }
      return {
        ok: true,
        result: {
          ...(fallback.output !== undefined ? { output: fallback.output } : {}),
          ...(fallback.artifacts ? { artifacts: fallback.artifacts } : {}),
          ...(fallback.proposals ? { proposals: fallback.proposals } : {}),
          ...(fallback.checks ? { checks: fallback.checks } : {})
        }
      };
    } catch (error) {
      return {
        ok: false,
        message: `Fallback for stage "${stage.id}" failed: ${errorMessage(error)}`
      };
    }
  }

  private async evaluateGates(
    workflow: AgentWorkflowDefinition,
    task: AgentTask,
    phase: WorkflowGatePhase,
    stage?: AgentWorkflowStage
  ): Promise<{ paused: boolean; failed: boolean }> {
    const gates = (workflow.gates ?? []).filter(gate => {
      if (gate.when !== phase) return false;
      if (phase === 'before_stage' && gate.stageId && gate.stageId !== stage?.id) {
        return false;
      }
      return true;
    });
    for (const gate of gates) {
      let decision;
      try {
        decision = await this.gateEvaluator({
          workflow,
          task,
          gate,
          phase,
          ...(stage ? { stage } : {})
        });
      } catch (error) {
        this.failTask(task, 'GATE_EVALUATION_FAILED', errorMessage(error));
        return { paused: false, failed: true };
      }

      if (decision.effect === 'allow') {
        if (decision.approval) {
          this.upsertApproval(task, decision.approval);
        }
        continue;
      }

      if (decision.effect === 'deny') {
        this.failTask(
          task,
          'GATE_DENIED',
          decision.message ?? gate.message ?? `Gate "${gate.id}" denied the workflow.`
        );
        return { paused: false, failed: true };
      }

      const requiresApproval =
        gate.type === 'user_confirm' ||
        gate.type === 'cost' ||
        gate.type === 'destructive' ||
        gate.type === 'permission';
      task.status = requiresApproval ? 'awaiting_approval' : 'awaiting_input';
      task.updatedAt = this.now();
      return { paused: true, failed: false };
    }
    return { paused: false, failed: false };
  }

  private checkCompletion(
    workflow: AgentWorkflowDefinition,
    task: AgentTask
  ): string[] {
    const errors: string[] = [];

    for (const stageId of workflow.completion.requiredStages) {
      const state = this.getStageState(task, stageId);
      if (!state || state.status !== 'completed') {
        errors.push(`stage "${stageId}" is not completed`);
      }
    }

    const artifactKinds = new Set((task.artifacts ?? []).map(artifact => artifact.kind));
    for (const artifactKind of workflow.completion.requiredArtifacts) {
      if (!artifactKinds.has(artifactKind)) {
        errors.push(`missing artifact "${artifactKind}"`);
      }
    }

    const checks = new Map((task.checks ?? []).map(check => [check.id, check]));
    for (const checkId of workflow.completion.requiredChecks) {
      const check = checks.get(checkId);
      if (!check) {
        errors.push(`missing check "${checkId}"`);
      } else if (check.status !== 'pass') {
        errors.push(`check "${checkId}" is ${check.status}`);
      }
    }

    for (const gateId of workflow.completion.requiredApprovals ?? []) {
      if (!this.hasApproval(task, gateId)) {
        errors.push(`missing approval "${gateId}"`);
      }
    }

    return errors;
  }

  private upsertCheck(task: AgentTask, check: AgentCheck): void {
    const checks = task.checks ?? [];
    const index = checks.findIndex(item => item.id === check.id);
    if (index >= 0) checks[index] = check;
    else checks.push(check);
    task.checks = checks;
  }

  private upsertApproval(task: AgentTask, approval: AgentApproval): void {
    const approvals = task.approvals ?? [];
    const index = approvals.findIndex(item => item.id === approval.id);
    if (index >= 0) approvals[index] = approval;
    else approvals.push(approval);
    task.approvals = approvals;
  }

  private hasApproval(task: AgentTask, gateId: string): boolean {
    return (task.approvals ?? []).some(
      approval => approval.gateId === gateId && approval.decision === 'allow'
    );
  }

  private failStage(
    task: AgentTask,
    state: AgentTaskStageState,
    code: string,
    message: string
  ): void {
    state.status = 'failed';
    state.error = { code, message };
    state.endedAt = this.now();
    this.failTask(task, code, message);
  }

  private failTask(task: AgentTask, code: string, message: string): void {
    task.status = 'failed';
    task.error = { code, message };
    task.updatedAt = this.now();
  }

  private async save(task: AgentTask): Promise<void> {
    if (!this.store) return;
    await this.store.save(task);
  }
}
