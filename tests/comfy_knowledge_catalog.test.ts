/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadComfyKnowledge } from '../server/agent/hosts/flowlens/knowledgeLoader.ts';
import { createComfyKnowledgeCatalog } from '../server/agent/packs/flowlens/knowledge/registry.ts';
import type { ComfyModelProfile } from '../server/agent/packs/flowlens/knowledge/types.ts';

const catalog = loadComfyKnowledge();

test('Comfy knowledge catalog loads and validates the builtin data', () => {
  assert.equal(catalog.schemaVersion, 2);
  assert.equal(catalog.knowledgeVersion, '2026.12.12.4');
  assert.equal(catalog.models.length, 6);
  assert.deepEqual(
    catalog.tasks.map(task => task.id),
    ['t2i', 'i2i', 'inpaint', 'video', 'tts']
  );
  const video = catalog.taskById.get('video');
  assert.ok(video);
  assert.equal(video.workflowName, '图生视频工作流');
  assert.equal(video.tagName, '视频生成');
  assert.equal(video.supportsLora, true);
  assert.equal(video.supportsUpscale, false);
  assert.match(video.defaultPositivePrompt, /cinematic/);
  assert.deepEqual(video.unsupportedAliases, ['文生视频', 'text to video', 't2v']);
});

test('Comfy knowledge catalog exposes the expected task capability matrix', () => {
  assert.deepEqual(catalog.modelById.get('flux-1-dev')?.tasks, [
    't2i',
    'i2i',
    'inpaint'
  ]);
  assert.deepEqual(catalog.modelById.get('z-image-turbo')?.tasks, ['t2i']);
  assert.deepEqual(catalog.modelById.get('qwen-image-2-1')?.tasks, ['t2i']);
  assert.deepEqual(catalog.modelById.get('wan-2-1')?.tasks, ['video']);
  assert.deepEqual(catalog.modelById.get('sdxl')?.tasks, ['t2i', 'i2i', 'inpaint']);
  assert.deepEqual(catalog.modelById.get('index-tts')?.tasks, ['tts']);
  assert.ok(catalog.modelById.get('sdxl')?.unsupportedAliases?.includes('SDXL Turbo'));
  assert.ok(catalog.modelById.get('flux-1-dev')?.unsupportedAliases?.includes('Flux Schnell'));
});

test('Comfy knowledge aliases resolve case-insensitively', () => {
  assert.equal(catalog.modelByAlias.get('z-image')?.id, 'z-image-turbo');
  assert.equal(catalog.modelByAlias.get('wan 2.1')?.id, 'wan-2-1');
  assert.equal(catalog.modelByAlias.get('stable diffusion xl')?.id, 'sdxl');
  assert.equal(catalog.modelByAlias.get('万相')?.id, 'wan-2-1');
});

test('Z-Image profile carries official Turbo loader and sampler defaults', () => {
  const profile = catalog.modelById.get('z-image-turbo');
  assert.ok(profile);
  assert.equal(profile.sampling?.steps, 8);
  assert.equal(profile.sampling?.cfg, 1);
  assert.equal(profile.sampling?.sampler, 'res_multistep');
  assert.equal(profile.conditioning?.negative, 'zero_out');
  assert.equal(profile.modelSampling?.node, 'ModelSamplingAuraFlow');
  assert.equal(profile.loaders.mode, 'split');
  if (profile.loaders.mode === 'split') {
    assert.equal(
      profile.loaders.clip.widgets.clip_name,
      'qwen_3_4b.safetensors'
    );
    assert.equal(profile.loaders.clip.widgets.type, 'lumina2');
  }
});

test('Comfy knowledge catalog rejects duplicate aliases across models', () => {
  const first = catalog.models[0];
  const second = catalog.models[1];
  const conflict: ComfyModelProfile = {
    ...second,
    aliases: [...second.aliases, first.aliases[0]]
  };

  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks: [...catalog.tasks],
        models: [first, conflict, ...catalog.models.slice(2)],
        recipes: [...catalog.recipes]
      }),
    /Alias .* is shared/
  );
});

test('Comfy knowledge catalog rejects models referencing unknown tasks', () => {
  const bad = {
    ...catalog.models[0],
    id: 'bad-model',
    aliases: ['Bad Model'],
    tasks: ['unknown']
  } as unknown as ComfyModelProfile;

  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks: [...catalog.tasks],
        models: [bad, ...catalog.models.slice(1)],
        recipes: [...catalog.recipes]
      }),
    /unknown task/
  );
});

test('Comfy knowledge catalog rejects task aliases shared across tasks', () => {
  const tasks = catalog.tasks.map(task =>
    task.id === 'i2i'
      ? { ...task, aliases: [...task.aliases, '文生图'] }
      : task
  );

  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks,
        models: [...catalog.models],
        recipes: [...catalog.recipes]
      }),
    /Task alias .* is shared/
  );
});

test('Comfy knowledge catalog rejects a model task without a recipe', () => {
  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks: [...catalog.tasks],
        models: [...catalog.models],
        recipes: catalog.recipes.filter(recipe => recipe.id !== 'z-image-turbo.t2i')
      }),
    /declares task t2i but has no workflow recipe/
  );
});

test('Comfy knowledge catalog rejects identifiers shared across models and tasks', () => {
  const [first, second, ...restModels] = catalog.models;
  const conflictingModel: ComfyModelProfile = {
    ...second,
    displayName: first.id
  };
  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks: [...catalog.tasks],
        models: [first, conflictingModel, ...restModels],
        recipes: [...catalog.recipes]
      }),
    /Model identifier .* is shared/
  );

  const conflictingTasks = catalog.tasks.map(task =>
    task.id === 'i2i' ? { ...task, label: '文生图' } : task
  );
  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks: conflictingTasks,
        models: [...catalog.models],
        recipes: [...catalog.recipes]
      }),
    /Task identifier .* is shared/
  );
});

test('Comfy knowledge catalog rejects unsupported aliases that are actually supported', () => {
  const first = catalog.models[0];
  const bad: ComfyModelProfile = {
    ...first,
    unsupportedAliases: [...(first.unsupportedAliases ?? []), first.aliases[0]]
  };
  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks: [...catalog.tasks],
        models: [bad, ...catalog.models.slice(1)],
        recipes: [...catalog.recipes]
      }),
    /is also a supported model identifier/
  );

  const tasks = catalog.tasks.map(task =>
    task.id === 'video'
      ? { ...task, unsupportedAliases: [...(task.unsupportedAliases ?? []), task.aliases[0]] }
      : task
  );
  assert.throws(
    () =>
      createComfyKnowledgeCatalog({
        schemaVersion: 2,
        knowledgeVersion: 'test',
        tasks,
        models: [...catalog.models],
        recipes: [...catalog.recipes]
      }),
    /is also a supported task identifier/
  );
});
