/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyGroup,
  ComfyWorkflowRaw,
  LayoutAlgorithm,
  LayoutDirection
} from '../types/workflow';
import {
  computeCycleSafeQuickLayout,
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
  const res = computeGroupAwareLayout(effectiveRaw, direction, 'smart', options);
  return { ...res, organizedGroups: options?.activeGroups };
}

export function computeAdvancedLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  const effectiveRaw = options?.activeGroups ? { ...raw, groups: options.activeGroups } : raw;
  const res = computeGroupAwareLayout(effectiveRaw, direction, 'advanced', options);
  return { ...res, organizedGroups: options?.activeGroups };
}

export function computeSemanticLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  return computeSemanticAutoGroupLayout(raw, direction, options);
}

export function extractOriginalLayout(raw: ComfyWorkflowRaw): LayoutResult {
  return extractOriginalLayoutResult(raw);
}

export function runLayout(
  algorithm: LayoutAlgorithm,
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: LayoutOptions
): LayoutResult {
  switch (algorithm) {
    case 'original':
      return extractOriginalLayout(raw);
    case 'quick':
      return computeQuickLayout(raw, direction, options);
    case 'advanced':
      return computeAdvancedLayout(raw, direction, options);
    case 'semantic':
      return computeSemanticLayout(raw, direction, options);
    case 'smart':
    default:
      return computeSmartLayout(raw, direction, options);
  }
}

export { runCompoundLayout };
