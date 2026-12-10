/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode } from '../../../types/workflow';
import { SemanticStageId } from '../organizerTypes';

export type FunctionalCapability =
  | 'inpaint'
  | 'edit_gen'
  | 'upscale'
  | 'detailer'
  | 'matting'
  | 'video_audio'
  | 'control'
  | 'sampling';

export interface PassHub {
  id: number;
  capability: FunctionalCapability;
  seedIds: Set<string>;
  memberIds: Set<string>;
  meanRank: number;
}

export const CAPABILITY_META: Record<
  FunctionalCapability,
  { label: string; stage: SemanticStageId; color: string; priority: number }
> = {
  inpaint: {
    label: '局部重绘与修复',
    stage: 'conditioning',
    color: 'var(--color-status-warning-text)',
    priority: 6
  },
  edit_gen: {
    label: '图像编辑与重绘生成',
    stage: 'sampling',
    color: 'var(--color-primary-text)',
    priority: 5
  },
  upscale: {
    label: '高清超分放大',
    stage: 'decode_upscale',
    color: 'var(--color-status-success-text)',
    priority: 4
  },
  detailer: {
    label: '面部精修与增强',
    stage: 'decode_upscale',
    color: 'var(--color-status-success-text)',
    priority: 5
  },
  matting: {
    label: '抠图与遮罩提取',
    stage: 'inputs',
    color: 'var(--color-status-info-text)',
    priority: 3
  },
  video_audio: {
    label: '音视频生成与合成',
    stage: 'sampling',
    color: 'var(--color-primary-text)',
    priority: 4
  },
  control: {
    label: '参考引导与控制',
    stage: 'conditioning',
    color: 'var(--color-status-warning-text)',
    priority: 2
  },
  sampling: {
    label: '核心采样生成',
    stage: 'sampling',
    color: 'var(--color-primary-text)',
    priority: 1
  }
};

export function getTextSignature(node: ComfyNode): string {
  return `${node.type || ''} ${node.title || ''}`.toLowerCase();
}

export function getWidgetTextSample(node: ComfyNode): string {
  if (!Array.isArray(node.widgets_values)) return '';
  return node.widgets_values
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toLowerCase()
    .slice(0, 400);
}

export function isStandaloneNoteNode(node: ComfyNode): boolean {
  const type = (node.type || '').toLowerCase();
  return type === 'note' || type === 'markdownnote' || type.includes('note');
}

export function isLoaderNode(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  if (
    sig.includes('checkpointloader') ||
    sig.includes('unetloader') ||
    sig.includes('cliploader') ||
    sig.includes('dualcliploader') ||
    sig.includes('vaeloader') ||
    sig.includes('loraloader') ||
    sig.includes('controlnetloader') ||
    sig.includes('ipadapterloader') ||
    sig.includes('upscalemodelloader') ||
    sig.includes('ggufloader') ||
    sig.includes('modelsampling') ||
    sig.includes('cfgnorm') ||
    sig.includes('freeu') ||
    sig.includes('teacache') ||
    sig.includes('sageattention') ||
    sig.includes('torchcompile') ||
    sig.includes('patchmodel')
  ) {
    return true;
  }

  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));
  const outTypes = new Set((node.outputs || []).map(o => (o.type || '').toUpperCase()));
  return (
    (outTypes.has('MODEL') ||
      outTypes.has('CLIP') ||
      outTypes.has('VAE') ||
      outTypes.has('CONTROL_NET') ||
      outTypes.has('UPSCALE_MODEL')) &&
    !inTypes.has('LATENT') &&
    !inTypes.has('IMAGE') &&
    !inTypes.has('CONDITIONING')
  );
}

export function isMediaSourceNode(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  return (
    sig.includes('loadimage') ||
    sig.includes('loadvideo') ||
    sig.includes('loadaudio') ||
    sig.includes('vhs_load') ||
    sig.includes('emptylatent') ||
    sig.includes('sd3emptylatent') ||
    sig.includes('fluxemptylatent')
  );
}

export function isTerminalSinkNode(node: ComfyNode, adjOut: Map<string, Set<string>>): boolean {
  const id = String(node.id);
  if ((adjOut.get(id)?.size || 0) > 0) return false;
  const sig = getTextSignature(node);
  if (
    sig.includes('saveimage') ||
    sig.includes('previewimage') ||
    sig.includes('saveaudio') ||
    sig.includes('previewaudio') ||
    sig.includes('previewvideo') ||
    sig.includes('videocombine') ||
    sig.includes('saveanimated') ||
    sig.includes('savelatent') ||
    sig.includes('maskpreview') ||
    sig.includes('imagecompare') ||
    sig.includes('showtext') ||
    sig.includes('displaytext')
  ) {
    return true;
  }
  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));
  return inTypes.has('IMAGE') || inTypes.has('AUDIO') || inTypes.has('VIDEO') || inTypes.has('MASK');
}

export function isSamplerHub(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  if (
    sig.includes('ksamplerselect') ||
    sig.includes('scheduler') ||
    sig.includes('alignyoursteps') ||
    sig.includes('splitsigmas') ||
    sig.includes('flipsigmas') ||
    sig.includes('modelsampling')
  ) {
    return false;
  }
  const outTypes = new Set((node.outputs || []).map(o => (o.type || '').toUpperCase()));
  if (outTypes.size > 0 && !outTypes.has('LATENT') && !outTypes.has('IMAGE') && !outTypes.has('AUDIO')) {
    return false;
  }
  return sig.includes('ksampler') || sig.includes('samplercustom') || sig.includes('sampler');
}

export function detectNodeCapability(node: ComfyNode): FunctionalCapability | null {
  if (isLoaderNode(node) || isStandaloneNoteNode(node)) return null;
  const sig = getTextSignature(node);
  const wText = getWidgetTextSample(node);
  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));

  if (
    sig.includes('inpaint') ||
    sig.includes('lama') ||
    sig.includes('watermark') ||
    sig.includes('去水印') ||
    sig.includes('局部重绘') ||
    sig.includes('erase') ||
    sig.includes('cropandstitch') ||
    sig.includes('inpaintstitch') ||
    sig.includes('setlatentnoisemask')
  ) {
    return 'inpaint';
  }

  if (
    sig.includes('facedetailer') ||
    sig.includes('detailer') ||
    sig.includes('reactor') ||
    sig.includes('faceswap') ||
    sig.includes('pulid') ||
    sig.includes('instantid') ||
    sig.includes('面部') ||
    sig.includes('精修') ||
    sig.includes('换脸')
  ) {
    return 'detailer';
  }

  if (
    sig.includes('imageedit') ||
    sig.includes('kontext') ||
    ((sig.includes('textencode') || sig.includes('cliptext')) &&
      (inTypes.has('IMAGE') ||
        /\b(remove|erase|replace|edit|watermark|inpaint)\b|去水印|消除|替换|修改/.test(wText)))
  ) {
    return 'edit_gen';
  }

  if (
    sig.includes('upscale') ||
    sig.includes('esrgan') ||
    sig.includes('supir') ||
    sig.includes('ultimate') ||
    sig.includes('tiled') ||
    sig.includes('超分') ||
    sig.includes('高清放大')
  ) {
    return 'upscale';
  }

  if (
    sig.includes('rembg') ||
    sig.includes('birefnet') ||
    /\bsam\b|segmentanything|sam2|sam_model/.test(sig) ||
    sig.includes('segment') ||
    sig.includes('groundingdino') ||
    sig.includes('matting') ||
    sig.includes('抠图') ||
    sig.includes('去背') ||
    sig.includes('分割') ||
    sig.includes('drawmask')
  ) {
    return 'matting';
  }

  if (
    sig.includes('videocombine') ||
    sig.includes('animatediff') ||
    sig.includes('rife') ||
    sig.includes('indextts') ||
    sig.includes('cosyvoice') ||
    sig.includes('tts') ||
    sig.includes('视频合成') ||
    sig.includes('插帧') ||
    sig.includes('语音')
  ) {
    return 'video_audio';
  }

  if (
    sig.includes('controlnetapply') ||
    sig.includes('applycontrolnet') ||
    sig.includes('ipadapterapply') ||
    sig.includes('preprocessor') ||
    sig.includes('openpose') ||
    sig.includes('canny') ||
    sig.includes('depth') ||
    sig.includes('lineart')
  ) {
    return 'control';
  }

  if (isSamplerHub(node)) {
    return 'sampling';
  }

  return null;
}

export function isDecodeOrPostBridge(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  return (
    sig.includes('vaedecode') ||
    sig.includes('inpaintstitch') ||
    sig.includes('stitch') ||
    sig.includes('colorcorrect') ||
    sig.includes('filmgrain')
  );
}

export function resolveWirelessSetGetKey(node: ComfyNode): { kind: 'set' | 'get'; key: string } | null {
  const type = (node.type || '').toLowerCase();
  const isSet = type === 'setnode' || type === 'easy setnode' || /^set_?node/.test(type);
  const isGet = type === 'getnode' || type === 'easy getnode' || /^get_?node/.test(type);
  if (!isSet && !isGet) return null;

  const val = Array.isArray(node.widgets_values) ? String(node.widgets_values[0] || '').trim() : '';
  const fallback = (node.title || '').replace(/^(Set_|Get_|Set\s+|Get\s+)/i, '').trim();
  const key = (val || fallback).toLowerCase();
  if (!key) return null;
  return { kind: isSet ? 'set' : 'get', key };
}

export function isEncodeOrPreBridge(node: ComfyNode): boolean {
  if (resolveWirelessSetGetKey(node)?.kind === 'get') return true;
  const sig = getTextSignature(node);
  return (
    sig.includes('vaeencode') ||
    sig.includes('upscale') ||
    sig.includes('imagescale') ||
    sig.includes('imageresize') ||
    sig.includes('imagecrop') ||
    sig.includes('inpaintmodelconditioning')
  );
}
