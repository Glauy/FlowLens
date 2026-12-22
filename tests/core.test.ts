/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlockedPrivateHost, validateSafeRemoteHttpUrl } from '../server/config/urlSafety.ts';
import { extractJsonFromLlmText } from '../server/llm/types.ts';
import { sanitizeImageAttachments } from '../server/agent/packs/flowlens/attachmentSanitizer.ts';
import { evaluateAssertions } from '../server/agent/hosts/flowlens/observability/evalSuite.ts';
import { findRegisteredTool } from '../server/agent/packs/flowlens/tools/domainTools.ts';
import {
  getConfiguredPythonBackendUrl,
  isPythonProxyActive
} from '../server/agent/hosts/flowlens/pythonProxyGateway.ts';
import {
  computeTopologySimilarity,
  findSimilarWorkflows,
  parseComfyUIWorkflow
} from '../src/lib/parser.ts';
import { extractComfyWorkflowFromImage } from '../src/lib/parser/comfyImageExtractor.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';

test('URL Safety blocks IPv4, IPv6, IPv4-mapped IPv6 private/loopback and non-HTTP schemes', () => {
  const blockedHosts = [
    'localhost',
    'api.localhost',
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '::1',
    '[::1]',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    'fd12:3456:789a::1',
    'fe80::1',
    'metadata.google.internal'
  ];

  for (const host of blockedHosts) {
    assert.equal(isBlockedPrivateHost(host), true, `Expected ${host} to be blocked`);
  }

  assert.equal(isBlockedPrivateHost('api.deepseek.com'), false);
  assert.equal(isBlockedPrivateHost('open.bigmodel.cn'), false);

  assert.equal(validateSafeRemoteHttpUrl('https://api.openai.com/v1/').ok, true);
  assert.equal(validateSafeRemoteHttpUrl('https://api.openai.com/v1/').normalizedUrl, 'https://api.openai.com/v1');
  assert.equal(validateSafeRemoteHttpUrl('http://127.0.0.1:8188').ok, false);
  assert.equal(validateSafeRemoteHttpUrl('http://[::ffff:127.0.0.1]:8188').ok, false);
  assert.equal(validateSafeRemoteHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(validateSafeRemoteHttpUrl('http://127.0.0.1:8188', { allowPrivateHost: true }).ok, true);
});

test('extractJsonFromLlmText strips <think> blocks, code fences, and trailing commas', () => {
  const raw = `<think>先分析采样步数与 LoRA 冲突</think>\n\`\`\`json\n{"action": "final_answer", "answer": "OK",}\n\`\`\``;
  const parsed = extractJsonFromLlmText<{ action: string; answer: string }>(raw, 'deepseek');
  assert.equal(parsed.action, 'final_answer');
  assert.equal(parsed.answer, 'OK');
});

test('Parser handles ComfyUI UI format, API format, and Jaccard topology similarity', () => {
  const uiRaw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [260, 100], widgets_values: ['flux1-dev-fp8.safetensors'] },
      { id: 2, type: 'CLIPTextEncode', pos: [300, 0], size: [260, 100], widgets_values: ['portrait'] },
      { id: 3, type: 'KSampler', pos: [600, 0], size: [260, 200], widgets_values: [1, 'fixed', 20, 7, 'euler', 'normal', 1] },
      { id: 4, type: 'VAEDecode', pos: [900, 0], size: [200, 80] },
      { id: 5, type: 'SaveImage', pos: [1150, 0], size: [200, 80] }
    ],
    links: []
  };

  const parsedUi = parseComfyUIWorkflow(JSON.stringify(uiRaw), 'flux_base.json');
  assert.equal(parsedUi.record.nodeCount, 5);
  assert.ok(parsedUi.record.modelInfo.includes('Flux'));

  // Modified variant with 1 extra LoRA node (5/6 = 0.833 Jaccard similarity)
  const variantRaw: ComfyWorkflowRaw = {
    ...uiRaw,
    nodes: [
      ...uiRaw.nodes,
      { id: 6, type: 'LoraLoader', pos: [200, 200], size: [260, 100], widgets_values: ['detail.safetensors', 0.8, 0.8] }
    ]
  };
  const sim = computeTopologySimilarity(uiRaw, variantRaw);
  assert.ok(sim >= 0.8 && sim < 1, `Expected similarity around 0.833, got ${sim}`);

  const similar = findSimilarWorkflows(variantRaw, [parsedUi.record], { threshold: 0.72 });
  assert.equal(similar.length, 1);
  assert.equal(similar[0].id, parsedUi.record.id);

  // API Prompt format support
  const apiPrompt = {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' } },
    '2': { class_type: 'KSampler', inputs: { model: ['1', 0], steps: 25, cfg: 7.0 } }
  };
  const parsedApi = parseComfyUIWorkflow(JSON.stringify(apiPrompt), 'api_prompt.json');
  assert.equal(parsedApi.record.nodeCount, 2);
  assert.equal(parsedApi.record.linkCount, 1);
});

test('extractComfyWorkflowFromImage extracts ComfyUI workflow JSON from PNG tEXt chunk', () => {
  const workflowStr = JSON.stringify({ nodes: [{ id: 1, type: 'KSampler' }], links: [] });
  const keyBytes = Buffer.from('workflow', 'latin1');
  const valBytes = Buffer.from(workflowStr, 'latin1');
  const chunkData = Buffer.concat([keyBytes, Buffer.from([0]), valBytes]);

  const makeChunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4); // extractor validates structure/length, not CRC
    return Buffer.concat([len, typeBuf, data, crc]);
  };

  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pngBuf = Buffer.concat([pngSig, makeChunk('tEXt', chunkData), makeChunk('IEND', Buffer.alloc(0))]);
  const arrayBuffer = pngBuf.buffer.slice(pngBuf.byteOffset, pngBuf.byteOffset + pngBuf.byteLength);

  const extracted = extractComfyWorkflowFromImage(arrayBuffer);
  assert.ok(extracted);
  assert.equal(extracted.format, 'workflow');
  assert.equal(extracted.workflowJson, workflowStr);
});

test('sanitizeImageAttachments allows valid raster images and rejects SVG/malformed/excess items', () => {
  const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const badSvg = 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+';

  const result = sanitizeImageAttachments([
    { name: 'ok1.png', mimeType: 'image/png', dataUrl: validPng, source: 'upload' },
    { name: 'evil.svg', mimeType: 'image/png', dataUrl: badSvg, source: 'upload' },
    { name: 'ok2.png', mimeType: 'image/png', dataUrl: validPng, source: 'paste' },
    { name: 'ok3.png', mimeType: 'image/png', dataUrl: validPng, source: 'asset' }
  ]);

  assert.equal(result.images.length, 2);
  assert.equal(result.rejectedCount, 2);
});

test('read_workflow_text_assets atomic tool returns and filters linked text assets', async () => {
  const tool = findRegisteredTool('read_workflow_text_assets');
  assert.ok(tool, 'Expected read_workflow_text_assets tool to be registered');

  const res = (await tool.execute(
    { query: 'cyberpunk' },
    {
      request: {
        requestId: 'test_req',
        taskType: 'product_command',
        workflowTextAssets: [
          {
            id: 'a1',
            name: 'portrait_prompts.txt',
            assetType: 'reference',
            content: 'cinematic portrait, soft rim light'
          },
          {
            id: 'a2',
            name: 'cyberpunk_style.md',
            assetType: 'reference',
            content: 'cyberpunk neon alley, rain reflections, 8k'
          }
        ]
      }
    }
  )) as { available: boolean; count: number; assets: { id: string }[] };

  assert.equal(res.available, true);
  assert.equal(res.count, 1);
  assert.equal(res.assets[0].id, 'a2');
});

test('Eval evaluateAssertions checks status, artifact, proposal, tool, skill, duration, and max_tokens', () => {
  const results = evaluateAssertions(
    [
      { kind: 'status_completed', label: 'ok' },
      { kind: 'must_emit_artifact', expected: 'preflight_report', label: 'artifact' },
      { kind: 'must_call_tool', expected: 'read_workflow_text_assets', label: 'tool' },
      { kind: 'max_duration_ms', expected: 1000, label: 'fast' },
      { kind: 'max_tokens', expected: 2000, label: 'budget' },
      { kind: 'max_tokens', expected: 500, label: 'over_budget' }
    ],
    {
      status: 'completed',
      durationMs: 320,
      totalTokens: 1200,
      answerText: 'Flux preflight passed',
      artifactKinds: new Set(['preflight_report']),
      proposalTypes: new Set(['FOCUS_NODES']),
      calledTools: new Set(['read_workflow_text_assets']),
      matchedSkills: new Set(['comfy-preflight-diagnostics'])
    }
  );

  assert.equal(results[0].passed, true);
  assert.equal(results[1].passed, true);
  assert.equal(results[2].passed, true);
  assert.equal(results[3].passed, true);
  assert.equal(results[4].passed, true);
  assert.equal(results[5].passed, false);

  const errorResults = evaluateAssertions(
    [{ kind: 'status_error', label: 'explicit error' }],
    {
      status: 'error',
      durationMs: 10,
      answerText: '',
      artifactKinds: new Set(),
      proposalTypes: new Set(),
      calledTools: new Set(),
      matchedSkills: new Set()
    }
  );
  assert.equal(errorResults[0].passed, true);
});

test('Python proxy gateway toggles cleanly based on AGENT_RUNTIME and PYTHON_BACKEND_URL', () => {
  const origRuntime = process.env.AGENT_RUNTIME;
  const origUrl = process.env.PYTHON_BACKEND_URL;
  try {
    process.env.AGENT_RUNTIME = 'python-proxy';
    process.env.PYTHON_BACKEND_URL = 'http://127.0.0.1:8000/';
    assert.equal(isPythonProxyActive(), true);
    assert.equal(getConfiguredPythonBackendUrl(), 'http://127.0.0.1:8000');

    process.env.AGENT_RUNTIME = 'pi-embedded';
    assert.equal(isPythonProxyActive(), false);
  } finally {
    if (origRuntime === undefined) delete process.env.AGENT_RUNTIME;
    else process.env.AGENT_RUNTIME = origRuntime;
    if (origUrl === undefined) delete process.env.PYTHON_BACKEND_URL;
    else process.env.PYTHON_BACKEND_URL = origUrl;
  }
});

test('Multi-morphology layout store migrates legacy custom records and preserves AI slots across switches & patches', async () => {
  const {
    buildHydratedLayoutState,
    buildSlotFromLayoutResult,
    buildWorkflowLayoutRecord,
    alignSlotToPatchedRaw,
    markNonActiveSlotsStale,
    restoreSlotFromBaseline
  } = await import('../src/hooks/organizer/layoutViewStore.ts');
  const { computeTopologySignature } = await import('../src/lib/layout.ts');

  const raw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', pos: [10, 20], size: [260, 100] },
      { id: 2, type: 'KSampler', pos: [340, 20], size: [260, 180] }
    ],
    links: [[1, 1, 0, 2, 0, 'MODEL']]
  };

  // 1. Legacy single-slot 'custom' record should migrate into smart slot with isModified=true + cleanBaseline
  const legacySaved = {
    workflowId: 'wf_test',
    layoutType: 'custom' as const,
    direction: 'LR' as const,
    nodePositions: { '1': { x: 999, y: 888 }, '2': { x: 500, y: 200 } },
    groupPositions: {},
    viewport: { x: 0, y: 0, zoom: 1 },
    updatedAt: 1000
  };
  const hydratedLegacy = buildHydratedLayoutState(raw, legacySaved, 'smart', 'LR');
  assert.equal(hydratedLegacy.activeViewId, 'smart');
  assert.equal(hydratedLegacy.activeSlot.isModified, true);
  assert.deepEqual(hydratedLegacy.activeSlot.nodePositions['1'], { x: 999, y: 888 });
  assert.ok(hydratedLegacy.activeSlot.cleanBaseline);

  // Restoring baseline reverts manual edits without losing identity
  const restoredSmart = restoreSlotFromBaseline(hydratedLegacy.activeSlot, raw);
  assert.equal(restoredSmart.viewId, 'smart');
  assert.equal(restoredSmart.isModified, false);
  assert.notEqual(restoredSmart.nodePositions['1'].x, 999);

  // 2. Cached AI semantic slot remains preserved when switching back & forth and marks stale on external topology patch
  const sig = computeTopologySignature(raw);
  const aiSlot = buildSlotFromLayoutResult({
    viewId: 'functional_ai',
    direction: 'LR',
    result: {
      nodePositions: { '1': { x: 100, y: 100 }, '2': { x: 420, y: 100 } },
      groupPositions: { ai_g1: [80, 60, 620, 240] },
      organizedGroups: [{ id: 'ai_g1', title: 'Core Pipeline', bounding: [80, 60, 620, 240] }]
    },
    subgraphs: [],
    topologySignature: sig,
    aiMeta: { providerId: 'deepseek', model: 'deepseek-v3', summary: 'Base Pipeline', generatedAt: 2000 }
  });

  const record = buildWorkflowLayoutRecord({
    workflowId: 'wf_test',
    activeViewId: 'original',
    activeSlot: buildSlotFromLayoutResult({
      viewId: 'original',
      direction: 'LR',
      result: { nodePositions: { '1': { x: 10, y: 20 }, '2': { x: 340, y: 20 } }, groupPositions: {} },
      topologySignature: sig
    }),
    views: { functional_ai: aiSlot },
    viewport: { x: 0, y: 0, zoom: 1 }
  });

  const patchedRaw: ComfyWorkflowRaw = {
    nodes: [
      ...raw.nodes,
      { id: 3, type: 'SaveImage', pos: [700, 50], size: [200, 100] }
    ],
    links: [...raw.links, [2, 2, 0, 3, 0, 'IMAGE']]
  };
  const nextSig = computeTopologySignature(patchedRaw);
  const alignedOriginal = alignSlotToPatchedRaw(record.views!.original!, patchedRaw, nextSig);
  const updatedViews = markNonActiveSlotsStale(
    { ...record.views, original: alignedOriginal },
    'original',
    nextSig
  );

  assert.deepEqual(alignedOriginal.nodePositions['3'], { x: 700, y: 50 });
  assert.equal(alignedOriginal.isStale, false);
  assert.equal(updatedViews.functional_ai?.isStale, true);
  assert.equal(updatedViews.functional_ai?.aiMeta?.model, 'deepseek-v3');
});

