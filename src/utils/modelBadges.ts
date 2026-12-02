/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ModelCategory = 'video' | 'audio' | 'image' | 'universal';

export interface ModelVisualTheme {
  category: ModelCategory;
  badgeClass: string;
  pillActiveClass: string;
  iconType: 'video' | 'audio' | 'image' | 'universal';
  label: string;
}

/**
 * Returns neutral semantic visual tokens and category icon metadata
 * based on model architecture name (avoiding decorative hue clutter).
 */
export function getModelVisualTheme(modelName: string): ModelVisualTheme {
  const m = (modelName || '').toLowerCase();
  const neutralBadge = 'bg-surface-sunken text-text-base border-border-base';
  const activeFilter = 'bg-primary-soft text-primary-text border-primary-border';

  // 1. Audio & Speech Models
  if (
    m.includes('index-tts') ||
    m.includes('indextts') ||
    m.includes('ace') ||
    m.includes('cosyvoice') ||
    m.includes('f5-tts') ||
    m.includes('chattts') ||
    m.includes('moss-tts') ||
    m.includes('audio') ||
    m.includes('tts')
  ) {
    return {
      category: 'audio',
      badgeClass: neutralBadge,
      pillActiveClass: activeFilter,
      iconType: 'audio',
      label: '音频模型'
    };
  }

  // 2. Video Diffusion Models
  if (
    m.includes('wan') ||
    m.includes('minimax') ||
    m.includes('hailuo') ||
    m.includes('h3') ||
    m.includes('ltx') ||
    m.includes('hunyuan') ||
    m.includes('krea') ||
    m.includes('cogvideo') ||
    m.includes('video')
  ) {
    return {
      category: 'video',
      badgeClass: neutralBadge,
      pillActiveClass: activeFilter,
      iconType: 'video',
      label: '视频模型'
    };
  }

  // 3. Image Generation Models
  if (
    m.includes('flux') ||
    m.includes('qwen') ||
    m.includes('z-image') ||
    m.includes('z_image') ||
    m.includes('sdxl') ||
    m.includes('pony') ||
    m.includes('sd 3') ||
    m.includes('sd3') ||
    m.includes('sd 1.5') ||
    m.includes('illustrious') ||
    m.includes('kolors') ||
    m.includes('pixart') ||
    m.includes('moss')
  ) {
    return {
      category: 'image',
      badgeClass: neutralBadge,
      pillActiveClass: activeFilter,
      iconType: 'image',
      label: '图像模型'
    };
  }

  // 4. Default / Universal
  return {
    category: 'universal',
    badgeClass: neutralBadge,
    pillActiveClass: activeFilter,
    iconType: 'universal',
    label: '通用架构'
  };
}
