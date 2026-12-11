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
import {
  convertComfyWorkflowToApiPrompt,
  normalizeComfyWorkflowRawJson,
  parseComfyUIWorkflow
} from '../src/lib/parser.ts';
import {
  FLOWLENS_BATCH_BUNDLE_FORMAT,
  FLOWLENS_BUNDLE_FORMAT,
  buildFlowLensBatchBundle,
  validateFlowLensBatchBundle,
  type FlowLensPortableBundle
} from '../src/lib/workflowBundle.ts';
import { resolveServerStorageModeInfo } from '../src/lib/storage/index.ts';
import type { SystemCapabilitiesResponse } from '../src/lib/storage/types.ts';
import { SqliteWorkspaceRepository } from '../server/storage/sqliteWorkspaceRepository.ts';
import {
  closeWorkspaceRepository,
  getWorkspaceRuntimeConfig
} from '../server/storage/workspaceRuntime.ts';
import { findComparisonPair } from '../server/agent/packs/flowlens/tools/comfyIntentHelpers.ts';
import { executeSingleProposalAction } from '../src/hooks/agent/agentActionExecutor.ts';
import {
  OpenCodeAgentAdapter,
  resolveOpenCodeModelSpec
} from '../server/agent/hosts/flowlens/adapters/openCodeAdapter.ts';
import {
  executeFlowLensTool,
  flowLensToolDefinitions,
  resolveFlowLensToolOptions
} from '../server/mcp/flowlensTools.ts';
import type { WorkflowAssistRequest } from '../src/lib/backend/protocol.ts';
import type { TagCategory } from '../src/types/workflow.ts';

const API_WORKFLOW = {
  '1': {
    class_type: 'CheckpointLoaderSimple',
    inputs: { ckpt_name: 'flux1-dev.safetensors' }
  },
  '2': {
    class_type: 'KSampler',
    inputs: { model: ['1', 0], seed: 42, steps: 20 }
  }
};

function makePortableBundle(name: string): FlowLensPortableBundle {
  return {
    format: FLOWLENS_BUNDLE_FORMAT,
    bundleVersion: 1,
    exportedAt: Date.now(),
    workflow: {
      name,
      description: 'closure test',
      source: 'test',
      modelInfo: 'Flux',
      rawJson: JSON.stringify({
        nodes: [
          {
            id: 1,
            type: 'KSampler',
            pos: [0, 0],
            size: [240, 140],
            widgets_values: [42, 'fixed', 20]
          }
        ],
        links: []
      })
    },
    noteMarkdown: '',
    tags: [],
    assets: [],
    workflowAssets: [],
    versions: []
  };
}

test('API-format ComfyUI imports persist a normalized UI graph, not the raw API object', () => {
  const parsed = parseComfyUIWorkflow(JSON.stringify(API_WORKFLOW), 'api_prompt.json');
  const persisted = JSON.parse(parsed.record.rawJson);

  assert.ok(Array.isArray(persisted.nodes), 'persisted rawJson must be openable by the canvas');
  assert.equal(persisted.nodes.length, 2);
  assert.equal(parsed.record.nodeCount, 2);
  assert.equal(persisted.nodes[0].type, 'CheckpointLoaderSimple');

  // Widget names from the API prompt must survive the UI-graph conversion, otherwise
  // re-exporting / executing the imported workflow shifts every parameter by one.
  const exported = convertComfyWorkflowToApiPrompt(parsed.raw);
  assert.equal(exported.prompt['2'].inputs.seed, 42);
  assert.equal(exported.prompt['2'].inputs.steps, 20);
  assert.equal(exported.prompt['2'].inputs.model && (exported.prompt['2'].inputs.model as string[])[0], '1');
});

test('normalizeComfyWorkflowRawJson repairs legacy API-format records', () => {
  const repaired = normalizeComfyWorkflowRawJson(JSON.stringify(API_WORKFLOW));

  assert.equal(repaired.repaired, true);
  assert.ok(Array.isArray(repaired.raw.nodes));
  assert.equal(repaired.raw.nodes.length, 2);
  const persisted = JSON.parse(repaired.rawJson);
  assert.ok(Array.isArray(persisted.nodes));
  assert.equal(persisted.nodes.length, 2);

  const uiJson = JSON.stringify({
    nodes: [],
    links: [],
    definitions: { subgraphs: [{ id: 'sg_1', name: 'Native Subgraph' }] }
  });
  const unchanged = normalizeComfyWorkflowRawJson(uiJson);
  assert.equal(unchanged.repaired, false);
  assert.equal(unchanged.raw.definitions?.subgraphs?.[0]?.id, 'sg_1');
});

test('batch export bundles validate as a complete multi-workflow archive', () => {
  const batch = buildFlowLensBatchBundle([
    makePortableBundle('Inpaint'),
    makePortableBundle('Upscale')
  ]);

  assert.equal(batch.format, FLOWLENS_BATCH_BUNDLE_FORMAT);
  const validation = validateFlowLensBatchBundle(batch);
  assert.equal(validation.valid, true);
  if (validation.valid) {
    assert.equal(validation.bundle.bundles.length, 2);
    assert.equal(validation.bundle.bundles[0].workflow.name, 'Inpaint');
    assert.equal(validation.bundle.bundles[1].workflow.name, 'Upscale');
  }

  const brokenVersion = { ...batch, batchVersion: 999 };
  assert.equal(validateFlowLensBatchBundle(brokenVersion).valid, false);

  const brokenEntry = {
    ...batch,
    bundles: [{ ...makePortableBundle('Broken'), workflow: { ...makePortableBundle('Broken').workflow, rawJson: '{bad json' } }]
  };
  assert.equal(validateFlowLensBatchBundle(brokenEntry).valid, false);
});

test('library-scope ASSIGN_GROUPS defers grouping into the opened canvas instead of silently doing nothing', async () => {
  const opened: string[] = [];
  const deferred: Array<{ workflowId: string; count: number }> = [];

  const result = await executeSingleProposalAction(
    {
      type: 'ASSIGN_GROUPS',
      workflowId: 'wf_demo',
      assignments: [
        {
          groupId: 'stage_1',
          title: '模型载入',
          stage: 'loaders',
          color: '#6366f1',
          order: 1,
          nodeIds: ['1', '2']
        }
      ]
    },
    {
      onOpenWorkflow: id => opened.push(id),
      onDeferCanvasGroups: (workflowId, assignments) =>
        deferred.push({ workflowId, count: assignments.length })
    }
  );

  assert.deepEqual(opened, ['wf_demo']);
  assert.deepEqual(deferred, [{ workflowId: 'wf_demo', count: 1 }]);
  assert.match(result.summaryText, /自动应用/);
});

test('workspace runtime accepts a not-yet-created simple directory name', () => {
  const previous = process.env.FLOWLENS_WORKSPACE_DIR;
  process.env.FLOWLENS_WORKSPACE_DIR = 'flowlens-test-workspace';
  try {
    const config = getWorkspaceRuntimeConfig();
    assert.equal(config.configured, true);
    assert.equal(config.usingDefaultDir, false);
    assert.match(config.workspaceDir, /flowlens-test-workspace/);
  } finally {
    closeWorkspaceRepository();
    if (previous === undefined) delete process.env.FLOWLENS_WORKSPACE_DIR;
    else process.env.FLOWLENS_WORKSPACE_DIR = previous;
  }
});

test('empty workspace env defaults to the git-ignored .flowlens-dev/workspace directory', () => {
  const previous = process.env.FLOWLENS_WORKSPACE_DIR;
  delete process.env.FLOWLENS_WORKSPACE_DIR;
  try {
    const config = getWorkspaceRuntimeConfig();
    assert.equal(config.configured, true);
    assert.equal(config.usingDefaultDir, true);
    assert.match(config.workspaceDir.replace(/\\/g, '/'), /\.flowlens-dev\/workspace$/);
  } finally {
    closeWorkspaceRepository();
    if (previous === undefined) delete process.env.FLOWLENS_WORKSPACE_DIR;
    else process.env.FLOWLENS_WORKSPACE_DIR = previous;
  }
});

test('server SQLite is the only storage backend; capabilities only report its health', () => {
  const caps = (configured: boolean): SystemCapabilitiesResponse => ({
    backendKind: 'node-transition',
    storage: {
      mode: 'sqlite-workspace',
      configured,
      workspaceDir: configured ? 'D:/flowlens-workspace' : undefined
    },
    agent: {
      activeRuntime: 'pi-embedded',
      availableRuntimes: ['pi-embedded'],
      llmReady: false,
      defaultLlmProvider: 'gemini'
    }
  });

  assert.deepEqual(resolveServerStorageModeInfo(caps(true)), {
    source: 'server-workspace'
  });

  const unconfigured = resolveServerStorageModeInfo(caps(false));
  assert.equal(unconfigured.source, 'server-unconfigured');
  assert.ok(unconfigured.warning);

  const offline = resolveServerStorageModeInfo(null);
  assert.equal(offline.source, 'server-unreachable');
  assert.ok(offline.warning);
});

test('OpenCode provider mapping honors the explicit FlowLens provider instead of guessing from the model', () => {
  const previous = process.env.OPENCODE_PROVIDER_ID;
  delete process.env.OPENCODE_PROVIDER_ID;
  try {
    assert.deepEqual(
      resolveOpenCodeModelSpec({
        llmPreference: { providerId: 'gemini', model: 'gemini-4-hydrogen' }
      }),
      { providerID: 'google', modelID: 'gemini-4-hydrogen' }
    );
    assert.deepEqual(
      resolveOpenCodeModelSpec({
        llmPreference: { providerId: 'glm', model: 'glm-5.3' }
      }),
      { providerID: 'zhipuai', modelID: 'glm-5.3' }
    );
    assert.deepEqual(
      resolveOpenCodeModelSpec({
        llmPreference: { providerId: 'deepseek', model: 'deepseek-chat' }
      }),
      { providerID: 'deepseek', modelID: 'deepseek-chat' }
    );
    assert.equal(resolveOpenCodeModelSpec({ llmPreference: {} }), undefined);
  } finally {
    if (previous === undefined) delete process.env.OPENCODE_PROVIDER_ID;
    else process.env.OPENCODE_PROVIDER_ID = previous;
  }
});

test('OpenCode runtime shares deterministic domain fast-path without requiring OPENCODE_SERVER_URL', async () => {
  const previous = process.env.OPENCODE_SERVER_URL;
  delete process.env.OPENCODE_SERVER_URL;

  const request: WorkflowAssistRequest = {
    requestId: 'req_opencode_fast_path',
    taskType: 'inspect_selection',
    workflowId: 'wf_agent_test',
    selectedNodeIds: ['1'],
    snapshot: {
      schemaVersion: '1.0',
      workflowId: 'wf_agent_test',
      workflowName: 'Agent Test',
      nodeCount: 1,
      linkCount: 0,
      nodes: [
        {
          id: '1',
          type: 'KSampler',
          title: 'KSampler',
          connectedInputs: [],
          connectedOutputs: [],
          summaryParams: []
        }
      ],
      links: [],
      existingGroups: []
    }
  };

  try {
    const adapter = new OpenCodeAgentAdapter();
    const events = [];
    for await (const event of adapter.executeTask({ request })) {
      events.push(event);
    }
    assert.ok(events.some(event => event.event === 'delta_text' || event.event === 'proposal'));
    assert.equal(
      events.some(event => event.event === 'error' && event.code === 'OPENCODE_NOT_CONFIGURED'),
      false
    );
  } finally {
    if (previous === undefined) delete process.env.OPENCODE_SERVER_URL;
    else process.env.OPENCODE_SERVER_URL = previous;
  }
});

test('OpenCode adapter serves free-form answers through the OpenCode v2 API', async () => {
  let capturedSystem = '';
  let capturedSessionBody: Record<string, unknown> = {};
  let capturedPromptText = '';
  let capturedAgent = '';
  let capturedWorkspace = '';

  const mock = http.createServer((req, res) => {
    const requestUrl = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'POST' && requestUrl.pathname === '/api/session') {
      let body = '';
      req.on('data', chunk => {
        body += String(chunk);
      });
      req.on('end', () => {
        capturedSessionBody = JSON.parse(body || '{}') as Record<string, unknown>;
        capturedAgent = String(capturedSessionBody.agent || '');
        capturedWorkspace = String(
          (capturedSessionBody.location as { directory?: string } | undefined)?.directory || ''
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { id: 'ses_flowlens_test' } }));
      });
      return;
    }
    if (
      req.method === 'PUT' &&
      requestUrl.pathname ===
        '/api/experimental/session/ses_flowlens_test/instructions/entries/flowlens_system'
    ) {
      let body = '';
      req.on('data', chunk => {
        body += String(chunk);
      });
      req.on('end', () => {
        capturedSystem = String((JSON.parse(body || '{}') as { value?: string }).value || '');
        res.writeHead(204);
        res.end();
      });
      return;
    }
    if (
      req.method === 'POST' &&
      requestUrl.pathname === '/api/session/ses_flowlens_test/prompt'
    ) {
      let body = '';
      req.on('data', chunk => {
        body += String(chunk);
      });
      req.on('end', () => {
        capturedPromptText = String((JSON.parse(body || '{}') as { text?: string }).text || '');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: { id: 'msg_user_test', type: 'user', time: { created: Date.now() } }
          })
        );
      });
      return;
    }
    if (
      req.method === 'POST' &&
      requestUrl.pathname === '/api/experimental/session/ses_flowlens_test/wait'
    ) {
      res.writeHead(204);
      res.end();
      return;
    }
    if (
      req.method === 'GET' &&
      requestUrl.pathname === '/api/session/ses_flowlens_test/message'
    ) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            {
              id: 'msg_idle_test',
              type: 'idle',
              time: { created: Date.now() + 2 }
            },
            {
              id: 'msg_assistant_test',
              type: 'assistant',
              time: { created: Date.now() + 1, completed: Date.now() + 2 },
              finish: 'stop',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    action: 'final_answer',
                    answer: 'OpenCode 自由问答测试回答'
                  })
                }
              ]
            },
            {
              id: 'msg_user_test',
              type: 'user',
              time: { created: Date.now() }
            }
          ]
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', () => resolve()));
  const address = mock.address() as { port: number };
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-opencode-'));
  const previousUrl = process.env.OPENCODE_SERVER_URL;
  const previousWorkspace = process.env.OPENCODE_WORKSPACE_ROOT;
  const previousAgent = process.env.OPENCODE_AGENT;
  process.env.OPENCODE_SERVER_URL = `http://127.0.0.1:${address.port}`;
  process.env.OPENCODE_WORKSPACE_ROOT = workspaceDir;
  process.env.OPENCODE_AGENT = 'flowlens-copilot';

  try {
    const adapter = new OpenCodeAgentAdapter();
    const request: WorkflowAssistRequest = {
      requestId: 'req_opencode_freeform',
      taskType: 'explain_workflow',
      workflowId: 'wf_opencode_test',
      userIntent: '解释一下这个工作流',
      snapshot: {
        schemaVersion: '1.0',
        workflowId: 'wf_opencode_test',
        workflowName: 'OpenCode Test',
        nodeCount: 1,
        linkCount: 0,
        nodes: [
          {
            id: '1',
            type: 'KSampler',
            connectedInputs: [],
            connectedOutputs: [],
            summaryParams: []
          }
        ],
        links: [],
        existingGroups: []
      }
    };

    const events = [];
    for await (const event of adapter.executeTask({ request })) {
      events.push(event);
    }

    assert.match(capturedSystem, /OpenCode 运行时约束/);
    assert.equal(capturedAgent, 'flowlens-copilot');
    assert.equal(capturedWorkspace, workspaceDir.replace(/\\/g, '/'));
    assert.deepEqual(capturedSessionBody.permissions, [
      { action: '*', resource: '*', effect: 'deny' },
      { action: 'flowlens-tools_*', resource: '*', effect: 'allow' }
    ]);
    assert.match(capturedPromptText, /flowlens_context/);
    assert.equal(
      (capturedSessionBody.model as { providerID?: string; id?: string } | undefined)?.id,
      undefined
    );
    assert.ok(
      events.some(
        event => event.event === 'delta_text' && event.text.includes('OpenCode 自由问答测试回答')
      )
    );
  } finally {
    if (previousUrl === undefined) delete process.env.OPENCODE_SERVER_URL;
    else process.env.OPENCODE_SERVER_URL = previousUrl;
    if (previousWorkspace === undefined) delete process.env.OPENCODE_WORKSPACE_ROOT;
    else process.env.OPENCODE_WORKSPACE_ROOT = previousWorkspace;
    if (previousAgent === undefined) delete process.env.OPENCODE_AGENT;
    else process.env.OPENCODE_AGENT = previousAgent;
    await new Promise<void>(resolve => mock.close(() => resolve()));
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test('OpenCode adapter streams session.text.delta events without duplicating the final text', async () => {
  const sseResponseRef: { current: http.ServerResponse | null } = { current: null };
  let waitCalls = 0;
  let messageCalls = 0;
  let capturedPrompt = '';

  const readBody = (req: http.IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let body = '';
      req.on('data', chunk => {
        body += String(chunk);
      });
      req.on('end', () => resolve(body));
      req.on('error', reject);
    });

  const mock = http.createServer((req, res) => {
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
      sseResponseRef.current = res;
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/session') {
      sendJson(200, { data: { id: 'ses_stream_test' } });
      return;
    }
    if (req.method === 'PUT' && url.pathname.endsWith('/instructions/entries/flowlens_system')) {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/session/ses_stream_test/prompt') {
      void readBody(req).then(body => {
        capturedPrompt = String((JSON.parse(body || '{}') as { text?: string }).text || '');
        sendJson(200, {
          data: {
            id: 'msg_user_stream',
            type: 'user',
            time: { created: Date.now() }
          }
        });
        setTimeout(() => {
          if (!sseResponseRef.current || sseResponseRef.current.writableEnded) return;
          const frames = [
            {
              type: 'session.text.delta',
              data: {
                sessionID: 'ses_stream_test',
                assistantMessageID: 'msg_assistant_stream',
                ordinal: 0,
                delta: '流式'
              }
            },
            {
              type: 'session.text.delta',
              data: {
                sessionID: 'ses_stream_test',
                assistantMessageID: 'msg_assistant_stream',
                ordinal: 0,
                delta: '回答'
              }
            },
            {
              type: 'session.execution.succeeded',
              data: { sessionID: 'ses_stream_test' }
            }
          ];
          for (const frame of frames) {
            sseResponseRef.current.write(`data: ${JSON.stringify(frame)}\n\n`);
          }
          sseResponseRef.current.end();
        }, 10);
      });
      return;
    }
    if (req.method === 'POST' && url.pathname.endsWith('/wait')) {
      waitCalls += 1;
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET' && url.pathname.endsWith('/message')) {
      messageCalls += 1;
      sendJson(200, { data: [] });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', () => resolve()));
  const address = mock.address() as { port: number };
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-opencode-sse-'));
  const previousUrl = process.env.OPENCODE_SERVER_URL;
  const previousWorkspace = process.env.OPENCODE_WORKSPACE_ROOT;
  const previousAgent = process.env.OPENCODE_AGENT;
  const previousStreaming = process.env.OPENCODE_STREAMING;
  process.env.OPENCODE_SERVER_URL = `http://127.0.0.1:${address.port}`;
  process.env.OPENCODE_WORKSPACE_ROOT = workspaceDir;
  process.env.OPENCODE_AGENT = 'flowlens-copilot';
  delete process.env.OPENCODE_STREAMING;

  try {
    const adapter = new OpenCodeAgentAdapter();
    const request: WorkflowAssistRequest = {
      requestId: 'req_opencode_sse',
      taskType: 'explain_workflow',
      workflowId: 'wf_sse_test',
      userIntent: '解释工作流',
      snapshot: {
        schemaVersion: '1.0',
        workflowId: 'wf_sse_test',
        workflowName: 'SSE Test',
        nodeCount: 1,
        linkCount: 0,
        nodes: [
          {
            id: '1',
            type: 'KSampler',
            connectedInputs: [],
            connectedOutputs: [],
            summaryParams: []
          }
        ],
        links: [],
        existingGroups: []
      }
    };

    const events = [];
    for await (const event of adapter.executeTask({ request })) {
      events.push(event);
    }

    const deltas = events
      .filter(event => event.event === 'delta_text')
      .map(event => (event as { text: string }).text);
    assert.equal(deltas.join(''), '流式回答');
    assert.equal(waitCalls, 0, 'SSE completion should not fall back to /wait');
    assert.equal(messageCalls, 0, 'SSE completion should not fetch the message log');
    assert.match(capturedPrompt, /flowlens_context/);
  } finally {
    const pendingSse = sseResponseRef.current;
    if (pendingSse && !pendingSse.writableEnded) pendingSse.end();
    if (previousUrl === undefined) delete process.env.OPENCODE_SERVER_URL;
    else process.env.OPENCODE_SERVER_URL = previousUrl;
    if (previousWorkspace === undefined) delete process.env.OPENCODE_WORKSPACE_ROOT;
    else process.env.OPENCODE_WORKSPACE_ROOT = previousWorkspace;
    if (previousAgent === undefined) delete process.env.OPENCODE_AGENT;
    else process.env.OPENCODE_AGENT = previousAgent;
    if (previousStreaming === undefined) delete process.env.OPENCODE_STREAMING;
    else process.env.OPENCODE_STREAMING = previousStreaming;
    await new Promise<void>(resolve => mock.close(() => resolve()));
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test('OpenCode adapter serializes same-scope tasks and allows different scopes in parallel', async () => {
  type SessionState = { scope: string; promptAt: number; released: boolean };
  const sessions = new Map<string, SessionState>();
  let sessionSeq = 0;
  let activePrompts = 0;
  let maxActivePrompts = 0;

  const readBody = (req: http.IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let body = '';
      req.on('data', chunk => {
        body += String(chunk);
      });
      req.on('end', () => resolve(body));
      req.on('error', reject);
    });

  const mock = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const sendJson = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && url.pathname === '/api/session') {
      sendJson(200, { data: [] });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/session') {
      void readBody(req).then(body => {
        const title = String((JSON.parse(body || '{}') as { title?: string }).title || '');
        const scope = title.split(' ')[1] || 'library';
        const id = `ses_serial_${++sessionSeq}`;
        sessions.set(id, { scope, promptAt: 0, released: false });
        sendJson(200, { data: { id } });
      });
      return;
    }
    if (
      req.method === 'PUT' &&
      url.pathname.startsWith('/api/experimental/session/') &&
      url.pathname.endsWith('/instructions/entries/flowlens_system')
    ) {
      res.writeHead(204);
      res.end();
      return;
    }

    const sessionMatch = /^\/api\/session\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (sessionMatch) {
      const sessionId = decodeURIComponent(sessionMatch[1]);
      const rest = sessionMatch[2] || '';
      const state = sessions.get(sessionId);

      if (req.method === 'POST' && rest === '/prompt') {
        void readBody(req).then(() => {
          if (state) {
            state.promptAt = Date.now();
            state.released = false;
            activePrompts += 1;
            maxActivePrompts = Math.max(maxActivePrompts, activePrompts);
            setTimeout(() => {
              activePrompts = Math.max(0, activePrompts - 1);
              state.released = true;
            }, 80);
          }
          sendJson(200, {
            data: {
              id: `msg_user_${sessionId}`,
              type: 'user',
              time: { created: state?.promptAt || Date.now() }
            }
          });
        });
        return;
      }
      if (req.method === 'POST' && rest === '/wait') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === 'GET' && rest === '/message') {
        if (!state || !state.released) {
          sendJson(200, {
            data: [
              {
                id: `msg_user_${sessionId}`,
                type: 'user',
                time: { created: state?.promptAt || Date.now() }
              }
            ]
          });
        } else {
          const created = state.promptAt + 1;
          sendJson(200, {
            data: [
              {
                id: `msg_user_${sessionId}`,
                type: 'user',
                time: { created: state.promptAt }
              },
              {
                id: `msg_assistant_${sessionId}`,
                type: 'assistant',
                time: { created, completed: created + 1 },
                finish: 'stop',
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      action: 'final_answer',
                      answer: `scope ${state.scope} done`
                    })
                  }
                ]
              },
              {
                id: `msg_idle_${sessionId}`,
                type: 'idle',
                time: { created: created + 2 }
              }
            ]
          });
        }
        return;
      }
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', () => resolve()));
  const address = mock.address() as { port: number };
  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-opencode-queue-'));
  const previousUrl = process.env.OPENCODE_SERVER_URL;
  const previousWorkspace = process.env.OPENCODE_WORKSPACE_ROOT;
  const previousAgent = process.env.OPENCODE_AGENT;
  process.env.OPENCODE_SERVER_URL = `http://127.0.0.1:${address.port}`;
  process.env.OPENCODE_WORKSPACE_ROOT = workspaceDir;
  process.env.OPENCODE_AGENT = 'flowlens-copilot';

  const makeRequest = (workflowId: string, requestId: string): WorkflowAssistRequest => ({
    requestId,
    taskType: 'explain_workflow',
    workflowId,
    userIntent: '解释这个工作流',
    snapshot: {
      schemaVersion: '1.0',
      workflowId,
      workflowName: workflowId,
      nodeCount: 1,
      linkCount: 0,
      nodes: [
        {
          id: '1',
          type: 'KSampler',
          connectedInputs: [],
          connectedOutputs: [],
          summaryParams: []
        }
      ],
      links: [],
      existingGroups: []
    }
  });

  const runTask = async (
    adapter: OpenCodeAgentAdapter,
    workflowId: string,
    requestId: string
  ) => {
    const events = [];
    for await (const event of adapter.executeTask({
      request: makeRequest(workflowId, requestId)
    })) {
      events.push(event);
    }
    return events;
  };

  try {
    const sameScopeAdapter = new OpenCodeAgentAdapter();
    await Promise.all([
      runTask(sameScopeAdapter, 'wf_serial', 'req_serial_1'),
      runTask(sameScopeAdapter, 'wf_serial', 'req_serial_2')
    ]);
    assert.equal(
      maxActivePrompts,
      1,
      'same-scope OpenCode prompts must never overlap inside one session'
    );

    activePrompts = 0;
    maxActivePrompts = 0;
    sessions.clear();
    sessionSeq = 0;

    const parallelAdapter = new OpenCodeAgentAdapter();
    await Promise.all([
      runTask(parallelAdapter, 'wf_parallel_a', 'req_parallel_a'),
      runTask(parallelAdapter, 'wf_parallel_b', 'req_parallel_b')
    ]);
    assert.ok(
      maxActivePrompts >= 2,
      `different scopes should run in parallel, observed max ${maxActivePrompts}`
    );
  } finally {
    if (previousUrl === undefined) delete process.env.OPENCODE_SERVER_URL;
    else process.env.OPENCODE_SERVER_URL = previousUrl;
    if (previousWorkspace === undefined) delete process.env.OPENCODE_WORKSPACE_ROOT;
    else process.env.OPENCODE_WORKSPACE_ROOT = previousWorkspace;
    if (previousAgent === undefined) delete process.env.OPENCODE_AGENT;
    else process.env.OPENCODE_AGENT = previousAgent;
    await new Promise<void>(resolve => mock.close(() => resolve()));
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test('FlowLens MCP tools expose read-only workflow, note, asset and BOM queries', async () => {
  const rawJson = JSON.stringify({
    nodes: [
      {
        id: 1,
        type: 'CheckpointLoaderSimple',
        pos: [0, 0],
        size: [220, 120],
        widgets_values: ['flux1-dev.safetensors']
      },
      {
        id: 2,
        type: 'KSampler',
        pos: [300, 0],
        size: [220, 120],
        widgets_values: [42, 'fixed', 20]
      },
      {
        id: 3,
        type: 'VAELoader',
        pos: [0, 200],
        size: [220, 120],
        widgets_values: ['ae.safetensors']
      }
    ],
    links: [
      [1, 1, 0, 2, 0, 'MODEL'],
      [2, 3, 0, 2, 2, 'VAE']
    ]
  });
  const extractedMeta = {
    checkpoints: ['flux1-dev.safetensors'],
    loras: [],
    samplers: ['euler'],
    vaes: ['ae.safetensors'],
    upscalers: [],
    customNodeTypes: [],
    hasInpaint: false,
    hasVideo: false,
    hasFaceRestore: false
  };
  const record = {
    id: 'wf_mcp',
    name: 'Flux MCP Probe',
    description: 'read-only MCP tool test',
    createdAt: 1,
    updatedAt: 2,
    isFavorite: true,
    fingerprint: 'fp_mcp',
    nodeCount: 3,
    linkCount: 2,
    modelInfo: 'Flux',
    extractedMeta,
    rawJson
  };
  const summary = { ...record, rawJson: undefined };
  let sawWrite = false;

  const mock = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const sendJson = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method !== 'GET') {
      sawWrite = true;
      res.writeHead(405);
      res.end();
      return;
    }
    if (url.pathname === '/api/v1/storage/workflows/summaries') {
      sendJson(200, [summary]);
      return;
    }
    if (url.pathname === '/api/v1/storage/workflows/wf_mcp') {
      sendJson(200, record);
      return;
    }
    if (url.pathname === '/api/v1/storage/workflows/wf_mcp/notes') {
      sendJson(200, { markdown: '# Flux note\nUse 20 steps.' });
      return;
    }
    if (url.pathname === '/api/v1/storage/workflows/wf_mcp/assets') {
      sendJson(200, [
        {
          link: {
            workflowId: 'wf_mcp',
            assetId: 'asset_1',
            assetType: 'image',
            order: 0,
            nodeId: 2,
            paramName: 'image'
          },
          asset: {
            id: 'asset_1',
            name: 'reference.png',
            type: 'image',
            mimeType: 'image/png',
            dataUrl: 'data:image/png;base64,AAAA',
            size: 123,
            width: 512,
            height: 512,
            createdAt: 3
          }
        }
      ]);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', () => resolve()));
  const address = mock.address() as { port: number };
  const options = resolveFlowLensToolOptions({
    baseUrl: `http://127.0.0.1:${address.port}`,
    timeoutMs: 3000,
    fetchImpl: fetch
  });

  try {
    const names = flowLensToolDefinitions.map(tool => tool.name);
    assert.deepEqual(names.sort(), [
      'extract_workflow_bom',
      'get_workflow_graph',
      'inspect_node_neighborhood',
      'list_workflow_assets',
      'read_workflow_note',
      'search_workflows'
    ]);

    const search = (await executeFlowLensTool(
      'search_workflows',
      { query: 'flux', limit: 5 },
      options
    )) as { total: number; returned: number };
    assert.equal(search.total, 1);
    assert.equal(search.returned, 1);

    const graph = (await executeFlowLensTool(
      'get_workflow_graph',
      { workflowId: 'wf_mcp' },
      options
    )) as { nodes: unknown[]; links: unknown[] };
    assert.equal(graph.nodes.length, 3);
    assert.equal(graph.links.length, 2);

    const neighborhood = (await executeFlowLensTool(
      'inspect_node_neighborhood',
      { workflowId: 'wf_mcp', nodeId: '2', depth: 1 },
      options
    )) as { nodes: Array<{ id: string }> };
    assert.deepEqual(
      neighborhood.nodes.map(node => node.id).sort(),
      ['1', '2', '3']
    );

    const note = (await executeFlowLensTool(
      'read_workflow_note',
      { workflowId: 'wf_mcp' },
      options
    )) as { markdown: string };
    assert.match(note.markdown, /Flux note/);

    const assets = (await executeFlowLensTool(
      'list_workflow_assets',
      { workflowId: 'wf_mcp' },
      options
    )) as { assets: Array<Record<string, unknown>> };
    assert.equal(assets.assets.length, 1);
    assert.equal(assets.assets[0].id, 'asset_1');
    assert.equal(JSON.stringify(assets).includes('data:image'), false);

    const bom = (await executeFlowLensTool(
      'extract_workflow_bom',
      { workflowId: 'wf_mcp' },
      options
    )) as { models: unknown[] };
    assert.ok(Array.isArray(bom.models));

    await assert.rejects(
      () => executeFlowLensTool('search_workflows', { limit: 999 }, options),
      /工具参数无效/
    );
    assert.equal(sawWrite, false, 'MCP tools must never call write endpoints');
  } finally {
    await new Promise<void>(resolve => mock.close(() => resolve()));
  }
});

test('comparison honors two explicitly named workflows instead of forcing the active canvas workflow', () => {
  const base = {
    nodeCount: 10,
    linkCount: 9,
    isFavorite: false,
    tags: [] as string[],
    linkedAssetIds: [] as string[]
  };
  const workflows = [
    { ...base, id: 'wf_active', name: 'Product Relight', modelInfo: 'SDXL' },
    { ...base, id: 'wf_wan', name: 'Wan 2.1 Cinematic', modelInfo: 'Wan 2.1' },
    { ...base, id: 'wf_flux', name: 'Flux Portrait', modelInfo: 'Flux' }
  ];

  const pair = findComparisonPair(
    '请对比 Wan 2.1 Cinematic 和 Flux Portrait 的差异',
    workflows,
    'wf_active'
  );
  assert.ok(pair);
  assert.deepEqual(
    [pair![0].id, pair![1].id].sort(),
    ['wf_flux', 'wf_wan']
  );
});

test('SQLite category restore tolerates legacy duplicate custom keys', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-category-test-'));
  const repo = new SqliteWorkspaceRepository(tmpDir);
  try {
    await repo.initialize();

    const firstCustom: TagCategory = {
      id: 'cat_user_one',
      key: 'custom',
      name: '自定义维度一',
      description: '',
      color: '#6b7280',
      isSystem: false
    };
    const secondCustom: TagCategory = {
      ...firstCustom,
      id: 'cat_user_two',
      key: 'custom',
      name: '自定义维度二'
    };

    await repo.saveCategory(firstCustom);
    await repo.saveCategory(secondCustom);

    const categories = await repo.getAllCategories();
    const customKeys = categories
      .filter(c => c.id === firstCustom.id || c.id === secondCustom.id)
      .map(c => c.key);

    assert.equal(customKeys.length, 2);
    assert.equal(new Set(customKeys).size, 2, 'category keys must remain UNIQUE after restore');
    assert.ok(categories.some(c => c.id === secondCustom.id && c.name === '自定义维度二'));
  } finally {
    repo.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
