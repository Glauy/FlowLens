/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Minimal OpenAI-compatible chat-completions model client.
 *
 * This is intentionally generic: base URL, key, model and fetch are injected
 * by the host. It is useful for Visuna, local gateways and other products that
 * do not want a vendor SDK.
 */

import type {
  ModelJsonClient,
  ModelJsonRequest,
  ModelJsonResult
} from '../contracts/model.ts';

export interface OpenAiCompatibleClientOptions {
  baseUrl: string;
  apiKey?: string;
  defaultModel?: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function stripJsonFences(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseJsonText(text: string): unknown {
  const cleaned = stripJsonFences(text);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Model response is not valid JSON');
  }
}

export class OpenAiCompatibleModelClient implements ModelJsonClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly defaultModel: string;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: OpenAiCompatibleClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel || 'default';
    this.headers = options.headers || {};
    this.fetchImpl = options.fetchImpl || fetch;
    const timeout = Number(options.timeoutMs ?? 120_000);
    this.timeoutMs =
      Number.isFinite(timeout) && timeout > 1000
        ? Math.min(timeout, 10 * 60 * 1000)
        : 120_000;
  }

  async generateJson<T = unknown>(request: ModelJsonRequest): Promise<ModelJsonResult<T>> {
    const model = request.model || this.defaultModel;
    const images = request.images || [];
    const userContent =
      images.length > 0
        ? [
            { type: 'text' as const, text: request.userPrompt },
            ...images.map(image => ({
              type: 'image_url' as const,
              image_url: {
                url: `data:${image.mimeType};base64,${image.dataBase64}`
              }
            }))
          ]
        : request.userPrompt;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort(request.signal?.reason);
    if (request.signal) {
      if (request.signal.aborted) controller.abort(request.signal.reason);
      else request.signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
          ...this.headers
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: request.systemInstruction },
            { role: 'user', content: userContent }
          ],
          ...(request.responseSchema ? { response_format: { type: 'json_object' } } : {}),
          stream: false
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        const body = (await response.text().catch(() => '')).trim().slice(0, 300);
        throw new Error(`Model API ${response.status}${body ? `: ${body}` : ''}`);
      }

      const payload = (await response.json()) as ChatCompletionResponse;
      const rawText = payload.choices?.[0]?.message?.content || '';
      if (!rawText.trim()) {
        throw new Error('Model response is empty');
      }

      return {
        data: parseJsonText(rawText) as T,
        providerId: 'openai-compatible',
        model,
        rawText,
        ...(payload.usage
          ? {
              usage: {
                promptTokens: payload.usage.prompt_tokens,
                completionTokens: payload.usage.completion_tokens,
                totalTokens: payload.usage.total_tokens
              }
            }
          : {})
      };
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
    }
  }
}

export function createOpenAiCompatibleModelClient(
  options: OpenAiCompatibleClientOptions
): ModelJsonClient {
  return new OpenAiCompatibleModelClient(options);
}
