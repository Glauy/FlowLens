/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Extract user-editable workflow parameters from a create intent.
 * This module does not decide model or task support; the resolver owns that.
 */

import type { CompileWorkflowParams } from './compiler.ts';
import type { ComfyTaskDefinition } from './types.ts';

export function buildWorkflowParamsFromIntent(
  intent: string,
  task: ComfyTaskDefinition
): CompileWorkflowParams {
  const lower = intent.toLowerCase();
  const quotedMatch = intent.match(/[“"']([^”"']{2,60})[”"']/);
  const subjectHint = quotedMatch?.[1] || '';

  const positivePrompt = subjectHint
    ? `${subjectHint}, ${task.defaultPositivePrompt}`
    : task.defaultPositivePrompt;

  return {
    positivePrompt,
    negativePrompt: task.defaultNegativePrompt,
    includeLora: /lora|风格权重|微调/.test(lower),
    includeUpscale: /高清|放大|upscale|超分|4k|精修/.test(lower)
  };
}
