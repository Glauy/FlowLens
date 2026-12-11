/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic bounded ReAct profile for embedded (Pi-style) runtimes.
 *
 * The engine owns the step loop; the product pack owns prompt context,
 * response schema, tool execution and domain-specific reply fields.
 */

import type { AgentImageAttachment } from './runtime.ts';

export interface PiStep {
  action?: 'call_tool' | 'final_answer' | string;
  thought?: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  answer?: string;
  [key: string]: unknown;
}

export interface PiToolObservation {
  step: number;
  toolName: string;
  toolInput: Record<string, unknown>;
  result: unknown;
}

export interface PiStepContextInput {
  step: number;
  maxSteps: number;
  baseContext: Record<string, unknown>;
  observations: PiToolObservation[];
  hasImages: boolean;
  allowToolCalls: boolean;
  isLastStep: boolean;
  sessionId: string;
}

export interface PiToolExecutionResult {
  ok: boolean;
  result: unknown;
}

export interface PiToolExecutionInput {
  toolName: string;
  toolInput: Record<string, unknown>;
  step: number;
  signal?: AbortSignal;
}

export interface PiRuntimeProfile {
  buildStepContext(input: PiStepContextInput): Record<string, unknown>;
  executeTool(input: PiToolExecutionInput): Promise<PiToolExecutionResult>;
  responseSchema?: unknown;
  maxSteps?: number;
  allowToolCalls?: boolean;
}

export const PI_DEFAULT_MAX_STEPS = 4;

export interface PiModelStepInfo {
  step: number;
  maxSteps: number;
  providerId: string;
  model: string;
  rawText: string;
  data: PiStep;
  usage?: import('./events.ts').AgentTokenUsage;
  durationMs: number;
  wantsToolCall: boolean;
}

export interface PiToolCallInfo {
  step: number;
  toolName: string;
  toolInput: Record<string, unknown>;
}

export interface PiToolResultInfo extends PiToolCallInfo {
  ok: boolean;
  result: unknown;
  durationMs: number;
}

export interface PiRuntimeObserver {
  onModelStep?(info: PiModelStepInfo): void;
  onToolCall?(info: PiToolCallInfo): void;
  onToolResult?(info: PiToolResultInfo): void;
}

export interface PiRunResult {
  finalStep: PiStep | null;
  observations: PiToolObservation[];
  providerId?: string;
  model?: string;
}

export interface PiPromptMetadata {
  /** Base context object supplied by the product pack. */
  context?: Record<string, unknown>;
  model?: string;
  sessionId?: string;
  maxSteps?: number;
  allowToolCalls?: boolean;
  images?: AgentImageAttachment[];
}
