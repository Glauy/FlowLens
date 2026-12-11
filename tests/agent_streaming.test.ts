/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  AsyncEventQueue,
  KeyedSerialQueue,
  OpenCodeEventStream,
  StreamingTextGate,
  normalizeOpenCodeEvent,
  parseSseStream,
  type AgentStreamEvent
} from '@agent-core/core';

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
}

test('parseSseStream handles BOM, CRLF split across chunks, comments and multi-line data', async () => {
  const messages = [];
  const stream = streamFromChunks([
    '\uFEFF: heartbeat\r',
    '\n\r\ndata: {"a":1}\r',
    '\n\r\nevent: text\ndata: line1\ndata: line2\n\n'
  ]);
  for await (const message of parseSseStream(stream)) {
    messages.push(message);
  }
  assert.deepEqual(messages, [
    { data: '{"a":1}' },
    { event: 'text', data: 'line1\nline2' }
  ]);
});

test('parseSseStream dispatches a final message without a trailing blank line', async () => {
  const messages = [];
  for await (const message of parseSseStream(streamFromChunks(['data: tail\n']))) {
    messages.push(message);
  }
  assert.deepEqual(messages, [{ data: 'tail' }]);
});

test('KeyedSerialQueue serializes by key and keeps different keys independent', async () => {
  const queue = new KeyedSerialQueue();
  const active = new Map<string, number>();
  let maxPerKey = 0;
  let globalActive = 0;
  let globalMax = 0;

  await Promise.all(
    Array.from({ length: 60 }, (_, index) =>
      queue.run(`key-${index % 6}`, async () => {
        const key = `key-${index % 6}`;
        const next = (active.get(key) || 0) + 1;
        active.set(key, next);
        maxPerKey = Math.max(maxPerKey, next);
        globalActive += 1;
        globalMax = Math.max(globalMax, globalActive);
        await new Promise(resolve => setTimeout(resolve, 10));
        active.set(key, next - 1);
        globalActive -= 1;
      })
    )
  );

  assert.equal(maxPerKey, 1, 'same key must never run concurrently');
  assert.ok(globalMax >= 2, 'different keys should be able to run in parallel');

  await assert.rejects(
    queue.run('reject-key', async () => {
      throw new Error('expected failure');
    }),
    /expected failure/
  );
  assert.equal(await queue.run('reject-key', async () => 42), 42);
});

test('StreamingTextGate streams plain text but holds JSON envelopes for final rendering', () => {
  const plain = new StreamingTextGate();
  assert.equal(plain.push('Hello'), 'Hello');
  assert.equal(plain.push(' world'), ' world');
  assert.deepEqual(plain.finish(), { text: '', mode: 'stream' });
  assert.equal(plain.held, false);

  const json = new StreamingTextGate();
  assert.equal(json.push('  {"action"'), null);
  assert.equal(json.push(':"final_answer","answer":"hi"}'), null);
  assert.deepEqual(json.finish(), {
    text: '  {"action":"final_answer","answer":"hi"}',
    mode: 'hold'
  });
  assert.equal(json.held, true);

  const fenced = new StreamingTextGate();
  assert.equal(fenced.push('```json\n{"answer":"hi"}\n```'), null);
  assert.equal(fenced.held, true);
});

test('AsyncEventQueue preserves order, supports waiting consumers, close and failure', async () => {
  const queue = new AsyncEventQueue<number>();
  const iterator = queue[Symbol.asyncIterator]();
  const pending = iterator.next();
  queue.push(1);
  assert.deepEqual(await pending, { value: 1, done: false });
  queue.push(2);
  assert.deepEqual(await iterator.next(), { value: 2, done: false });
  queue.close();
  assert.deepEqual(await iterator.next(), { value: undefined, done: true });

  const failing = new AsyncEventQueue<number>();
  const failingIterator = failing[Symbol.asyncIterator]();
  const failingPending = failingIterator.next();
  const failure = new Error('stream failed');
  failing.fail(failure);
  await assert.rejects(failingPending, /stream failed/);
});

test('normalizeOpenCodeEvent maps text, tool, usage and terminal events into neutral events', () => {
  assert.deepEqual(
    normalizeOpenCodeEvent({
      type: 'session.text.delta',
      data: { sessionID: 'ses_1', assistantMessageID: 'msg_1', ordinal: 0, delta: 'Hi' }
    }),
    { type: 'text_delta', sessionId: 'ses_1', messageId: 'msg_1', ordinal: 0, delta: 'Hi' }
  );

  assert.deepEqual(
    normalizeOpenCodeEvent({
      type: 'session.tool.input.started',
      data: {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        id: 'call_1',
        name: 'flowlens-tools_search_workflows'
      }
    }),
    {
      type: 'tool_call',
      sessionId: 'ses_1',
      messageId: 'msg_1',
      toolCallId: 'call_1',
      toolName: 'flowlens-tools_search_workflows',
      input: undefined
    }
  );
  assert.equal(
    normalizeOpenCodeEvent({
      type: 'session.tool.called',
      data: { sessionID: 'ses_1', id: 'call_1', input: { q: 1 } }
    }),
    null
  );

  assert.deepEqual(
    normalizeOpenCodeEvent({
      type: 'session.usage.updated',
      data: { sessionID: 'ses_1', cost: 0.01, tokens: { input: 10, output: 2 } }
    }),
    {
      type: 'usage',
      sessionId: 'ses_1',
      cost: 0.01,
      tokens: { input: 10, output: 2 }
    }
  );

  assert.deepEqual(normalizeOpenCodeEvent({ type: 'session.execution.succeeded', data: { sessionID: 'ses_1' } }), {
    type: 'completed',
    sessionId: 'ses_1'
  });
  assert.equal(normalizeOpenCodeEvent({ type: 'session.created', data: {} }), null);
});

test('OpenCodeEventStream parses /api/event frames and applies the session filter', async () => {
  const bearer = 'Bearer test-token';
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== bearer) {
      res.writeHead(401);
      res.end();
      return;
    }
    if (req.url !== '/api/event') {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache'
    });
    res.write(': heartbeat\n\n');
    res.write(
      'data: {"type":"session.text.delta","data":{"sessionID":"ses_keep","assistantMessageID":"msg_1","delta":"Hel"}}\n\n'
    );
    res.write(
      'data: {"type":"session.text.delta","data":{"sessionID":"ses_other","delta":"ignore"}}\n\n'
    );
    res.write(
      'data: {"type":"session.text.delta","data":{"sessionID":"ses_keep","assistantMessageID":"msg_1","delta":"lo"}}\n\n'
    );
    res.write('data: not-json\n\n');
    res.write(
      'data: {"type":"session.execution.succeeded","data":{"sessionID":"ses_keep"}}\n\n'
    );
    res.end();
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  const stream = new OpenCodeEventStream({
    baseUrl: `http://127.0.0.1:${address.port}`,
    headers: { Authorization: bearer },
    filter: event => event.sessionId === 'ses_keep'
  });

  try {
    await stream.open();
    const events: AgentStreamEvent[] = [];
    for await (const event of stream.events()) {
      events.push(event);
    }
    assert.deepEqual(
      events.map(event => event.type),
      ['text_delta', 'text_delta', 'completed']
    );
    assert.equal(
      events
        .filter((event): event is Extract<AgentStreamEvent, { type: 'text_delta' }> => event.type === 'text_delta')
        .map(event => event.delta)
        .join(''),
      'Hello'
    );
  } finally {
    await stream.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
