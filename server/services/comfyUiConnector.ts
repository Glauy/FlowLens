/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Compatibility barrel for the modular ComfyUI Gateway (`/server/services/comfyUi/*`).
 * Preserves existing import paths (`server.ts`, `domainTools.ts`, tests) while isolating
 * URL safety, WebSocket/SSE bridging, and HTTP transport implementations.
 */

import type { ComfyWorkflowRaw } from '../../src/types/workflow.ts';
import type {
  ComfyInterruptResult,
  ComfyObjectInfoSummaryPayload,
  ComfyUiPromptStatusPayload,
  ComfyUiQueuePromptPayload,
  ComfyUiQueuedOutputDescriptor,
  ComfyUiStatusPayload,
  ComfyUiVerificationPayload,
  ComfyUploadImageResult
} from '../../src/lib/backend/comfyProtocol.ts';
import { defaultComfyUiGateway } from './comfyUi/httpComfyGateway.ts';

export type {
  ComfyUiStatusPayload as ComfyUiStatusResponse,
  ComfyUiVerificationPayload as ComfyUiWorkflowVerificationResult,
  ComfyUiQueuedOutputDescriptor as ComfyUiQueuedOutputItem,
  ComfyUiQueuePromptPayload as ComfyUiQueuePromptResult,
  ComfyUiPromptStatusPayload as ComfyUiPromptStatusResult,
  ComfyUploadImageResult,
  ComfyInterruptResult,
  ComfyObjectInfoSummaryPayload
};

export type { ComfyUrlValidationResult } from './comfyUi/urlValidation.ts';
export {
  validateComfyUiBaseUrl,
  sanitizeComfyOutputParams,
  sanitizeUploadImageInput,
  toComfyWsOrigin
} from './comfyUi/urlValidation.ts';

export type {
  ComfyEventSubscriptionOptions,
  IComfyUiGateway,
  ComfyHttpActionResult,
  ComfyOutputBinaryResult,
  ComfyOutputImageBinaryResult
} from './comfyUi/gatewayInterface.ts';
export { HttpComfyUiGateway, defaultComfyUiGateway } from './comfyUi/httpComfyGateway.ts';
export {
  SimulatedComfyUiGateway,
  defaultSimulatedComfyUiGateway
} from './comfyUi/sim/simulatedComfyGateway.ts';
export {
  normalizeComfyExecutionMode,
  resolveComfyUiGateway
} from './comfyUi/gatewayRegistry.ts';
export { parseComfyWsMessage, startComfyWsBridge } from './comfyUi/wsBridge.ts';
export { attachComfyWsServer, COMFY_WS_PATH } from './comfyUi/wsServer.ts';
export { createComfyUiRouter } from './comfyUi/router.ts';

export function probeComfyUiServer(
  overrideUrl?: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
) {
  return defaultComfyUiGateway.probeStatus(overrideUrl, options);
}

export function getComfyUiObjectInfoSummary(
  overrideUrl?: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
) {
  return defaultComfyUiGateway.getObjectInfoSummary(overrideUrl, options);
}

export function verifyWorkflowAgainstComfyUi(
  rawWorkflow: ComfyWorkflowRaw,
  overrideUrl?: string,
  signal?: AbortSignal
) {
  return defaultComfyUiGateway.verifyWorkflow(rawWorkflow, overrideUrl, signal);
}

export function uploadInputImageToComfyUi(
  params: {
    filename: unknown;
    dataUrl: unknown;
    subfolder?: unknown;
    overwrite?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
) {
  return defaultComfyUiGateway.uploadInputImage(params, signal);
}

export function queuePromptOnComfyUi(
  prompt: unknown,
  overrideUrl?: string,
  signal?: AbortSignal,
  clientId?: string
) {
  return defaultComfyUiGateway.queuePrompt(prompt, {
    overrideUrl,
    clientId,
    signal
  });
}

export function interruptComfyUi(overrideUrl?: string, signal?: AbortSignal) {
  return defaultComfyUiGateway.interrupt(overrideUrl, signal);
}

export function getComfyUiPromptStatus(
  promptId: string,
  overrideUrl?: string,
  signal?: AbortSignal
) {
  return defaultComfyUiGateway.getPromptStatus(promptId, overrideUrl, signal);
}

export function fetchComfyUiOutputArtifact(
  params: {
    filename?: unknown;
    subfolder?: unknown;
    type?: unknown;
    kind?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
) {
  return defaultComfyUiGateway.fetchOutputArtifact(params, signal);
}

/** @deprecated Use fetchComfyUiOutputArtifact. */
export function fetchComfyUiOutputImage(
  params: {
    filename?: unknown;
    subfolder?: unknown;
    type?: unknown;
    comfyUrl?: string;
  },
  signal?: AbortSignal
) {
  return defaultComfyUiGateway.fetchOutputArtifact({ ...params, kind: 'image' }, signal);
}
