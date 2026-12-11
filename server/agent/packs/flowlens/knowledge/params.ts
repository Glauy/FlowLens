/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Extract user-editable workflow parameters from a create intent.
 * This module does not decide model or task support; the resolver owns that.
 */

import type { CompileWorkflowParams } from './compiler.ts';
import type { ComfyKnowledgeTaskKind } from './types.ts';

const DEFAULT_POSITIVE =
  'masterpiece, ultra detailed studio lighting, sharp focus, editorial composition, natural film grain';
const DEFAULT_NEGATIVE =
  'blurry, low quality, artifacts, watermark, distorted anatomy';

export function buildWorkflowParamsFromIntent(
  intent: string,
  taskKind: ComfyKnowledgeTaskKind
): CompileWorkflowParams {
  const lower = intent.toLowerCase();
  const quotedMatch = intent.match(/[“"']([^”"']{2,60})[”"']/);
  const subjectHint = quotedMatch?.[1] || '';

  let positivePrompt = DEFAULT_POSITIVE;
  if (subjectHint) {
    positivePrompt = `${subjectHint}, ${positivePrompt}`;
  } else if (taskKind === 'video') {
    positivePrompt =
      'cinematic camera push in, smooth atmospheric motion, volumetric rim light, 24fps film aesthetic';
  } else if (taskKind === 'inpaint') {
    positivePrompt =
      'seamless texture reconstruction matching surrounding illumination, clean natural edges';
  } else if (taskKind === 'tts') {
    positivePrompt =
      '你好，我是 FlowLens 生成的语音克隆示例，请用自然温和、清晰沉稳的语调朗读这段内容。';
  }

  return {
    positivePrompt,
    negativePrompt: DEFAULT_NEGATIVE,
    includeLora: /lora|风格权重|微调/.test(lower),
    includeUpscale: /高清|放大|upscale|超分|4k|精修/.test(lower)
  };
}
