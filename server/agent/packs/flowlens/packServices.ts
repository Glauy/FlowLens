/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host-injected services for the FlowLens product pack.
 *
 * The pack never imports storage, HTTP clients or runtime configuration
 * directly; adapters construct these ports and pass them through the tool
 * context and fast-path entry points.
 */

import type { ComfyUiProbePort } from './workspace/comfyUiProbePort.ts';
import type { WorkspaceReadPort } from './workspace/workspaceReadPort.ts';
import type { ComfyKnowledgeCatalog } from './knowledge/types.ts';

export interface FlowLensPackServices {
  readonly workspace?: WorkspaceReadPort;
  readonly comfyUi?: ComfyUiProbePort;
  readonly knowledge?: ComfyKnowledgeCatalog;
}

export function createEmptyFlowLensPackServices(): FlowLensPackServices {
  return {};
}
