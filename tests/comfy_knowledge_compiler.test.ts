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
        catalog.knowledgeVersion
      );
      const file = path.join(FIXTURE_DIR, fixtureName(model.family, task));
      assert.ok(fs.existsSync(file), `Missing baseline fixture: ${file}`);
      const expected = JSON.parse(fs.readFileSync(file, 'utf8')) as ComfyWorkflowRaw;
      assert.deepEqual(normalizeSeed(compiled.raw), expected);
      assert.equal(compiled.modelId, model.id);
      assert.equal(compiled.recipeId, recipe.id);
    });
  }
}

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
    catalog.knowledgeVersion
  );

  const types = compiled.raw.nodes.map(node => node.type);
  assert.ok(types.includes('LoraLoaderModelOnly'));
  assert.ok(types.includes('UpscaleModelLoader'));
  assert.ok(types.includes('ImageUpscaleWithModel'));

  const sampler = compiled.raw.nodes.find(node => node.type === 'KSampler');
  assert.ok(sampler);
  assert.equal(sampler.widgets_values?.[2], 8);

  const save = compiled.raw.nodes.find(node => node.type === 'SaveImage');
  assert.ok(save);
  const saveImageInput = save.inputs?.find(slot => slot.name === 'images');
  assert.ok(saveImageInput && saveImageInput.link !== null);
  const saveLink = compiled.raw.links.find(link => link[0] === saveImageInput.link);
  assert.ok(saveLink);
  const saveSource = compiled.raw.nodes.find(node => node.id === saveLink[1]);
  assert.equal(saveSource?.type, 'ImageUpscaleWithModel');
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
        catalog.knowledgeVersion
      ),
    /belongs to/
  );
});
