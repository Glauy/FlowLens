/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  parseSynthesisSpecFromIntent,
  type WorkflowSynthesisSpec
} from './synthesis/graphBuilder';
import {
  synthesizeDiffusionWorkflow,
  synthesizeTtsWorkflow,
  type SynthesizedWorkflowResult
} from './synthesis/pipelineSynthesizers';

export { parseSynthesisSpecFromIntent };
export type { WorkflowSynthesisSpec, SynthesizedWorkflowResult };

export function synthesizeComfyWorkflow(spec: WorkflowSynthesisSpec): SynthesizedWorkflowResult {
  if (spec.taskKind === 'tts') {
    return synthesizeTtsWorkflow(spec);
  }
  return synthesizeDiffusionWorkflow(spec);
}
