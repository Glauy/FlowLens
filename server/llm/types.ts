/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type LlmProviderId = 'gemini' | 'deepseek' | 'glm' | 'opencode' | 'openai_compatible';

export type LlmProtocol = 'gemini-sdk' | 'openai-chat' | 'opencode-gateway';

export interface LlmModelOption {
  id: string;
  label: string;
  description?: string;
}

export interface LlmProviderPublicInfo {
  id: LlmProviderId;
  displayName: string;
  protocol: LlmProtocol;
  defaultModel: string;
  models: LlmModelOption[];
  envKeyName: string;
  configured: boolean;
  isDefault: boolean;
}

export interface LlmImageInput {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  base64Data: string;
  name?: string;
}

export interface LlmJsonRequest {
  systemInstruction: string;
  userPrompt: string;
  /** Optional validated multimodal image inputs for vision-capable models */
  images?: LlmImageInput[];
  model?: string;
  /** Stable per-conversation or per-workflow session identifier for gateway routing */
  sessionId?: string;
  /** Optional Gemini Type schema object for native structured output */
  responseSchema?: unknown;
  /** Optional caller AbortSignal to cancel in-flight upstream requests immediately */
  signal?: AbortSignal;
  /** Optional request timeout in milliseconds */
  timeoutMs?: number;
}

export interface LlmTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface LlmJsonResult<T = unknown> {
  data: T;
  providerId: LlmProviderId;
  model: string;
  rawText: string;
  usage?: LlmTokenUsage;
}

export interface LlmClientAdapter {
  readonly providerId: LlmProviderId;
  readonly defaultModel: string;
  isConfigured(): boolean;
  generateJson<T>(request: LlmJsonRequest): Promise<LlmJsonResult<T>>;
}

export type LlmErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_PROVIDER'
  | 'INVALID_REQUEST'
  | 'PERMISSION_DENIED'
  | 'RATE_LIMITED'
  | 'MODEL_NOT_FOUND'
  | 'UPSTREAM_ERROR'
  | 'INVALID_JSON_OUTPUT'
  | 'ABORTED';

export class LlmApiError extends Error {
  readonly statusCode: number;
  readonly code: LlmErrorCode;
  readonly providerId: LlmProviderId;

  constructor(
    message: string,
    options: { statusCode: number; code: LlmErrorCode; providerId: LlmProviderId }
  ) {
    super(message);
    this.name = 'LlmApiError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.providerId = options.providerId;
  }
}

function tryParseJsonCandidate<T>(candidate: string): { ok: true; value: T } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(candidate) as T };
  } catch {
    // Safe fallback: strip trailing commas before closing brackets/braces
    const withoutTrailingCommas = candidate.replace(/,\s*([}\]])/g, '$1');
    try {
      return { ok: true, value: JSON.parse(withoutTrailingCommas) as T };
    } catch {
      return { ok: false };
    }
  }
}

export function extractJsonFromLlmText<T = unknown>(rawText: string, providerId: LlmProviderId): T {
  // Strip optional reasoning model <think>...</think> blocks before parsing JSON
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  if (!cleaned) {
    throw new LlmApiError('模型返回内容为空，无法解析结构化输出。', {
      statusCode: 502,
      code: 'INVALID_JSON_OUTPUT',
      providerId
    });
  }

  // Strip optional markdown code fences if a non-schema provider emits ```json ... ```
  const unfenced = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const direct = tryParseJsonCandidate<T>(unfenced);
  if (direct.ok) return direct.value;

  // Fallback: locate outermost top-level JSON object
  const objStart = unfenced.indexOf('{');
  const objEnd = unfenced.lastIndexOf('}');
  if (objStart !== -1 && objEnd > objStart) {
    const sliced = tryParseJsonCandidate<T>(unfenced.slice(objStart, objEnd + 1));
    if (sliced.ok) return sliced.value;
  }

  throw new LlmApiError('模型输出不是合法 JSON，请重试或切换模型。', {
    statusCode: 502,
    code: 'INVALID_JSON_OUTPUT',
    providerId
  });
}
