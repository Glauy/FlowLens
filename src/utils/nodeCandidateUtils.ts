/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode } from '../types/workflow';
import {
  isInputSlotBindable,
  isNodeBindable,
  isWidgetBindable,
  OUTPUT_NODE_TYPES
} from './candidates/nodeBindabilityRules';

export { isInputSlotBindable, isNodeBindable, isWidgetBindable };

export interface CandidateNode {
  id: string;
  title: string;
  type: string;
  category: 'input' | 'output' | 'processor' | 'other';
  categoryLabel: string;
  paramPreview?: string;
  currentBoundAssetId?: string;
  currentBoundAssetName?: string;
}

export function extractNodeParamPreview(node: ComfyNode): string | undefined {
  const widgets = node.widgets_values || [];
  if (widgets.length === 0) return undefined;

  for (let idx = 0; idx < widgets.length; idx++) {
    const w = widgets[idx];
    if (isWidgetBindable(w, idx, node)) {
      return `素材参数: ${w}`;
    }
  }

  const typeLower = (node.type || '').toLowerCase();
  if (typeLower.includes('vhs_videocombine')) {
    const format = widgets.find(
      w =>
        typeof w === 'string' &&
        (w.includes('video') || w.includes('h264') || w.includes('mp4'))
    );
    if (format) return `格式: ${format}`;
  }

  if (typeLower.includes('saveimage')) {
    const prefix = widgets[0];
    if (typeof prefix === 'string' && prefix.length > 0) {
      return `前缀: ${prefix}`;
    }
  }

  return undefined;
}

export function filterCandidateNodes(
  nodes: ComfyNode[],
  boundMap?: Map<string, { assetId: string; assetName: string }>
): {
  inputNodes: CandidateNode[];
  outputNodes: CandidateNode[];
  otherNodes: CandidateNode[];
  allCandidates: CandidateNode[];
} {
  const inputNodes: CandidateNode[] = [];
  const outputNodes: CandidateNode[] = [];
  const otherNodes: CandidateNode[] = [];

  for (const node of nodes) {
    const id = String(node.id);
    const title = node.title || node.type || `Node #${id}`;
    const typeLower = (node.type || '').toLowerCase();
    const titleLower = title.toLowerCase();

    const paramPreview = extractNodeParamPreview(node);
    const boundInfo = boundMap?.get(id);
    const bindable = isNodeBindable(node);

    let category: CandidateNode['category'] = 'other';
    let categoryLabel = '非素材节点';

    if (bindable) {
      const isOutput =
        OUTPUT_NODE_TYPES.has(typeLower) ||
        titleLower.includes('输出') ||
        titleLower.includes('保存') ||
        titleLower.includes('预览') ||
        titleLower.includes('最终') ||
        titleLower.includes('save') ||
        titleLower.includes('preview') ||
        titleLower.includes('output');

      if (isOutput) {
        category = 'output';
        categoryLabel = '成果输出节点';
      } else {
        category = 'input';
        categoryLabel = '媒体输入节点';
      }
    } else {
      category = 'processor';
      categoryLabel = '逻辑/生成节点 (无需素材)';
    }

    const candidate: CandidateNode = {
      id,
      title,
      type: node.type,
      category,
      categoryLabel,
      paramPreview,
      currentBoundAssetId: boundInfo?.assetId,
      currentBoundAssetName: boundInfo?.assetName
    };

    if (category === 'input') {
      inputNodes.push(candidate);
    } else if (category === 'output') {
      outputNodes.push(candidate);
    } else {
      otherNodes.push(candidate);
    }
  }

  return {
    inputNodes,
    outputNodes,
    otherNodes,
    allCandidates: [...inputNodes, ...outputNodes]
  };
}
