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

export function getNodeHeaderColor(type: string = ''): string {
  const t = type.toLowerCase();
  if (t === 'subgraph') return 'var(--color-primary-text)';
  if (t === 'subgraphinput') return 'var(--canvas-header-controlnet)';
  if (t === 'subgraphoutput') return 'var(--canvas-header-output)';
  if (t.includes('checkpoint') || t.includes('unet')) return 'var(--canvas-header-checkpoint)';
  if (t.includes('clip') || t.includes('textencode')) return 'var(--canvas-header-clip)';
  if (t.includes('ksampler') || t.includes('sampler')) return 'var(--canvas-header-sampler)';
  if (t.includes('vae')) return 'var(--canvas-header-vae)';
  if (t.includes('latent')) return 'var(--canvas-header-latent)';
  if (t.includes('save') || t.includes('preview')) return 'var(--canvas-header-output)';
  if (t.includes('controlnet')) return 'var(--canvas-header-controlnet)';
  if (t.includes('pulid') || t.includes('face')) return 'var(--canvas-header-face)';
  if (t.includes('lora')) return 'var(--canvas-header-lora)';
  if (t.includes('inpaint')) return 'var(--canvas-header-inpaint)';
  if (t.includes('video') || t.includes('animate')) return 'var(--canvas-header-video)';
  return 'var(--canvas-header-default)';
}
