/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { OpenCodeAgentAdapter } from './adapters/openCodeAdapter.ts';
import { PiEmbeddedAgentAdapter } from './adapters/piEmbeddedAdapter.ts';
import { PythonProxyAgentAdapter } from './adapters/pythonProxyAdapter.ts';
import type { AgentRuntimeId, IAgentRuntimeAdapter } from './types.ts';

const ADAPTERS: Record<AgentRuntimeId, IAgentRuntimeAdapter> = {
  'pi-embedded': new PiEmbeddedAgentAdapter(),
  opencode: new OpenCodeAgentAdapter(),
  'python-proxy': new PythonProxyAgentAdapter()
};

export function getActiveAgentRuntimeId(): AgentRuntimeId {
  const raw = (process.env.AGENT_RUNTIME || 'pi-embedded').trim().toLowerCase();
  if (raw === 'opencode' || raw === 'python-proxy' || raw === 'pi-embedded') {
    return raw;
  }
  return 'pi-embedded';
}

export function resolveAgentRuntime(runtimeId?: string): IAgentRuntimeAdapter {
  const id = (runtimeId || getActiveAgentRuntimeId()) as AgentRuntimeId;
  return ADAPTERS[id] || ADAPTERS['pi-embedded'];
}

export function listAllAgentRuntimeIds(): AgentRuntimeId[] {
  return Object.keys(ADAPTERS) as AgentRuntimeId[];
}
