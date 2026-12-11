/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host wiring for FlowLens product-pack services.
 *
 * Adapters call this factory at request time so workspace configuration and
 * credentials are resolved by the host, never by the pack.
 */

import type { FlowLensPackServices } from '../../packs/flowlens/packServices.ts';
import { createFlowLensComfyUiProbe } from './comfyUiProbe.ts';
import { getDefaultComfyKnowledge } from './knowledgeLoader.ts';
import { createFlowLensWorkspaceReadPort } from './workspaceReadRepository.ts';

export function createFlowLensPackServices(): FlowLensPackServices {
  return {
    workspace: createFlowLensWorkspaceReadPort(),
    comfyUi: createFlowLensComfyUiProbe(),
    knowledge: getDefaultComfyKnowledge()
  };
}
