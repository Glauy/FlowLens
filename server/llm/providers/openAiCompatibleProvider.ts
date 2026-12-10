/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  extractJsonFromLlmText,
  LlmApiError
} from '../types.ts';
import type {
  LlmClientAdapter,
  LlmJsonRequest,
  LlmJsonResult,
  LlmProviderId
} from '../types.ts';

import { validateSafeRemoteHttpUrl } from '../../config/urlSafety.ts';

export interface OpenAiCompatibleConfig {
  providerId: Exclude<LlmProviderId, 'gemini'>;
  displayName: string;
  baseUrlEnv: string;
  defaultBaseUrl: string;
  apiKeyEnv: string;
  defaultModel: string;
  allowedModels: string[];
}

function validateSafeUpstreamBaseUrl(rawUrl: string, providerId: LlmProviderId): string {
  const checked = validateSafeRemoteHttpUrl(rawUrl, { allowPrivateHost: false });
  if (!checked.ok || !checked.normalizedUrl) {
    throw new LlmApiError(
      `服务端环境变量中的 ${providerId} 接口地址不合规：${checked.reason || '地址无效'}。`,
      {
        statusCode: 400,
        code: 'INVALID_REQUEST',
        providerId
      }
    );
  }
  return checked.normalizedUrl;
}

export class OpenAiCompatibleProviderAdapter implements LlmClientAdapter {
  readonly providerId: Exclude<LlmProviderId, 'gemini'>;
  readonly defaultModel: string;
  private readonly config: OpenAiCompatibleConfig;

  constructor(config: OpenAiCompatibleConfig, overrideModel?: string) {
    this.config = config;
    this.providerId = config.providerId;
    this.defaultModel = (overrideModel || '').trim() || config.defaultModel;
  }

  private getApiKey(): string {
    const raw = (process.env[this.config.apiKeyEnv] || '').trim();
    if (!raw || /^(\d+|xx+|oo+|test|none|null|undefined)$/i.test(raw) || raw.length < 6) {
      return '';
    }
    return raw;
  }

  private getBaseUrl(): string {
    const envUrl = (process.env[this.config.baseUrlEnv] || '').trim();
    if (envUrl) {
      try {
        const parsed = new URL(envUrl);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return envUrl;
        }
      } catch {
        // Ignore non-URL placeholder
      }
    }
    return this.config.defaultBaseUrl;
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey() && this.getBaseUrl());
  }

  async generateJson<T>(request: LlmJsonRequest): Promise<LlmJsonResult<T>> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new LlmApiError(
        `未配置 ${this.config.displayName} 所需的环境变量 ${this.config.apiKeyEnv}，请在 Settings > Secrets 添加或切换至 Gemini。`,
        {
          statusCode: 503,
          code: 'MISSING_API_KEY',
          providerId: this.providerId
        }
      );
    }

    const baseUrlRaw = this.getBaseUrl();
    if (!baseUrlRaw) {
      throw new LlmApiError(
        `未配置 ${this.config.displayName} 接口地址 (${this.config.baseUrlEnv})。`,
        {
          statusCode: 503,
          code: 'MISSING_API_KEY',
          providerId: this.providerId
        }
      );
    }

    const safeBaseUrl = validateSafeUpstreamBaseUrl(baseUrlRaw, this.providerId);
    const requestedModel = (request.model || '').trim();
    const model =
      this.config.providerId === 'openai_compatible'
        ? requestedModel || this.defaultModel
        : requestedModel && this.config.allowedModels.includes(requestedModel)
        ? requestedModel
        : this.defaultModel;

    const endpoint = safeBaseUrl.endsWith('/chat/completions')
      ? safeBaseUrl
      : `${safeBaseUrl}/chat/completions`;

    const isReasoningModel = /reasoner|\br1\b|\bo1\b|\bo3\b/i.test(model);
    const timeoutMs = request.timeoutMs ?? 55_000;
    let jsonRetries = 0;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (request.signal?.aborted) {
        throw new LlmApiError('请求已中止', {
          statusCode: 499,
          code: 'ABORTED',
          providerId: this.providerId
        });
      }

      const controller = new AbortController();
      const onCallerAbort = () => controller.abort();
      request.signal?.addEventListener('abort', onCallerAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const userContent =
          request.images && request.images.length > 0
            ? [
                { type: 'text', text: request.userPrompt },
                ...request.images.map(img => ({
                  type: 'image_url',
                  image_url: { url: `data:${img.mimeType};base64,${img.base64Data}` }
                }))
              ]
            : request.userPrompt;

        const payloadBody: Record<string, unknown> = {
          model,
          messages: [
            { role: 'system', content: request.systemInstruction },
            { role: 'user', content: userContent }
          ]
        };
        if (!isReasoningModel) {
          payloadBody.temperature = 0.1;
          payloadBody.response_format = { type: 'json_object' };
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify(payloadBody),
          signal: controller.signal
        });

        const bodyText = await response.text();
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            throw new LlmApiError(
              `${this.config.displayName} 鉴权失败（${response.status}），请检查 ${this.config.apiKeyEnv} 是否正确。`,
              { statusCode: 403, code: 'PERMISSION_DENIED', providerId: this.providerId }
            );
          }
          if (
            (response.status === 429 || response.status === 502 || response.status === 503) &&
            attempt < 2
          ) {
            await new Promise(resolve => setTimeout(resolve, 600 * Math.pow(2, attempt)));
            continue;
          }
          if (response.status === 429) {
            throw new LlmApiError(
              `${this.config.displayName} 触发限流或配额不足（429），请稍后重试。`,
              { statusCode: 429, code: 'RATE_LIMITED', providerId: this.providerId }
            );
          }
          throw new LlmApiError(
            `${this.config.displayName} 请求失败 (${response.status}): ${bodyText.slice(0, 180)}`,
            { statusCode: 502, code: 'UPSTREAM_ERROR', providerId: this.providerId }
          );
        }

        const parsed = JSON.parse(bodyText) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
          };
        };
        const rawText = (parsed.choices?.[0]?.message?.content || '').trim();
        const data = extractJsonFromLlmText<T>(rawText, this.providerId);
        const usage = parsed.usage
          ? {
              promptTokens:
                typeof parsed.usage.prompt_tokens === 'number'
                  ? parsed.usage.prompt_tokens
                  : undefined,
              completionTokens:
                typeof parsed.usage.completion_tokens === 'number'
                  ? parsed.usage.completion_tokens
                  : undefined,
              totalTokens:
                typeof parsed.usage.total_tokens === 'number'
                  ? parsed.usage.total_tokens
                  : undefined
            }
          : undefined;

        return {
          data,
          providerId: this.providerId,
          model,
          rawText,
          ...(usage ? { usage } : {})
        };
      } catch (err: unknown) {
        if (request.signal?.aborted) {
          throw new LlmApiError('请求已中止', {
            statusCode: 499,
            code: 'ABORTED',
            providerId: this.providerId
          });
        }
        if (err instanceof LlmApiError && err.code === 'INVALID_JSON_OUTPUT') {
          if (jsonRetries < 1 && attempt < 2) {
            jsonRetries += 1;
            await new Promise(resolve => setTimeout(resolve, 350));
            continue;
          }
          throw err;
        }
        if (err instanceof LlmApiError) throw err;

        const isAbortTimeout =
          err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
        if (!isAbortTimeout && attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 600 * Math.pow(2, attempt)));
          continue;
        }
        const msg = isAbortTimeout
          ? `请求超时（>${Math.round(timeoutMs / 1000)}s）`
          : err instanceof Error
          ? err.message
          : '网络请求失败';
        throw new LlmApiError(`${this.config.displayName} 调用异常：${msg}`, {
          statusCode: isAbortTimeout ? 504 : 502,
          code: 'UPSTREAM_ERROR',
          providerId: this.providerId
        });
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onCallerAbort);
      }
    }

    throw new LlmApiError(`${this.config.displayName} 调用失败，请稍后重试。`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      providerId: this.providerId
    });
  }
}
