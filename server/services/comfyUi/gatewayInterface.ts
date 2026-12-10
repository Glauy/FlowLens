/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../src/types/workflow.ts';
import type {
  ComfyExecutionSseEvent,
  ComfyInterruptResult,
  ComfyObjectInfoSummaryPayload,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload,
  ComfyUploadImageResult
} from '../../../src/lib/backend/comfyProtocol.ts';

export interface ComfyHttpActionResult<T> {
  statusCode: number;
  payload: T;
}

export type ComfyOutputImageBinaryResult =
  | { ok: true; mimeType: string; buffer: Buffer }
  | { ok: false; statusCode: number; error: string };

export interface ComfyEventSubscriptionOptions {
  comfyUrl?: string;
  clientId: string;
  promptId?: string;
  signal: AbortSignal;
  onEvent: (ev: ComfyExecutionSseEvent) => void;
  onClose: () => void;
}

/**
 * Language-agnostic ComfyUI Gateway contract.
 * Designed 1:1 with the planned Python FastAPI `ComfyUiGateway(ABC)` service so
 * both Node transition and Python runtimes share identical routes and semantics
 * across Live ComfyUI and Backend Simulated ComfyUI implementations.
 */
export interface IComfyUiGateway {
  probeStatus(
    overrideUrl?: string,
    options?: { forceRefresh?: boolean; signal?: AbortSignal }
  ): Promise<ComfyUiStatusPayload>;

  getObjectInfoSummary(
    overrideUrl?: string,
    options?: { forceRefresh?: boolean; signal?: AbortSignal }
  ): Promise<ComfyHttpActionResult<ComfyObjectInfoSummaryPayload>>;

  verifyWorkflow(
    rawWorkflow: ComfyWorkflowRaw,
    overrideUrl?: string,
    signal?: AbortSignal
  ): Promise<ComfyUiVerificationPayload>;

  uploadInputImage(
    params: {
      filename: unknown;
      dataUrl: unknown;
      subfolder?: unknown;
      overwrite?: unknown;
      comfyUrl?: string;
    },
    signal?: AbortSignal
  ): Promise<ComfyHttpActionResult<ComfyUploadImageResult>>;

  queuePrompt(
    prompt: unknown,
    options?: {
      overrideUrl?: string;
      clientId?: string;
      speed?: number;
      useCache?: boolean;
      signal?: AbortSignal;
    }
  ): Promise<ComfyHttpActionResult<ComfyUiQueuePromptPayload>>;

  interrupt(
    overrideUrl?: string,
    signal?: AbortSignal,
    promptId?: string
  ): Promise<ComfyHttpActionResult<ComfyInterruptResult>>;

  getPromptStatus(
    promptId: string,
    overrideUrl?: string,
    signal?: AbortSignal
  ): Promise<ComfyHttpActionResult<ComfyUiPromptStatusPayload>>;

  fetchOutputImage(
    params: {
      filename?: unknown;
      subfolder?: unknown;
      type?: unknown;
      comfyUrl?: string;
    },
    signal?: AbortSignal
  ): Promise<ComfyOutputImageBinaryResult>;

  subscribeEvents(
    options: ComfyEventSubscriptionOptions
  ): { ok: true } | { ok: false; error: string };
}
