/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  extractJsonFromLlmText,
  LlmApiError
} from '../types.ts';
import type {
  LlmClientAdapter,
  LlmJsonRequest,
  LlmJsonResult
} from '../types.ts';

const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon'
]);

function getGeminiApiKey(): string {
  const raw = (process.env.GEMINI_API_KEY || '').trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY' || /^(\d+|xx+|oo+|test|none|null)$/i.test(raw)) {
    return '';
  }
  return raw;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new LlmApiError('请求已中止', {
      statusCode: 499,
      code: 'ABORTED',
      providerId: 'gemini'
    });
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new LlmApiError('请求已中止', {
          statusCode: 499,
          code: 'ABORTED',
          providerId: 'gemini'
        })
      );
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runWithTimeoutAndAbort<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new LlmApiError('请求已中止', {
      statusCode: 499,
      code: 'ABORTED',
      providerId: 'gemini'
    });
  }

  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      reject(
        new LlmApiError(`Gemini 请求超时（>${Math.round(timeoutMs / 1000)}s），请重试。`, {
          statusCode: 504,
          code: 'UPSTREAM_ERROR',
          providerId: 'gemini'
        })
      );
    }, timeoutMs);

    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new LlmApiError('请求已中止', {
          statusCode: 499,
          code: 'ABORTED',
          providerId: 'gemini'
        })
      );
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      val => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      err => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export class GeminiProviderAdapter implements LlmClientAdapter {
  readonly providerId = 'gemini' as const;
  readonly defaultModel: string;

  constructor(defaultModel?: string) {
    const candidate = (defaultModel || '').trim();
    this.defaultModel = ALLOWED_GEMINI_MODELS.has(candidate)
      ? candidate
      : 'gemini-4-hydrogen';
  }

  isConfigured(): boolean {
    const key = getGeminiApiKey();
    return Boolean(key && key !== 'MY_GEMINI_API_KEY');
  }

  async generateJson<T>(request: LlmJsonRequest): Promise<LlmJsonResult<T>> {
    const apiKey = getGeminiApiKey();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new LlmApiError(
        '未检测到有效的 GEMINI_API_KEY。请在右侧 Settings > Secrets 面板配置后重试。',
        {
          statusCode: 503,
          code: 'MISSING_API_KEY',
          providerId: this.providerId
        }
      );
    }

    const requestedModel = (request.model || '').trim();
    const model = ALLOWED_GEMINI_MODELS.has(requestedModel)
      ? requestedModel
      : this.defaultModel;

    const timeoutMs = request.timeoutMs ?? 60_000;
    const ai = createGeminiClient(apiKey);
    let lastError: unknown;
    let jsonRetries = 0;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (request.signal?.aborted) {
        throw new LlmApiError('请求已中止', {
          statusCode: 499,
          code: 'ABORTED',
          providerId: this.providerId
        });
      }

      try {
        const config: Record<string, unknown> = {
          systemInstruction: request.systemInstruction,
          responseMimeType: 'application/json'
        };
        if (request.responseSchema) {
          config.responseSchema = request.responseSchema;
        }
        if (model === 'gemini-4-hydrogen' || model === 'gemini-4-neon') {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }
        if (request.signal) {
          config.abortSignal = request.signal;
        }

        const contents =
          request.images && request.images.length > 0
            ? {
                parts: [
                  ...request.images.map(img => ({
                    inlineData: {
                      mimeType: img.mimeType,
                      data: img.base64Data
                    }
                  })),
                  { text: request.userPrompt }
                ]
              }
            : request.userPrompt;

        const response = await runWithTimeoutAndAbort(
          ai.models.generateContent({
            model,
            contents,
            config: config as never
          }),
          timeoutMs,
          request.signal
        );

        const rawText = (response.text ?? '').trim();
        const data = extractJsonFromLlmText<T>(rawText, this.providerId);
        const meta = (
          response as {
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              totalTokenCount?: number;
            };
          }
        ).usageMetadata;
        const usage = meta
          ? {
              promptTokens:
                typeof meta.promptTokenCount === 'number' ? meta.promptTokenCount : undefined,
              completionTokens:
                typeof meta.candidatesTokenCount === 'number'
                  ? meta.candidatesTokenCount
                  : undefined,
              totalTokens:
                typeof meta.totalTokenCount === 'number' ? meta.totalTokenCount : undefined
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
        lastError = err;
        if (err instanceof LlmApiError && err.code === 'ABORTED') {
          throw err;
        }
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
            await sleepWithAbort(350, request.signal);
            continue;
          }
          throw err;
        }

        const msg = err instanceof Error ? err.message : String(err);
        const status =
          (err as { status?: number; statusCode?: number })?.status ??
          (err as { statusCode?: number })?.statusCode ??
          502;

        if (status === 429 || /RESOURCE_EXHAUSTED|rate limit|503|UNAVAILABLE/i.test(msg)) {
          if (attempt < 2) {
            await sleepWithAbort(500 * Math.pow(2, attempt), request.signal);
            continue;
          }
          throw new LlmApiError(
            'Gemini 请求配额受限或服务繁忙（429），请稍后重试或切换其他模型。',
            {
              statusCode: 429,
              code: 'RATE_LIMITED',
              providerId: this.providerId
            }
          );
        }

        if (status === 403 || status === 401 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
          throw new LlmApiError(
            'Gemini API Key 无效或权限不足，请在 Settings > Secrets 检查密钥设置。',
            {
              statusCode: 403,
              code: 'PERMISSION_DENIED',
              providerId: this.providerId
            }
          );
        }

        if (status === 404 || /NOT_FOUND/i.test(msg)) {
          throw new LlmApiError(
            `Gemini 模型 "${model}" 不可用或未找到，请改用 gemini-4-hydrogen。`,
            {
              statusCode: 400,
              code: 'MODEL_NOT_FOUND',
              providerId: this.providerId
            }
          );
        }

        if (err instanceof LlmApiError) throw err;

        throw new LlmApiError(`Gemini 调用失败：${msg}`, {
          statusCode: 502,
          code: 'UPSTREAM_ERROR',
          providerId: this.providerId
        });
      }
    }

    throw new LlmApiError(
      `Gemini 调用失败：${lastError instanceof Error ? lastError.message : '未知错误'}`,
      {
        statusCode: 502,
        code: 'UPSTREAM_ERROR',
        providerId: this.providerId
      }
    );
  }
}
