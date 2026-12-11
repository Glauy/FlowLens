/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  parseSynthesisSpecFromIntent,
  type WorkflowSynthesisSpec
} from './synthesis/graphBuilder';
import {
  SUPPORTED_WORKFLOW_MODELS,
  SUPPORTED_WORKFLOW_TASKS,
  WORKFLOW_TASK_LABELS
} from './synthesis/modelCatalog';
import {
  synthesizeDiffusionWorkflow,
  synthesizeTtsWorkflow,
  type SynthesizedWorkflowResult
} from './synthesis/pipelineSynthesizers';

function describeSupportedWorkflowModels(): string {
  return SUPPORTED_WORKFLOW_MODELS.map(model => {
    const tasks = SUPPORTED_WORKFLOW_TASKS[model]
      .map(task => WORKFLOW_TASK_LABELS[task])
      .join('/');
    return `${model}（${tasks}）`;
  }).join('、');
}

export function formatUnsupportedWorkflowModelMessage(model: string): string {
  return [
    `当前规则模板暂不支持「${model}」工作流，因此没有创建任何内容。`,
    '',
    `已支持：${describeSupportedWorkflowModels()}。`,
    '',
    '请改用已支持的模型与任务组合，或在配置服务端大模型后使用自由生成。'
  ].join('\n');
}

export class UnsupportedWorkflowModelError extends Error {
  constructor(
    readonly model: string,
    readonly supportedModels: readonly string[] = SUPPORTED_WORKFLOW_MODELS
  ) {
    super(formatUnsupportedWorkflowModelMessage(model));
    this.name = 'UnsupportedWorkflowModelError';
  }
}

export { parseSynthesisSpecFromIntent, SUPPORTED_WORKFLOW_MODELS };
export {
  SUPPORTED_WORKFLOW_TASKS,
  WORKFLOW_TASK_LABELS,
  type WorkflowModelFamily,
  type WorkflowTaskKind
} from './synthesis/modelCatalog';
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
