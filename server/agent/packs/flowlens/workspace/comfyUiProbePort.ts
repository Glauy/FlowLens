/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Product-owned port for probing a local ComfyUI instance.
 *
 * HTTP connections, retries and endpoint details live in the host; the pack
 * only declares the capability its tools need.
 */

import type { ComfyWorkflowRaw } from '../../../../../src/types/workflow.ts';

export interface ComfyUiProbePort {
  verifyWorkflow(workflow: ComfyWorkflowRaw, comfyUrl?: string): Promise<unknown>;
}
