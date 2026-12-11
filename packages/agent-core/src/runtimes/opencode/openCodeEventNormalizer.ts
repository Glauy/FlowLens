/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * OpenCode v2 event normalizer.
 *
 * Kept separate from the vendor-neutral AgentStreamEvent union so other agent
 * products can reuse the neutral types without pulling in OpenCode specifics.
 */

import type { AgentStreamEvent, AgentTokenUsage } from '../../contracts/events.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function readNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Normalize an OpenCode v2 `/api/event` payload into the neutral event union.
 * Unknown event types (heartbeats, MCP status, other sessions, config changes)
 * return null and are ignored by the caller.
 */
export function normalizeOpenCodeEvent(raw: unknown): AgentStreamEvent | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  const data = isRecord(raw.data) ? raw.data : {};
  const sessionId = readString(data, 'sessionID');
  if (!sessionId) return null;

  const messageId = readString(data, 'assistantMessageID');
  const ordinal = readNumber(data, 'ordinal');

  switch (raw.type) {
    case 'session.text.delta': {
      const delta = typeof data.delta === 'string' ? data.delta : '';
      if (!delta) return null;
      return { type: 'text_delta', sessionId, messageId, ordinal, delta };
    }
    case 'session.text.ended': {
      const text = typeof data.text === 'string' ? data.text : '';
      if (!text) return null;
      return { type: 'text_done', sessionId, messageId, ordinal, text };
    }
    case 'session.tool.input.started': {
      const toolCallId = readString(data, 'id') || readString(data, 'callID') || '';
      if (!toolCallId) return null;
      return {
        type: 'tool_call',
        sessionId,
        messageId,
        toolCallId,
        toolName: readString(data, 'name') || readString(data, 'tool') || '',
        input: undefined
      };
    }
    case 'session.tool.called': {
      // v2.2.6 reports the tool name in session.tool.input.started; `called`
      // carries the parsed input but no name. Only map it when a name exists to
      // avoid emitting a duplicate tool_call for the same call ID.
      const toolCallId = readString(data, 'id') || readString(data, 'callID') || '';
      const toolName = readString(data, 'name') || readString(data, 'tool');
      if (!toolCallId || !toolName) return null;
      return {
        type: 'tool_call',
        sessionId,
        messageId,
        toolCallId,
        toolName,
        input: data.input
      };
    }
    case 'session.tool.success': {
      const toolCallId = readString(data, 'id') || readString(data, 'callID') || '';
      if (!toolCallId) return null;
      return {
        type: 'tool_result',
        sessionId,
        messageId,
        toolCallId,
        toolName: readString(data, 'name') || readString(data, 'tool') || '',
        ok: true,
        content: data.content
      };
    }
    case 'session.tool.failed': {
      const toolCallId = readString(data, 'id') || readString(data, 'callID') || '';
      if (!toolCallId) return null;
      return {
        type: 'tool_result',
        sessionId,
        messageId,
        toolCallId,
        toolName: readString(data, 'name') || readString(data, 'tool') || '',
        ok: false,
        error: data.error ?? data.message
      };
    }
    case 'session.usage.updated': {
      const tokens = isRecord(data.tokens) ? (data.tokens as AgentTokenUsage) : undefined;
      return {
        type: 'usage',
        sessionId,
        cost: readNumber(data, 'cost'),
        tokens
      };
    }
    case 'session.execution.succeeded':
      return { type: 'completed', sessionId };
    case 'session.execution.failed':
      return { type: 'failed', sessionId, error: data.error ?? data.message };
    case 'session.execution.interrupted':
      return { type: 'interrupted', sessionId };
    default:
      return null;
  }
}
