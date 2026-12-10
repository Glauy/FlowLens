/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw } from '../../../../src/types/workflow.ts';

export interface ReActParamPatch {
  nodeId: string;
  widgetIndex: number;
  newValue: string | number | boolean;
  paramLabel?: string;
}

const MAX_PATCH_STRING_CHARS = 12_000;

export function applyValidatedParamPatches(
  baseRaw: ComfyWorkflowRaw,
  patches: ReActParamPatch[]
): {
  patchedRaw: ComfyWorkflowRaw;
  operationsSummary: string[];
  highlightedNodeIds: string[];
} | null {
  if (!baseRaw || !Array.isArray(baseRaw.nodes) || !Array.isArray(patches) || patches.length === 0) {
    return null;
  }

  const cloned = JSON.parse(JSON.stringify(baseRaw)) as ComfyWorkflowRaw;
  const nodeMap = new Map(cloned.nodes.map(n => [String(n.id), n]));
  const operationsSummary: string[] = [];
  const highlightedSet = new Set<string>();

  for (const patch of patches.slice(0, 12)) {
    if (!patch || typeof patch !== 'object') continue;
    const nodeId = String(patch.nodeId ?? '').trim();
    const widgetIndex = Number(patch.widgetIndex);
    if (!nodeId || !Number.isInteger(widgetIndex) || widgetIndex < 0) continue;

    const targetNode = nodeMap.get(nodeId);
    if (!targetNode || !Array.isArray(targetNode.widgets_values)) continue;
    if (widgetIndex >= targetNode.widgets_values.length) continue;

    const prevVal = targetNode.widgets_values[widgetIndex];
    const nextVal = patch.newValue;
    if (
      typeof nextVal !== 'string' &&
      typeof nextVal !== 'number' &&
      typeof nextVal !== 'boolean'
    ) {
      continue;
    }
    if (typeof nextVal === 'number' && !Number.isFinite(nextVal)) continue;

    // Preserve widget slot's native primitive type (boolean / number / string) strictly
    let finalVal: string | number | boolean = nextVal;
    if (typeof prevVal === 'boolean') {
      if (typeof nextVal === 'boolean') {
        finalVal = nextVal;
      } else if (typeof nextVal === 'string') {
        const lowered = nextVal.trim().toLowerCase();
        if (lowered === 'true' || lowered === '1') finalVal = true;
        else if (lowered === 'false' || lowered === '0') finalVal = false;
        else continue;
      } else if (typeof nextVal === 'number') {
        if (nextVal === 1) finalVal = true;
        else if (nextVal === 0) finalVal = false;
        else continue;
      } else {
        continue;
      }
    } else if (typeof prevVal === 'number') {
      if (typeof nextVal === 'number') {
        finalVal = nextVal;
      } else if (typeof nextVal === 'string' && nextVal.trim() !== '') {
        const parsed = Number(nextVal.trim());
        if (!Number.isFinite(parsed)) continue;
        finalVal = parsed;
      } else {
        continue;
      }
    } else if (typeof prevVal === 'string') {
      finalVal = String(nextVal).slice(0, MAX_PATCH_STRING_CHARS);
    } else if (typeof nextVal === 'string') {
      finalVal = nextVal.slice(0, MAX_PATCH_STRING_CHARS);
    }

    if (prevVal === finalVal) continue;

    targetNode.widgets_values[widgetIndex] = finalVal;
    highlightedSet.add(nodeId);
    const label = patch.paramLabel || `参数[${widgetIndex}]`;
    const fmt = (v: unknown) => {
      const s = String(v ?? '');
      return s.length > 48 ? `${s.slice(0, 48)}…` : s;
    };
    operationsSummary.push(
      `节点 #${nodeId} (${targetNode.title || targetNode.type}) · ${label}：${fmt(prevVal)} → ${fmt(finalVal)}`
    );
  }

  if (operationsSummary.length === 0) {
    return null;
  }

  return {
    patchedRaw: cloned,
    operationsSummary,
    highlightedNodeIds: Array.from(highlightedSet)
  };
}
