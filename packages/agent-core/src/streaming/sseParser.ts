/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic Server-Sent Events (SSE) parser.
 *
 * This module is intentionally independent from any agent vendor or FlowLens
 * protocol. It can be reused for OpenCode, OpenAI-compatible streams, MCP
 * notifications, or any other text/event-stream endpoint.
 *
 * Supported:
 *  - LF, CRLF and CR line endings (including CRLF split across chunks)
 *  - comments (`: heartbeat`) and unknown fields
 *  - multi-line `data:` values
 *  - `event:`, `id:` and `retry:` fields
 *  - a UTF-8 BOM at the start of the stream
 *  - a final message without a trailing blank line
 */

export interface SseMessage {
  event?: string;
  data: string;
  id?: string;
  retry?: number;
}

interface PendingEvent {
  data: string[];
  event?: string;
  id?: string;
  retry?: number;
}

function createEmptyEvent(): PendingEvent {
  return { data: [] };
}

function dispatch(event: PendingEvent): SseMessage | null {
  if (event.data.length === 0 && !event.event) return null;
  const message: SseMessage = { data: event.data.join('\n') };
  if (event.event) message.event = event.event;
  if (event.id) message.id = event.id;
  if (event.retry !== undefined) message.retry = event.retry;
  return message;
}

function consumeField(event: PendingEvent, line: string): SseMessage | null {
  if (line === '') {
    const message = dispatch(event);
    event.data = [];
    event.event = undefined;
    event.id = undefined;
    event.retry = undefined;
    return message;
  }
  if (line.startsWith(':')) return null;

  const colon = line.indexOf(':');
  const field = colon === -1 ? line : line.slice(0, colon);
  let value = colon === -1 ? '' : line.slice(colon + 1);
  if (value.startsWith(' ')) value = value.slice(1);

  switch (field) {
    case 'data':
      event.data.push(value);
      break;
    case 'event':
      event.event = value;
      break;
    case 'id':
      if (!value.includes('\u0000')) event.id = value;
      break;
    case 'retry':
      if (/^\d+$/.test(value)) event.retry = Number(value);
      break;
    default:
      // Unknown fields are ignored per the SSE specification.
      break;
  }
  return null;
}

/**
 * Parse a ReadableStream body into SSE messages.
 *
 * The caller owns the stream; the parser releases its reader when it returns
 * or throws. Abort via the signal or by cancelling the underlying request.
 */
export async function* parseSseStream(
  stream: ReadableStream<Uint8Array> | null | undefined,
  signal?: AbortSignal
): AsyncGenerator<SseMessage, void, unknown> {
  if (!stream) return;

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let firstChunk = true;
  const pending = createEmptyEvent();

  try {
    while (true) {
      if (signal?.aborted) {
        throw signal.reason ?? new Error('ABORTED');
      }
      const { value, done } = await reader.read();
      if (done) break;

      let chunk = decoder.decode(value, { stream: true });
      if (firstChunk) {
        chunk = chunk.replace(/^\uFEFF/, '');
        firstChunk = false;
      }
      buffer += chunk;

      while (true) {
        const match = /\r\n|\n|\r/.exec(buffer);
        if (!match) break;
        // Wait for the second half of a CRLF pair when the chunk ended on CR.
        if (match[0] === '\r' && match.index === buffer.length - 1) break;
        const line = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const message = consumeField(pending, line);
        if (message) yield message;
      }
    }

    buffer += decoder.decode();
    if (buffer.endsWith('\r')) buffer = buffer.slice(0, -1);
    if (buffer.length > 0) {
      const message = consumeField(pending, buffer);
      if (message) yield message;
    }
    const finalMessage = dispatch(pending);
    if (finalMessage) yield finalMessage;
  } finally {
    reader.releaseLock();
  }
}
