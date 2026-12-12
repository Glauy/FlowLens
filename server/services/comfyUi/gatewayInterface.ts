/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../src/types/workflow.ts';
import type {
  ComfyArtifactKind,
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

export type ComfyOutputBinaryResult =
  | {
      ok: true;
      mimeType: string;
      kind: ComfyArtifactKind;
      buffer: Buffer;
    }
  | { ok: false; statusCode: number; error: string };

/** @deprecated Use ComfyOutputBinaryResult. */
export type ComfyOutputImageBinaryResult = ComfyOutputBinaryResult;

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

  fetchOutputArtifact(
    params: {
      filename?: unknown;
      subfolder?: unknown;
      type?: unknown;
      kind?: unknown;
      comfyUrl?: string;
    },
    signal?: AbortSignal
  ): Promise<ComfyOutputBinaryResult>;

  subscribeEvents(
    options: ComfyEventSubscriptionOptions
  ): { ok: true } | { ok: false; error: string };
}
