/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Map neutral Core token usage to the FlowLens trace protocol.
 *
 * Core and FlowLens intentionally own separate DTOs; this host adapter keeps
 * the field mapping in one place instead of relying on structural coincidence.
 */

import type { AgentTokenUsage } from '@agent-core/core';
import type { TraceTokenUsage } from '../../../../../src/lib/backend/traceProtocol.ts';

export function toTraceTokenUsage(
  usage: AgentTokenUsage | undefined
): TraceTokenUsage | undefined {
  if (!usage) return undefined;

  const mapped: TraceTokenUsage = {};
  if (usage.input !== undefined) mapped.input = usage.input;
  if (usage.output !== undefined) mapped.output = usage.output;
  if (usage.reasoning !== undefined) mapped.reasoning = usage.reasoning;
  if (usage.promptTokens !== undefined) mapped.promptTokens = usage.promptTokens;
  if (usage.completionTokens !== undefined) mapped.completionTokens = usage.completionTokens;
  if (usage.totalTokens !== undefined) mapped.totalTokens = usage.totalTokens;
  if (usage.cache) {
    mapped.cache = {
      ...(usage.cache.read !== undefined ? { read: usage.cache.read } : {}),
      ...(usage.cache.write !== undefined ? { write: usage.cache.write } : {})
    };
  }

  return Object.keys(mapped).length > 0 ? mapped : undefined;
}
