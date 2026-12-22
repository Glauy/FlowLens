/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentActionEnvelope, AgentArtifactEnvelope } from './common.ts';
import type { AgentCheck } from './task.ts';

export type AgentWorkflowStageKind =
  | 'tool'
  | 'deterministic'
  | 'llm'
  | 'human'
  | 'subworkflow';

export type AgentWorkflowFailureMode = 'fail' | 'ask' | 'retry' | 'fallback';

export type AgentWorkflowGateType =
  | 'context'
  | 'user_confirm'
  | 'cost'
  | 'quality'
  | 'destructive'
  | 'permission';

export type AgentWorkflowGateEffect = 'block' | 'ask' | 'warn';

export type AgentWorkflowGateWhen =
  | 'before_start'
  | 'before_stage'
  | 'after_completion';

export interface AgentWorkflowStageCondition {
  /** Dot path resolved against task.input. */
  input: string;
  /** Run only when the resolved value equals this value. */
  equals?: unknown;
  /** Require the path to exist (true) or be absent (false). */
  exists?: boolean;
}

export interface AgentWorkflowStageFallback {
  handler?: string;
  output?: unknown;
  artifacts?: AgentArtifactEnvelope[];
  proposals?: AgentActionEnvelope[];
  checks?: AgentCheck[];
}

export interface AgentWorkflowRequires {
  context?: string[];
  capabilities?: string[];
  tools?: string[];
  skills?: string[];
  prompts?: string[];
}

export interface AgentWorkflowStage {
  id: string;
  title?: string;
  kind: AgentWorkflowStageKind;
  tool?: string;
  handler?: string;
  prompt?: string;
  workflowId?: string;
  skills?: string[];
  inputSchema?: string;
  outputSchema?: string;
  dependsOn?: string[];
  parallelGroup?: string;
  onFailure?: AgentWorkflowFailureMode;
  maxRetries?: number;
  /** Optional declarative condition; non-matching stages are marked skipped. */
  when?: AgentWorkflowStageCondition;
  /** Result/handler used when onFailure is "fallback". */
  fallback?: AgentWorkflowStageFallback;
  note?: string;
}

export interface AgentWorkflowGate {
  id: string;
  type: AgentWorkflowGateType;
  when: AgentWorkflowGateWhen;
  /** Optional target stage for before_stage gates. */
  stageId?: string;
  effect: AgentWorkflowGateEffect;
  message?: string;
  threshold?: number;
}

export interface AgentWorkflowCompletion {
  requiredStages: string[];
  requiredArtifacts: string[];
  requiredChecks: string[];
  requiredApprovals?: string[];
  requiresUserAcceptance?: boolean;
}

export interface AgentWorkflowOutput {
  artifacts?: string[];
  proposals?: string[];
  text?: boolean;
}

export interface AgentWorkflowDefinition {
  schemaVersion: '1.0';
  id: string;
  version: string;
  title: string;
  description?: string;
  intentExamples?: string[];
  requires?: AgentWorkflowRequires;
  stages: AgentWorkflowStage[];
  gates?: AgentWorkflowGate[];
  completion: AgentWorkflowCompletion;
  output?: AgentWorkflowOutput;
  evals?: string[];
  metadata?: Record<string, unknown>;
}
