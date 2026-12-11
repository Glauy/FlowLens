/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens host wiring for Agent Core.
 *
 * The core only knows `AgentHost`/`TraceSink`; this module translates those
 * neutral spans into FlowLens Trace records and supplies a clock.
 */

import type { AgentHost, TraceSink, TraceSpan } from '@agent-core/core';
import type { TraceSpanKind } from '../../../../src/lib/backend/traceProtocol.ts';
import type { AgentTraceRecorder } from './observability/traceStore.ts';
import { toTraceTokenUsage } from './observability/traceUsage.ts';

const TRACE_KIND_ALIASES: Record<string, TraceSpanKind> = {
  request: 'request',
  agent: 'request',
  session: 'request',
  router: 'router',
  route: 'router',
  skill: 'skill',
  tool: 'tool',
  function: 'tool',
  prompt: 'prompt',
  llm: 'llm',
  model: 'llm',
  proposal: 'proposal',
  sse: 'sse',
  stream: 'sse'
};

function normalizeKind(kind: string | undefined): TraceSpanKind {
  if (!kind) return 'tool';
  return TRACE_KIND_ALIASES[kind] ?? 'tool';
}

function normalizeAttributes(
  attributes: Record<string, unknown> | undefined
): Record<string, string | number | boolean | null> | undefined {
  if (!attributes) return undefined;
  const normalized: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (value === null) {
      normalized[key] = null;
    } else if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      normalized[key] = value;
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

export class FlowLensTraceSink implements TraceSink {
  private readonly hostSpanIds = new Map<string, string>();

  constructor(private readonly recorder: AgentTraceRecorder) {}

  recordSpan(span: TraceSpan): void {
    const summary =
      typeof span.attributes?.summary === 'string'
        ? span.attributes.summary
        : span.name;
    const parentSpanId = span.parentId
      ? this.hostSpanIds.get(span.parentId)
      : undefined;
    const status =
      span.status === 'error'
        ? 'error'
        : span.status === 'running'
        ? 'running'
        : 'completed';

    const hostSpanId = this.recorder.recordSpanSnapshot({
      name: span.name,
      label:
        typeof span.attributes?.label === 'string'
          ? span.attributes.label
          : span.name,
      kind: normalizeKind(span.kind),
      status,
      summary,
      ...(parentSpanId ? { parentSpanId } : {}),
      startedAt: span.startedAt,
      ...(span.endedAt !== undefined ? { endedAt: span.endedAt } : {}),
      attributes: normalizeAttributes(span.attributes),
      ...(span.input !== undefined ? { input: span.input } : {}),
      ...(span.output !== undefined ? { output: span.output } : {}),
      ...(span.error ? { error: span.error } : {}),
      ...(span.usage ? { usage: toTraceTokenUsage(span.usage) } : {})
    });
    this.hostSpanIds.set(span.id, hostSpanId);
  }
}

export interface FlowLensAgentHostOptions {
  trace?: AgentTraceRecorder;
  clock?: () => number;
}

export function createFlowLensAgentHost(options: FlowLensAgentHostOptions = {}): AgentHost {
  return {
    ...(options.trace ? { trace: new FlowLensTraceSink(options.trace) } : {}),
    ...(options.clock ? { now: options.clock } : {})
  };
}

