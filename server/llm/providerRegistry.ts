/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GeminiProviderAdapter } from './providers/geminiProvider.ts';
import {
  OpenAiCompatibleProviderAdapter,
  type OpenAiCompatibleConfig
} from './providers/openAiCompatibleProvider.ts';
import { OpenCodeProviderAdapter } from './providers/openCodeProvider.ts';
import {
  LlmApiError,
  type LlmClientAdapter,
  type LlmModelOption,
  type LlmProtocol,
  type LlmProviderId,
  type LlmProviderPublicInfo
} from './types.ts';

interface ProviderEntry {
  id: LlmProviderId;
  displayName: string;
  protocol: LlmProtocol;
  envKeyName: string;
  models: LlmModelOption[];
  createAdapter: (overrideDefaultModel?: string) => LlmClientAdapter;
}

const DEEPSEEK_CONFIG: OpenAiCompatibleConfig = {
  providerId: 'deepseek',
  displayName: 'DeepSeek',
  baseUrlEnv: 'DEEPSEEK_BASE_URL',
  defaultBaseUrl: 'https://api.deepseek.com/v1',
  apiKeyEnv: 'DEEPSEEK_API_KEY',
  defaultModel: 'deepseek-flash',
  allowedModels: ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner']
};

const GLM_CONFIG: OpenAiCompatibleConfig = {
  providerId: 'glm',
  displayName: '智谱 GLM',
  baseUrlEnv: 'GLM_BASE_URL',
  defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  apiKeyEnv: 'GLM_API_KEY',
  defaultModel: 'glm-5.3',
  allowedModels: [
    'glm-5.3',
    'glm-5.3-flash',
    'glm-5.3-flashx',
    'glm-4.6v',
    'glm-4.5',
    'glm-4-plus',
    'glm-4-flash'
  ]
};

const OPENAI_COMPATIBLE_CONFIG: OpenAiCompatibleConfig = {
  providerId: 'openai_compatible',
  displayName: 'OpenAI 兼容接口',
  baseUrlEnv: 'LLM_BASE_URL',
  defaultBaseUrl: 'https://api.openai.com/v1',
  apiKeyEnv: 'LLM_API_KEY',
  defaultModel: 'gpt-4o-mini',
  allowedModels: []
};

const PROVIDERS: Record<LlmProviderId, ProviderEntry> = {
  gemini: {
    id: 'gemini',
    displayName: 'Google Gemini (默认)',
    protocol: 'gemini-sdk',
    envKeyName: 'GEMINI_API_KEY',
    models: [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (默认)', description: '快速结构化理解' },
      { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', description: '超低延迟轻量分析' }
    ],
    createAdapter: overrideModel => new GeminiProviderAdapter(overrideModel)
  },
  deepseek: {
    id: 'deepseek',
    displayName: 'DeepSeek',
    protocol: 'openai-chat',
    envKeyName: 'DEEPSEEK_API_KEY',
    models: [
      { id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash (默认)', description: '1M 上下文 · 轻量高速' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro (deepseek-v4-pro)', description: '旗舰深度推理' },
      { id: 'deepseek-chat', label: 'DeepSeek V3 Chat (deepseek-chat)' },
      { id: 'deepseek-reasoner', label: 'DeepSeek R1 (deepseek-reasoner)' }
    ],
    createAdapter: overrideModel => new OpenAiCompatibleProviderAdapter(DEEPSEEK_CONFIG, overrideModel)
  },
  glm: {
    id: 'glm',
    displayName: '智谱 GLM',
    protocol: 'openai-chat',
    envKeyName: 'GLM_API_KEY',
    models: [
      { id: 'glm-5.3', label: '智谱 GLM-5.3 (默认)', description: '1M 上下文 · 工程推理旗舰' },
      { id: 'glm-5.3-flash', label: '智谱 GLM-5.3 Flash (glm-5.3-flash)', description: '高速低延迟' },
      { id: 'glm-5.3-flashx', label: '智谱 GLM-5.3 FlashX (glm-5.3-flashx)' },
      { id: 'glm-4.6v', label: '智谱 GLM-4.6V (视觉多模态)' }
    ],
    createAdapter: overrideModel => new OpenAiCompatibleProviderAdapter(GLM_CONFIG, overrideModel)
  },
  opencode: {
    id: 'opencode',
    displayName: 'OpenCode (DeepSeek / GLM)',
    protocol: 'opencode-gateway',
    envKeyName: 'OPENCODE_API_KEY',
    models: [
      {
        id: 'deepseek-v4.1-flash',
        label: 'DeepSeek V4.1 Flash (deepseek-v4.1-flash)',
        description: 'OpenCode Go 主力高速模型 · 1M 上下文'
      },
      {
        id: 'glm-5.3',
        label: '智谱 GLM-5.3 (glm-5.3)',
        description: 'OpenCode Go 架构与复杂推理'
      },
      {
        id: 'glm-5.3-flash',
        label: '智谱 GLM-5.3 Flash (glm-5.3-flash)',
        description: 'OpenCode Go 轻量极速版'
      },
      {
        id: 'deepseek-v4-pro',
        label: 'DeepSeek V4 Pro (deepseek-v4-pro)',
        description: 'OpenCode Go 深度推理旗舰'
      }
    ],
    createAdapter: overrideModel => new OpenCodeProviderAdapter(overrideModel)
  },
  openai_compatible: {
    id: 'openai_compatible',
    displayName: '自定义 OpenAI 兼容',
    protocol: 'openai-chat',
    envKeyName: 'LLM_API_KEY',
    models: [
      {
        id: sanitizeEnvModel(process.env.LLM_MODEL) || 'gpt-4o-mini',
        label: sanitizeEnvModel(process.env.LLM_MODEL) || '自定义模型 (LLM_MODEL)'
      }
    ],
    createAdapter: overrideModel =>
      new OpenAiCompatibleProviderAdapter(
        OPENAI_COMPATIBLE_CONFIG,
        overrideModel || sanitizeEnvModel(process.env.LLM_MODEL)
      )
  }
};

function sanitizeEnvModel(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length < 3 || /^(\d+|xx+|oo+|test|none|null|undefined)$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function getDefaultProviderId(): LlmProviderId {
  const raw = (process.env.LLM_PROVIDER || 'gemini').trim().toLowerCase();
  if (
    raw === 'deepseek' ||
    raw === 'glm' ||
    raw === 'opencode' ||
    raw === 'openai_compatible' ||
    raw === 'gemini'
  ) {
    return raw;
  }
  return 'gemini';
}

export function resolveLlmAdapter(requestedProviderId?: string): LlmClientAdapter {
  const defaultId = getDefaultProviderId();
  const targetId = (requestedProviderId || defaultId).trim().toLowerCase() as LlmProviderId;
  const entry = PROVIDERS[targetId];
  if (!entry) {
    throw new LlmApiError(`不支持的模型提供方 "${requestedProviderId}"。`, {
      statusCode: 400,
      code: 'INVALID_PROVIDER',
      providerId: defaultId
    });
  }
  const envDefaultModel = targetId === defaultId ? sanitizeEnvModel(process.env.LLM_MODEL) || undefined : undefined;
  return entry.createAdapter(envDefaultModel);
}

export function listLlmProvidersPublicInfo(): {
  defaultProviderId: LlmProviderId;
  providers: LlmProviderPublicInfo[];
} {
  const defaultProviderId = getDefaultProviderId();
  const providers: LlmProviderPublicInfo[] = (Object.keys(PROVIDERS) as LlmProviderId[]).map(id => {
    const entry = PROVIDERS[id];
    const adapter = entry.createAdapter(
      id === defaultProviderId ? sanitizeEnvModel(process.env.LLM_MODEL) || undefined : undefined
    );
    return {
      id: entry.id,
      displayName: entry.displayName,
      protocol: entry.protocol,
      defaultModel: adapter.defaultModel,
      models: entry.models,
      envKeyName: entry.envKeyName,
      configured: adapter.isConfigured(),
      isDefault: id === defaultProviderId
    };
  });

  return { defaultProviderId, providers };
}
