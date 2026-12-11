/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host-side implementation of the ComfyUI probe port.
 */

import { verifyWorkflowAgainstComfyUi } from '../../../services/comfyUiConnector.ts';
import type { ComfyUiProbePort } from '../../packs/flowlens/workspace/comfyUiProbePort.ts';

export function createFlowLensComfyUiProbe(): ComfyUiProbePort {
  return {
    verifyWorkflow(workflow, comfyUrl) {
      return verifyWorkflowAgainstComfyUi(workflow, comfyUrl);
    }
  };
}
