/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadComfyKnowledge } from '../server/agent/hosts/flowlens/knowledgeLoader.ts';
import { handleModifyWorkflow } from '../server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts';
import type { ResolvedWorkflowGraphContext } from '../server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts';
import type { BackendStreamEvent } from '../src/lib/backend/protocol.ts';
import type { ComfyWorkflowRaw } from '../src/types/workflow.ts';

const knowledge = loadComfyKnowledge();
const emptyRaw: ComfyWorkflowRaw = {
  last_node_id: 0,
  last_link_id: 0,
  nodes: [],
  links: [],
  groups: [],
  version: 0.4
};

function request(intent: string, workflowOverride?: { modelId?: string; task?: string }) {
  return {
    requestId: 'req_blank',
    taskType: 'modify_workflow' as const,
    userIntent: intent,
    ...(workflowOverride ? { workflowOverride } : {})
  };
}

function context(): ResolvedWorkflowGraphContext {
  return {
    targetWfId: 'wf_blank',
    targetWfName: '空白画布',
    targetModelInfo: 'Universal',
    targetRaw: emptyRaw,
    targetSnapshot: {
      workflowId: 'wf_blank',
      workflowName: '空白画布',
      modelInfo: 'Universal',
      nodes: [],
      links: [],
      groups: []
    } as unknown as ResolvedWorkflowGraphContext['targetSnapshot'],
    linkedAssetCount: 0
  };
}

test('blank canvas modification compiles a supported model through the knowledge catalog', () => {
  const intent = '搭建 Z-Image 文生图工作流';
  const events = handleModifyWorkflow(request(intent), context(), intent, {
    knowledge
  });
  const proposal = events.find(
    (event): event is Extract<BackendStreamEvent, { event: 'proposal' }> =>
      event.event === 'proposal'
  );
  assert.ok(proposal);
  const action = proposal.actions.find(item => item.type === 'MODIFY_WORKFLOW_GRAPH');
  assert.ok(action && action.type === 'MODIFY_WORKFLOW_GRAPH');
  assert.equal(action.patchedRaw.nodes.length, 10);
  const types = action.patchedRaw.nodes.map(node => node.type);
  assert.ok(types.includes('UNETLoader'));
  assert.ok(types.includes('CLIPLoader'));
  assert.ok(types.includes('ModelSamplingAuraFlow'));
  assert.ok(types.includes('EmptySD3LatentImage'));
});

test('blank canvas modification rejects a model that is not in the knowledge catalog', () => {
  const intent = '搭建 MiniMax H3 文生图工作流';
  const events = handleModifyWorkflow(request(intent), context(), intent, {
    knowledge
  });
  const error = events.find(event => event.event === 'error');
  assert.ok(error && error.event === 'error');
  assert.equal(error.code, 'UNSUPPORTED_MODEL');
  assert.equal(events.some(event => event.event === 'proposal'), false);
});

test('blank canvas modification rejects an empty instruction', () => {
  const events = handleModifyWorkflow(request('   '), context(), '   ', {
    knowledge
  });
  const error = events.find(event => event.event === 'error');
  assert.ok(error && error.event === 'error');
  assert.equal(error.code, 'INTENT_REQUIRED');
  assert.equal(events.some(event => event.event === 'proposal'), false);
});

test('blank canvas modification honors canonical retry hints', () => {
  const intent = '创建一个工作流';
  const events = handleModifyWorkflow(
    request(intent, { modelId: 'z-image-turbo', task: 't2i' }),
    context(),
    intent,
    { knowledge }
  );
  const proposal = events.find(event => event.event === 'proposal');
  assert.ok(proposal);
  assert.equal(events.some(event => event.event === 'error'), false);
});
