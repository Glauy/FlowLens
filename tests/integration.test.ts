/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteWorkspaceRepository } from '../server/storage/sqliteWorkspaceRepository.ts';
import { applyValidatedParamPatches } from '../server/agent/packs/flowlens/paramPatchApplier.ts';
import { compactObservationForPrompt } from '@agent-core/core';
import { validateComfyUiBaseUrl } from '../server/services/comfyUiConnector.ts';
import {
  convertComfyWorkflowToApiPrompt,
  parseComfyUIWorkflow
} from '../src/lib/parser.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';

test('applyValidatedParamPatches coerces booleans & numbers safely and rejects corrupting types', () => {
  const raw: ComfyWorkflowRaw = {
    nodes: [
      {
        id: 10,
        type: 'KSamplerAdvanced',
        pos: [0, 0],
        size: [260, 220],
        widgets_values: [true, 42, 'fixed', 20, 7.5, 'euler', 'normal', 0, 20, false]
      }
    ],
    links: []
  };

  const patched = applyValidatedParamPatches(raw, [
    { nodeId: '10', widgetIndex: 0, newValue: 'false', paramLabel: 'add_noise' },
    { nodeId: '10', widgetIndex: 3, newValue: '28', paramLabel: 'steps' },
    // Corrupt attempts that MUST be skipped without mutating the slot
    { nodeId: '10', widgetIndex: 9, newValue: 'not_a_boolean', paramLabel: 'return_noise' },
    { nodeId: '10', widgetIndex: 4, newValue: 'NaN_text', paramLabel: 'cfg' }
  ]);

  assert.ok(patched);
  const node = patched.patchedRaw.nodes[0];
  assert.equal(node.widgets_values?.[0], false);
  assert.equal(typeof node.widgets_values?.[0], 'boolean');
  assert.equal(node.widgets_values?.[3], 28);
  assert.equal(typeof node.widgets_values?.[3], 'number');
  // Unchanged despite invalid patch strings
  assert.equal(node.widgets_values?.[9], false);
  assert.equal(node.widgets_values?.[4], 7.5);
  assert.equal(patched.operationsSummary.length, 2);
});

test('compactObservationForPrompt caps oversized tool results while preserving summary metadata', () => {
  const huge = {
    available: true,
    count: 120,
    summary: 'large workflow dump',
    items: Array.from({ length: 200 }, (_, i) => ({ id: i, text: 'x'.repeat(80) }))
  };

  const compacted = compactObservationForPrompt(huge, 1200) as Record<string, unknown>;
  assert.equal(compacted._truncated, true);
  assert.equal(compacted.available, true);
  assert.equal(compacted.count, 120);
  assert.ok(JSON.stringify(compacted).length <= 1350);
});

test('validateComfyUiBaseUrl permits local/LAN ComfyUI origins and blocks metadata/non-HTTP/credentials', () => {
  const okLocal = validateComfyUiBaseUrl('http://127.0.0.1:8188/custom/path?foo=bar');
  assert.equal(okLocal.ok, true);
  assert.equal(okLocal.origin, 'http://127.0.0.1:8188');

  assert.equal(validateComfyUiBaseUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateComfyUiBaseUrl('http://metadata.google.internal').ok, false);
  assert.equal(validateComfyUiBaseUrl('http://[::ffff:169.254.169.254]:80').ok, false);
  assert.equal(validateComfyUiBaseUrl('http://user:pass@127.0.0.1:8188').ok, false);
  assert.equal(validateComfyUiBaseUrl('file:///etc/passwd').ok, false);
});

test('convertComfyWorkflowToApiPrompt exports valid API JSON, resolves Reroute, and round-trips through parser', () => {
  const raw: ComfyWorkflowRaw = {
    nodes: [
      {
        id: 1,
        type: 'CheckpointLoaderSimple',
        pos: [0, 0],
        size: [260, 100],
        outputs: [{ name: 'MODEL', type: 'MODEL', links: [1], slot_index: 0 }],
        widgets_values: ['sd_xl_base_1.0.safetensors']
      },
      {
        id: 2,
        type: 'Reroute',
        pos: [300, 0],
        size: [80, 30],
        inputs: [{ name: '', type: '*', link: 1 }],
        outputs: [{ name: '', type: 'MODEL', links: [2], slot_index: 0 }]
      },
      {
        id: 3,
        type: 'KSampler',
        pos: [500, 0],
        size: [260, 200],
        inputs: [{ name: 'model', type: 'MODEL', link: 2 }],
        widgets_values: [12345, 'randomize', 24, 6.5, 'dpmpp_2m', 'karras', 1]
      },
      {
        id: 4,
        type: 'Note',
        pos: [0, 250],
        size: [200, 80],
        widgets_values: ['Ignore UI note']
      }
    ],
    links: [
      [1, 1, 0, 2, 0, 'MODEL'],
      [2, 2, 0, 3, 0, 'MODEL']
    ]
  };

  const exported = convertComfyWorkflowToApiPrompt(raw);
  assert.equal(exported.exportedNodeCount, 2);
  assert.equal(exported.skippedNodeCount, 2);
  assert.equal(exported.prompt['1'].class_type, 'CheckpointLoaderSimple');
  assert.equal(exported.prompt['1'].inputs.ckpt_name, 'sd_xl_base_1.0.safetensors');
  // Reroute resolved directly to CheckpointLoaderSimple #1 slot 0
  assert.deepEqual(exported.prompt['3'].inputs.model, ['1', 0]);
  assert.equal(exported.prompt['3'].inputs.steps, 24);
  assert.equal(exported.prompt['3'].inputs.control_after_generate, undefined);

  // Round-trip re-import via parser
  const reparsed = parseComfyUIWorkflow(JSON.stringify(exported.prompt), 'exported_api.json');
  assert.equal(reparsed.record.nodeCount, 2);
  assert.equal(reparsed.record.linkCount, 1);
});

test('SqliteWorkspaceRepository supports atomic persistence, agent sessions, backup round-trip, and clean close', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlens-test-'));
  const repo = new SqliteWorkspaceRepository(tmpDir);
  try {
    await repo.initialize();

    const wfRaw = JSON.stringify({ nodes: [{ id: 1, type: 'KSampler' }], links: [] });
    await repo.saveWorkflow({
      id: 'wf_int_1',
      name: 'Integration Flux Flow',
      description: 'Test workflow',
      fingerprint: 'fp_int_1',
      modelInfo: 'Flux',
      nodeCount: 1,
      linkCount: 0,
      isFavorite: false,
      rawJson: wfRaw,
      extractedMeta: {
        checkpoints: [],
        loras: [],
        controlnets: [],
        samplers: ['KSampler'],
        vaes: [],
        upscalers: [],
        customNodeTypes: [],
        hasInpaint: false,
        hasVideo: false,
        hasFaceRestore: false
      },
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    const fetched = await repo.getWorkflowById('wf_int_1');
    assert.ok(fetched);
    assert.equal(fetched.name, 'Integration Flux Flow');
    assert.ok(fs.existsSync(path.join(tmpDir, 'workflows', 'wf_int_1.json')));

    // Notes + Agent Session persistence
    await repo.saveWorkflowNote('wf_int_1', '# Test Note\nSteps=20');
    assert.equal(await repo.getWorkflowNote('wf_int_1'), '# Test Note\nSteps=20');

    await repo.saveAgentSession('canvas:wf_int_1', [
      { id: 'm1', role: 'user', text: '帮我体检', createdAt: 1 },
      { id: 'm2', role: 'assistant', text: '已体检完成', createdAt: 2 }
    ]);
    const session = await repo.getAgentSession('canvas:wf_int_1');
    assert.ok(session);
    assert.equal(session.messages.length, 2);

    // Backup export + import round-trip
    const backup = await repo.exportFullBackup();
    assert.ok(Array.isArray(backup.workflows));
    assert.equal((backup.workflows as unknown[]).length, 1);
    assert.ok(Array.isArray(backup.agent_sessions));

    await repo.deleteWorkflow('wf_int_1');
    assert.equal(await repo.getWorkflowById('wf_int_1'), null);
    await repo.saveAgentSession('canvas:wf_int_1', []);

    const restored = await repo.importFullBackup(backup);
    assert.equal(restored.importedCount, 1);
    assert.ok(await repo.getWorkflowById('wf_int_1'));
    const restoredSession = await repo.getAgentSession('canvas:wf_int_1');
    assert.equal(restoredSession?.messages.length, 2);

    await assert.rejects(
      () => repo.importFullBackup({ hello: 'not-a-flowlens-backup' }),
      /备份文件格式无效/
    );
  } finally {
    repo.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
