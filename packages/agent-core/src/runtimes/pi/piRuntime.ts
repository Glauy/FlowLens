/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic embedded Pi-style runtime.
 *
 * The engine only knows:
 *  - a structured JSON model client
 *  - a product-provided ReAct profile
 *  - neutral AgentStreamEvent output
 *
 * Product prompts, tool catalogs, artifacts and proposal mapping stay in the
 * product pack.
 */

import type {
  AgentPrompt,
  AgentRuntime,
  AgentSession,
  CreateSessionInput,
  RuntimeCapabilities
} from '../../contracts/runtime.ts';
import type { AgentStreamEvent } from '../../contracts/events.ts';
import type { ModelJsonClient } from '../../contracts/model.ts';
import type {
  PiPromptMetadata,
  PiRunResult,
  PiRuntimeObserver,
  PiRuntimeProfile,
  PiStep,
  PiToolObservation
} from '../../contracts/pi.ts';
import { createAbortError } from '../../streaming/asyncUtils.ts';

export interface PiRuntimeOptions {
  model: ModelJsonClient;
  profile: PiRuntimeProfile;
  observer?: PiRuntimeObserver;
  defaultModel?: string;
  maxSteps?: number;
  allowToolCalls?: boolean;
}

interface PiRunConfig {
  model: ModelJsonClient;
  profile: PiRuntimeProfile;
  observer?: PiRuntimeObserver;
  defaultModel?: string;
  maxSteps: number;
  allowToolCalls: boolean;
}

function clampSteps(value: number | undefined, fallback: number): number {
  const raw = Number.isFinite(value) ? Number(value) : fallback;
  return Math.max(1, Math.min(Math.floor(raw), 8));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class PiAgentSession implements AgentSession {
  readonly id: string;

  constructor(
    sessionId: string,
    private readonly config: PiRunConfig
  ) {
    this.id = sessionId;
  }

  async *run(prompt: AgentPrompt, signal?: AbortSignal): AsyncGenerator<AgentStreamEvent> {
    const metadata = (prompt.metadata || {}) as PiPromptMetadata;
    const baseContext = isRecord(metadata.context) ? metadata.context : {};
    const sessionId = metadata.sessionId || this.id;
    const model = metadata.model || this.config.defaultModel;
    const maxSteps = clampSteps(
      metadata.maxSteps ?? this.config.profile.maxSteps ?? this.config.maxSteps,
      this.config.maxSteps
    );
    const allowToolCalls =
      metadata.allowToolCalls ??
      this.config.profile.allowToolCalls ??
      this.config.allowToolCalls;
    const images = prompt.images || [];

    const observations: PiToolObservation[] = [];
    const calledSignatures = new Set<string>();
    let finalStep: PiStep | null = null;
    let providerId: string | undefined;
    let resolvedModel: string | undefined;

    for (let step = 1; step <= maxSteps; step += 1) {
      if (signal?.aborted) throw signal.reason ?? createAbortError();
      const isLastStep = step === maxSteps;
      const stepContext = this.config.profile.buildStepContext({
        step,
        maxSteps,
        baseContext,
        observations,
        hasImages: images.length > 0,
        allowToolCalls,
        isLastStep,
        sessionId
      });

      const startedAt = Date.now();
      const result = await this.config.model.generateJson<PiStep>({
        systemInstruction: prompt.systemInstruction || '',
        userPrompt: JSON.stringify(stepContext, null, 2),
        ...(images.length > 0 && step === 1 ? { images } : {}),
        ...(model ? { model } : {}),
        sessionId,
        ...(this.config.profile.responseSchema
          ? { responseSchema: this.config.profile.responseSchema }
          : {}),
        signal
      });

      const data = isRecord(result.data) ? (result.data as PiStep) : {};
      providerId = result.providerId;
      resolvedModel = result.model;
      const wantsToolCall =
        allowToolCalls &&
        !isLastStep &&
        data.action === 'call_tool' &&
        typeof data.toolName === 'string' &&
        data.toolName.trim().length > 0;

      this.config.observer?.onModelStep?.({
        step,
        maxSteps,
        providerId: result.providerId,
        model: result.model,
        rawText: result.rawText,
        data,
        usage: result.usage,
        durationMs: Date.now() - startedAt,
        wantsToolCall
      });

      if (result.usage) {
        yield { type: 'usage', sessionId, tokens: result.usage };
      }

      if (!wantsToolCall) {
        finalStep = data;
        break;
      }

      const toolName = data.toolName!.trim();
      const toolInput = isRecord(data.toolInput) ? data.toolInput : {};
      const signature = `${toolName}:${JSON.stringify(toolInput)}`;
      if (calledSignatures.has(signature)) {
        observations.push({
          step,
          toolName,
          toolInput,
          result: {
            note: '该工具及相同参数已调用过，请勿重复调用，直接根据前序结果输出 final_answer。'
          }
        });
        continue;
      }
      calledSignatures.add(signature);

      const toolCallId = `${step}:${toolName}`;
      yield { type: 'tool_call', sessionId, toolCallId, toolName, input: toolInput };
      this.config.observer?.onToolCall?.({ step, toolName, toolInput });

      const toolStartedAt = Date.now();
      let execution: { ok: boolean; result: unknown };
      try {
        execution = await this.config.profile.executeTool({
          toolName,
          toolInput,
          step,
          signal
        });
      } catch (error) {
        execution = {
          ok: false,
          result: { error: error instanceof Error ? error.message : '工具执行失败' }
        };
      }

      const durationMs = Date.now() - toolStartedAt;
      this.config.observer?.onToolResult?.({
        step,
        toolName,
        toolInput,
        ok: execution.ok,
        result: execution.result,
        durationMs
      });
      yield {
        type: 'tool_result',
        sessionId,
        toolCallId,
        toolName,
        ok: execution.ok,
        content: execution.result,
        ...(execution.ok ? {} : { error: execution.result })
      };
      observations.push({
        step,
        toolName,
        toolInput,
        result: execution.result
      });
    }

    if (finalStep && typeof finalStep.answer === 'string' && finalStep.answer.trim()) {
      yield { type: 'text_done', sessionId, text: finalStep.answer };
    }

    const output: PiRunResult = {
      finalStep,
      observations,
      ...(providerId ? { providerId } : {}),
      ...(resolvedModel ? { model: resolvedModel } : {})
    };
    yield { type: 'completed', sessionId, output };
  }

  async interrupt(): Promise<void> {
    // The caller's AbortSignal interrupts in-flight model/tool work.
  }

  async close(): Promise<void> {
    // Embedded sessions own no external resources.
  }
}

export class PiRuntime implements AgentRuntime {
  readonly id = 'pi-embedded';
  private readonly config: PiRunConfig;

  constructor(options: PiRuntimeOptions) {
    this.config = {
      model: options.model,
      profile: options.profile,
      observer: options.observer,
      defaultModel: options.defaultModel,
      maxSteps: clampSteps(options.maxSteps ?? options.profile.maxSteps, 4),
      allowToolCalls: options.allowToolCalls ?? options.profile.allowToolCalls ?? true
    };
  }

  capabilities(): RuntimeCapabilities {
    return {
      streaming: false,
      tools: true,
      images: true,
      sessions: true
    };
  }

  async createSession(input: CreateSessionInput = {}): Promise<AgentSession> {
    const id = `pi_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const config: PiRunConfig = {
      ...this.config,
      ...(input.model?.modelId ? { defaultModel: input.model.modelId } : {})
    };
    return new PiAgentSession(id, config);
  }
}
