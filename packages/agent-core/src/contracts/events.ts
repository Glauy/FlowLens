/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vendor-neutral agent stream events.
 *
 * Keep this file free of product, database, HTTP and UI concepts. All fields
 * are JSON-friendly so a Python/Pydantic implementation can mirror them.
 */

export interface AgentTokenUsage {
  input?: number;
  output?: number;
  reasoning?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cache?: {
    read?: number;
    write?: number;
  };
}

export interface AgentTextDeltaEvent {
  type: 'text_delta';
  sessionId: string;
  messageId?: string;
  ordinal?: number;
  delta: string;
}

export interface AgentTextDoneEvent {
  type: 'text_done';
  sessionId: string;
  messageId?: string;
  ordinal?: number;
  text: string;
}

export interface AgentToolCallEvent {
  type: 'tool_call';
  sessionId: string;
  messageId?: string;
  toolCallId: string;
  toolName: string;
  input?: unknown;
}

export interface AgentToolResultEvent {
  type: 'tool_result';
  sessionId: string;
  messageId?: string;
  toolCallId: string;
  toolName: string;
  ok: boolean;
  content?: unknown;
  error?: unknown;
}

export interface AgentUsageEvent {
  type: 'usage';
  sessionId: string;
  cost?: number;
  tokens?: AgentTokenUsage;
}

export interface AgentCompletedEvent {
  type: 'completed';
  sessionId: string;
  /** Optional runtime-specific final payload (e.g. parsed Pi step). */
  output?: unknown;
}

export interface AgentFailedEvent {
  type: 'failed';
  sessionId: string;
  error?: unknown;
}

export interface AgentInterruptedEvent {
  type: 'interrupted';
  sessionId: string;
}

export type AgentStreamEvent =
  | AgentTextDeltaEvent
  | AgentTextDoneEvent
  | AgentToolCallEvent
  | AgentToolResultEvent
  | AgentUsageEvent
  | AgentCompletedEvent
  | AgentFailedEvent
  | AgentInterruptedEvent;
