/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  createAccessTokenGuard,
  extractAccessToken,
  isAccessTokenRequired,
  isCustomComfyUrlAllowed,
  verifyAccessToken
} from '../server/config/accessAuth.ts';
import {
  closeWorkspaceRepository,
  createWorkspaceStorageRouter,
  getWorkspaceRuntimeConfig
} from '../server/storage/workspaceRouter.ts';
import { createAgentRouter } from '../server/agent/hosts/flowlens/agentRouter.ts';
import { WebSocket, WebSocketServer } from 'ws';
import {
  attachComfyWsServer,
  createComfyUiRouter,
  parseComfyWsMessage
} from '../server/services/comfyUiConnector.ts';
import { parseComfyUIWorkflow } from '../src/lib/parser.ts';
import { buildComfyBomReport, formatComfyBomAsMarkdown } from '../src/lib/comfyBom.ts';
import {
  computeVisibleWorldBounds,
  filterVisibleCanvasLinks,
  filterVisibleCanvasNodes
} from '../src/components/WorkflowReader/canvasViewportUtils.ts';
import type { ComfyNode, ComfyWorkflowRaw } from '../src/types/workflow.ts';

// Minimal valid 1x1 PNG raster image for mock ComfyUI /view responses
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function startMockComfyUiServer(): Promise<{
  baseUrl: string;
  queuedPrompts: Array<Record<string, unknown>>;
  uploadedImages: Array<string>;
  interruptCount: () => number;
  close: () => Promise<void>;
}> {
  const queuedPrompts: Array<Record<string, unknown>> = [];
  const uploadedImages: Array<string> = [];
  let interrupts = 0;
  let promptCounter = 0;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && reqUrl.pathname === '/object_info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          CheckpointLoaderSimple: {
            category: 'loaders',
            display_name: 'Load Checkpoint',
            input: { required: { ckpt_name: [['flux1-dev.safetensors']] } }
          },
          KSampler: { category: 'sampling', input: { required: {} } },
          SaveImage: { category: 'image', input: { required: {} } }
        })
      );
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/system_stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          system: { comfyui_version: '0.3.14', os: 'posix' },
          devices: [{ name: 'Mock GPU', type: 'cuda', vram_total: 24 * 1024 ** 3 }]
        })
      );
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/upload/image') {
      const chunks: Buffer[] = [];
      req.on('data', chunk => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      req.on('end', () => {
        const bodyStr = Buffer.concat(chunks).toString('utf8');
        uploadedImages.push(bodyStr);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            name: 'mock_uploaded.png',
            subfolder: '',
            type: 'input'
          })
        );
      });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/interrupt') {
      interrupts += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/prompt') {
      let bodyText = '';
      req.on('data', chunk => {
        bodyText += String(chunk);
      });
      req.on('end', () => {
        promptCounter += 1;
        const parsed = JSON.parse(bodyText || '{}') as Record<string, unknown>;
        queuedPrompts.push(parsed);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            prompt_id: `mock_prompt_${promptCounter}`,
            number: promptCounter,
            node_errors: {}
          })
        );
      });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/history/')) {
      const promptId = reqUrl.pathname.slice('/history/'.length);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          [promptId]: {
            status: { status_str: 'success', completed: true },
            outputs: {
              '3': {
                images: [
                  {
                    filename: 'ComfyUI_00001_.png',
                    subfolder: 'flowlens_runs',
                    type: 'output'
                  },
                  {
                    filename: '../secret.png',
                    subfolder: '',
                    type: 'output'
                  }
                ]
              }
            }
          }
        })
      );
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/queue') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ queue_running: [], queue_pending: [] }));
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/view') {
      const filename = reqUrl.searchParams.get('filename') || '';
      if (filename === 'evil_html.png') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html>not an image</html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(TINY_PNG_BYTES);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', ws => {
    ws.send(JSON.stringify({ type: 'execution_start', data: { prompt_id: 'mock_prompt_ws' } }));
    ws.send(JSON.stringify({ type: 'executing', data: { prompt_id: 'mock_prompt_ws', node: '2' } }));
    ws.send(
      JSON.stringify({
        type: 'progress',
        data: { prompt_id: 'mock_prompt_ws', node: '2', value: 10, max: 20 }
      })
    );
    ws.send(JSON.stringify({ type: 'executing', data: { prompt_id: 'mock_prompt_ws', node: null } }));
  });

  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    queuedPrompts,
    uploadedImages,
    interruptCount: () => interrupts,
    close: () =>
      new Promise<void>(resolve => {
        wss.close(() => {
          server.close(() => resolve());
        });
      })
  };
}

function buildTestApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/v1/system/capabilities', (_req, res) => {
    const ws = getWorkspaceRuntimeConfig();
    res.json({
      backendKind: 'node-transition',
      security: {
        authRequired: isAccessTokenRequired(),
        allowCustomComfyUrl: isCustomComfyUrlAllowed()
      },
      storage: {
        mode: 'sqlite-workspace',
        configured: ws.configured,
        workspaceDir: ws.workspaceDir || undefined,
        sqlitePath: ws.sqlitePath || undefined,
        workspaceSource: ws.usingDefaultDir ? 'default' : 'env'
      }
    });
  });

  app.post('/api/v1/system/verify-token', (req, res) => {
    if (!isAccessTokenRequired()) {
      res.json({ ok: true, authRequired: false });
      return;
    }
    const candidate = extractAccessToken(req);
    if (verifyAccessToken(candidate)) {
      res.json({ ok: true, authRequired: true });
      return;
    }
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Unauthorized' });
  });

  const requireStorageAuth = createAccessTokenGuard({
    allowPublicReads: true,
    protectedReadPrefixes: ['/backup', '/agent-sessions']
  });
  const requireProtectedApiAuth = createAccessTokenGuard();

  app.use('/api/v1/storage', requireStorageAuth, createWorkspaceStorageRouter());
  app.use('/api/v1/assistant', requireProtectedApiAuth, createAgentRouter());
  app.use('/api/v1/comfyui', requireProtectedApiAuth, createComfyUiRouter());

  return app;
}

test('HTTP API: enforces FLOWLENS_ACCESS_TOKEN, serves lightweight summaries, and locks custom ComfyUI targets in production', async () => {
  const prevEnv = {
    FLOWLENS_WORKSPACE_DIR: process.env.FLOWLENS_WORKSPACE_DIR,
    FLOWLENS_ACCESS_TOKEN: process.env.FLOWLENS_ACCESS_TOKEN,
    FLOWLENS_ALLOW_CUSTOM_COMFY_URL: process.env.FLOWLENS_ALLOW_CUSTOM_COMFY_URL,
    COMFYUI_API_URL: process.env.COMFYUI_API_URL,
    NODE_ENV: process.env.NODE_ENV
  };

  const tmpWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-http-ws-'));
  const mockComfy = await startMockComfyUiServer();

  process.env.FLOWLENS_WORKSPACE_DIR = tmpWorkspace;
  process.env.FLOWLENS_ACCESS_TOKEN = 'secret-test-token-2026';
  process.env.COMFYUI_API_URL = mockComfy.baseUrl;
  delete process.env.FLOWLENS_ALLOW_CUSTOM_COMFY_URL;
  process.env.NODE_ENV = 'development';

  const app = buildTestApp();
  const httpServer = http.createServer(app);
  await new Promise<void>(resolve => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (httpServer.address() as { port: number }).port;
  const apiBase = `http://127.0.0.1:${port}`;
  const authHeaders = {
    'X-FlowLens-Token': 'secret-test-token-2026',
    'Content-Type': 'application/json'
  };

  try {
    // 1. Capabilities probe & verify-token
    const capRes = await fetch(`${apiBase}/api/v1/system/capabilities`);
    assert.equal(capRes.status, 200);
    const cap = (await capRes.json()) as {
      security: { authRequired: boolean; allowCustomComfyUrl: boolean };
      storage: { mode: string; configured: boolean };
    };
    assert.equal(cap.security.authRequired, true);
    assert.equal(cap.security.allowCustomComfyUrl, true);
    assert.equal(cap.storage.mode, 'sqlite-workspace');

    const badTokenVerify = await fetch(`${apiBase}/api/v1/system/verify-token`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' }
    });
    assert.equal(badTokenVerify.status, 401);

    const okTokenVerify = await fetch(`${apiBase}/api/v1/system/verify-token`, {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-test-token-2026' }
    });
    assert.equal(okTokenVerify.status, 200);

    // 2. Access gate on storage mutations & protected endpoints
    const initNoAuth = await fetch(`${apiBase}/api/v1/storage/initialize`, { method: 'POST' });
    assert.equal(initNoAuth.status, 401);

    const backupNoAuth = await fetch(`${apiBase}/api/v1/storage/backup`);
    assert.equal(backupNoAuth.status, 401);

    const registryNoAuth = await fetch(`${apiBase}/api/v1/assistant/registry`);
    assert.equal(registryNoAuth.status, 401);

    const knowledgeNoAuth = await fetch(`${apiBase}/api/v1/assistant/knowledge`);
    assert.equal(knowledgeNoAuth.status, 401);

    const knowledgeRes = await fetch(`${apiBase}/api/v1/assistant/knowledge`, {
      headers: authHeaders
    });
    assert.equal(knowledgeRes.status, 200);
    const knowledgePayload = (await knowledgeRes.json()) as {
      schemaVersion: number;
      knowledgeVersion: string;
      tasks: Array<Record<string, unknown>>;
      models: Array<{ id: string; unsupportedAliases?: string[] }>;
      recipes: Array<{ id: string }>;
    };
    assert.equal(knowledgePayload.schemaVersion, 2);
    assert.equal(knowledgePayload.knowledgeVersion, '2026.12.12.4');
    assert.equal(knowledgePayload.tasks.length, 5);
    assert.equal(knowledgePayload.models.length, 6);
    assert.equal(knowledgePayload.recipes.length, 10);
    assert.equal('defaultPositivePrompt' in knowledgePayload.tasks[0], false);
    assert.ok(
      knowledgePayload.models
        .find(model => model.id === 'sdxl')
        ?.unsupportedAliases?.includes('SDXL Turbo')
    );

    const knowledgeRefresh = await fetch(
      `${apiBase}/api/v1/assistant/knowledge?refresh=1`,
      { headers: authHeaders }
    );
    assert.equal(knowledgeRefresh.status, 200);

    // Public read summary route remains accessible while protected
    const publicCatsRes = await fetch(`${apiBase}/api/v1/storage/categories`);
    assert.equal(publicCatsRes.status, 200);

    // Authorized initialization + save workflow + summary check
    const initOk = await fetch(`${apiBase}/api/v1/storage/initialize`, {
      method: 'POST',
      headers: authHeaders
    });
    assert.equal(initOk.status, 200);

    const sampleRaw: ComfyWorkflowRaw = {
      nodes: [
        {
          id: 1,
          type: 'CheckpointLoaderSimple',
          pos: [0, 0],
          size: [260, 100],
          widgets_values: ['flux1-dev.safetensors']
        },
        {
          id: 2,
          type: 'KSampler',
          pos: [340, 0],
          size: [260, 200],
          widgets_values: [42, 'fixed', 20, 7, 'euler', 'normal', 1]
        },
        {
          id: 3,
          type: 'SaveImage',
          pos: [680, 0],
          size: [220, 100],
          widgets_values: ['ComfyUI']
        }
      ],
      links: [[1, 1, 0, 2, 0, 'MODEL']]
    };
    const parsed = parseComfyUIWorkflow(JSON.stringify(sampleRaw), 'http_test_wf.json');

    const saveWfRes = await fetch(`${apiBase}/api/v1/storage/workflows`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify(parsed.record)
    });
    assert.equal(saveWfRes.status, 200);

    // Save an image asset to verify /assets/summaries offloads large inline base64 to disk
    const largeDataUrl = `data:image/png;base64,${TINY_PNG_BYTES.toString('base64')}${'A'.repeat(700)}`;
    const saveAssetRes = await fetch(`${apiBase}/api/v1/storage/assets`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        id: 'asset_http_1',
        name: 'preview.png',
        type: 'output',
        mimeType: 'image/png',
        dataUrl: largeDataUrl,
        size: TINY_PNG_BYTES.length,
        createdAt: Date.now()
      })
    });
    assert.equal(saveAssetRes.status, 200);

    const summariesRes = await fetch(`${apiBase}/api/v1/storage/workflows/summaries`, {
      headers: authHeaders
    });
    assert.equal(summariesRes.status, 200);
    const summaries = (await summariesRes.json()) as Array<Record<string, unknown>>;
    const savedSummary = summaries.find(w => w.id === parsed.record.id);
    assert.ok(savedSummary, 'Expected saved workflow in /workflows/summaries');
    assert.equal(savedSummary.rawJson, undefined, 'Summary must omit rawJson payload');
    assert.ok(savedSummary.topologyDigest, 'Summary must include topologyDigest');

    const fullWfRes = await fetch(
      `${apiBase}/api/v1/storage/workflows/${encodeURIComponent(parsed.record.id)}`,
      { headers: authHeaders }
    );
    assert.equal(fullWfRes.status, 200);
    const fullWf = (await fullWfRes.json()) as { rawJson: string };
    assert.equal(typeof fullWf.rawJson, 'string');
    assert.ok(fullWf.rawJson.includes('CheckpointLoaderSimple'));

    const assetSummariesRes = await fetch(`${apiBase}/api/v1/storage/assets/summaries`, {
      headers: authHeaders
    });
    assert.equal(assetSummariesRes.status, 200);
    const assetSummaries = (await assetSummariesRes.json()) as Array<{
      id: string;
      hasInlineData?: boolean;
      dataUrl?: string;
    }>;
    const savedAssetSummary = assetSummaries.find(a => a.id === 'asset_http_1');
    assert.ok(savedAssetSummary);
    // Large assets are offloaded to disk storage in sqlite workspace mode
    assert.equal(savedAssetSummary?.hasInlineData, false);
    assert.equal(savedAssetSummary?.dataUrl, '/api/v1/storage/assets/asset_http_1/content');

    // 3. Agent Registry endpoint
    const regOkRes = await fetch(`${apiBase}/api/v1/assistant/registry`, {
      headers: { Authorization: 'Bearer secret-test-token-2026' }
    });
    assert.equal(regOkRes.status, 200);
    const regPayload = (await regOkRes.json()) as {
      product: { id: string };
      workflows: Array<{ id: string; skills: string[]; prompts: string[] }>;
      prompts: unknown[];
      tools: unknown[];
    };
    assert.equal(regPayload.product.id, 'flowlens');
    assert.ok(regPayload.workflows.length >= 10);
    assert.ok(regPayload.workflows.some(workflow => workflow.id === 'preflight_audit'));
    assert.ok(regPayload.prompts.length >= 1);
    assert.ok(regPayload.tools.length >= 6);

    // 4. ComfyUI Verify + Queue Prompt + Status + Output Image
    const verifyRes = await fetch(`${apiBase}/api/v1/comfyui/verify-workflow`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ rawWorkflow: sampleRaw })
    });
    assert.equal(verifyRes.status, 200);
    const verifyData = (await verifyRes.json()) as {
      connected: boolean;
      missingNodes: unknown[];
      missingModels: unknown[];
    };
    assert.equal(verifyData.connected, true);
    assert.equal(verifyData.missingNodes.length, 0);
    assert.equal(verifyData.missingModels.length, 0);

    const queueRes = await fetch(`${apiBase}/api/v1/comfyui/queue-prompt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        prompt: {
          '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux1-dev.safetensors' } }
        }
      })
    });
    assert.equal(queueRes.status, 200);
    const queueData = (await queueRes.json()) as { ok: boolean; promptId: string; clientId: string };
    assert.equal(queueData.ok, true);
    assert.equal(queueData.promptId, 'mock_prompt_1');
    assert.ok(queueData.clientId.startsWith('flowlens_'));
    assert.equal(mockComfy.queuedPrompts.length, 1);

    const statusRes = await fetch(
      `${apiBase}/api/v1/comfyui/prompt-status/${encodeURIComponent(queueData.promptId)}`,
      { headers: authHeaders }
    );
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as {
      status: string;
      outputs: Array<{ filename: string; subfolder: string; type: string }>;
    };
    assert.equal(statusData.status, 'completed');
    // Traversal filename ../secret.png MUST be filtered out automatically
    assert.equal(statusData.outputs.length, 1);
    assert.equal(statusData.outputs[0].filename, 'ComfyUI_00001_.png');

    // Fetch safe image via /output-image
    const imgRes = await fetch(
      `${apiBase}/api/v1/comfyui/output-image?filename=ComfyUI_00001_.png&subfolder=flowlens_runs&type=output`,
      { headers: authHeaders }
    );
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');
    assert.equal(imgRes.headers.get('x-content-type-options'), 'nosniff');
    const imgBytes = Buffer.from(await imgRes.arrayBuffer());
    assert.deepEqual(imgBytes, TINY_PNG_BYTES);

    // Reject traversal filename & non-image upstream MIME
    const badImgPathRes = await fetch(
      `${apiBase}/api/v1/comfyui/output-image?filename=../secret.png&type=output`,
      { headers: authHeaders }
    );
    assert.equal(badImgPathRes.status, 400);

    const badMimeRes = await fetch(
      `${apiBase}/api/v1/comfyui/output-image?filename=evil_html.png&type=output`,
      { headers: authHeaders }
    );
    assert.equal(badMimeRes.status, 415);

    // 4b. Wave 8: object-info summary, upload-image, interrupt & live WS->SSE /events bridge
    const catalogRes = await fetch(`${apiBase}/api/v1/comfyui/object-info/summary`, {
      headers: authHeaders
    });
    assert.equal(catalogRes.status, 200);
    const catalog = (await catalogRes.json()) as {
      connected: boolean;
      totalNodeCount: number;
      categories: string[];
      nodes: Array<{ name: string; displayName?: string }>;
    };
    assert.equal(catalog.connected, true);
    assert.equal(catalog.totalNodeCount, 3);
    assert.ok(catalog.categories.includes('loaders'));
    assert.ok(catalog.nodes.some(n => n.name === 'CheckpointLoaderSimple' && n.displayName === 'Load Checkpoint'));

    const uploadRes = await fetch(`${apiBase}/api/v1/comfyui/upload-image`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        filename: '../bad_path/hero_ref.png',
        dataUrl: `data:image/png;base64,${TINY_PNG_BYTES.toString('base64')}`
      })
    });
    assert.equal(uploadRes.status, 200);
    const uploadData = (await uploadRes.json()) as { ok: boolean; comfyRef: string };
    assert.equal(uploadData.ok, true);
    assert.equal(uploadData.comfyRef, 'mock_uploaded.png');
    assert.equal(mockComfy.uploadedImages.length, 1);

    const badUploadRes = await fetch(`${apiBase}/api/v1/comfyui/upload-image`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        filename: 'payload.svg',
        dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
      })
    });
    assert.equal(badUploadRes.status, 400);

    const interruptRes = await fetch(`${apiBase}/api/v1/comfyui/interrupt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({})
    });
    assert.equal(interruptRes.status, 200);
    assert.equal(mockComfy.interruptCount(), 1);

    const sseRes = await fetch(
      `${apiBase}/api/v1/comfyui/events?clientId=flowlens_test_ws1&promptId=mock_prompt_ws`,
      { headers: authHeaders }
    );
    assert.equal(sseRes.status, 200);
    assert.ok((sseRes.headers.get('content-type') || '').includes('text/event-stream'));
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('"event":"execution_start"'));
    assert.ok(sseText.includes('"event":"progress"'));
    assert.ok(sseText.includes('"event":"completed"'));

    // 5. Production ComfyUI URL lock check
    process.env.NODE_ENV = 'production';
    assert.equal(isCustomComfyUrlAllowed(), false);

    const blockedCustomUrlRes = await fetch(`${apiBase}/api/v1/comfyui/queue-prompt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        comfyUrl: 'http://127.0.0.1:9999',
        prompt: {
          '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux1-dev.safetensors' } }
        }
      })
    });
    assert.equal(blockedCustomUrlRes.status, 400);

    // Opting in via FLOWLENS_ALLOW_CUSTOM_COMFY_URL=true unlocks custom URL in production
    process.env.FLOWLENS_ALLOW_CUSTOM_COMFY_URL = 'true';
    assert.equal(isCustomComfyUrlAllowed(), true);
  } finally {
    await new Promise<void>(resolve => {
      httpServer.close(() => resolve());
    });
    await mockComfy.close();
    closeWorkspaceRepository();
    fs.rmSync(tmpWorkspace, { recursive: true, force: true });

    for (const [key, val] of Object.entries(prevEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  }
});

test('canvasViewportUtils culls offscreen nodes/links while preserving selected, spotlight, and crossing wires', () => {
  const bounds = computeVisibleWorldBounds({ x: 0, y: 0, zoom: 1, width: 1000, height: 800, bufferWorldPx: 100 });
  assert.ok(bounds);
  assert.equal(bounds.minX, -100);
  assert.equal(bounds.maxX, 1100);

  // Generate 25+ nodes so culling threshold (>24 nodes) is active
  const nodes: ComfyNode[] = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    type: i === 0 ? 'CheckpointLoaderSimple' : i === 25 ? 'SaveImage' : 'KSampler',
    pos: [i * 200, 100],
    size: [180, 100]
  }));
  const nodePositions: Record<string, { x: number; y: number }> = {};
  nodes.forEach(n => {
    nodePositions[String(n.id)] = { x: n.pos![0], y: n.pos![1] };
  });
  const getNodeSize = (n: ComfyNode): [number, number] => [n.size?.[0] ?? 180, n.size?.[1] ?? 100];

  const visibleNodes = filterVisibleCanvasNodes({
    nodes,
    nodePositions,
    getNodeSize,
    worldBounds: bounds,
    alwaysVisibleNodeIds: new Set(['26'])
  });
  // Nodes with x <= 1100 (ids 1 to 6) plus alwaysVisible node 26 (pos x=5000) are visible
  assert.ok(visibleNodes.some(n => String(n.id) === '1'));
  assert.ok(visibleNodes.some(n => String(n.id) === '26'));
  assert.ok(!visibleNodes.some(n => String(n.id) === '15')); // x=3000 is offscreen

  const visibleLinks = filterVisibleCanvasLinks({
    links: [
      [10, 1, 0, 2, 0, 'MODEL'],
      [11, 15, 0, 16, 0, 'IMAGE']
    ],
    visibleNodeIdSet: new Set(visibleNodes.map(n => String(n.id))),
    nodeMap: new Map(nodes.map(n => [String(n.id), n])),
    nodePositions,
    getNodeSize,
    worldBounds: bounds,
    alwaysVisibleLinkIds: new Set([11])
  });
  assert.deepEqual(
    visibleLinks.map(l => String(l[0])),
    ['10', '11']
  );
});

test('parseComfyWsMessage and buildComfyBomReport normalize execution frames and extract BOM dependencies', () => {
  const execDone = parseComfyWsMessage(
    JSON.stringify({ type: 'executing', data: { prompt_id: 'p1', node: null } }),
    'p1'
  );
  assert.equal(execDone.length, 2);
  assert.equal(execDone[0].event, 'executing');
  assert.equal(execDone[1].event, 'completed');

  const mismatch = parseComfyWsMessage(
    JSON.stringify({ type: 'progress', data: { prompt_id: 'other', value: 1, max: 10 } }),
    'p1'
  );
  assert.equal(mismatch.length, 0);

  const raw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [200, 100], widgets_values: ['flux1-dev.safetensors'] },
      { id: 2, type: 'LoraLoader', pos: [240, 0], size: [200, 100], widgets_values: ['detail_tweaker.safetensors', 0.8, 0.8] },
      { id: 3, type: 'VHS_VideoCombine', pos: [480, 0], size: [200, 100], widgets_values: [] },
      { id: 4, type: 'KSampler', pos: [720, 0], size: [200, 100], widgets_values: [] }
    ],
    links: []
  };

  const report = buildComfyBomReport({
    raw,
    workflowName: 'Test Bom Flow',
    modelInfo: 'Flux.1',
    liveVerification: {
      connected: true,
      totalUniqueNodeTypes: 4,
      installedNodes: ['CheckpointLoaderSimple', 'LoraLoader', 'KSampler'],
      missingNodes: [{ nodeType: 'VHS_VideoCombine', nodeIds: ['3'] }],
      installedModels: ['flux1-dev.safetensors'],
      missingModels: [{ modelName: 'detail_tweaker.safetensors', nodeId: '2', nodeType: 'LoraLoader' }],
      summary: 'missing'
    }
  });

  assert.equal(report.coreNodeCount, 3);
  assert.equal(report.customNodeCount, 1);
  assert.equal(report.models.length, 2);
  assert.equal(report.models[0].status, 'missing');
  assert.equal(report.models[0].targetDir, 'models/loras/');
  assert.equal(report.customPackages[0].packageName, 'ComfyUI-VideoHelperSuite');
  assert.equal(report.customPackages[0].status, 'missing');

  const md = formatComfyBomAsMarkdown(report);
  assert.ok(md.includes('models/loras/'));
  assert.ok(md.includes('ComfyUI-VideoHelperSuite'));
});

test('SimulatedComfyUiGateway + /api/v1/comfyui/ws enforces auth handshake and streams authentic ComfyUI execution events + PNG outputs', async () => {
  const prevToken = process.env.FLOWLENS_ACCESS_TOKEN;
  process.env.FLOWLENS_ACCESS_TOKEN = 'sim-ws-secret-2026';

  const app = buildTestApp();
  const httpServer = http.createServer(app);
  const cleanupWs = attachComfyWsServer(httpServer);

  await new Promise<void>(resolve => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (httpServer.address() as { port: number }).port;
  const apiBase = `http://127.0.0.1:${port}`;
  const wsBase = `ws://127.0.0.1:${port}/api/v1/comfyui/ws`;
  const authHeaders = {
    'X-FlowLens-Token': 'sim-ws-secret-2026',
    'Content-Type': 'application/json'
  };

  try {
    // 1. Wrong auth token on WebSocket handshake should be rejected with close code 4401
    await new Promise<void>((resolve, reject) => {
      const badWs = new WebSocket(`${wsBase}?mode=sim&clientId=client_bad`);
      badWs.on('open', () => {
        badWs.send(JSON.stringify({ type: 'auth', token: 'wrong-token' }));
      });
      badWs.on('close', code => {
        try {
          assert.equal(code, 4401);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      badWs.on('error', reject);
    });

    // 2. Upload input reference image in simulated mode
    const uploadRes = await fetch(`${apiBase}/api/v1/comfyui/upload-image?mode=sim`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        filename: 'ref_pose.png',
        dataUrl: `data:image/png;base64,${TINY_PNG_BYTES.toString('base64')}`
      })
    });
    assert.equal(uploadRes.status, 200);
    const uploadJson = (await uploadRes.json()) as { ok: boolean; mode: string; comfyRef: string };
    assert.equal(uploadJson.ok, true);
    assert.equal(uploadJson.mode, 'sim');
    assert.ok(uploadJson.comfyRef.includes('ref_pose.png'));

    // 3. Connect authorized WebSocket by clientId BEFORE queueing simulated prompt (standard ComfyUI pattern)
    const clientId = 'flowlens_sim_ws_client_1';
    const receivedEvents: Array<Record<string, unknown>> = [];
    let resolvedQueuePromptId: string | null = null;
    let resolveWsDone!: () => void;
    let rejectWsDone!: (err: Error) => void;
    const wsCompletedPromise = new Promise<void>((resolve, reject) => {
      resolveWsDone = resolve;
      rejectWsDone = reject;
    });

    const ws = new WebSocket(`${wsBase}?mode=sim&clientId=${encodeURIComponent(clientId)}`);
    const wsTimeout = setTimeout(() => {
      ws.close();
      rejectWsDone(
        new Error(`Timed out waiting for simulated WS completion. Events: ${JSON.stringify(receivedEvents)}`)
      );
    }, 8000);

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'auth', token: 'sim-ws-secret-2026' }));
      ws.send(JSON.stringify({ type: 'ping' }));
    });
    ws.on('message', raw => {
      const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      receivedEvents.push(parsed);
      if (parsed.event === 'completed' || parsed.event === 'error') {
        clearTimeout(wsTimeout);
        ws.close();
        resolveWsDone();
      }
    });
    ws.on('error', err => {
      clearTimeout(wsTimeout);
      rejectWsDone(err instanceof Error ? err : new Error(String(err)));
    });

    // Give WS auth handshake a brief moment before queueing
    await new Promise(r => setTimeout(r, 80));

    // 4. Queue API prompt in simulated mode (includes unused dead node #99 to exercise demand pruning)
    const queueRes = await fetch(`${apiBase}/api/v1/comfyui/queue-prompt?mode=sim`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        clientId,
        speed: 2,
        useCache: false,
        prompt: {
          '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux1-dev.safetensors' } },
          '2': { class_type: 'KSampler', inputs: { model: ['1', 0], steps: 4, seed: 12345 } },
          '3': { class_type: 'SaveImage', inputs: { images: ['2', 0], filename_prefix: 'SimTest' } },
          '4': { class_type: 'SaveAudio', inputs: { audio: ['2', 0], filename_prefix: 'SimAudio' } },
          '5': { class_type: 'ShowText', inputs: { text: 'simulated text artifact' } },
          '6': { class_type: 'VHS_VideoCombine', inputs: { images: ['2', 0], filename_prefix: 'SimVideo' } },
          '7': { class_type: 'SaveLatent', inputs: { samples: ['2', 0], filename_prefix: 'SimLatent' } },
          '99': { class_type: 'Note', inputs: { text: 'unused dangling node' } }
        }
      })
    });
    assert.equal(queueRes.status, 200);
    const queued = (await queueRes.json()) as { ok: boolean; mode: string; promptId: string };
    assert.equal(queued.ok, true);
    assert.equal(queued.mode, 'sim');
    assert.ok(queued.promptId.startsWith('sim_'));
    resolvedQueuePromptId = queued.promptId;
    const promptId = resolvedQueuePromptId;

    await wsCompletedPromise;

    assert.ok(receivedEvents.some(e => e.event === 'heartbeat'));
    assert.ok(receivedEvents.some(e => e.event === 'execution_start' && e.promptId === promptId));
    assert.ok(receivedEvents.some(e => e.event === 'executing' && e.nodeId === '2'));
    assert.ok(!receivedEvents.some(e => e.event === 'executing' && e.nodeId === '99'), 'Unused node #99 should be pruned');
    assert.ok(receivedEvents.some(e => e.event === 'progress'));
    assert.ok(receivedEvents.some(e => e.event === 'executed' && e.nodeId === '3'));
    assert.ok(receivedEvents.some(e => e.event === 'completed' && e.promptId === promptId));

    // 5. Verify prompt-status?mode=sim and fetch typed artifacts from /output-artifact?mode=sim
    const statusRes = await fetch(
      `${apiBase}/api/v1/comfyui/prompt-status/${encodeURIComponent(promptId)}?mode=sim`,
      { headers: authHeaders }
    );
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      status: string;
      outputs: Array<{
        filename: string;
        subfolder: string;
        type: string;
        nodeId?: string;
        kind?: string;
        mimeType?: string;
        text?: string;
      }>;
    };
    assert.equal(statusJson.status, 'completed');
    assert.equal(statusJson.outputs.length, 5);
    const byKind = new Map(statusJson.outputs.map(output => [output.kind, output]));
    for (const kind of ['image', 'audio', 'video', 'text', 'latent']) {
      assert.ok(byKind.has(kind), `missing simulated ${kind} artifact`);
    }
    assert.equal(byKind.get('image')?.nodeId, '3');
    assert.equal(byKind.get('audio')?.nodeId, '4');
    assert.equal(byKind.get('text')?.nodeId, '5');
    assert.equal(byKind.get('video')?.nodeId, '6');
    assert.equal(byKind.get('latent')?.nodeId, '7');

    const fetchArtifact = async (kind: string) => {
      const out = byKind.get(kind)!;
      const res = await fetch(
        `${apiBase}/api/v1/comfyui/output-artifact?mode=sim&kind=${kind}&filename=${encodeURIComponent(out.filename)}&subfolder=${encodeURIComponent(out.subfolder)}&type=${encodeURIComponent(out.type)}`,
        { headers: authHeaders }
      );
      return { out, res, buffer: Buffer.from(await res.arrayBuffer()) };
    };

    const imageArtifact = await fetchArtifact('image');
    assert.equal(imageArtifact.res.status, 200);
    assert.equal(imageArtifact.res.headers.get('content-type'), 'image/png');
    assert.deepEqual(
      Array.from(imageArtifact.buffer.subarray(0, 8)),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    );

    const audioArtifact = await fetchArtifact('audio');
    assert.equal(audioArtifact.res.status, 200);
    assert.equal(audioArtifact.res.headers.get('content-type'), 'audio/wav');
    assert.equal(audioArtifact.buffer.subarray(0, 4).toString('ascii'), 'RIFF');

    const videoArtifact = await fetchArtifact('video');
    assert.equal(videoArtifact.res.status, 200);
    assert.equal(videoArtifact.res.headers.get('content-type'), 'image/gif');
    assert.equal(videoArtifact.buffer.subarray(0, 6).toString('ascii'), 'GIF89a');
    assert.equal(videoArtifact.buffer[videoArtifact.buffer.length - 1], 0x3b);

    const textArtifact = await fetchArtifact('text');
    assert.equal(textArtifact.res.status, 200);
    assert.match(textArtifact.res.headers.get('content-type') || '', /^text\/plain/);
    assert.match(textArtifact.buffer.toString('utf8'), /simulated text artifact/);

    const latentArtifact = await fetchArtifact('latent');
    assert.equal(latentArtifact.res.status, 200);
    assert.match(latentArtifact.res.headers.get('content-type') || '', /^application\/json/);
    assert.equal(JSON.parse(latentArtifact.buffer.toString('utf8')).simulated, true);

    // Legacy image endpoint remains a compatible alias.
    const legacyImage = await fetch(
      `${apiBase}/api/v1/comfyui/output-image?mode=sim&filename=${encodeURIComponent(imageArtifact.out.filename)}&subfolder=${encodeURIComponent(imageArtifact.out.subfolder)}&type=${encodeURIComponent(imageArtifact.out.type)}`,
      { headers: authHeaders }
    );
    assert.equal(legacyImage.status, 200);
    assert.equal(legacyImage.headers.get('content-type'), 'image/png');
  } finally {
    cleanupWs();
    await new Promise<void>(resolve => {
      httpServer.close(() => resolve());
    });
    if (prevToken === undefined) {
      delete process.env.FLOWLENS_ACCESS_TOKEN;
    } else {
      process.env.FLOWLENS_ACCESS_TOKEN = prevToken;
    }
  }
});

