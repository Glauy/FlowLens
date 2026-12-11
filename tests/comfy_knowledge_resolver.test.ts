/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadComfyKnowledge } from '../server/agent/hosts/flowlens/knowledgeLoader.ts';
import { resolveWorkflowIntent } from '../server/agent/packs/flowlens/knowledge/resolver.ts';

const catalog = loadComfyKnowledge();

test('resolver returns ready for a supported model and task', () => {
  const result = resolveWorkflowIntent('创建一个 Z-Image 文生图工作流', catalog);
  assert.equal(result.status, 'ready');
  if (result.status === 'ready') {
    assert.equal(result.model.id, 'z-image-turbo');
    assert.equal(result.task, 't2i');
  }
});

test('resolver supports Chinese model aliases and longest matching', () => {
  const wan = resolveWorkflowIntent('创建 通义万相 图生视频工作流', catalog);
  assert.equal(wan.status, 'ready');
  if (wan.status === 'ready') {
    assert.equal(wan.model.id, 'wan-2-1');
    assert.equal(wan.task, 'video');
  }

  const sdxl = resolveWorkflowIntent('创建 Stable Diffusion XL 文生图工作流', catalog);
  assert.equal(sdxl.status, 'ready');
  if (sdxl.status === 'ready') {
    assert.equal(sdxl.model.id, 'sdxl');
  }
});

test('resolver rejects an explicit unknown model', () => {
  const result = resolveWorkflowIntent('创建一个 MiniMax H3 文生图工作流', catalog);
  assert.equal(result.status, 'unsupported');
  if (result.status === 'unsupported') {
    assert.equal(result.code, 'UNKNOWN_MODEL');
    assert.match(result.message, /MiniMax H3/);
    assert.match(result.message, /Z-Image Turbo（文生图）/);
  }
});

test('resolver rejects an unsupported task for a known model', () => {
  const wanImage = resolveWorkflowIntent('创建 Wan 2.1 文生图工作流', catalog);
  assert.equal(wanImage.status, 'unsupported');
  if (wanImage.status === 'unsupported') {
    assert.equal(wanImage.code, 'UNSUPPORTED_TASK');
    assert.match(wanImage.message, /Wan 2\.1/);
    assert.match(wanImage.message, /图生视频/);
  }

  const qwenVideo = resolveWorkflowIntent('创建 Qwen Image 2.1 图生视频工作流', catalog);
  assert.equal(qwenVideo.status, 'unsupported');
  if (qwenVideo.status === 'unsupported') {
    assert.equal(qwenVideo.code, 'UNSUPPORTED_TASK');
  }
});

test('resolver requires an explicit model instead of silently defaulting to Flux', () => {
  const result = resolveWorkflowIntent('创建一个文生图工作流', catalog);
  assert.equal(result.status, 'needs_model');
  if (result.status === 'needs_model') {
    assert.equal(result.task, 't2i');
    assert.ok(result.candidates.some(model => model.id === 'flux-1-dev'));
    assert.ok(result.candidates.some(model => model.id === 'z-image-turbo'));
    assert.match(result.message, /请指定/);
  }
});

test('resolver requires an explicit task instead of silently defaulting to t2i', () => {
  const unspecified = resolveWorkflowIntent('创建一个 Z-Image 工作流', catalog);
  assert.equal(unspecified.status, 'needs_task');
  if (unspecified.status === 'needs_task') {
    assert.equal(unspecified.requestedModel?.id, 'z-image-turbo');
    assert.deepEqual(
      unspecified.candidates.map(task => task.id),
      ['t2i']
    );
    assert.match(unspecified.message, /请指定/);
  }

  const unsupportedTask = resolveWorkflowIntent('用 SDXL 做一个换脸工作流', catalog);
  assert.equal(unsupportedTask.status, 'needs_task');
  if (unsupportedTask.status === 'needs_task') {
    assert.equal(unsupportedTask.requestedModel?.id, 'sdxl');
    assert.deepEqual(
      unsupportedTask.candidates.map(task => task.id),
      ['t2i', 'i2i', 'inpaint']
    );
    assert.match(unsupportedTask.message, /系统不会自动套用默认任务/);
  }

  const ambiguous = resolveWorkflowIntent('创建一个文生图 图生图工作流', catalog);
  assert.equal(ambiguous.status, 'needs_task');
  if (ambiguous.status === 'needs_task') {
    assert.deepEqual(
      ambiguous.candidates.map(task => task.id).sort(),
      ['i2i', 't2i']
    );
    assert.match(ambiguous.message, /同时匹配了多个任务/);
  }
});

test('resolver uses an explicit task policy only when configured', () => {
  const implicit = resolveWorkflowIntent('创建一个 Z-Image 工作流', catalog);
  assert.equal(implicit.status, 'needs_task');

  const configured = resolveWorkflowIntent('创建一个 Z-Image 工作流', catalog, {
    defaultTaskId: 't2i'
  });
  assert.equal(configured.status, 'ready');
  if (configured.status === 'ready') {
    assert.equal(configured.task, 't2i');
    assert.equal(configured.model.id, 'z-image-turbo');
  }

  const incompatible = resolveWorkflowIntent('创建一个 Wan 工作流', catalog, {
    defaultTaskId: 't2i'
  });
  assert.equal(incompatible.status, 'needs_task');
});

test('resolver rejects unsupported model versions instead of reusing a supported one', () => {
  const cases = [
    ['创建一个 Wan 2.2 图生视频工作流', 'Wan 2.2'],
    ['创建一个 Flux.2 文生图工作流', 'Flux.2'],
    ['创建一个 Qwen Image 3 文生图工作流', 'Qwen Image 3']
  ] as const;

  for (const [intent, mention] of cases) {
    const result = resolveWorkflowIntent(intent, catalog);
    assert.equal(result.status, 'unsupported', intent);
    if (result.status === 'unsupported') {
      assert.equal(result.code, 'UNSUPPORTED_MODEL_VERSION', intent);
      assert.equal(result.requestedModel, mention);
      assert.match(result.message, new RegExp(mention.replace('.', '\\.')));
    }
  }

  for (const intent of [
    '创建一个 Wan 2.1 图生视频工作流',
    '创建一个 Flux.1 Dev 文生图工作流',
    '创建一个 Flux 1.0 文生图工作流',
    '创建一个 SDXL 1.0 文生图工作流',
    '创建一个 Flux.1 Dev 8 steps 文生图工作流',
    '创建一个 Flux.1 Dev 8-step 文生图工作流'
  ]) {
    assert.equal(resolveWorkflowIntent(intent, catalog).status, 'ready', intent);
  }
});

test('resolver can use an explicit product default model policy', () => {
  const result = resolveWorkflowIntent('创建一个文生图工作流', catalog, {
    defaultModelId: 'flux-1-dev'
  });
  assert.equal(result.status, 'ready');
  if (result.status === 'ready') {
    assert.equal(result.model.id, 'flux-1-dev');
  }
});

test('resolver falls back to needs_model when the configured default is invalid', () => {
  const result = resolveWorkflowIntent('创建一个文生图工作流', catalog, {
    defaultModelId: 'missing-model'
  });
  assert.equal(result.status, 'needs_model');
});
