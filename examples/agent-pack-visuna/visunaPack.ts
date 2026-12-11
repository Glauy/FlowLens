/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Minimal Visuna product pack.
 *
 * This file exists to prove that Agent Core can be consumed by a second
 * product without importing FlowLens. It is intentionally a small reference
 * implementation, not the final Visuna integration.
 */

import type {
  AgentTool,
  ModelJsonClient,
  OpenAiCompatibleClientOptions,
  PiRuntimeProfile,
  ProductPack,
  PromptProfile
} from '@agent-core/core';
import {
  PiRuntime,
  createOpenAiCompatibleModelClient
} from '@agent-core/core';

export const VISUNA_PACK_ID = 'visuna';

export const VISUNA_SYSTEM_INSTRUCTION = [
  'You are Visuna, a photography concept exploration agent.',
  'Use only the provided tools to inspect references and derive shot lists.',
  'Return a concise final answer with the recommended direction.'
].join('\n');

const lookupBriefTool: AgentTool = {
  name: 'visuna_lookup_brief',
  description: 'Read the current photography brief and constraints.',
  inputSchema: {
    type: 'object',
    properties: {
      briefId: { type: 'string' }
    }
  },
  async execute(input) {
    const record = (input && typeof input === 'object' ? input : {}) as {
      briefId?: string;
    };
    return {
      briefId: record.briefId || 'demo-brief',
      category: 'conceptual-fashion',
      constraints: ['soft key light', 'muted palette', 'editorial framing']
    };
  }
};

const deriveShotsTool: AgentTool = {
  name: 'visuna_derive_shots',
  description: 'Derive a three-angle shot list from the brief.',
  inputSchema: {
    type: 'object',
    properties: {
      direction: { type: 'string' }
    }
  },
  async execute(input) {
    const record = (input && typeof input === 'object' ? input : {}) as {
      direction?: string;
    };
    return {
      direction: record.direction || 'quiet editorial',
      shots: ['full', 'half', 'macro'],
      lighting: 'soft key + negative fill'
    };
  }
};

export const VISUNA_TOOLS: AgentTool[] = [lookupBriefTool, deriveShotsTool];

export const VISUNA_PROMPTS: PromptProfile[] = [
  {
    id: 'visuna_concept_director',
    version: '0.1.0',
    systemInstruction: VISUNA_SYSTEM_INSTRUCTION
  }
];

export const visunaProductPack: ProductPack = {
  id: VISUNA_PACK_ID,
  prompts: VISUNA_PROMPTS,
  tools: VISUNA_TOOLS
};

export function createVisunaPiProfile(options?: {
  tools?: AgentTool[];
  maxSteps?: number;
}): PiRuntimeProfile {
  const tools = new Map(
    (options?.tools || VISUNA_TOOLS).map(tool => [tool.name, tool])
  );
  return {
    maxSteps: options?.maxSteps ?? 2,
    allowToolCalls: true,
    responseSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        toolName: { type: 'string' },
        toolInput: { type: 'object' },
        answer: { type: 'string' }
      }
    },
    buildStepContext: ({ step, maxSteps, baseContext, observations }) => ({
      ...baseContext,
      step,
      maxSteps,
      toolCatalog: Array.from(tools.keys()),
      observations
    }),
    async executeTool({ toolName, toolInput }) {
      const tool = tools.get(toolName);
      if (!tool) {
        return {
          ok: false,
          result: { error: `Unknown Visuna tool: ${toolName}` }
        };
      }
      return { ok: true, result: await tool.execute(toolInput, {}) };
    }
  };
}

export function createVisunaPiRuntime(
  model: ModelJsonClient,
  options?: { maxSteps?: number; tools?: AgentTool[] }
): PiRuntime {
  return new PiRuntime({
    model,
    profile: createVisunaPiProfile(options),
    defaultModel: 'visuna-default',
    maxSteps: options?.maxSteps ?? 2
  });
}

export function createVisunaModelClient(
  options: Omit<OpenAiCompatibleClientOptions, 'defaultModel'> & {
    defaultModel?: string;
  }
): ModelJsonClient {
  return createOpenAiCompatibleModelClient({
    ...options,
    defaultModel: options.defaultModel || 'visuna-default'
  });
}

