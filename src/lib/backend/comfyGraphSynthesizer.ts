/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  parseSynthesisSpecFromIntent,
  SUPPORTED_WORKFLOW_MODELS,
  type WorkflowSynthesisSpec
} from './synthesis/graphBuilder';
import {
  synthesizeDiffusionWorkflow,
  synthesizeTtsWorkflow,
  type SynthesizedWorkflowResult
} from './synthesis/pipelineSynthesizers';

export class UnsupportedWorkflowModelError extends Error {
  constructor(
    readonly model: string,
    readonly supportedModels: readonly string[] = SUPPORTED_WORKFLOW_MODELS
  ) {
    super(
      `当前规则模板暂不支持「${model}」工作流。已支持：${supportedModels.join('、')}。`
    );
    this.name = 'UnsupportedWorkflowModelError';
  }
}

export { parseSynthesisSpecFromIntent, SUPPORTED_WORKFLOW_MODELS };
export type { WorkflowSynthesisSpec, SynthesizedWorkflowResult };

export function synthesizeComfyWorkflow(spec: WorkflowSynthesisSpec): SynthesizedWorkflowResult {
  if (spec.unsupportedModel) {
    throw new UnsupportedWorkflowModelError(spec.unsupportedModel);
  }
  if (spec.taskKind === 'tts') {
    return synthesizeTtsWorkflow(spec);
  }
  return synthesizeDiffusionWorkflow(spec);
}
