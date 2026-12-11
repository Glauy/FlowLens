/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * P0 baseline for the upcoming ComfyUI knowledge catalog migration.
 *
 * These fixtures capture current synthesis topology and defaults. Once the
 * declarative recipe compiler replaces the hand-written branches, it must
 * produce equivalent graphs (seed normalized).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SUPPORTED_WORKFLOW_MODELS,
  SUPPORTED_WORKFLOW_TASKS,
  synthesizeComfyWorkflow,
  type WorkflowModelFamily,
  type WorkflowSynthesisSpec,
  type WorkflowTaskKind
} from '../src/lib/backend/comfyGraphSynthesizer.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';

const FIXTURE_DIR = path.join(import.meta.dirname, 'fixtures', 'comfy-synthesis-baseline');
const UPDATE = process.env.UPDATE_COMFY_BASELINE === '1';

function fixtureName(model: WorkflowModelFamily, task: WorkflowTaskKind): string {
  const slug = model
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug}.${task}.json`;
}

function buildSpec(
  modelFamily: WorkflowModelFamily,
  taskKind: WorkflowTaskKind,
  overrides: Partial<WorkflowSynthesisSpec> = {}
): WorkflowSynthesisSpec {
  return {
    taskKind,
    modelFamily,
    workflowName: `Baseline ${modelFamily} ${taskKind}`,
    positivePrompt: 'baseline positive prompt',
    negativePrompt: 'baseline negative prompt',
    includeLora: false,
    includeUpscale: false,
    ...overrides
  };
}

function normalizeWorkflow(raw: ComfyWorkflowRaw): ComfyWorkflowRaw {
  const clone = structuredClone(raw);
  for (const node of clone.nodes) {
    if (node.type === 'KSampler' && Array.isArray(node.widgets_values)) {
      clone.nodes[clone.nodes.indexOf(node)].widgets_values = [
        '__SEED__',
        ...node.widgets_values.slice(1)
      ];
    }
  }
  return clone;
}

function snapshot(model: WorkflowModelFamily, task: WorkflowTaskKind, overrides?: Partial<WorkflowSynthesisSpec>) {
  const result = synthesizeComfyWorkflow(buildSpec(model, task, overrides));
  return normalizeWorkflow(result.raw);
}

for (const model of SUPPORTED_WORKFLOW_MODELS) {
  for (const task of SUPPORTED_WORKFLOW_TASKS[model]) {
    test(`synthesis baseline: ${model} / ${task}`, () => {
      const actual = snapshot(model, task);
      const file = path.join(FIXTURE_DIR, fixtureName(model, task));
      if (UPDATE) {
        fs.mkdirSync(FIXTURE_DIR, { recursive: true });
        fs.writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`, 'utf8');
        return;
      }
      assert.ok(fs.existsSync(file), `Missing baseline fixture: ${file}`);
      const expected = JSON.parse(fs.readFileSync(file, 'utf8')) as ComfyWorkflowRaw;
      assert.deepEqual(actual, expected);
    });
  }
}

test('synthesis baseline: Flux LoRA + upscale modifier', () => {
  const actual = snapshot('Flux.1 Dev', 't2i', {
    includeLora: true,
    includeUpscale: true
  });
  const file = path.join(FIXTURE_DIR, 'flux-1-dev.t2i.lora-upscale.json');
  if (UPDATE) {
    fs.mkdirSync(FIXTURE_DIR, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`, 'utf8');
    return;
  }
  assert.ok(fs.existsSync(file), `Missing baseline fixture: ${file}`);
  const expected = JSON.parse(fs.readFileSync(file, 'utf8')) as ComfyWorkflowRaw;
  assert.deepEqual(actual, expected);
});
