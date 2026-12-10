/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AssetRecord, AssetType } from '../../../types/workflow';

export type MediaTab = 'all' | 'image' | 'audio' | 'video' | 'text';
export type RoleFilter = 'all' | 'reference' | 'input' | 'output';
export type UsageFilter = 'all' | 'used' | 'unused';
export type SortField = 'createdAt' | 'usages' | 'size' | 'name';
export type AssetViewMode = 'grid' | 'list';

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  reference: '参考图',
  input: '输入底图',
  output: '生成成果',
  cover: '封面图',
  showcase: '效果示例',
  comparison: '对比样张',
  audio: '音频',
  video: '视频',
  text: '提示词文本',
  attachment: '附件'
};

export function getMediaKind(asset: AssetRecord): 'video' | 'audio' | 'text' | 'image' {
  if (
    asset.mimeType.startsWith('video/') ||
    asset.type === 'video' ||
    asset.dataUrl.endsWith('.mp4') ||
    asset.dataUrl.endsWith('.webm')
  ) {
    return 'video';
  }
  if (
    asset.mimeType.startsWith('audio/') ||
    asset.type === 'audio' ||
    asset.dataUrl.endsWith('.wav') ||
    asset.dataUrl.endsWith('.mp3')
  ) {
    return 'audio';
  }
  if (
    asset.mimeType.startsWith('text/') ||
    asset.type === 'text' ||
    asset.dataUrl.endsWith('.txt')
  ) {
    return 'text';
  }
  return 'image';
}

export function formatAssetSize(size?: number): string {
  if (!size) return '示例';
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

export function formatCompactDate(ts: number): string {
  const diffDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays < 30) return `${diffDays}天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
