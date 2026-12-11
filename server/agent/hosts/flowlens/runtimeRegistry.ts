/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { OpenCodeAgentAdapter } from './adapters/openCodeAdapter.ts';
import { PiEmbeddedAgentAdapter } from './adapters/piEmbeddedAdapter.ts';
import { PythonProxyAgentAdapter } from './adapters/pythonProxyAdapter.ts';
import type { FlowLensRuntimeId, FlowLensRuntimeAdapter } from './types.ts';

const ADAPTERS: Record<FlowLensRuntimeId, FlowLensRuntimeAdapter> = {
  'pi-embedded': new PiEmbeddedAgentAdapter(),
  opencode: new OpenCodeAgentAdapter(),
  'python-proxy': new PythonProxyAgentAdapter()
};

const DEFAULT_RUNTIME_ID: FlowLensRuntimeId = 'pi-embedded';

function isAgentRuntimeId(value: string): value is FlowLensRuntimeId {
  return Object.prototype.hasOwnProperty.call(ADAPTERS, value);
}

/**
 * Resolve the runtime configured by `AGENT_RUNTIME`.
 *
 * Missing configuration keeps the product default; an explicit but unknown
 * value fails loudly instead of silently switching runtimes.
 */
export function getActiveAgentRuntimeId(): FlowLensRuntimeId {
  const raw = process.env.AGENT_RUNTIME?.trim().toLowerCase();
  if (!raw) return DEFAULT_RUNTIME_ID;
  if (!isAgentRuntimeId(raw)) {
    throw new Error(
      `Unknown AGENT_RUNTIME "${raw}". Expected one of: ${listAllAgentRuntimeIds().join(', ')}`
    );
  }
  return raw;
}

export function resolveAgentRuntime(runtimeId?: string): FlowLensRuntimeAdapter {
  const id = runtimeId?.trim() || getActiveAgentRuntimeId();
  if (!isAgentRuntimeId(id)) {
    throw new Error(
      `Unknown agent runtime "${id}". Expected one of: ${listAllAgentRuntimeIds().join(', ')}`
    );
  }
  return ADAPTERS[id];
}

export function listAllAgentRuntimeIds(): FlowLensRuntimeId[] {
  return Object.keys(ADAPTERS) as FlowLensRuntimeId[];
}
