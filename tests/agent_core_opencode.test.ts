/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { OpenCodeRuntime, type AgentStreamEvent } from '@agent-core/core';

interface MockState {
  sseResponse: http.ServerResponse | null;
  promptCreatedAt: number;
  waitCalls: number;
  messageCalls: number;
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += String(chunk);
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

async function startMockServer(): Promise<{
  server: http.Server;
  baseUrl: string;
  state: MockState;
}> {
  const state: MockState = {
    sseResponse: null,
    promptCreatedAt: 0,
    waitCalls: 0,
    messageCalls: 0
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const sendJson = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && url.pathname === '/api/event') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache'
      });
      res.write(': heartbeat\n\n');
      state.sseResponse = res;
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/session') {
      void readBody(req).then(() => sendJson(200, { data: { id: 'ses_core_test' } }));
      return;
    }
    if (req.method === 'PUT' && url.pathname.includes('/instructions/entries/')) {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/session/ses_core_test/prompt') {
      void readBody(req).then(() => {
        const createdAt = Date.now();
        state.promptCreatedAt = createdAt;
        sendJson(200, {
          data: {
            id: 'msg_user_core',
            type: 'user',
            time: { created: createdAt }
          }
        });
        setTimeout(() => {
          if (!state.sseResponse || state.sseResponse.writableEnded) return;
          const frames = [
            {
              type: 'session.text.delta',
              data: {
                sessionID: 'ses_core_test',
                assistantMessageID: 'msg_assistant_core',
                delta: 'Hello'
              }
            },
            {
              type: 'session.text.ended',
              data: {
                sessionID: 'ses_core_test',
                assistantMessageID: 'msg_assistant_core',
                text: 'Hello'
              }
            },
            {
              type: 'session.execution.succeeded',
              data: { sessionID: 'ses_core_test' }
            }
          ];
          for (const frame of frames) {
            state.sseResponse.write(`data: ${JSON.stringify(frame)}\n\n`);
          }
          state.sseResponse.end();
        }, 5);
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/experimental/session/ses_core_test/wait') {
      state.waitCalls += 1;
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/session/ses_core_test/message') {
      state.messageCalls += 1;
      sendJson(200, {
        data: [
          {
            id: 'msg_user_core',
            type: 'user',
            time: { created: state.promptCreatedAt }
          },
          {
            id: 'msg_assistant_core',
            type: 'assistant',
            time: { created: state.promptCreatedAt + 1, completed: state.promptCreatedAt + 2 },
            finish: 'stop',
            content: [{ type: 'text', text: 'Fallback answer' }]
          },
          {
            id: 'msg_idle_core',
            type: 'idle',
            time: { created: state.promptCreatedAt + 3 }
          }
        ]
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    state
  };
}

test('OpenCodeRuntime streams neutral deltas and completion through AgentSession', async () => {
  const { server, baseUrl, state } = await startMockServer();
  try {
    const runtime = new OpenCodeRuntime({
      baseUrl,
      workspace: process.cwd(),
      agent: 'test-agent',
      streaming: true,
      runTimeoutMs: 5_000,
      pollIntervalMs: 10
    });
    assert.equal(runtime.id, 'opencode');
    const session = await runtime.createSession({ key: 'scope-a' });
    assert.equal(session.id, 'ses_core_test');

    const events: AgentStreamEvent[] = [];
    for await (const event of session.run({ text: 'hi', systemInstruction: 'system' })) {
      events.push(event);
    }

    assert.ok(events.some(event => event.type === 'text_delta' && event.delta === 'Hello'));
    assert.ok(events.some(event => event.type === 'text_done' && event.text === 'Hello'));
    assert.ok(events.some(event => event.type === 'completed'));
    assert.equal(state.waitCalls, 0);
    assert.equal(state.messageCalls, 0);
  } finally {
    if (state.sseResponse && !state.sseResponse.writableEnded) state.sseResponse.end();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('OpenCodeRuntime falls back to message polling when streaming is disabled', async () => {
  const { server, baseUrl } = await startMockServer();
  try {
    const runtime = new OpenCodeRuntime({
      baseUrl,
      workspace: process.cwd(),
      streaming: false,
      runTimeoutMs: 5_000,
      pollIntervalMs: 10
    });
    const session = await runtime.createSession({ key: 'scope-b' });
    const events: AgentStreamEvent[] = [];
    for await (const event of session.run({ text: 'hi' })) {
      events.push(event);
    }

    assert.ok(
      events.some(event => event.type === 'text_done' && event.text === 'Fallback answer')
    );
    assert.ok(events.some(event => event.type === 'completed'));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
