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
  LlmJsonResult
} from '../types.ts';

const OPENCODE_ALLOWED_MODELS = [
  'deepseek-v4.1-flash',
  'glm-5.3',
  'glm-5.4',
  'glm-5.3-flash',
  'deepseek-v4-pro',
  'deepseek-v4.1-flash-free',
  'glm-5.3-flash-free',
  'deepseek-chat',
  'deepseek-reasoner',
  'glm-4.5',
  'glm-4-plus'
];

import { validateSafeRemoteHttpUrl } from '../../config/urlSafety.ts';

const SAFE_MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._:/-]{1,80}$/i;

function validateSafeRemoteUrl(rawUrl: string, envName: string): string {
  const checked = validateSafeRemoteHttpUrl(rawUrl, { allowPrivateHost: false });
  if (!checked.ok || !checked.normalizedUrl) {
    throw new LlmApiError(
      `服务端环境变量 ${envName} 中的 OpenCode 接口地址不合规：${checked.reason || '地址无效'}。`,
      {
        statusCode: 400,
        code: 'INVALID_REQUEST',
        providerId: 'opencode'
      }
    );
  }
  return checked.normalizedUrl;
}

function mapOpenCodeSubModelProvider(model: string): { providerID: string; modelID: string } {
  const lower = model.toLowerCase();
  if (lower.startsWith('glm')) {
    return { providerID: 'zhipuai', modelID: model };
  }
  return { providerID: 'deepseek', modelID: model };
}

/**
 * OpenCode Server LLM Provider Adapter.
 * Supports two server-side configurations:
 * 1) OPENCODE_API_KEY (+ optional OPENCODE_BASE_URL, default https://opencode.ai/inference/go/openai/v1 for OpenCode Go)
 * 2) OPENCODE_SERVER_URL pointing to a hosted/remote `opencode serve` session endpoint
 * Exposes DeepSeek & GLM models managed strictly on the server.
 */
export class OpenCodeProviderAdapter implements LlmClientAdapter {
  readonly providerId = 'opencode' as const;
  readonly defaultModel: string;

  constructor(overrideModel?: string) {
    const rawEnvModel = (process.env.OPENCODE_MODEL || '').trim();
    const envModel =
      rawEnvModel && !/^(\d+|xx+|oo+|test|none|null|undefined)$/i.test(rawEnvModel) && rawEnvModel.length >= 4
        ? rawEnvModel
        : '';
    const candidate = (overrideModel || envModel || 'deepseek-v4.1-flash').trim();
    this.defaultModel =
      OPENCODE_ALLOWED_MODELS.includes(candidate) || SAFE_MODEL_ID_PATTERN.test(candidate)
        ? candidate
        : 'deepseek-v4.1-flash';
  }

  private getApiKey(): string {
    const raw = (process.env.OPENCODE_API_KEY || '').trim();
    if (!raw || raw === 'MY_OPENCODE_API_KEY' || /^(\d+|xx+|oo+|test|none|null)$/i.test(raw)) {
      return '';
    }
    return raw;
  }

  private getGatewayBaseUrl(): string {
    const raw = (process.env.OPENCODE_BASE_URL || '').trim();
    if (raw) {
      try {
        const parsed = new URL(raw);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return raw;
        }
      } catch {
        // Fall through to official Go endpoint when env contains non-URL placeholder
      }
    }
    return 'https://opencode.ai/inference/go/openai/v1';
  }

  private getOpenCodeServerUrl(): string {
    const raw = (process.env.OPENCODE_SERVER_URL || '').trim();
    if (!raw) return '';
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? raw : '';
    } catch {
      return '';
    }
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey() || this.getOpenCodeServerUrl());
  }

  private async postGatewayCompletions(
    baseUrl: string,
    apiKey: string,
    model: string,
    request: LlmJsonRequest,
    signal: AbortSignal
  ): Promise<{ ok: boolean; status: number; bodyText: string }> {
    const safeBaseUrl = validateSafeRemoteUrl(baseUrl, 'OPENCODE_BASE_URL');
    const endpoint = safeBaseUrl.endsWith('/chat/completions')
      ? safeBaseUrl
      : `${safeBaseUrl}/chat/completions`;
    const sessionId =
      (request.sessionId || '').trim() ||
      `flowlens_sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const isReasoningModel = /reasoner|\br1\b|\bo1\b|\bo3\b/i.test(model);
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
        Authorization: `Bearer ${apiKey}`,
        'x-opencode-session': sessionId
      },
      body: JSON.stringify(payloadBody),
      signal
    });

    const bodyText = await response.text();
    return { ok: response.ok, status: response.status, bodyText };
  }

  async generateJson<T>(request: LlmJsonRequest): Promise<LlmJsonResult<T>> {
    const apiKey = this.getApiKey();
    const serveUrl = this.getOpenCodeServerUrl();
    const requestedModel = (request.model || '').trim();
    const model =
      requestedModel &&
      (OPENCODE_ALLOWED_MODELS.includes(requestedModel) || SAFE_MODEL_ID_PATTERN.test(requestedModel))
        ? requestedModel
        : this.defaultModel;

    if (!apiKey && !serveUrl) {
      throw new LlmApiError(
        '未配置 OpenCode 服务端密钥（OPENCODE_API_KEY）或服务端地址（OPENCODE_SERVER_URL），请在 Settings > Secrets 中添加。',
        {
          statusCode: 503,
          code: 'MISSING_API_KEY',
          providerId: 'opencode'
        }
      );
    }

    const timeoutMs = request.timeoutMs ?? 55_000;
    let jsonRetries = 0;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (request.signal?.aborted) {
        throw new LlmApiError('请求已中止', {
          statusCode: 499,
          code: 'ABORTED',
          providerId: 'opencode'
        });
      }

      const controller = new AbortController();
      const onCallerAbort = () => controller.abort();
      request.signal?.addEventListener('abort', onCallerAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        // Mode A: Hosted `opencode serve` instance (when OPENCODE_SERVER_URL is set without gateway key)
        if (!apiKey && serveUrl) {
          const safeServeUrl = validateSafeRemoteUrl(serveUrl, 'OPENCODE_SERVER_URL');
          const sessionRes = await fetch(`${safeServeUrl}/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: `flowlens_llm_${Date.now()}` }),
            signal: controller.signal
          });
          if (!sessionRes.ok) {
            throw new LlmApiError(`OpenCode 服务端创建会话失败 (${sessionRes.status})`, {
              statusCode: 502,
              code: 'UPSTREAM_ERROR',
              providerId: 'opencode'
            });
          }
          const sessionJson = (await sessionRes.json()) as { id?: string };
          if (!sessionJson.id) {
            throw new LlmApiError('OpenCode 服务端未返回有效 session.id', {
              statusCode: 502,
              code: 'UPSTREAM_ERROR',
              providerId: 'opencode'
            });
          }

          const msgRes = await fetch(
            `${safeServeUrl}/session/${encodeURIComponent(sessionJson.id)}/message`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model: mapOpenCodeSubModelProvider(model),
                system: request.systemInstruction,
                parts: [
                  ...(request.images || []).map(img => ({
                    type: 'file',
                    mime: img.mimeType,
                    url: `data:${img.mimeType};base64,${img.base64Data}`
                  })),
                  { type: 'text', text: request.userPrompt }
                ]
              }),
              signal: controller.signal
            }
          );

          const rawBody = await msgRes.text();
          if (!msgRes.ok) {
            throw new LlmApiError(`OpenCode 服务端调用失败 (${msgRes.status}): ${rawBody.slice(0, 160)}`, {
              statusCode: 502,
              code: 'UPSTREAM_ERROR',
              providerId: 'opencode'
            });
          }

          const msgPayload = JSON.parse(rawBody) as {
            parts?: Array<{ type?: string; text?: string }>;
          };
          const rawText = (msgPayload.parts || [])
            .filter(p => p.type === 'text' && p.text)
            .map(p => p.text)
            .join('\n')
            .trim();

          const data = extractJsonFromLlmText<T>(rawText, 'opencode');
          return { data, providerId: 'opencode', model, rawText };
        }

        // Mode B: OpenCode API Gateway (Go subscription by default, fallback to Zen if env didn't pin URL)
        const explicitEnvBaseUrl = (process.env.OPENCODE_BASE_URL || '').trim();
        const primaryUrl = this.getGatewayBaseUrl();
        let effectiveUrl = primaryUrl;
        let result = await this.postGatewayCompletions(
          primaryUrl,
          apiKey,
          model,
          request,
          controller.signal
        );

        const isOpenCodeOfficialHost = (() => {
          try {
            const host = new URL(primaryUrl).hostname.toLowerCase();
            return host === 'opencode.ai' || host.endsWith('.opencode.ai');
          } catch {
            return false;
          }
        })();
        const isGoBillingMismatch =
          result.status === 402 && /go subscription|not available/i.test(result.bodyText);

        if (
          !result.ok &&
          ((isOpenCodeOfficialHost && isGoBillingMismatch && !primaryUrl.includes('/inference/go/')) ||
            (!explicitEnvBaseUrl &&
              (result.status === 402 ||
                result.status === 404 ||
                /go subscription|not available/i.test(result.bodyText))))
        ) {
          const siblingUrl = primaryUrl.includes('/inference/go/')
            ? 'https://opencode.ai/zen/v1'
            : 'https://opencode.ai/inference/go/openai/v1';
          const fallbackResult = await this.postGatewayCompletions(
            siblingUrl,
            apiKey,
            model,
            request,
            controller.signal
          );
          if (fallbackResult.ok) {
            result = fallbackResult;
            effectiveUrl = siblingUrl;
          } else if (isGoBillingMismatch && !primaryUrl.includes('/inference/go/')) {
            result = fallbackResult;
            effectiveUrl = siblingUrl;
          }
        }

        const { ok, status, bodyText } = result;
        const usedPath = (() => {
          try {
            return new URL(effectiveUrl).pathname;
          } catch {
            return effectiveUrl;
          }
        })();
        if (!ok) {
          if (status === 401 || status === 403) {
            throw new LlmApiError(
              `OpenCode 鉴权失败 (${status} @ ${usedPath})，请检查服务端环境变量 OPENCODE_API_KEY 是否正确。`,
              {
                statusCode: 403,
                code: 'PERMISSION_DENIED',
                providerId: 'opencode'
              }
            );
          }
          if ((status === 429 || status === 502 || status === 503) && attempt < 2) {
            await new Promise(resolve => setTimeout(resolve, 650 * Math.pow(2, attempt)));
            continue;
          }
          if (status === 429) {
            throw new LlmApiError(
              `OpenCode 接口触发限流或配额不足（429 @ ${usedPath}），请稍后重试。`,
              {
                statusCode: 429,
                code: 'RATE_LIMITED',
                providerId: 'opencode'
              }
            );
          }
          throw new LlmApiError(`OpenCode 请求失败 (${status} @ ${usedPath}): ${bodyText.slice(0, 500)}`, {
            statusCode: 502,
            code: 'UPSTREAM_ERROR',
            providerId: 'opencode'
          });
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
        const data = extractJsonFromLlmText<T>(rawText, 'opencode');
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
          providerId: 'opencode',
          model,
          rawText,
          ...(usage ? { usage } : {})
        };
      } catch (err: unknown) {
        if (request.signal?.aborted) {
          throw new LlmApiError('请求已中止', {
            statusCode: 499,
            code: 'ABORTED',
            providerId: 'opencode'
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
          await new Promise(resolve => setTimeout(resolve, 650 * Math.pow(2, attempt)));
          continue;
        }
        const msg = isAbortTimeout
          ? `请求超时（>${Math.round(timeoutMs / 1000)}s）`
          : err instanceof Error
          ? err.message
          : '网络请求失败';
        throw new LlmApiError(`OpenCode 调用异常：${msg}`, {
          statusCode: isAbortTimeout ? 504 : 502,
          code: 'UPSTREAM_ERROR',
          providerId: 'opencode'
        });
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onCallerAbort);
      }
    }

    throw new LlmApiError('OpenCode 调用失败，请稍后重试。', {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      providerId: 'opencode'
    });
  }
}
