/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens projection from neutral Agent Core events to product stream events.
 *
 * Runtimes stay transport-only: they feed neutral events into a projector and
 * forward the projected FlowLens events to SSE. Product wording, streaming
 * policy and terminal semantics live here.
 */

import { StreamingTextGate, type AgentStreamEvent, type AgentTokenUsage } from '@agent-core/core';
import type { BackendStreamEvent } from '../../../../../src/lib/backend/protocol.ts';

export type FlowLensProjectedEvent =
  | { type: 'delta_text'; text: string }
  | { type: 'tool_call'; toolName: string; detail: string };

export interface FlowLensEventProjector {
  project(event: AgentStreamEvent): FlowLensProjectedEvent[];
}

export function toBackendStreamEvent(event: FlowLensProjectedEvent): BackendStreamEvent {
  return event.type === 'delta_text'
    ? { event: 'delta_text', text: event.text }
    : { event: 'tool_call', toolName: event.toolName, detail: event.detail };
}

/**
 * Canonical stateless projection: only events that always map 1:1 to a product
 * event are handled here. Terminal/usage events are consumed by the adapter
 * for lifecycle and tracing.
 */
export function projectFlowLensEvent(event: AgentStreamEvent): FlowLensProjectedEvent[] {
  switch (event.type) {
    case 'text_delta':
      return event.delta ? [{ type: 'delta_text', text: event.delta }] : [];
    case 'tool_call':
      return [
        {
          type: 'tool_call',
          toolName: event.toolName,
          detail: event.toolName
        }
      ];
    default:
      return [];
  }
}

/**
 * Pi emits no token deltas (only a final `text_done`), so the stateless
 * projection is sufficient.
 */
export function createFlowLensPiEventProjector(): FlowLensEventProjector {
  return { project: projectFlowLensEvent };
}

/**
 * OpenCode streams token deltas. The projector owns the JSON-envelope gate and
 * accumulates reply text so the adapter never has to interpret runtime events.
 */
export class FlowLensOpenCodeEventProjector implements FlowLensEventProjector {
  private readonly gate = new StreamingTextGate();
  private readonly toolNames = new Map<string, string>();

  accumulatedText = '';
  finalText = '';
  emittedChars = 0;
  toolCount = 0;
  usage?: { cost?: number; tokens?: AgentTokenUsage };
  terminal: 'completed' | 'failed' | 'interrupted' | 'incomplete' = 'incomplete';
  failureError?: unknown;

  project(event: AgentStreamEvent): FlowLensProjectedEvent[] {
    switch (event.type) {
      case 'text_delta': {
        this.accumulatedText += event.delta;
        const output = this.gate.push(event.delta);
        if (!output) return [];
        this.emittedChars += output.length;
        return [{ type: 'delta_text', text: output }];
      }
      case 'text_done':
        this.finalText = event.text || this.finalText;
        return [];
      case 'tool_call':
        this.toolCount += 1;
        this.toolNames.set(event.toolCallId, event.toolName || event.toolCallId);
        // OpenCode tool calls are traced by the host but not projected as
        // product events yet, preserving the existing UI behavior.
        return [];
      case 'tool_result':
        return [];
      case 'usage':
        this.usage = { cost: event.cost, tokens: event.tokens };
        return [];
      case 'completed':
        this.terminal = 'completed';
        return [];
      case 'failed':
        this.terminal = 'failed';
        this.failureError = event.error;
        return [];
      case 'interrupted':
        this.terminal = 'interrupted';
        return [];
      default:
        return [];
    }
  }

  toolName(toolCallId: string): string | undefined {
    return this.toolNames.get(toolCallId);
  }
}
