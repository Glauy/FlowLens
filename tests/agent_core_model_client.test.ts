/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createOpenAiCompatibleModelClient } from '@agent-core/core';

test('OpenAI-compatible model client sends JSON mode and maps usage', async () => {
  let capturedBody: Record<string, unknown> = {};
  let capturedAuth = '';
  const server = http.createServer((req, res) => {
    capturedAuth = String(req.headers.authorization || '');
    let body = '';
    req.on('data', chunk => {
      body += String(chunk);
    });
    req.on('end', () => {
      capturedBody = JSON.parse(body || '{}') as Record<string, unknown>;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '```json\n{"answer":"ok"}\n```' } }],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
        })
      );
    });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  try {
    const client = createOpenAiCompatibleModelClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      apiKey: 'test-key',
      defaultModel: 'test-model'
    });

    const result = await client.generateJson<{ answer: string }>({
      systemInstruction: 'system',
      userPrompt: 'hello',
      responseSchema: { type: 'object' }
    });

    assert.equal(result.data.answer, 'ok');
    assert.equal(result.model, 'test-model');
    assert.equal(result.usage?.totalTokens, 12);
    assert.equal(capturedAuth, 'Bearer test-key');
    assert.equal((capturedBody.response_format as { type: string }).type, 'json_object');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('OpenAI-compatible model client sends image data URLs', async () => {
  let capturedBody: Record<string, unknown> = {};
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => {
      body += String(chunk);
    });
    req.on('end', () => {
      capturedBody = JSON.parse(body || '{}') as Record<string, unknown>;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }));
    });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  try {
    const client = createOpenAiCompatibleModelClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      defaultModel: 'vision-model'
    });
    await client.generateJson({
      systemInstruction: 'system',
      userPrompt: 'describe',
      images: [{ mimeType: 'image/png', dataBase64: 'AAAA' }]
    });
    const messages = capturedBody.messages as Array<{ role: string; content: unknown }>;
    const content = messages[1].content as Array<{ type: string; image_url?: { url: string } }>;
    assert.equal(content[0].type, 'text');
    assert.equal(content[1].type, 'image_url');
    assert.equal(content[1].image_url?.url, 'data:image/png;base64,AAAA');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
