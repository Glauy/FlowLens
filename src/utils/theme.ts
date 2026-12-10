/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const SLOT_COLORS: Record<string, string> = {
  MODEL: 'var(--canvas-slot-model)',
  CLIP: 'var(--canvas-slot-clip)',
  VAE: 'var(--canvas-slot-vae)',
  LATENT: 'var(--canvas-slot-latent)',
  IMAGE: 'var(--canvas-slot-image)',
  CONDITIONING: 'var(--canvas-slot-conditioning)',
  MASK: 'var(--canvas-slot-mask)',
  CONTROL_NET: 'var(--canvas-slot-controlnet)',
  PULID: 'var(--canvas-slot-pulid)',
  INT: 'var(--canvas-slot-number)',
  FLOAT: 'var(--canvas-slot-number)',
  STRING: 'var(--canvas-slot-string)',
  BOOLEAN: 'var(--canvas-slot-boolean)',
  ANY: 'var(--canvas-slot-any)'
};

export function getSlotColor(type: string = ''): string {
  const t = type.toUpperCase().trim();
  return SLOT_COLORS[t] || 'var(--canvas-slot-any)';
}

import { resolveNodeColor, type NodeColorConfig } from './nodeColorRules';

export function getNodeHeaderColor(type: string = '', colorConfig?: NodeColorConfig): string {
  return resolveNodeColor({ type }, colorConfig).color;
}

/**
 * Resolves a clean, visually distinct accent color for canvas group containers.
 * Preserves explicit hex/rgb colors from original workflows while mapping redundant
 * semantic CSS variable tokens onto calibrated per-stage graph palette tokens.
 */
export function resolveGroupAccentColor(grp: { id?: string | number; title?: string; color?: string }): string {
  const idStr = String(grp.id || '').toLowerCase();
  const titleStr = String(grp.title || '').toLowerCase();
  const rawColor = grp.color?.trim() || '';

  // Explicit non-generic color from user/original workflow JSON (unless it's legacy default #3f3f46)
  if (rawColor && !rawColor.startsWith('var(--color-') && rawColor.toLowerCase() !== '#3f3f46') {
    return rawColor;
  }

  if (idStr.includes('utility') || titleStr.includes('辅助参数') || titleStr.includes('路由')) {
    return 'var(--canvas-header-default)';
  }
  if (idStr.includes('loaders') || /^(1\s*[·.]|模型)/.test(titleStr)) {
    return 'var(--canvas-header-checkpoint)';
  }
  if (idStr.includes('inputs') || /^(2\s*[·.]|素材)/.test(titleStr)) {
    return 'var(--canvas-header-output)';
  }
  if (idStr.includes('conditioning') || /^(3\s*[·.]|提示词)/.test(titleStr)) {
    return 'var(--canvas-header-clip)';
  }
  if (idStr.includes('sampling') || /^(4\s*[·.]|核心采样)/.test(titleStr)) {
    return 'var(--canvas-header-sampler)';
  }
  if (idStr.includes('decode') || idStr.includes('upscale') || /^(5\s*[·.]|解码)/.test(titleStr)) {
    return 'var(--canvas-header-latent)';
  }
  if (idStr.includes('output') || /^(6\s*[·.]|成果)/.test(titleStr)) {
    return 'var(--canvas-header-controlnet)';
  }

  // Fallback for functional groups like func_module_1..N using distinct graph tokens
  const funcMatch = idStr.match(/(?:func_llm_|func_|module_|stage_)(\d+)/);
  if (funcMatch) {
    const stageCycle = [
      'var(--canvas-header-checkpoint)',
      'var(--canvas-header-output)',
      'var(--canvas-header-clip)',
      'var(--canvas-header-sampler)',
      'var(--canvas-header-latent)',
      'var(--canvas-header-controlnet)',
      'var(--canvas-header-lora)'
    ];
    const idx = Math.max(0, Number(funcMatch[1]) - 1);
    return stageCycle[idx % stageCycle.length];
  }

  return rawColor || 'var(--canvas-header-default)';
}

