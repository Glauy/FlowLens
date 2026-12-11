/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlowLensAgentHost, FlowLensTraceSink } from '../server/agent/hosts/flowlens/flowLensHost.ts';
import { AgentTraceRecorder } from '../server/agent/hosts/flowlens/observability/traceStore.ts';
import type { IAgentTraceSink } from '../server/agent/hosts/flowlens/observability/traceStore.ts';
import type { AgentTraceRecord } from '../src/lib/backend/traceProtocol.ts';
import {
  getActiveAgentRuntimeId,
  resolveAgentRuntime
} from '../server/agent/hosts/flowlens/runtimeRegistry.ts';
import {
  createFlowLensToolExecution,
  flowLensProductPack,
  FLOWLENS_PACK_ID
} from '../server/agent/packs/flowlens/flowLensPack.ts';
import {
  FlowLensOpenCodeEventProjector,
  createFlowLensPiEventProjector
} from '../server/agent/packs/flowlens/events/eventProjection.ts';
import {
  parseFlowLensStructuredReply,
  projectFlowLensOpenCodeReply,
  projectFlowLensPiResult
} from '../server/agent/packs/flowlens/events/replyProjection.ts';
import { readWorkflowNoteTool } from '../server/agent/packs/flowlens/tools/catalog/workspaceTools.ts';
import type { WorkspaceReadPort } from '../server/agent/packs/flowlens/workspace/workspaceReadPort.ts';

test('FlowLens host maps neutral trace spans and injects a clock', () => {
  const recorded: unknown[] = [];
  const recorder = {
    recordSpanSnapshot(options: unknown) {
      recorded.push(options);
      return `host_span_${recorded.length}`;
    }
  } as unknown as AgentTraceRecorder;

  const host = createFlowLensAgentHost({ trace: recorder, clock: () => 123 });
  assert.equal(host.now?.(), 123);
  assert.ok(host.trace);

  const sink = new FlowLensTraceSink(recorder);
  sink.recordSpan({
    id: 'span_x',
    name: 'tool.lookup',
    kind: 'tool',
    status: 'completed',
    startedAt: 1,
    endedAt: 2,
    attributes: { summary: 'lookup ok', count: 2, nested: { ignored: true } },
    usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 }
  });
  sink.recordSpan({
    id: 'span_child',
    parentId: 'span_x',
    name: 'model.generate',
    kind: 'model',
    status: 'running',
    startedAt: 3,
    attributes: { summary: 'generating' }
  });

  assert.equal(recorded.length, 2);
  const options = recorded[0] as {
    kind: string;
    status: string;
    summary: string;
    startedAt: number;
    endedAt?: number;
    durationMs?: number;
    attributes?: Record<string, unknown>;
    usage?: { totalTokens?: number };
  };
  assert.equal(options.kind, 'tool');
  assert.equal(options.status, 'completed');
  assert.equal(options.summary, 'lookup ok');
  assert.equal(options.startedAt, 1);
  assert.equal(options.endedAt, 2);
  assert.deepEqual(options.attributes, { summary: 'lookup ok', count: 2 });
  assert.equal(options.usage?.totalTokens, 12);

  const child = recorded[1] as {
    kind: string;
    status: string;
    parentSpanId?: string;
    endedAt?: number;
  };
  assert.equal(child.kind, 'llm');
  assert.equal(child.status, 'running');
  assert.equal(child.parentSpanId, 'host_span_1');
  assert.equal(child.endedAt, undefined);
});

test('AgentTraceRecorder publishes through the injected trace sink', () => {
  const traces: AgentTraceRecord[] = [];
  const sink: IAgentTraceSink = {
    onTraceUpsert(trace) {
      traces.push(trace);
    },
    onClear() {
      // no-op
    }
  };

  const recorder = new AgentTraceRecorder({
    traceId: 'trace_sink',
    runtimeId: 'test-runtime',
    profileId: 'default',
    taskType: 'explain_workflow',
    userIntent: 'inspect',
    sink
  });
  recorder.recordSpanSnapshot({
    name: 'tool.lookup',
    kind: 'tool',
    summary: 'lookup',
    startedAt: 10,
    endedAt: 20,
    usage: {
      input: 10,
      output: 5,
      reasoning: 2,
      cache: { read: 3, write: 1 }
    }
  });
  recorder.completeTrace('completed');

  assert.ok(traces.length >= 2);
  assert.equal(traces[0].traceId, 'trace_sink');
  assert.ok(traces.some(trace => trace.spans.some(span => span.name === 'tool.lookup')));
  const latest = traces[traces.length - 1];
  assert.deepEqual(latest.tokenUsage, {
    input: 10,
    output: 5,
    reasoning: 2,
    promptTokens: 10,
    completionTokens: 5,
    totalTokens: 15,
    cache: { read: 3, write: 1 }
  });
});

test('FlowLens product pack exposes identity, prompts and registered tools', () => {
  assert.equal(flowLensProductPack.id, FLOWLENS_PACK_ID);
  assert.equal(flowLensProductPack.promptId, 'pi_copilot_core');
  assert.ok(flowLensProductPack.registeredTools.length >= 8);
  assert.equal(
    flowLensProductPack.tools?.length,
    flowLensProductPack.registeredTools.length
  );
  assert.ok(
    flowLensProductPack.prompts?.some(prompt => prompt.id === 'pi_copilot_core')
  );
});

test('FlowLens tools read workspace data through the injected port only', async () => {
  const calls: string[] = [];
  const workspace: WorkspaceReadPort = {
    async getWorkflowById(id) {
      calls.push(`workflow:${id}`);
      return null;
    },
    async getWorkflowNote(workflowId) {
      calls.push(`note:${workflowId}`);
      return '  injected note  ';
    },
    async listWorkflowTextAssets(workflowId) {
      calls.push(`assets:${workflowId}`);
      return [];
    }
  };

  const result = (await readWorkflowNoteTool.execute(
    {},
    {
      request: {
        requestId: 'req_1',
        taskType: 'explain_workflow',
        workflowId: 'wf_42'
      },
      services: { workspace }
    }
  )) as { hasNote: boolean; noteMarkdown: string };

  assert.deepEqual(calls, ['note:wf_42']);
  assert.equal(result.hasNote, true);
  assert.equal(result.noteMarkdown, 'injected note');
});

test('FlowLens product pack maps neutral agent events to product events', () => {
  assert.deepEqual(
    flowLensProductPack.mapEvent?.({
      type: 'text_delta',
      sessionId: 's1',
      delta: 'hello'
    }),
    [{ type: 'delta_text', payload: { text: 'hello' } }]
  );
  assert.deepEqual(
    flowLensProductPack.mapEvent?.({
      type: 'tool_call',
      sessionId: 's1',
      toolCallId: 't1',
      toolName: 'inspect_workflow_graph'
    }),
    [
      {
        type: 'tool_call',
        payload: {
          toolName: 'inspect_workflow_graph',
          detail: 'inspect_workflow_graph'
        }
      }
    ]
  );
});

test('Pi projector forwards tool calls and suppresses final text', () => {
  const projector = createFlowLensPiEventProjector();
  assert.deepEqual(
    projector.project({
      type: 'tool_call',
      sessionId: 's1',
      toolCallId: 't1',
      toolName: 'compare_workflows'
    }),
    [
      {
        type: 'tool_call',
        toolName: 'compare_workflows',
        detail: 'compare_workflows'
      }
    ]
  );
  assert.deepEqual(
    projector.project({ type: 'text_done', sessionId: 's1', text: '{"action":"final_answer"}' }),
    []
  );
});

test('OpenCode projector owns the JSON gate and terminal state', () => {
  const held = new FlowLensOpenCodeEventProjector();
  assert.deepEqual(
    held.project({
      type: 'text_delta',
      sessionId: 's1',
      delta: '{"action":"final_answer","answer":"ok"}'
    }),
    []
  );
  assert.equal(held.accumulatedText, '{"action":"final_answer","answer":"ok"}');
  assert.deepEqual(held.project({ type: 'completed', sessionId: 's1' }), []);
  assert.equal(held.terminal, 'completed');

  const streamed = new FlowLensOpenCodeEventProjector();
  assert.deepEqual(
    streamed.project({ type: 'text_delta', sessionId: 's1', delta: 'plain text' }),
    [{ type: 'delta_text', text: 'plain text' }]
  );
  assert.equal(streamed.emittedChars, 10);
});

test('FlowLens tools execute through the Core tool executor path', async () => {
  const workspace: WorkspaceReadPort = {
    async getWorkflowById() {
      return null;
    },
    async getWorkflowNote() {
      return 'executor note';
    },
    async listWorkflowTextAssets() {
      return [];
    }
  };
  const { executor } = createFlowLensToolExecution();
  const request = {
    requestId: 'req_exec',
    taskType: 'explain_workflow' as const,
    workflowId: 'wf_exec'
  };

  const execution = await executor.execute('read_workflow_note', {}, {
    metadata: { request, services: { workspace } }
  });
  assert.equal(execution.ok, true);
  assert.equal(
    (execution.result as { noteMarkdown: string }).noteMarkdown,
    'executor note'
  );

  const missing = await executor.execute('missing_tool', {}, { metadata: { request } });
  assert.equal(missing.ok, false);
  assert.match(missing.error || '', /Unknown tool/);
});

test('reply projection owns structured parsing and final Pi/OpenCode events', () => {
  assert.equal(
    parseFlowLensStructuredReply(
      '<think>hidden</think>\n```json\n{"action":"final_answer","answer":"done"}\n```'
    )?.answer,
    'done'
  );

  const openCodeEvents = projectFlowLensOpenCodeReply({
    request: { requestId: 'r1', taskType: 'explain_workflow' },
    text: 'plain reply',
    streamed: false
  });
  assert.deepEqual(openCodeEvents[0], { event: 'delta_text', text: 'plain reply' });
  assert.deepEqual(openCodeEvents.slice(-2), [
    { event: 'stage', stage: 'completed' },
    { event: 'done', requestId: 'r1' }
  ]);

  const pi = projectFlowLensPiResult({
    request: { requestId: 'r2', taskType: 'explain_workflow' },
    finalStep: { action: 'final_answer', answer: 'short answer' },
    artifacts: [],
    observationCount: 1,
    providerId: 'provider',
    model: 'model'
  });
  assert.equal(pi.answerText, 'short answer');
  assert.deepEqual(
    pi.head.filter(event => event.event === 'delta_text'),
    [{ event: 'delta_text', text: 'short answer' }]
  );
  assert.equal(pi.proposal, undefined);
  assert.deepEqual(pi.tail[pi.tail.length - 1], {
    event: 'done',
    requestId: 'r2'
  });
});

test('runtime resolution fails loudly for unknown runtime ids', () => {
  assert.throws(() => resolveAgentRuntime('unknown-runtime'), /Unknown agent runtime/);

  const previous = process.env.AGENT_RUNTIME;
  try {
    process.env.AGENT_RUNTIME = 'not-a-runtime';
    assert.throws(() => getActiveAgentRuntimeId(), /Unknown AGENT_RUNTIME/);
  } finally {
    if (previous === undefined) delete process.env.AGENT_RUNTIME;
    else process.env.AGENT_RUNTIME = previous;
  }
});
