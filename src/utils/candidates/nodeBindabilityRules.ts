/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyNode } from '../../types/workflow';

export const INPUT_LOADER_NODE_TYPES = new Set([
  'loadimage',
  'loadimagemask',
  'loadimagebase64',
  'loadaudio',
  'loadvideo',
  'vhs_loadvideo',
  'vhs_loadimages',
  'vhs_loadvideopath',
  'rh_posegallery',
  'posegallery'
]);

export const OUTPUT_NODE_TYPES = new Set([
  'saveimage',
  'previewimage',
  'imagesave',
  'vhs_videocombine',
  'saveaudio',
  'saveanimatediff',
  'previewaudio',
  'previewvideo'
]);

const MEDIA_SLOT_TYPES = new Set([
  'image',
  'images',
  'mask',
  'masks',
  'video',
  'audio'
]);

const NON_ASSET_STRINGS = new Set([
  '原尺寸',
  '按长边缩放',
  '按短边缩放',
  '裁剪居中',
  '填充黑边',
  'nearest-exact',
  'bilinear',
  'area',
  'bicubic',
  'lanczos',
  'bislerp',
  'euler',
  'euler_ancestral',
  'heun',
  'dpm_2',
  'dpm_2_ancestral',
  'lms',
  'dpm_fast',
  'dpm_adaptive',
  'dpmpp_2s_ancestral',
  'dpmpp_sde',
  'dpmpp_sde_gpu',
  'dpmpp_2m',
  'dpmpp_2m_sde',
  'dpmpp_2m_sde_gpu',
  'dpmpp_3m_sde',
  'dpmpp_3m_sde_gpu',
  'ddim',
  'uni_pc',
  'uni_pc_bh2',
  'normal',
  'karras',
  'exponential',
  'sgm_uniform',
  'simple',
  'ddim_uniform',
  'fixed',
  'increment',
  'decrement',
  'randomize',
  'enable',
  'disable',
  'true',
  'false',
  'auto',
  'none'
]);

const NON_BINDABLE_NODE_PATTERNS = [
  'textencode',
  'encode',
  'decode',
  'sampler',
  'ksampler',
  'checkpoint',
  'unetloader',
  'lora',
  'cache',
  'freeu',
  'hypertile',
  'sampling',
  'modelsampling',
  'vae',
  'clip',
  'conditioning',
  'fluxguidance',
  'latent',
  'controlnet',
  'ipadapter',
  'pulid',
  'instantid',
  'photomaker',
  'reactor',
  'faceanalysis',
  'preprocessor',
  'scale',
  'resize',
  'crop',
  'blend',
  'composite',
  'masktoimage',
  'imagetomask',
  'rembg',
  'reroute',
  'note',
  'markdownnote',
  'primitive',
  'switch',
  'compare'
];

export function isInputSlotBindable(slot: { name: string; type: string }): boolean {
  if (!slot) return false;
  const typeLower = (slot.type || '').trim().toLowerCase();
  const nameLower = (slot.name || '').trim().toLowerCase();

  if (
    typeLower === 'latent' ||
    typeLower === 'latent_key' ||
    typeLower.includes('latent') ||
    nameLower.includes('latent') ||
    typeLower === 'model' ||
    typeLower === 'vae' ||
    typeLower === 'clip' ||
    typeLower === 'conditioning' ||
    typeLower === 'control_net' ||
    typeLower === 'ipadapter' ||
    typeLower === 'int' ||
    typeLower === 'float' ||
    typeLower === 'boolean' ||
    typeLower === 'combo' ||
    typeLower === 'string'
  ) {
    return false;
  }

  if (MEDIA_SLOT_TYPES.has(typeLower)) return true;

  if (
    nameLower === 'image' ||
    nameLower === 'pixels' ||
    nameLower === 'mask' ||
    nameLower === 'video' ||
    nameLower === 'audio' ||
    nameLower === 'source_image' ||
    nameLower === 'target_image' ||
    nameLower === 'reference_image' ||
    nameLower === 'pose_image'
  ) {
    return true;
  }

  return false;
}

export function isWidgetBindable(
  widgetVal: unknown,
  widgetIndex: number,
  node: ComfyNode
): boolean {
  const nodeType = (node?.type || '').toLowerCase();
  for (const pattern of NON_BINDABLE_NODE_PATTERNS) {
    if (nodeType.includes(pattern)) {
      return false;
    }
  }

  if (typeof widgetVal === 'number' || typeof widgetVal === 'boolean') {
    return false;
  }
  if (widgetVal === null || widgetVal === undefined) {
    return false;
  }
  if (typeof widgetVal !== 'string') {
    return false;
  }

  const str = widgetVal.trim();
  if (str.length === 0) return false;

  const lower = str.toLowerCase();

  if (
    lower.endsWith('.safetensors') ||
    lower.endsWith('.ckpt') ||
    lower.endsWith('.pt') ||
    lower.endsWith('.bin') ||
    lower.endsWith('.pth')
  ) {
    return false;
  }

  if (NON_ASSET_STRINGS.has(str) || NON_ASSET_STRINGS.has(lower)) {
    return false;
  }

  if (!isNaN(Number(str))) {
    return false;
  }

  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.bmp') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.mp4') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.mp3') ||
    lower.endsWith('.wav') ||
    lower.endsWith('.flac') ||
    lower.endsWith('.ogg')
  ) {
    return true;
  }

  const nodeTitle = (node?.title || '').toLowerCase();
  const isMediaSourceNode =
    nodeType.includes('loadimage') ||
    nodeType.includes('loadvideo') ||
    nodeType.includes('loadaudio') ||
    nodeType.includes('pose') ||
    nodeType.includes('gallery') ||
    nodeType.includes('rh_pose') ||
    nodeTitle.includes('图库') ||
    nodeTitle.includes('姿势图库') ||
    nodeTitle.includes('参考图') ||
    nodeTitle.includes('垫图') ||
    nodeTitle.includes('输入图');

  if (isMediaSourceNode && widgetIndex === 0) {
    return true;
  }

  return false;
}

export function isNodeBindable(node: ComfyNode): boolean {
  if (!node) return false;

  const nodeType = (node.type || '').trim().toLowerCase();
  const nodeTitle = (node.title || '').trim().toLowerCase();

  for (const pattern of NON_BINDABLE_NODE_PATTERNS) {
    if (nodeType.includes(pattern)) {
      return false;
    }
  }

  if (
    nodeTitle.includes('提示词') ||
    nodeTitle.includes('prompt') ||
    nodeTitle.includes('编码') ||
    nodeTitle.includes('encode') ||
    nodeTitle.includes('采样') ||
    nodeTitle.includes('sampler') ||
    nodeTitle.includes('模型') ||
    nodeTitle.includes('lora') ||
    nodeTitle.includes('cache') ||
    nodeTitle.includes('缓存') ||
    nodeTitle.includes('潜空间') ||
    nodeTitle.includes('latent') ||
    nodeTitle.includes('vae') ||
    nodeTitle.includes('预处理') ||
    nodeTitle.includes('缩放') ||
    nodeTitle.includes('裁剪') ||
    nodeTitle.includes('混合') ||
    nodeTitle.includes('融合') ||
    nodeTitle.includes('controlnet') ||
    nodeTitle.includes('ipadapter')
  ) {
    if (
      !nodeTitle.includes('图库') &&
      !nodeTitle.includes('上传') &&
      !nodeTitle.includes('保存') &&
      !nodeTitle.includes('成果')
    ) {
      return false;
    }
  }

  if (INPUT_LOADER_NODE_TYPES.has(nodeType)) {
    return true;
  }

  if (OUTPUT_NODE_TYPES.has(nodeType)) {
    return true;
  }

  if (
    (nodeTitle.includes('输入图') ||
      nodeTitle.includes('参考图') ||
      nodeTitle.includes('姿势图库') ||
      nodeTitle.includes('姿势图') ||
      nodeTitle.includes('线稿图') ||
      nodeTitle.includes('上传图') ||
      nodeTitle.includes('垫图')) &&
    !nodeType.includes('encode') &&
    !nodeType.includes('text') &&
    !nodeType.includes('clip') &&
    !nodeType.includes('apply')
  ) {
    return true;
  }

  if (
    nodeTitle.includes('成果图') ||
    nodeTitle.includes('最终输出') ||
    nodeTitle.includes('保存图') ||
    nodeTitle.includes('最终成果')
  ) {
    return true;
  }

  return false;
}
