/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode } from '../../../types/workflow';

export function isWeightFile(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const lower = val.toLowerCase().trim();
  return (
    lower.endsWith('.safetensors') ||
    lower.endsWith('.ckpt') ||
    lower.endsWith('.gguf') ||
    lower.endsWith('.pt') ||
    lower.endsWith('.bin') ||
    lower.endsWith('.sft')
  );
}

export function truncateText(s: string, maxLen = 68): string {
  const clean = s.replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function getNodeLabel(node: ComfyNode): string {
  return (node.title || node.type || `Node #${node.id}`).trim();
}

export function inferSamplerParams(node: ComfyNode): {
  steps?: number;
  cfg?: number;
  samplerName?: string;
  scheduler?: string;
  denoise?: number;
} {
  const vals = Array.isArray(node.widgets_values) ? node.widgets_values : [];
  const t = (node.type || '').toLowerCase();

  if (t === 'ksampler' && vals.length >= 6) {
    const steps = typeof vals[2] === 'number' ? vals[2] : undefined;
    const cfg = typeof vals[3] === 'number' ? vals[3] : undefined;
    const samplerName = typeof vals[4] === 'string' ? vals[4] : undefined;
    const scheduler = typeof vals[5] === 'string' ? vals[5] : undefined;
    const denoise = typeof vals[6] === 'number' ? vals[6] : undefined;
    return { steps, cfg, samplerName, scheduler, denoise };
  }

  if (t === 'ksampleradvanced' && vals.length >= 7) {
    return {
      steps: typeof vals[3] === 'number' ? vals[3] : undefined,
      cfg: typeof vals[4] === 'number' ? vals[4] : undefined,
      samplerName: typeof vals[5] === 'string' ? vals[5] : undefined,
      scheduler: typeof vals[6] === 'string' ? vals[6] : undefined
    };
  }

  const knownSamplers = [
    'euler',
    'euler_ancestral',
    'dpmpp_2m',
    'dpmpp_sde',
    'dpmpp_2m_sde',
    'uni_pc',
    'ddim',
    'lcm',
    'res_multistep'
  ];
  const knownSchedulers = ['normal', 'karras', 'exponential', 'sgm_uniform', 'simple', 'beta', 'ddim_uniform'];

  const samplerName = vals.find(
    v => typeof v === 'string' && knownSamplers.some(k => v.toLowerCase().includes(k))
  ) as string | undefined;
  const scheduler = vals.find(
    v => typeof v === 'string' && knownSchedulers.includes(v.toLowerCase())
  ) as string | undefined;

  const smallInts = vals.filter(
    v => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 150
  ) as number[];
  const steps = smallInts[0];
  const floatCfg = vals.find(
    v => typeof v === 'number' && v >= 0.5 && v <= 20 && v !== steps
  ) as number | undefined;

  return { steps, cfg: floatCfg, samplerName, scheduler };
}

export function estimateVramTier(
  modelFamily: string,
  quantization: string | undefined,
  maxWidth: number,
  maxHeight: number,
  videoFrames: number
): string {
  const lower = `${modelFamily} ${quantization || ''}`.toLowerCase();
  const isQuantized = /fp8|gguf|int8|int4|nf4/.test(lower);
  const isVideo = /wan|ltx|hunyuan|minimax|cogvideo|krea/.test(lower) || videoFrames > 1;
  const is14B = /14b/.test(lower);
  const isLargeRes = maxWidth * maxHeight >= 1440 * 1440;

  if (is14B && !isQuantized) return '24GB+ 显存 (14B 全精度视频模型)';
  if (is14B && isQuantized) return '16GB–24GB 显存 (14B 量化视频模型)';
  if (isVideo) return isQuantized ? '12GB–16GB 显存 (视频量化链路)' : '16GB–24GB 显存 (视频生成)';
  if (/flux|qwen/.test(lower)) {
    if (isQuantized && !isLargeRes) return '8GB–12GB 显存 (量化轻量配置)';
    if (isQuantized) return '12GB–16GB 显存 (量化高分辨率)';
    return '16GB–24GB 显存 (BF16 主流架构)';
  }
  if (/sdxl|pony|illustrious/.test(lower)) return '8GB–12GB 显存 (SDXL 架构)';
  if (/tts|cosy|index|ace|moss/.test(lower)) return '4GB–8GB 显存 (语音/音频合成)';
  return isQuantized ? '8GB–12GB 显存' : '12GB–16GB 显存';
}
