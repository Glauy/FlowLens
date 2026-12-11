/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeWorkflowParamDiff } from '../src/lib/workflowVersioning.ts';
import {
  FLOWLENS_BUNDLE_FORMAT,
  FLOWLENS_BUNDLE_VERSION,
  isFlowLensPortableBundle,
  validatePortableBundle
} from '../src/lib/workflowBundle.ts';
import { matchOutputImageToWorkflow } from '../src/lib/assetAutoMatcher.ts';
import { parseComfyUIWorkflow } from '../src/lib/parser.ts';
import { SqliteWorkspaceRepository } from '../server/storage/sqliteWorkspaceRepository.ts';
import type { ComfyNode, ComfyWorkflowRaw } from '../src/types/workflow.ts';
import {
  clampNodeSize,
  computeNodeSizeBounds,
  getEffectiveNodeDimensions,
  getSlotCoordinates,
  GRAPH_GEOMETRY,
  NODE_SIZE_CONSTRAINTS
} from '../src/utils/graphGeometry.ts';
import {
  getMemberNodeIdsInsideGroup,
  materializeEffectiveGroups
} from '../src/hooks/organizer/useGroupActions.ts';
import {
  parseSynthesisSpecFromIntent,
  synthesizeComfyWorkflow,
  UnsupportedWorkflowModelError
} from '../src/lib/backend/comfyGraphSynthesizer.ts';
import { loadComfyKnowledge } from '../server/agent/hosts/flowlens/knowledgeLoader.ts';
import { handleCreateWorkflow } from '../server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts';

const knowledgeCatalog = loadComfyKnowledge();
import {
  classifyNodeColorCategory,
  resolveNodeColor,
  sanitizeNodeColorConfig,
  type NodeColorConfig
} from '../src/utils/nodeColorRules.ts';
import { normalizeCanvasSettings } from '../src/types/canvasSettings.ts';

function buildSyntheticComfyPng(workflowObj: unknown): ArrayBuffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const makeChunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    return Buffer.concat([len, typeBuf, data, crc]);
  };
  const ihdr = makeChunk('IHDR', Buffer.alloc(13));
  const payload = Buffer.concat([
    Buffer.from('workflow', 'latin1'),
    Buffer.from([0]),
    Buffer.from(JSON.stringify(workflowObj), 'latin1')
  ]);
  const textChunk = makeChunk('tEXt', payload);
  const iend = makeChunk('IEND', Buffer.alloc(0));
  const png = Buffer.concat([sig, ihdr, textChunk, iend]);
  return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength);
}

test('computeWorkflowParamDiff accurately identifies added/removed nodes, link changes, and widget edits', () => {
  const baseRaw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [260, 100], widgets_values: ['flux1-dev.safetensors'] },
      { id: 2, type: 'KSampler', title: '主采样器', pos: [300, 0], size: [260, 200], widgets_values: [42, 'fixed', 20, 7.0, 'euler', 'normal', 1.0] },
      { id: 3, type: 'SaveImage', pos: [600, 0], size: [220, 100], widgets_values: ['ComfyUI'] }
    ],
    links: [[1, 1, 0, 2, 0, 'MODEL']]
  };

  const targetRaw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [260, 100], widgets_values: ['flux1-dev.safetensors'] },
      { id: 2, type: 'KSampler', title: '主采样器', pos: [300, 0], size: [260, 200], widgets_values: [42, 'fixed', 28, 3.5, 'euler', 'normal', 1.0] },
      { id: 4, type: 'LoraLoader', title: '人像 LoRA', pos: [150, 160], size: [260, 120], widgets_values: ['portrait.safetensors', 0.8, 0.8] }
    ],
    links: [
      [1, 1, 0, 2, 0, 'MODEL'],
      [2, 1, 0, 4, 0, 'MODEL']
    ]
  };

  const sameDiff = computeWorkflowParamDiff(baseRaw, baseRaw);
  assert.equal(sameDiff.hasChanges, false);
  assert.equal(sameDiff.modifiedParams.length, 0);

  const diff = computeWorkflowParamDiff(baseRaw, targetRaw);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.addedNodes.length, 1);
  assert.equal(diff.addedNodes[0].id, '4');
  assert.equal(diff.removedNodes.length, 1);
  assert.equal(diff.removedNodes[0].id, '3');
  assert.equal(diff.modifiedParams.length, 2);
  assert.deepEqual(
    diff.modifiedParams.map(p => [p.nodeId, p.widgetIndex, p.beforeValue, p.afterValue]),
    [
      ['2', 2, 20, 28],
      ['2', 3, 7.0, 3.5]
    ]
  );
  assert.equal(diff.addedLinkCount, 1);
  assert.equal(diff.removedLinkCount, 0);
});

test('SqliteWorkspaceRepository persists workflow_versions, prunes beyond 25 snapshots, and round-trips full backup', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-wave6-'));
  try {
    const repo = new SqliteWorkspaceRepository(tmpDir);
    await repo.initialize();

    const wfRaw = JSON.stringify({ nodes: [{ id: 1, type: 'KSampler', pos: [0, 0], size: [200, 100] }], links: [] });
    const parsed = parseComfyUIWorkflow(wfRaw, 'version_test.json');
    await repo.saveWorkflow(parsed.record);

    for (let i = 0; i < 28; i++) {
      await repo.saveWorkflowVersion({
        id: `ver_${String(i).padStart(2, '0')}`,
        workflowId: parsed.record.id,
        label: `快照 #${i}`,
        source: i % 2 === 0 ? 'manual' : 'control_edit',
        rawJson: wfRaw,
        nodeCount: 1,
        linkCount: 0,
        createdAt: 1700000000000 + i * 1000
      });
    }

    const versions = await repo.getWorkflowVersions(parsed.record.id);
    assert.equal(versions.length, 25, 'Should automatically prune to 25 most recent snapshots');
    assert.equal(versions[0].id, 'ver_27');
    assert.equal(versions[24].id, 'ver_03');

    const backup = await repo.exportFullBackup();
    assert.ok(Array.isArray(backup.workflow_versions));
    assert.equal(backup.workflow_versions.length, 25);

    await repo.deleteWorkflowVersion(parsed.record.id, 'ver_27');
    const afterDelete = await repo.getWorkflowVersions(parsed.record.id);
    assert.equal(afterDelete.length, 24);

    // Restore from backup and confirm ver_27 returns
    await repo.importFullBackup(backup);
    const afterRestore = await repo.getWorkflowVersions(parsed.record.id);
    assert.equal(afterRestore.length, 25);
    assert.equal(afterRestore[0].id, 'ver_27');
    repo.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validatePortableBundle accepts valid bundles and rejects unsafe asset schemes or invalid payloads', () => {
  const validRawJson = JSON.stringify({
    nodes: [{ id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [200, 100], widgets_values: ['flux.safetensors'] }],
    links: []
  });

  const validBundle = {
    format: FLOWLENS_BUNDLE_FORMAT,
    bundleVersion: FLOWLENS_BUNDLE_VERSION,
    exportedAt: Date.now(),
    workflow: {
      name: 'Flux 人像精修',
      description: '便携归档测试',
      source: 'FlowLens',
      modelInfo: 'Flux',
      rawJson: validRawJson,
      coverOriginalAssetId: 'a1'
    },
    noteMarkdown: '### 使用说明\n- 步数 24',
    tags: [{ categoryKey: 'model', name: 'Flux' }],
    assets: [
      {
        originalId: 'a1',
        name: 'cover.png',
        type: 'cover',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo='
      }
    ],
    workflowAssets: [{ originalAssetId: 'a1', assetType: 'cover', order: 1 }],
    versions: [
      {
        label: '基线版本',
        source: 'manual',
        rawJson: validRawJson,
        nodeCount: 1,
        linkCount: 0,
        createdAt: Date.now()
      }
    ]
  };

  assert.equal(isFlowLensPortableBundle(validBundle), true);
  assert.equal(validatePortableBundle(validBundle).valid, true);

  // Reject unsafe active-content data URL (text/html or SVG)
  const xssBundle = {
    ...validBundle,
    assets: [
      {
        originalId: 'bad1',
        name: 'evil.svg',
        type: 'showcase',
        mimeType: 'image/svg+xml',
        dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
      }
    ]
  };
  assert.equal(validatePortableBundle(xssBundle).valid, false);

  // Reject javascript: or remote URL in bundled asset
  const remoteUrlBundle = {
    ...validBundle,
    assets: [
      {
        originalId: 'bad2',
        name: 'remote.png',
        type: 'showcase',
        mimeType: 'image/png',
        dataUrl: 'https://evil.example.com/tracker.png'
      }
    ]
  };
  assert.equal(validatePortableBundle(remoteUrlBundle).valid, false);

  // Reject unsupported bundleVersion
  const badVer = { ...validBundle, bundleVersion: 99 };
  assert.equal(validatePortableBundle(badVer).valid, false);
});

test('matchOutputImageToWorkflow matches ComfyUI PNG metadata by exact fingerprint and topology similarity', () => {
  const baseRaw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [260, 100], widgets_values: ['flux1-dev.safetensors'] },
      { id: 2, type: 'CLIPTextEncode', pos: [300, 0], size: [260, 100], widgets_values: ['portrait'] },
      { id: 3, type: 'KSampler', pos: [600, 0], size: [260, 200], widgets_values: [1, 'fixed', 20, 7, 'euler', 'normal', 1] },
      { id: 4, type: 'VAEDecode', pos: [900, 0], size: [200, 80] },
      { id: 5, type: 'SaveImage', pos: [1150, 0], size: [200, 80] }
    ],
    links: []
  };
  const saved = parseComfyUIWorkflow(JSON.stringify(baseRaw), 'flux_portrait.json').record;

  // 1. Exact fingerprint match
  const exactPng = buildSyntheticComfyPng(baseRaw);
  const exactMatch = matchOutputImageToWorkflow(exactPng, [saved]);
  assert.ok(exactMatch);
  assert.equal(exactMatch.workflow.id, saved.id);
  assert.equal(exactMatch.matchType, 'exact');
  assert.equal(exactMatch.similarity, 1);

  // 2. Similar workflow variant (5/6 = 0.833 Jaccard similarity >= 0.72)
  const variantRaw: ComfyWorkflowRaw = {
    ...baseRaw,
    nodes: [
      ...baseRaw.nodes,
      { id: 6, type: 'LoraLoader', pos: [200, 200], size: [260, 100], widgets_values: ['detail.safetensors', 0.8, 0.8] }
    ]
  };
  const variantPng = buildSyntheticComfyPng(variantRaw);
  const simMatch = matchOutputImageToWorkflow(variantPng, [saved]);
  assert.ok(simMatch);
  assert.equal(simMatch.workflow.id, saved.id);
  assert.equal(simMatch.matchType, 'similar');
  assert.ok(simMatch.similarity >= 0.72);
});

test('computeNodeSizeBounds, clampNodeSize, and collapsed wire anchoring enforce layout safety', () => {
  const ksampler: ComfyNode = {
    id: 10,
    type: 'KSampler',
    pos: [100, 200],
    size: [260, 230],
    inputs: [
      { name: 'model', type: 'MODEL', link: 1 },
      { name: 'positive', type: 'CONDITIONING', link: 2 },
      { name: 'negative', type: 'CONDITIONING', link: 3 },
      { name: 'latent_image', type: 'LATENT', link: 4 }
    ],
    outputs: [{ name: 'LATENT', type: 'LATENT', links: [5], slot_index: 0 }],
    widgets_values: [42, 'fixed', 20, 7, 'euler', 'normal', 1]
  };

  const bounds = computeNodeSizeBounds(ksampler);
  assert.ok(bounds.minWidth >= NODE_SIZE_CONSTRAINTS.MIN_WIDTH);
  assert.equal(bounds.maxWidth, NODE_SIZE_CONSTRAINTS.MAX_WIDTH);
  assert.ok(bounds.minHeight >= GRAPH_GEOMETRY.HEADER_HEIGHT + 4 * GRAPH_GEOMETRY.SLOT_ROW_HEIGHT);

  const clampedSmall = clampNodeSize(ksampler, [40, 20]);
  assert.equal(clampedSmall[0], bounds.minWidth);
  assert.equal(clampedSmall[1], bounds.minHeight);

  const clampedHuge = clampNodeSize(ksampler, [3000, 3000]);
  assert.equal(clampedHuge[0], NODE_SIZE_CONSTRAINTS.MAX_WIDTH);
  assert.equal(clampedHuge[1], NODE_SIZE_CONSTRAINTS.MAX_HEIGHT);

  const reroute: ComfyNode = { id: 11, type: 'Reroute', pos: [0, 0], size: [80, 36] };
  assert.deepEqual(clampNodeSize(reroute, [400, 400]), [
    GRAPH_GEOMETRY.REROUTE_WIDTH,
    GRAPH_GEOMETRY.REROUTE_HEIGHT
  ]);

  // Override size applies accurately when expanded, while collapsed locks height to COLLAPSED_HEIGHT and centers wires
  const expandedDims = getEffectiveNodeDimensions(ksampler, { overrideSize: [380, 340] });
  assert.deepEqual(expandedDims, [380, 340]);

  const collapsedDims = getEffectiveNodeDimensions(ksampler, {
    overrideSize: [380, 340],
    collapsed: true
  });
  assert.deepEqual(collapsedDims, [380, GRAPH_GEOMETRY.COLLAPSED_HEIGHT]);

  const collapsedInSlot = getSlotCoordinates(ksampler, 2, true, { x: 100, y: 200 }, {
    overrideSize: [380, 340],
    collapsed: true
  });
  const collapsedOutSlot = getSlotCoordinates(ksampler, 0, false, { x: 100, y: 200 }, {
    overrideSize: [380, 340],
    collapsed: true
  });
  assert.deepEqual(collapsedInSlot, { x: 100, y: 200 + GRAPH_GEOMETRY.COLLAPSED_HEIGHT / 2 });
  assert.deepEqual(collapsedOutSlot, { x: 100 + 380, y: 200 + GRAPH_GEOMETRY.COLLAPSED_HEIGHT / 2 });
});

test('materializeEffectiveGroups and getMemberNodeIdsInsideGroup track dynamic group containment', () => {
  const raw: ComfyWorkflowRaw = {
    nodes: [
      { id: 1, type: 'LoadImage', pos: [100, 100], size: [220, 140] },
      { id: 2, type: 'KSampler', pos: [140, 280], size: [220, 160] },
      { id: 3, type: 'SaveImage', pos: [700, 120], size: [220, 140] }
    ],
    links: [],
    groups: [
      { id: 'g1', title: '采样区', bounding: [60, 50, 340, 420], color: '#3b82f6' }
    ]
  };

  const groups = materializeEffectiveGroups(raw, undefined, { g1: [60, 50, 360, 440] });
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].bounding, [60, 50, 360, 440]);

  const members = getMemberNodeIdsInsideGroup(
    raw,
    groups[0].bounding,
    { '1': { x: 100, y: 100 }, '2': { x: 140, y: 280 }, '3': { x: 700, y: 120 } },
    {},
    []
  );
  assert.deepEqual(members, ['1', '2']);

  // Dissolving all groups (empty organizedGroups array) should override raw.groups cleanly
  const dissolved = materializeEffectiveGroups(raw, [], {});
  assert.deepEqual(dissolved, []);
});

test('Z-Image intent synthesizes the official Turbo text-to-image pipeline', () => {
  const spec = parseSynthesisSpecFromIntent('创建一个 Z-Image 文生图工作流');
  assert.equal(spec.modelFamily, 'Z-Image');
  assert.equal(spec.workflowName, 'Z-Image 文生图');

  const result = synthesizeComfyWorkflow(spec);
  const byType = (type: string) => result.raw.nodes.find(node => node.type === type);

  const unet = byType('UNETLoader');
  assert.ok(unet);
  assert.deepEqual(unet.widgets_values, ['z_image_turbo_bf16.safetensors', 'default']);

  const clip = byType('CLIPLoader');
  assert.ok(clip);
  assert.deepEqual(clip.widgets_values, ['qwen_3_4b.safetensors', 'lumina2', 'default']);

  assert.ok(byType('ModelSamplingAuraFlow'));
  assert.ok(byType('ConditioningZeroOut'));
  assert.ok(byType('EmptySD3LatentImage'));

  const sampler = byType('KSampler');
  assert.ok(sampler);
  assert.equal(sampler.widgets_values?.[2], 8);
  assert.equal(sampler.widgets_values?.[3], 1);
  assert.equal(sampler.widgets_values?.[4], 'res_multistep');
  assert.equal(sampler.widgets_values?.[5], 'simple');

  const positive = byType('CLIPTextEncode');
  assert.ok(positive);
  assert.match(String(positive.widgets_values?.[0]), /masterpiece/);
});

test('unsupported models are rejected instead of silently falling back to Flux', () => {
  const intent = '创建一个 MiniMax H3 文生图工作流';
  const spec = parseSynthesisSpecFromIntent(intent);
  assert.equal(spec.unsupportedModel, 'MiniMax H3');

  assert.throws(
    () => synthesizeComfyWorkflow(spec),
    error =>
      error instanceof UnsupportedWorkflowModelError &&
      /MiniMax H3/.test(error.message) &&
      /Z-Image/.test(error.message)
  );

  const events = handleCreateWorkflow(
    {
      requestId: 'req_unsupported',
      taskType: 'create_workflow',
      userIntent: intent
    },
    intent,
    false,
    { knowledge: knowledgeCatalog }
  );
  const error = events.find(event => event.event === 'error');
  assert.ok(error && error.event === 'error');
  assert.equal(error.code, 'UNSUPPORTED_MODEL');
  assert.match(error.message, /MiniMax H3/);
  assert.match(error.message, /Z-Image Turbo（文生图）/);
  assert.match(error.message, /Wan 2\.1（图生视频）/);
  assert.equal(events.some(event => event.event === 'proposal'), false);
  assert.equal(events.some(event => event.event === 'artifact'), false);
  assert.equal(events[events.length - 1]?.event, 'done');
});

test('generic create intent requires an explicit model', () => {
  const intent = '创建一个文生图工作流';
  const events = handleCreateWorkflow(
    {
      requestId: 'req_default',
      taskType: 'create_workflow',
      userIntent: intent
    },
    intent,
    false,
    { knowledge: knowledgeCatalog }
  );
  const error = events.find(event => event.event === 'error');
  assert.ok(error && error.event === 'error');
  assert.equal(error.code, 'MODEL_REQUIRED');
  assert.match(error.message, /请指定/);
  assert.equal(events.some(event => event.event === 'proposal'), false);
});

test('create handler uses the catalog for a ready model and task', () => {
  const intent = '创建一个 Z-Image 文生图工作流';
  const events = handleCreateWorkflow(
    {
      requestId: 'req_ready',
      taskType: 'create_workflow',
      userIntent: intent
    },
    intent,
    false,
    { knowledge: knowledgeCatalog }
  );
  assert.equal(events.some(event => event.event === 'proposal'), true);
  assert.equal(events.some(event => event.event === 'error'), false);
});

test('model parsing avoids false positives and rejects unsupported task/model combinations', () => {
  const wanVideo = parseSynthesisSpecFromIntent('创建 Wan 2.1 图生视频工作流');
  assert.equal(wanVideo.taskKind, 'video');
  assert.equal(wanVideo.modelFamily, 'Wan 2.1');
  assert.equal(wanVideo.unsupportedModel, undefined);

  const wanImage = parseSynthesisSpecFromIntent('创建 Wan 2.1 文生图工作流');
  assert.equal(wanImage.taskKind, 't2i');
  assert.match(wanImage.unsupportedModel ?? '', /Wan 2\.1 文生图/);

  for (const intent of [
    '创建适合 RTX 4090 的文生图工作流',
    '创建 AI 文生图工作流',
    '创建 LoRA + FP8 文生图工作流',
    '创建 ComfyUI 工作流',
    '创建 ComfyUI 0.3.40 工作流',
    '创建 IPAdapter Plus 文生图工作流'
  ]) {
    assert.equal(
      parseSynthesisSpecFromIntent(intent).unsupportedModel,
      undefined,
      intent
    );
  }

  const wanChinese = parseSynthesisSpecFromIntent('创建 通义万相 图生视频工作流');
  assert.equal(wanChinese.taskKind, 'video');
  assert.equal(wanChinese.modelFamily, 'Wan 2.1');
  assert.equal(wanChinese.unsupportedModel, undefined);

  const sdxlLong = parseSynthesisSpecFromIntent('创建 Stable Diffusion XL 文生图工作流');
  assert.equal(sdxlLong.modelFamily, 'SDXL');
  assert.equal(sdxlLong.unsupportedModel, undefined);

  const hailuo = parseSynthesisSpecFromIntent('创建海螺视频工作流');
  assert.equal(hailuo.unsupportedModel, '海螺');

  const lowerCase = parseSynthesisSpecFromIntent('创建 minimax h3 文生图工作流');
  assert.match(lowerCase.unsupportedModel ?? '', /minimax h3/i);

  const chinese = parseSynthesisSpecFromIntent('创建混元文生图工作流');
  assert.equal(chinese.unsupportedModel, '混元');

  const incompatible = parseSynthesisSpecFromIntent('创建 Qwen Image 2.1 图生视频工作流');
  assert.equal(incompatible.taskKind, 'video');
  assert.match(incompatible.unsupportedModel ?? '', /Qwen Image 2\.1/);

  const zImageEdit = parseSynthesisSpecFromIntent('创建 Z-Image 图生图工作流');
  assert.match(zImageEdit.unsupportedModel ?? '', /Z-Image 图生图/);

  const miniMaxTts = parseSynthesisSpecFromIntent('创建 MiniMax TTS 工作流');
  assert.equal(miniMaxTts.taskKind, 'tts');
  assert.match(miniMaxTts.unsupportedModel ?? '', /MiniMax/i);

  const fluxTts = parseSynthesisSpecFromIntent('创建 Flux TTS 工作流');
  assert.equal(fluxTts.taskKind, 'tts');
  assert.match(fluxTts.unsupportedModel ?? '', /Flux\.1 Dev 语音克隆/);
});

test('Agent workflow synthesis emits non-overlapping semantic ComfyGroups covering all synthesized nodes', () => {
  const intents = [
    '搭建 Flux.1 Dev 文生图并开启 LoRA 和高清放大',
    '搭建 Wan 2.1 图生视频工作流',
    '搭建 Index-TTS 零样本语音克隆工作流'
  ];

  for (const intent of intents) {
    const spec = parseSynthesisSpecFromIntent(intent);
    const result = synthesizeComfyWorkflow(spec);
    const groups = result.raw.groups || [];
    assert.ok(groups.length >= 3, `Expected semantic groups for intent: ${intent}`);

    // Confirm every node center falls inside at least one generated group
    for (const node of result.raw.nodes) {
      const [nx, ny] = Array.isArray(node.pos) ? node.pos : [0, 0];
      const [nw, nh] = getEffectiveNodeDimensions(node);
      const cx = nx + nw / 2;
      const cy = ny + nh / 2;
      const insideAny = groups.some(g => {
        const [gx, gy, gw, gh] = g.bounding;
        return cx >= gx && cx <= gx + gw && cy >= gy && cy <= gy + gh;
      });
      assert.ok(insideAny, `Node #${node.id} (${node.type}) should belong to a semantic group for ${intent}`);
    }

    // Confirm generated groups do not overlap each other
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const [ax, ay, aw, ah] = groups[i].bounding;
        const [bx, by, bw, bh] = groups[j].bounding;
        const overlapX = ax < bx + bw && ax + aw > bx;
        const overlapY = ay < by + bh && ay + ah > by;
        assert.equal(
          overlapX && overlapY,
          false,
          `Groups "${groups[i].title}" and "${groups[j].title}" overlap for intent: ${intent}`
        );
      }
    }
  }
});

test('node color resolution enforces precedence: subgraph > node override > custom rule > category > default', () => {
  assert.equal(classifyNodeColorCategory('CheckpointLoaderSimple'), 'checkpoint');
  assert.equal(classifyNodeColorCategory('LoraLoaderModelOnly'), 'lora');
  assert.equal(classifyNodeColorCategory('CLIPTextEncode'), 'clip');
  assert.equal(classifyNodeColorCategory('KSamplerAdvanced'), 'sampler');
  assert.equal(classifyNodeColorCategory('VAEDecode'), 'vae');
  assert.equal(classifyNodeColorCategory('EmptyLatentImage'), 'latent');
  assert.equal(classifyNodeColorCategory('ControlNetApply'), 'controlnet');
  assert.equal(classifyNodeColorCategory('FaceDetailer'), 'face');
  assert.equal(classifyNodeColorCategory('InpaintModelConditioning'), 'inpaint');
  assert.equal(classifyNodeColorCategory('WanImageToVideo'), 'video');
  assert.equal(classifyNodeColorCategory('SaveImage'), 'output');
  assert.equal(classifyNodeColorCategory('Note'), 'default');

  const config: NodeColorConfig = {
    categoryColors: {
      sampler: '#10b981',
      clip: '#d97706'
    },
    customRules: [
      { id: 'r_disabled', pattern: 'KSampler', color: '#000000', enabled: false },
      { id: 'r_flux', pattern: 'Flux, 精修', color: '#ec4899', enabled: true }
    ]
  };

  // 1. Subgraph container priority
  const sg = resolveNodeColor(
    { type: 'Subgraph', title: 'Flux 子图', color: '#ffffff', properties: { subgraphColor: '#3b82f6' } },
    config
  );
  assert.equal(sg.source, 'subgraph');
  assert.equal(sg.color, '#3b82f6');

  // 2. Explicit per-node override (`node.color` / `node.bgcolor`) beats custom rules & categories
  const overridden = resolveNodeColor(
    { type: 'KSampler', title: 'Flux 主采样', color: '#dc2626' },
    config
  );
  assert.equal(overridden.source, 'node_override');
  assert.equal(overridden.color, '#dc2626');

  const bgOverridden = resolveNodeColor(
    { type: 'CLIPTextEncode', bgcolor: '#2563eb' },
    config
  );
  assert.equal(bgOverridden.source, 'node_override');
  assert.equal(bgOverridden.color, '#2563eb');

  // 3. Enabled custom rule matches node title/type and beats category config (disabled rule ignored)
  const ruleMatched = resolveNodeColor(
    { type: 'KSampler', title: '细节精修采样器' },
    config
  );
  assert.equal(ruleMatched.source, 'custom_rule');
  assert.equal(ruleMatched.color, '#ec4899');
  assert.equal(ruleMatched.matchedRule?.id, 'r_flux');

  // 4. Category custom color when no explicit override or enabled custom rule matches
  const catMatched = resolveNodeColor({ type: 'KSampler', title: '基础采样' }, config);
  assert.equal(catMatched.source, 'category_custom');
  assert.equal(catMatched.color, '#10b981');

  // 5. Fallback to theme CSS variable token when unconfigured
  const fallback = resolveNodeColor({ type: 'VAEDecode' }, config);
  assert.equal(fallback.source, 'category_default');
  assert.equal(fallback.color, 'var(--canvas-header-vae)');
});

test('sanitizeNodeColorConfig and normalizeCanvasSettings validate nodeColorStyle and strip invalid entries', () => {
  const cleanConfig = sanitizeNodeColorConfig({
    categoryColors: {
      sampler: ' #10b981 ',
      nonexistent_cat: '#ff0000',
      vae: ''
    },
    customRules: [
      { id: '1', pattern: ' Flux ', color: ' #6366f1 ', enabled: true },
      { id: '2', pattern: '   ', color: '#000000', enabled: true },
      { id: '3', pattern: 'LoRA', color: '#9333ea', enabled: false }
    ]
  });

  assert.deepEqual(cleanConfig.categoryColors, { sampler: '#10b981' });
  assert.equal(cleanConfig.customRules.length, 2);
  assert.equal(cleanConfig.customRules[0].pattern, 'Flux');
  assert.equal(cleanConfig.customRules[1].enabled, false);

  const normalizedFull = normalizeCanvasSettings({
    nodeColorStyle: 'full',
    nodeColorConfig: cleanConfig
  });
  assert.equal(normalizedFull.nodeColorStyle, 'full');
  assert.deepEqual(normalizedFull.nodeColorConfig, cleanConfig);

  const normalizedInvalid = normalizeCanvasSettings({
    nodeColorStyle: 'gradient' as unknown as 'header'
  });
  assert.equal(normalizedInvalid.nodeColorStyle, 'header');
});

