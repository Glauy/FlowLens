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
