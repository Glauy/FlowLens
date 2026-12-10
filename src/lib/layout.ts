/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection,
  LayoutViewId
} from '../types/workflow';
import {
  computeCycleSafeQuickLayout,
  computeFunctionalAutoGroupLayout,
  computeGroupAwareLayout,
  computeSemanticAutoGroupLayout,
  extractOriginalLayoutResult,
  runCompoundLayout
} from './workflowOrganizer';

export interface LayoutResult {
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
}

export interface LayoutOptions {
  hideUnconnectedPorts?: boolean;
  /** Optional custom/organized groups to preserve during layout */
  activeGroups?: ComfyGroup[];
  /** Optional live node coordinates so smart layout preserves active groups accurately */
  nodePositions?: Record<string, { x: number; y: number }>;
  /** Optional user-resized dimensions per node ID */
  nodeSizes?: Record<string, [number, number]>;
  /** Optional collapsed node IDs */
  collapsedNodeIds?: string[];
  /** Optional live group bounds matching nodePositions */
  groupPositions?: Record<string, [number, number, number, number]>;
}

export function computeQuickLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  const effectiveRaw = options?.activeGroups ? { ...raw, groups: options.activeGroups } : raw;
  const res = computeCycleSafeQuickLayout(effectiveRaw, direction, options);
  return { ...res, organizedGroups: options?.activeGroups };
}

export function computeSmartLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  const effectiveRaw = options?.activeGroups ? { ...raw, groups: options.activeGroups } : raw;
  return computeGroupAwareLayout(effectiveRaw, direction, 'smart', options);
}

export function computeSemanticLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  // Explicitly ignores messy original author groups & rebuilds clean canonical stage groups
  const cleanRaw: ComfyWorkflowRaw = { ...raw, groups: [] };
  return computeSemanticAutoGroupLayout(cleanRaw, direction, options);
}

export function computeFunctionalLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  // Strips messy old groups & builds Subgraph-like functional sub-pipeline modules
  const cleanRaw: ComfyWorkflowRaw = { ...raw, groups: [] };
  return computeFunctionalAutoGroupLayout(cleanRaw, direction, options);
}

export function extractOriginalLayout(raw: ComfyWorkflowRaw): LayoutResult {
  return extractOriginalLayoutResult(raw);
}

export function normalizeLayoutAlgorithm(algorithm: LayoutAlgorithm): LayoutAlgorithm {
  if (algorithm === 'quick' || algorithm === 'advanced') return 'smart';
  return algorithm;
}

export function resolveLayoutViewId(
  algorithm: LayoutAlgorithm | undefined,
  hasAiMeta?: boolean
): LayoutViewId {
  if (algorithm === 'original') return 'original';
  if (algorithm === 'semantic') return 'semantic';
  if (algorithm === 'functional_ai') return 'functional_ai';
  if (algorithm === 'functional') return hasAiMeta ? 'functional_ai' : 'functional';
  return 'smart';
}

export function computeTopologySignature(raw: ComfyWorkflowRaw | null | undefined): string {
  if (!raw) return 'empty';
  const nodeSig = [...(raw.nodes || [])]
    .map(n => `${String(n.id)}:${n.type}`)
    .sort()
    .join(',');
  const linkSig = [...(raw.links || [])]
    .map(l => `${String(l[1])}.${l[2]}->${String(l[3])}.${l[4]}:${String(l[5] || '')}`)
    .sort()
    .join(',');
  return `${nodeSig}|${linkSig}`;
}

export function runLayout(
  algorithm: LayoutAlgorithm,
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  const normalized = normalizeLayoutAlgorithm(algorithm);
  switch (normalized) {
    case 'original':
      return extractOriginalLayout(raw);
    case 'semantic':
      return computeSemanticLayout(raw, direction, options);
    case 'functional':
    case 'functional_ai':
      return computeFunctionalLayout(raw, direction, options);
    case 'smart':
    default:
      return computeSmartLayout(raw, direction, options);
  }
}

export { runCompoundLayout };
