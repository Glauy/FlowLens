/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadComfyKnowledge } from '../server/agent/hosts/flowlens/knowledgeLoader.ts';
import {
  compileWorkflow,
  findRecipeForModelTask
} from '../server/agent/packs/flowlens/knowledge/compiler.ts';
import { buildWorkflowParamsFromIntent } from '../server/agent/packs/flowlens/knowledge/params.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';

const catalog = loadComfyKnowledge();
const FIXTURE_DIR = path.join(import.meta.dirname, 'fixtures', 'comfy-synthesis-baseline');

function fixtureName(family: string, task: string): string {
  const slug = family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug}.${task}.json`;
}

function normalizeSeed(raw: ComfyWorkflowRaw): ComfyWorkflowRaw {
  const clone = structuredClone(raw);
  for (const node of clone.nodes) {
    if (node.type === 'KSampler' && Array.isArray(node.widgets_values)) {
      node.widgets_values = ['__SEED__', ...node.widgets_values.slice(1)];
    }
  }
  return clone;
}

function assertLinkTopology(raw: ComfyWorkflowRaw): void {
  const nodesById = new Map(raw.nodes.map(node => [Number(node.id), node]));
  for (const [linkId, fromId, fromSlot, toId, toSlot, dataType] of raw.links) {
    const origin = nodesById.get(Number(fromId));
    const target = nodesById.get(Number(toId));
    assert.ok(origin, `link ${linkId} has missing origin ${fromId}`);
    assert.ok(target, `link ${linkId} has missing target ${toId}`);

    const output = origin.outputs?.[fromSlot];
    const input = target.inputs?.[toSlot];
    assert.ok(output, `link ${linkId} references missing output ${fromId}:${fromSlot}`);
    assert.ok(input, `link ${linkId} references missing input ${toId}:${toSlot}`);
    assert.equal(input.link, linkId, `input ${toId}:${toSlot} does not point back to link ${linkId}`);
    assert.ok(
      output.links?.includes(linkId),
      `output ${fromId}:${fromSlot} does not list link ${linkId}`
    );
    assert.equal(output.type, dataType, `link ${linkId} source type mismatch`);
    assert.equal(input.type, dataType, `link ${linkId} target type mismatch`);
  }
}

for (const model of catalog.models) {
  for (const task of model.tasks) {
    test(`recipe compiler matches baseline: ${model.id} / ${task}`, () => {
      const recipe = findRecipeForModelTask(catalog, model.id, task);
      const compiled = compileWorkflow(
        recipe,
        model,
        {
          positivePrompt: 'baseline positive prompt',
          negativePrompt: 'baseline negative prompt',
          seed: 123456
        },
        catalog
      );
      const file = path.join(FIXTURE_DIR, fixtureName(model.family, task));
      assert.ok(fs.existsSync(file), `Missing baseline fixture: ${file}`);
      const expected = JSON.parse(fs.readFileSync(file, 'utf8')) as ComfyWorkflowRaw;
      assert.deepEqual(normalizeSeed(compiled.raw), expected);
      assertLinkTopology(compiled.raw);
      assert.equal(compiled.modelId, model.id);
      assert.equal(compiled.recipeId, recipe.id);
      assert.equal(compiled.knowledgeVersion, catalog.knowledgeVersion);
      const taskDefinition = catalog.taskById.get(task);
      assert.ok(taskDefinition);
      assert.ok(compiled.workflowName.includes(taskDefinition.workflowName));
      assert.ok(
        compiled.tags.some(
          tag => tag.category === 'task' && tag.name === taskDefinition.tagName
        )
      );
    });
  }
}

test('workflow params come from task knowledge data', () => {
  const tts = catalog.taskById.get('tts');
  assert.ok(tts);
  const ttsParams = buildWorkflowParamsFromIntent('克隆这段声音', tts);
  assert.equal(ttsParams.positivePrompt, tts.defaultPositivePrompt);
  assert.equal(ttsParams.negativePrompt, tts.defaultNegativePrompt);

  const video = catalog.taskById.get('video');
  assert.ok(video);
  const videoParams = buildWorkflowParamsFromIntent('"海边日落" 图生视频', video);
  assert.ok(videoParams.positivePrompt.startsWith('海边日落, '));
  assert.ok(videoParams.positivePrompt.includes(video.defaultPositivePrompt));
});

test('recipe compiler applies LoRA and upscale modifiers', () => {
  const model = catalog.modelById.get('flux-1-dev');
  assert.ok(model);
  const recipe = findRecipeForModelTask(catalog, model.id, 't2i');
  const compiled = compileWorkflow(
    recipe,
    model,
    {
      positivePrompt: 'modifier prompt',
      negativePrompt: 'negative',
      seed: 42,
      includeLora: true,
      includeUpscale: true
    },
    catalog
  );

  const types = compiled.raw.nodes.map(node => node.type);
  assert.ok(types.includes('LoraLoaderModelOnly'));
  assert.ok(types.includes('UpscaleModelLoader'));
  assert.ok(types.includes('ImageUpscaleWithModel'));
  assertLinkTopology(compiled.raw);

  const sampler = compiled.raw.nodes.find(node => node.type === 'KSampler');
  assert.ok(sampler);
  assert.equal(sampler.widgets_values?.[2], 8);

  const modelInputSlot = sampler.inputs?.findIndex(slot => slot.name === 'model');
  assert.equal(modelInputSlot, 0);
  const modelInput = sampler.inputs?.[0];
  assert.ok(modelInput && modelInput.link !== null);
  const modelLink = compiled.raw.links.find(link => link[0] === modelInput.link);
  assert.ok(modelLink);
  assert.equal(modelLink[3], sampler.id);
  assert.equal(modelLink[4], modelInputSlot);

  const save = compiled.raw.nodes.find(node => node.type === 'SaveImage');
  assert.ok(save);
  const saveImageInput = save.inputs?.find(slot => slot.name === 'images');
  assert.ok(saveImageInput && saveImageInput.link !== null);
  const saveLink = compiled.raw.links.find(link => link[0] === saveImageInput.link);
  assert.ok(saveLink);
  const saveSource = compiled.raw.nodes.find(node => node.id === saveLink[1]);
  assert.equal(saveSource?.type, 'ImageUpscaleWithModel');
});

test('recipe compiler does not advertise skipped modifiers for TTS and video', () => {
  const tts = catalog.modelById.get('index-tts');
  assert.ok(tts);
  const ttsCompiled = compileWorkflow(
    findRecipeForModelTask(catalog, tts.id, 'tts'),
    tts,
    {
      positivePrompt: 'speech',
      negativePrompt: '',
      includeLora: true,
      includeUpscale: true
    },
    catalog
  );
  const ttsTypes = ttsCompiled.raw.nodes.map(node => node.type);
  assert.equal(ttsTypes.includes('LoraLoaderModelOnly'), false);
  assert.equal(ttsTypes.includes('ImageUpscaleWithModel'), false);
  assert.doesNotMatch(ttsCompiled.workflowName, /LoRA|超分/);
  assert.doesNotMatch(ttsCompiled.noteMarkdown, /4x-UltraSharp/);

  const video = catalog.modelById.get('wan-2-1');
  assert.ok(video);
  const videoCompiled = compileWorkflow(
    findRecipeForModelTask(catalog, video.id, 'video'),
    video,
    {
      positivePrompt: 'motion',
      negativePrompt: '',
      includeUpscale: true
    },
    catalog
  );
  const videoTypes = videoCompiled.raw.nodes.map(node => node.type);
  assert.equal(videoTypes.includes('ImageUpscaleWithModel'), false);
  assert.doesNotMatch(videoCompiled.workflowName, /超分/);
});

test('recipe compiler rejects a recipe/model mismatch', () => {
  const zImage = catalog.modelById.get('z-image-turbo');
  const flux = catalog.modelById.get('flux-1-dev');
  assert.ok(zImage && flux);
  const recipe = findRecipeForModelTask(catalog, zImage.id, 't2i');
  assert.throws(
    () =>
      compileWorkflow(
        recipe,
        flux,
        { positivePrompt: 'x', negativePrompt: 'y' },
        catalog
      ),
    /belongs to/
  );
});
