/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyLink,
  ComfyNode,
  ComfyWorkflowRaw,
  WorkflowVersionRecord,
  WorkflowVersionSource
} from '../types/workflow';
import { StorageService } from './storage';

export interface WorkflowNodeBrief {
  id: string;
  type: string;
  title: string;
}

export interface WorkflowParamDiffEntry {
  nodeId: string;
  nodeType: string;
  nodeTitle: string;
  widgetIndex: number;
  widgetKey?: string;
  beforeValue: unknown;
  afterValue: unknown;
}

export interface WorkflowDiffResult {
  addedNodes: WorkflowNodeBrief[];
  removedNodes: WorkflowNodeBrief[];
  modifiedParams: WorkflowParamDiffEntry[];
  addedLinkCount: number;
  removedLinkCount: number;
  hasChanges: boolean;
  summary: string;
}

function stableSerialize(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function normalizeLinkSignature(link: ComfyLink): string {
  if (Array.isArray(link) && link.length >= 5) {
    return `${String(link[1])}:${String(link[2])}->${String(link[3])}:${String(link[4])}`;
  }
  return stableSerialize(link);
}

function toNodeBrief(node: ComfyNode): WorkflowNodeBrief {
  return {
    id: String(node.id),
    type: String(node.type || 'Unknown'),
    title: String(node.title || node.type || `Node #${node.id}`)
  };
}

/**
 * Pure structural & parameter A/B diff between a base workflow snapshot and a target workflow.
 * `baseRaw` represents the historical snapshot; `targetRaw` represents the newer/current canvas.
 */
export function computeWorkflowParamDiff(
  baseRaw: ComfyWorkflowRaw,
  targetRaw: ComfyWorkflowRaw
): WorkflowDiffResult {
  const baseNodes = Array.isArray(baseRaw?.nodes) ? baseRaw.nodes : [];
  const targetNodes = Array.isArray(targetRaw?.nodes) ? targetRaw.nodes : [];

  const baseMap = new Map<string, ComfyNode>();
  for (const node of baseNodes) {
    baseMap.set(String(node.id), node);
  }

  const targetMap = new Map<string, ComfyNode>();
  for (const node of targetNodes) {
    targetMap.set(String(node.id), node);
  }

  const addedNodes: WorkflowNodeBrief[] = [];
  const removedNodes: WorkflowNodeBrief[] = [];
  const modifiedParams: WorkflowParamDiffEntry[] = [];

  for (const [id, targetNode] of targetMap.entries()) {
    const baseNode = baseMap.get(id);
    if (!baseNode) {
      addedNodes.push(toNodeBrief(targetNode));
      continue;
    }

    if (String(baseNode.type) !== String(targetNode.type)) {
      removedNodes.push(toNodeBrief(baseNode));
      addedNodes.push(toNodeBrief(targetNode));
      continue;
    }

    const baseWidgets = baseNode.widgets_values;
    const targetWidgets = targetNode.widgets_values;

    if (Array.isArray(baseWidgets) || Array.isArray(targetWidgets)) {
      const a = Array.isArray(baseWidgets) ? baseWidgets : [];
      const b = Array.isArray(targetWidgets) ? targetWidgets : [];
      const maxLen = Math.max(a.length, b.length);
      for (let idx = 0; idx < maxLen; idx++) {
        if (stableSerialize(a[idx]) !== stableSerialize(b[idx])) {
          modifiedParams.push({
            nodeId: id,
            nodeType: String(targetNode.type || 'Unknown'),
            nodeTitle: String(targetNode.title || targetNode.type || `Node #${id}`),
            widgetIndex: idx,
            beforeValue: a[idx],
            afterValue: b[idx]
          });
        }
      }
    } else if (
      baseWidgets &&
      targetWidgets &&
      typeof baseWidgets === 'object' &&
      typeof targetWidgets === 'object'
    ) {
      const keys = Array.from(
        new Set([
          ...Object.keys(baseWidgets as Record<string, unknown>),
          ...Object.keys(targetWidgets as Record<string, unknown>)
        ])
      );
      keys.forEach((key, idx) => {
        const beforeVal = (baseWidgets as Record<string, unknown>)[key];
        const afterVal = (targetWidgets as Record<string, unknown>)[key];
        if (stableSerialize(beforeVal) !== stableSerialize(afterVal)) {
          modifiedParams.push({
            nodeId: id,
            nodeType: String(targetNode.type || 'Unknown'),
            nodeTitle: String(targetNode.title || targetNode.type || `Node #${id}`),
            widgetIndex: idx,
            widgetKey: key,
            beforeValue: beforeVal,
            afterValue: afterVal
          });
        }
      });
    }
  }

  for (const [id, baseNode] of baseMap.entries()) {
    if (!targetMap.has(id)) {
      removedNodes.push(toNodeBrief(baseNode));
    }
  }

  const baseLinkSigs = new Set(
    (Array.isArray(baseRaw?.links) ? baseRaw.links : []).map(normalizeLinkSignature)
  );
  const targetLinkSigs = new Set(
    (Array.isArray(targetRaw?.links) ? targetRaw.links : []).map(normalizeLinkSignature)
  );

  let addedLinkCount = 0;
  for (const sig of targetLinkSigs) {
    if (!baseLinkSigs.has(sig)) addedLinkCount += 1;
  }

  let removedLinkCount = 0;
  for (const sig of baseLinkSigs) {
    if (!targetLinkSigs.has(sig)) removedLinkCount += 1;
  }

  const hasChanges =
    addedNodes.length > 0 ||
    removedNodes.length > 0 ||
    modifiedParams.length > 0 ||
    addedLinkCount > 0 ||
    removedLinkCount > 0;

  const parts: string[] = [];
  if (addedNodes.length > 0) parts.push(`+${addedNodes.length} 节点`);
  if (removedNodes.length > 0) parts.push(`-${removedNodes.length} 节点`);
  if (modifiedParams.length > 0) parts.push(`${modifiedParams.length} 处参数变更`);
  if (addedLinkCount > 0 || removedLinkCount > 0) {
    parts.push(`连线 +${addedLinkCount}/-${removedLinkCount}`);
  }

  return {
    addedNodes,
    removedNodes,
    modifiedParams,
    addedLinkCount,
    removedLinkCount,
    hasChanges,
    summary: parts.length > 0 ? parts.join(' · ') : '与当前画布完全一致'
  };
}

export function formatDiffParamValue(value: unknown, maxLen = 72): string {
  if (value === undefined) return '(空)';
  if (value === null) return 'null';
  if (typeof value === 'string') {
    const clean = value.replace(/\s+/g, ' ').trim();
    if (!clean) return '""';
    return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  const s = stableSerialize(value);
  return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
}

export async function createWorkflowVersionSnapshot(
  workflowId: string,
  rawJson: string,
  label: string,
  source: WorkflowVersionSource
): Promise<WorkflowVersionRecord> {
  let nodeCount = 0;
  let linkCount = 0;
  try {
    const parsed = JSON.parse(rawJson) as Partial<ComfyWorkflowRaw>;
    nodeCount = Array.isArray(parsed.nodes) ? parsed.nodes.length : 0;
    linkCount = Array.isArray(parsed.links) ? parsed.links.length : 0;
  } catch {
    // fallback to 0
  }

  const record: WorkflowVersionRecord = {
    id: `ver_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    workflowId,
    label: (label || '版本快照').trim().slice(0, 120),
    source,
    rawJson,
    nodeCount,
    linkCount,
    createdAt: Date.now()
  };

  await StorageService.saveWorkflowVersion(record);
  return record;
}
