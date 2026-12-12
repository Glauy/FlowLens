/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../src/types/workflow.ts';
import type {
  ComfyInterruptResult,
  ComfyObjectInfoSummaryPayload,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload,
  ComfyUploadImageResult
} from '../../../src/lib/backend/comfyProtocol.ts';
import {
  fetchObjectInfoSummary,
  probeComfyStatus,
  verifyWorkflowSnapshot
} from './envInspector.ts';
import type {
  ComfyEventSubscriptionOptions,
  ComfyHttpActionResult,
  ComfyOutputBinaryResult,
  IComfyUiGateway
} from './gatewayInterface.ts';
import { downloadComfyOutputArtifact, uploadComfyInputImage } from './mediaTransfer.ts';
import {
  fetchComfyPromptStatus,
  interruptComfyServer,
  queueComfyPrompt
} from './promptExecutor.ts';
import { startComfyWsBridge } from './wsBridge.ts';

export class HttpComfyUiGateway implements IComfyUiGateway {
  probeStatus(
    overrideUrl?: string,
    options?: { forceRefresh?: boolean; signal?: AbortSignal }
  ): Promise<ComfyUiStatusPayload> {
    return probeComfyStatus(overrideUrl, options);
  }

  getObjectInfoSummary(
    overrideUrl?: string,
    options?: { forceRefresh?: boolean; signal?: AbortSignal }
  ): Promise<ComfyHttpActionResult<ComfyObjectInfoSummaryPayload>> {
    return fetchObjectInfoSummary(overrideUrl, options);
  }

  verifyWorkflow(
    rawWorkflow: ComfyWorkflowRaw,
    overrideUrl?: string,
    signal?: AbortSignal
  ): Promise<ComfyUiVerificationPayload> {
    return verifyWorkflowSnapshot(rawWorkflow, overrideUrl, signal);
  }

  uploadInputImage(
    params: {
      filename: unknown;
      dataUrl: unknown;
      subfolder?: unknown;
      overwrite?: unknown;
      comfyUrl?: string;
    },
    signal?: AbortSignal
  ): Promise<ComfyHttpActionResult<ComfyUploadImageResult>> {
    return uploadComfyInputImage(params, signal);
  }

  queuePrompt(
    prompt: unknown,
    options?: {
      overrideUrl?: string;
      clientId?: string;
      speed?: number;
      useCache?: boolean;
      signal?: AbortSignal;
    }
  ): Promise<ComfyHttpActionResult<ComfyUiQueuePromptPayload>> {
    return queueComfyPrompt(prompt, options);
  }

  interrupt(
    overrideUrl?: string,
    signal?: AbortSignal
  ): Promise<ComfyHttpActionResult<ComfyInterruptResult>> {
    return interruptComfyServer(overrideUrl, signal);
  }

  getPromptStatus(
    promptId: string,
    overrideUrl?: string,
    signal?: AbortSignal
  ): Promise<ComfyHttpActionResult<ComfyUiPromptStatusPayload>> {
    return fetchComfyPromptStatus(promptId, overrideUrl, signal);
  }

  fetchOutputArtifact(
    params: {
      filename?: unknown;
      subfolder?: unknown;
      type?: unknown;
      kind?: unknown;
      comfyUrl?: string;
    },
    signal?: AbortSignal
  ): Promise<ComfyOutputBinaryResult> {
    return downloadComfyOutputArtifact(params, signal);
  }

  subscribeEvents(
    options: ComfyEventSubscriptionOptions
  ): { ok: true } | { ok: false; error: string } {
    return startComfyWsBridge(options);
  }
}

export const defaultComfyUiGateway = new HttpComfyUiGateway();
