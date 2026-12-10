/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../../types/workflow';
import { extractMetadata } from '../../parser';
import { ModelDependencyItem, WorkflowControlKnob } from '../protocol';
import {
  estimateVramTier,
  getNodeLabel,
  inferSamplerParams,
  isWeightFile,
  truncateText
} from './sharedAnalyzerUtils';

export function extractControlSurfaceAndDependencies(
  raw: ComfyWorkflowRaw,
  modelInfoHint?: string
): {
  modelFamily: string;
  quantization?: string;
  estimatedVramTier: string;
  dependencies: ModelDependencyItem[];
  knobs: WorkflowControlKnob[];
  samplerMetrics: { steps?: number; cfg?: number; samplerName?: string; scheduler?: string };
  resolutionMetrics: { width: number; height: number; frames: number };
} {
  const { meta, modelInfo: detectedModel } = extractMetadata(raw);
  const modelFamily = modelInfoHint || detectedModel || 'Universal';
  const dependencies: ModelDependencyItem[] = [];
  const knobs: WorkflowControlKnob[] = [];

  let firstSteps: number | undefined;
  let firstCfg: number | undefined;
  let firstSamplerName: string | undefined;
  let firstScheduler: string | undefined;
  let maxWidth = 0;
  let maxHeight = 0;
  let maxFrames = 1;

  for (const node of raw.nodes || []) {
    const idStr = String(node.id);
    const title = getNodeLabel(node);
    const t = (node.type || '').toLowerCase();
    const vals = Array.isArray(node.widgets_values) ? node.widgets_values : [];

    // 1. Dependencies (Model Weight Files)
    const weightFiles = vals.filter((v): v is string => typeof v === 'string' && isWeightFile(v));
    for (const fileName of weightFiles) {
      let role = '组件权重';
      if (t.includes('unet') || t.includes('diffusion')) role = 'UNET 主干';
      else if (t.includes('checkpoint')) role = 'Checkpoint 底模';
      else if (t.includes('lora')) role = 'LoRA 权重';
      else if (t.includes('clip') || t.includes('text')) role = 'CLIP 文本编码器';
      else if (t.includes('vae')) role = 'VAE 解码器';
      else if (t.includes('upscale')) role = '超分模型';

      let precision: string | undefined;
      if (/fp8/i.test(fileName)) precision = 'FP8';
      else if (/bf16/i.test(fileName)) precision = 'BF16';
      else if (/fp16/i.test(fileName)) precision = 'FP16';
      else if (/gguf/i.test(fileName)) precision = 'GGUF';

      dependencies.push({ role, fileName, precision, nodeId: idStr });
    }

    // 2. LoRA / Model Shift Knobs
    if (t.includes('lora')) {
      const weight = weightFiles[0] || (typeof vals[0] === 'string' ? vals[0] : 'LoRA');
      const strengthIdx = vals.findIndex(v => typeof v === 'number');
      const strength = strengthIdx >= 0 ? (vals[strengthIdx] as number) : undefined;
      knobs.push({
        id: `knob_${idStr}_lora`,
        category: 'model',
        categoryLabel: '模型微调',
        nodeId: idStr,
        nodeTitle: title,
        paramLabel: `LoRA 强度 (${truncateText(weight, 24)})`,
        currentValue: strength !== undefined ? String(strength) : truncateText(weight, 34),
        widgetIndex: strengthIdx >= 0 ? strengthIdx : undefined,
        valueType: strengthIdx >= 0 ? 'number' : undefined,
        editableValue: strength
      });
    } else if (t.includes('modelsampling')) {
      const shiftIdx = vals.findIndex(v => typeof v === 'number');
      if (shiftIdx >= 0) {
        const shift = vals[shiftIdx] as number;
        knobs.push({
          id: `knob_${idStr}_shift`,
          category: 'model',
          categoryLabel: '模型微调',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '采样偏移 (Shift)',
          currentValue: String(shift),
          widgetIndex: shiftIdx,
          valueType: 'number',
          editableValue: shift
        });
      }
    }

    // 3. Prompt / Instruction Knobs
    if (
      t.includes('cliptextencode') ||
      t.includes('textencode') ||
      t.includes('showtext') ||
      t.includes('prompt')
    ) {
      let bestPromptIdx = -1;
      let bestPromptLen = -1;
      vals.forEach((v, idx) => {
        if (typeof v === 'string' && v.trim().length > 2 && !isWeightFile(v)) {
          if (v.length > bestPromptLen) {
            bestPromptLen = v.length;
            bestPromptIdx = idx;
          }
        }
      });
      if (bestPromptIdx >= 0) {
        const promptText = vals[bestPromptIdx] as string;
        const isNegative = /negative|负向|反向/.test(title.toLowerCase());
        knobs.push({
          id: `knob_${idStr}_prompt`,
          category: 'prompt',
          categoryLabel: '提示词控制',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: isNegative ? '反向提示词' : '正向提示词 / 指令',
          currentValue: truncateText(promptText, 72),
          widgetIndex: bestPromptIdx,
          valueType: 'text',
          editableValue: promptText
        });
      }
    }

    // 4. Sampler Core Knobs
    if (t.includes('sampler')) {
      const parsed = inferSamplerParams(node);
      if (firstSteps === undefined && parsed.steps !== undefined) firstSteps = parsed.steps;
      if (firstCfg === undefined && parsed.cfg !== undefined) firstCfg = parsed.cfg;
      if (!firstSamplerName && parsed.samplerName) firstSamplerName = parsed.samplerName;
      if (!firstScheduler && parsed.scheduler) firstScheduler = parsed.scheduler;

      const isStandard = t === 'ksampler' && vals.length >= 6;
      const isAdvanced = t === 'ksampleradvanced' && vals.length >= 7;

      const stepsIdx = isStandard ? 2 : isAdvanced ? 3 : vals.findIndex(v => v === parsed.steps);
      const cfgIdx = isStandard ? 3 : isAdvanced ? 4 : vals.findIndex(v => v === parsed.cfg);
      const samplerIdx = isStandard ? 4 : isAdvanced ? 5 : vals.findIndex(v => v === parsed.samplerName);
      const schedIdx = isStandard ? 5 : isAdvanced ? 6 : vals.findIndex(v => v === parsed.scheduler);

      if (parsed.steps !== undefined && stepsIdx >= 0) {
        knobs.push({
          id: `knob_${idStr}_steps`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '采样步数 (Steps)',
          currentValue: String(parsed.steps),
          widgetIndex: stepsIdx,
          valueType: 'number',
          editableValue: parsed.steps
        });
      }
      if (parsed.cfg !== undefined && cfgIdx >= 0) {
        knobs.push({
          id: `knob_${idStr}_cfg`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '引导强度 (CFG)',
          currentValue: String(parsed.cfg),
          widgetIndex: cfgIdx,
          valueType: 'number',
          editableValue: parsed.cfg
        });
      }
      if (parsed.samplerName && samplerIdx >= 0) {
        const samplerOpts = Array.from(
          new Set([
            parsed.samplerName,
            'euler',
            'euler_ancestral',
            'dpmpp_2m',
            'dpmpp_2m_sde',
            'uni_pc',
            'lcm'
          ])
        );
        knobs.push({
          id: `knob_${idStr}_sampler_name`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '采样器 (Sampler)',
          currentValue: parsed.samplerName,
          widgetIndex: samplerIdx,
          valueType: 'select',
          editableValue: parsed.samplerName,
          options: samplerOpts
        });
      }
      if (parsed.scheduler && schedIdx >= 0) {
        const schedOpts = Array.from(
          new Set([parsed.scheduler, 'simple', 'normal', 'karras', 'sgm_uniform', 'beta'])
        );
        knobs.push({
          id: `knob_${idStr}_scheduler`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '调度器 (Scheduler)',
          currentValue: parsed.scheduler,
          widgetIndex: schedIdx,
          valueType: 'select',
          editableValue: parsed.scheduler,
          options: schedOpts
        });
      }
    }

    // 5. Resolution & Video Frames
    if (
      t.includes('emptylatent') ||
      t.includes('emptysd3latent') ||
      t.includes('imagescale') ||
      t.includes('imagetovideo') ||
      t.includes('wan')
    ) {
      const dimEntries: { idx: number; val: number }[] = [];
      vals.forEach((v, idx) => {
        if (typeof v === 'number' && Number.isInteger(v) && v >= 256 && v <= 4096) {
          dimEntries.push({ idx, val: v });
        }
      });
      if (dimEntries.length >= 2) {
        maxWidth = Math.max(maxWidth, dimEntries[0].val);
        maxHeight = Math.max(maxHeight, dimEntries[1].val);
        const framesEntry = vals
          .map((v, idx) => ({ idx, val: v }))
          .find(
            item =>
              typeof item.val === 'number' &&
              Number.isInteger(item.val) &&
              item.val >= 9 &&
              item.val <= 241 &&
              item.idx !== dimEntries[0].idx &&
              item.idx !== dimEntries[1].idx
          );
        if (framesEntry) maxFrames = Math.max(maxFrames, framesEntry.val as number);

        knobs.push({
          id: `knob_${idStr}_width`,
          category: 'resolution',
          categoryLabel: '尺寸规格',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '输出宽度 (Width)',
          currentValue: `${dimEntries[0].val}px`,
          widgetIndex: dimEntries[0].idx,
          valueType: 'number',
          editableValue: dimEntries[0].val
        });
        knobs.push({
          id: `knob_${idStr}_height`,
          category: 'resolution',
          categoryLabel: '尺寸规格',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '输出高度 (Height)',
          currentValue: `${dimEntries[1].val}px`,
          widgetIndex: dimEntries[1].idx,
          valueType: 'number',
          editableValue: dimEntries[1].val
        });
      }
    }

    // 6. Media Input Slots
    if (/loadimage|loadaudio|loadvideo|vhs_load/.test(t)) {
      const fileHint = vals.find(v => typeof v === 'string' && v.trim().length > 0) as string | undefined;
      knobs.push({
        id: `knob_${idStr}_input`,
        category: 'input',
        categoryLabel: '素材输入',
        nodeId: idStr,
        nodeTitle: title,
        paramLabel: t.includes('audio') ? '音频输入源' : t.includes('video') ? '视频输入源' : '图像输入源',
        currentValue: fileHint ? truncateText(fileHint, 42) : '待绑定本地测试素材'
      });
    }
  }

  const estimatedVramTier = estimateVramTier(
    modelFamily,
    meta.quantization,
    maxWidth,
    maxHeight,
    maxFrames
  );

  return {
    modelFamily,
    quantization: meta.quantization,
    estimatedVramTier,
    dependencies,
    knobs,
    samplerMetrics: {
      steps: firstSteps,
      cfg: firstCfg,
      samplerName: firstSamplerName,
      scheduler: firstScheduler
    },
    resolutionMetrics: {
      width: maxWidth,
      height: maxHeight,
      frames: maxFrames
    }
  };
}
