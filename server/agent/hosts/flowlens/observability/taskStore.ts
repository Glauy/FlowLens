/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens-side Agent task state store.
 *
 * Keeps a bounded, durable record of Agent task executions (workflow, stages,
 * artifacts, proposals, errors) separate from chat messages and dev-only
 * trace memory. The host owns persistence; the JSON file lives under the
 * configured workspace.
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentTaskInputSummary,
  AgentTaskProposalOutcome,
  AgentTaskProposalOutcomeStatus,
  AgentTaskRecord,
  AgentTaskStageRecord,
  AgentTaskStatus
} from '../../../../../src/lib/backend/agentTaskProtocol.ts';
import { getWorkspaceRuntimeConfig } from '../../../../storage/workspaceRuntime.ts';
import type { WorkflowEngineRunSummary } from '../../../packs/flowlens/workflowTrace.ts';

const MAX_TASKS = 80;
const TASK_STORE_SCHEMA_VERSION = 1;

interface TaskStoreFile {
  schemaVersion: number;
  tasks: AgentTaskRecord[];
}

export interface CreateFlowLensTaskInput {
  id: string;
  productId: string;
  workflowId: string;
  workflowName: string;
  workflowVersion: string;
  taskType: string;
  profileId: string;
  runtimeId: string;
  traceId?: string;
  skillIds?: string[];
  promptIds?: string[];
  stages?: Array<{ id: string; title?: string }>;
  inputSummary?: AgentTaskInputSummary;
  versions?: Record<string, string>;
}

export interface FlowLensTaskStageFinish {
  status: 'completed' | 'error' | 'skipped';
  error?: string;
}

export interface FlowLensTaskStageTracker {
  onStageStart(stageId: string, title?: string): void;
  onStageFinish(stageId: string, result: FlowLensTaskStageFinish): void;
  onEngineRun(run: WorkflowEngineRunSummary): void;
}

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function nowIso(): string {
  return new Date().toISOString();
}

function durationBetween(startedAt: string | undefined, endedAt: string): number | undefined {
  if (!startedAt) return undefined;
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined;
  return Math.max(0, end - start);
}

function isTerminalStatus(status: AgentTaskStatus): boolean {
  return (
    status === 'completed' ||
    status === 'awaiting_input' ||
    status === 'awaiting_approval' ||
    status === 'applied' ||
    status === 'verified' ||
    status === 'failed' ||
    status === 'cancelled'
  );
}

export class FlowLensTaskStore {
  private tasks: AgentTaskRecord[] = [];
  private loadedPath: string | null = null;

  constructor(private readonly fixedFilePath?: string) {}

  private resolveFilePath(): string {
    if (this.fixedFilePath) return path.resolve(this.fixedFilePath);
    const wsCfg = getWorkspaceRuntimeConfig();
    if (wsCfg.configured && wsCfg.workspaceDir) {
      return path.join(wsCfg.workspaceDir, '.flowlens', 'agent_tasks.json');
    }
    return path.resolve(process.cwd(), '.flowlens-dev', 'agent_tasks.json');
  }

  private ensureLoaded(): void {
    const filePath = this.resolveFilePath();
    if (this.loadedPath === filePath) return;
    this.loadedPath = filePath;
    this.tasks = [];
    try {
      if (!fs.existsSync(filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<TaskStoreFile>;
      if (Array.isArray(parsed.tasks)) {
        this.tasks = parsed.tasks.filter(
          task => task && typeof task === 'object' && typeof task.id === 'string'
        );
      }
    } catch (error) {
      console.warn(
        `[AgentTask] failed to read task store ${filePath}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  private persist(): void {
    const filePath = this.resolveFilePath();
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const payload: TaskStoreFile = {
        schemaVersion: TASK_STORE_SCHEMA_VERSION,
        tasks: this.tasks
      };
      fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (error) {
      console.warn(
        `[AgentTask] failed to persist task store ${filePath}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  createTask(input: CreateFlowLensTaskInput): AgentTaskRecord {
    this.ensureLoaded();
    const existing = this.tasks.find(task => task.id === input.id);
    if (existing) return cloneRecord(existing);

    const timestamp = nowIso();
    const stages: AgentTaskStageRecord[] = (input.stages ?? []).map(stage => ({
      stageId: stage.id,
      title: stage.title,
      status: 'pending'
    }));
    const task: AgentTaskRecord = {
      schemaVersion: '1.0',
      id: input.id,
      productId: input.productId,
      workflowId: input.workflowId,
      workflowName: input.workflowName,
      workflowVersion: input.workflowVersion,
      taskType: input.taskType,
      profileId: input.profileId,
      runtimeId: input.runtimeId,
      ...(input.traceId ? { traceId: input.traceId } : {}),
      status: 'running',
      stages,
      skillIds: input.skillIds ?? [],
      promptIds: input.promptIds ?? [],
      artifacts: [],
      proposals: [],
      proposalResults: [],
      checks: [],
      approvals: [],
      ...(input.inputSummary ? { inputSummary: input.inputSummary } : {}),
      versions: {
        ...(input.versions ?? {}),
        workflow: input.workflowVersion
      },
      createdAt: timestamp,
      updatedAt: timestamp
    };

    this.tasks.unshift(task);
    this.tasks = this.tasks
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, MAX_TASKS);
    this.persist();
    return cloneRecord(task);
  }

  updateTask(
    id: string,
    updater: (task: AgentTaskRecord) => void
  ): AgentTaskRecord | null {
    this.ensureLoaded();
    const task = this.tasks.find(item => item.id === id);
    if (!task) return null;
    updater(task);
    const updatedAt = nowIso();
    task.updatedAt = updatedAt;
    if (isTerminalStatus(task.status) && !task.endedAt) {
      task.endedAt = updatedAt;
    }
    this.tasks = this.tasks
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, MAX_TASKS);
    this.persist();
    return cloneRecord(task);
  }

  getTask(id: string): AgentTaskRecord | null {
    this.ensureLoaded();
    const task = this.tasks.find(item => item.id === id);
    return task ? cloneRecord(task) : null;
  }

  listTasks(limit = 50): AgentTaskRecord[] {
    this.ensureLoaded();
    const bounded = Math.max(1, Math.min(limit, MAX_TASKS));
    return this.tasks.slice(0, bounded).map(cloneRecord);
  }

  clearTasks(): void {
    this.ensureLoaded();
    this.tasks = [];
    this.persist();
  }
}

export interface TaskProposalOutcomeInput {
  actionIndex: number;
  type: string;
  status: AgentTaskProposalOutcomeStatus;
  message?: string;
}

export type TaskProposalOutcomeApplyResult =
  | { ok: true; task: AgentTaskRecord }
  | {
      ok: false;
      reason: 'not_found' | 'invalid_state' | 'out_of_range' | 'unknown_type';
      message: string;
    };

/**
 * Records a product-side proposal outcome on a durable task and derives the
 * task status from all proposal action indices. Only tasks that finished with
 * proposals (awaiting_approval) or were already applied accept writeback.
 */
export function applyTaskProposalOutcome(
  store: FlowLensTaskStore,
  taskId: string,
  input: TaskProposalOutcomeInput
): TaskProposalOutcomeApplyResult {
  const current = store.getTask(taskId);
  if (!current) {
    return { ok: false, reason: 'not_found', message: '未找到该 Agent 任务。' };
  }
  if (current.status !== 'awaiting_approval' && current.status !== 'applied') {
    return {
      ok: false,
      reason: 'invalid_state',
      message: `任务当前状态为 ${current.status}，不可写入提案结果。`
    };
  }

  const totalActions = current.proposals.reduce(
    (sum, proposal) => sum + (proposal.count ?? 1),
    0
  );
  if (input.actionIndex < 0 || input.actionIndex >= totalActions) {
    return {
      ok: false,
      reason: 'out_of_range',
      message: 'Proposal actionIndex 超出该任务的提案范围。'
    };
  }

  const normalizedType = input.type.trim().slice(0, 80);
  if (!current.proposals.some(proposal => proposal.type === normalizedType)) {
    return {
      ok: false,
      reason: 'unknown_type',
      message: `任务未包含「${normalizedType || input.type}」类型的提案。`
    };
  }

  const updated = store.updateTask(taskId, task => {
    const outcome: AgentTaskProposalOutcome = {
      actionIndex: input.actionIndex,
      type: normalizedType,
      status: input.status,
      ...(input.message?.trim()
        ? { message: input.message.trim().slice(0, 500) }
        : {}),
      at: nowIso()
    };
    const others = (task.proposalResults ?? []).filter(
      item => item.actionIndex !== outcome.actionIndex
    );
    task.proposalResults = [...others, outcome].sort(
      (a, b) => a.actionIndex - b.actionIndex
    );
    const resultsByIndex = new Map(
      task.proposalResults.map(item => [item.actionIndex, item])
    );
    const allApplied = Array.from({ length: totalActions }, (_, index) => index).every(
      index => resultsByIndex.get(index)?.status === 'applied'
    );
    task.status = allApplied ? 'applied' : 'awaiting_approval';
  });
  if (!updated) {
    return { ok: false, reason: 'not_found', message: '未找到该 Agent 任务。' };
  }
  return { ok: true, task: updated };
}

export function createFlowLensTaskStageTracker(
  store: FlowLensTaskStore,
  taskId: string
): FlowLensTaskStageTracker {
  return {
    onStageStart(stageId: string, title?: string): void {
      store.updateTask(taskId, task => {
        let stage = task.stages.find(item => item.stageId === stageId);
        if (!stage) {
          stage = { stageId, status: 'pending' };
          task.stages.push(stage);
        }
        if (title) stage.title = title;
        stage.status = 'running';
        stage.startedAt = nowIso();
        stage.endedAt = undefined;
        stage.durationMs = undefined;
        stage.error = undefined;
        task.stageId = stageId;
      });
    },
    onStageFinish(stageId: string, result: FlowLensTaskStageFinish): void {
      store.updateTask(taskId, task => {
        const stage = task.stages.find(item => item.stageId === stageId);
        if (!stage) return;
        const endedAt = nowIso();
        stage.status = result.status === 'error' ? 'failed' : result.status;
        stage.endedAt = endedAt;
        stage.durationMs = durationBetween(stage.startedAt, endedAt);
        if (result.error) stage.error = result.error;
      });
    },
    onEngineRun(run: WorkflowEngineRunSummary): void {
      store.updateTask(taskId, task => {
        task.engine = {
          engine: 'governance-workflow-engine',
          taskId: run.taskId,
          workflowId: run.workflowId,
          workflowVersion: run.workflowVersion,
          status: run.status,
          updatedAt: nowIso()
        };
        task.versions = { ...task.versions, ...run.versions };
        for (const check of run.checks) {
          const existing = task.checks.find(item => item.id === check.id);
          if (existing) {
            existing.status = check.status;
            if (check.detail !== undefined) existing.detail = check.detail;
            else delete existing.detail;
          } else {
            task.checks.push({ ...check });
          }
        }
        for (const engineStage of run.stages) {
          let stage = task.stages.find(item => item.stageId === engineStage.stageId);
          if (!stage) {
            stage = { stageId: engineStage.stageId, status: 'pending' };
            task.stages.push(stage);
          }
          stage.status = engineStage.status;
          if (engineStage.attempts !== undefined) {
            stage.attempts = engineStage.attempts;
          }
        }
      });
    }
  };
}

export const flowLensTaskStore = new FlowLensTaskStore();
