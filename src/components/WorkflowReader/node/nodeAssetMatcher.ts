/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AssetRecord, ComfyNode } from '../../../types/workflow';
import { isWidgetBindable } from '../../../utils/nodeCandidateUtils';

export function matchNodeMediaAsset(
  node: ComfyNode,
  isMediaNode: boolean,
  explicitBoundAsset: AssetRecord | null,
  assets: AssetRecord[]
): AssetRecord | null {
  if (!isMediaNode) return null;
  if (explicitBoundAsset) return explicitBoundAsset;
  if (!assets || assets.length === 0) return null;

  const title = (node.title || '').toLowerCase();
  const type = (node.type || '').toLowerCase();
  const widgets = node.widgets_values || [];

  for (let idx = 0; idx < widgets.length; idx++) {
    const w = widgets[idx];
    if (typeof w === 'string' && isWidgetBindable(w, idx, node)) {
      const wClean = w.trim().toLowerCase();
      const wBase = wClean.replace(/\.[^/.]+$/, '');
      for (const asset of assets) {
        const aName = asset.name.toLowerCase();
        const aBase = aName.replace(/\.[^/.]+$/, '');
        if (wClean === aName || wBase === aBase || (wBase.length >= 4 && aName.includes(wBase))) {
          return asset;
        }
      }
    }
  }

  if (
    title.includes('真人') ||
    title.includes('参考图') ||
    title.includes('image 2') ||
    title.includes('face') ||
    title.includes('portrait')
  ) {
    const face = assets.find(
      a =>
        a.id.includes('pose_model') ||
        a.name.includes('真人') ||
        a.name.includes('Portrait') ||
        a.type === 'reference' ||
        a.id.includes('pulid')
    );
    if (face) return face;
  }

  if (
    title.includes('姿势') ||
    title.includes('线稿') ||
    title.includes('sketch') ||
    title.includes('lineart') ||
    type.includes('pose') ||
    type.includes('gallery')
  ) {
    const sketch = assets.find(
      a =>
        a.id.includes('pose_sketch') ||
        a.name.includes('姿势') ||
        a.name.includes('线稿') ||
        a.type === 'input'
    );
    if (sketch) return sketch;
  }

  if (type.includes('audio') || title.includes('音频') || title.includes('sound') || title.includes('music')) {
    const audioAsset = assets.find(a => a.type === 'audio' || a.mimeType.startsWith('audio/'));
    if (audioAsset) return audioAsset;
  }

  if (type.includes('video') || title.includes('视频') || type.includes('animatediff')) {
    const vidAsset = assets.find(a => a.type === 'video' || a.mimeType.startsWith('video/'));
    if (vidAsset) return vidAsset;
  }

  if (
    type.includes('save') ||
    type.includes('preview') ||
    title.includes('输出') ||
    title.includes('output') ||
    title.includes('最终')
  ) {
    const outAsset = assets.find(a => a.type === 'cover' || a.type === 'showcase' || a.type === 'output');
    if (outAsset) return outAsset;
  }

  if (type === 'loadimage' || type === 'loadimagemask' || type.includes('loadimage')) {
    const inputAsset = assets.find(a => a.type === 'reference' || a.type === 'input') || assets[0];
    if (inputAsset) return inputAsset;
  }

  return null;
}
