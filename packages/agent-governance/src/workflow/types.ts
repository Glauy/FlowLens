/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentActionEnvelope,
  AgentApproval,
  AgentArtifactEnvelope,
  AgentCheck,
  AgentTask,
  AgentWorkflowDefinition,
  AgentWorkflowGate,
  AgentWorkflowGateWhen,
  AgentWorkflowStage
} from '../contracts/index.ts';

export interface WorkflowStageContext {
  workflow: AgentWorkflowDefinition;
  task: AgentTask;
  stage: AgentWorkflowStage;
  input: Record<string, unknown>;
  outputs: Record<string, unknown>;
  artifacts: AgentArtifactEnvelope[];
  proposals: AgentActionEnvelope[];
}

export interface WorkflowStageResult {
  output?: unknown;
  artifacts?: AgentArtifactEnvelope[];
  proposals?: AgentActionEnvelope[];
  checks?: AgentCheck[];
}

export type WorkflowStageHandler = (
  context: WorkflowStageContext
) => Promise<WorkflowStageResult> | WorkflowStageResult;

export interface WorkflowStageHandlerRegistry {
  has(key: string): boolean;
  get(key: string): WorkflowStageHandler | undefined;
}

export type WorkflowGatePhase = AgentWorkflowGateWhen;

export interface WorkflowGateContext {
  workflow: AgentWorkflowDefinition;
  task: AgentTask;
  gate: AgentWorkflowGate;
  phase: WorkflowGatePhase;
  /** Present for before_stage gates. */
  stage?: AgentWorkflowStage;
}

export interface WorkflowGateDecision {
  effect: 'allow' | 'deny' | 'ask';
  message?: string;
  approval?: AgentApproval;
}

export type WorkflowGateEvaluator = (
  context: WorkflowGateContext
) => Promise<WorkflowGateDecision> | WorkflowGateDecision;

export interface WorkflowRunOptions {
  taskId?: string;
  productId?: string;
  input?: Record<string, unknown>;
  versions?: Record<string, string>;
  /**
   * Resume an existing task. The engine skips completed/skipped stages and
   * re-evaluates gates so a host can attach a fresh approval.
   */
  existingTask?: AgentTask;
}

export interface WorkflowRunResult {
  task: AgentTask;
  paused: boolean;
}
