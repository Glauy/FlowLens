/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyGroup, ComfyWorkflowRaw, LayoutDirection } from '../../types/workflow';
import { OrganizeLayoutResult } from './organizerTypes';
import { classifyAndGroupWorkflow } from './nodeTaxonomyRules';
import { classifyAndGroupFunctionalModules } from './functionalClustering';
import {
  buildClustersFromOriginalGroups,
  ClusterSpec,
  CompoundLayoutOptions,
  getSafeGroupBounds,
  getSafePos,
  sanitizeGraph
} from './layout/layoutPrimitives';
import { computeCycleSafeQuickLayout, runCompoundLayout } from './layout/compoundClusterEngine';

export type { CompoundLayoutOptions } from './layout/layoutPrimitives';
export { computeCycleSafeQuickLayout, runCompoundLayout } from './layout/compoundClusterEngine';

export function computeGroupAwareLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  mode: 'smart' | 'advanced' = 'smart',
  options?: CompoundLayoutOptions
): OrganizeLayoutResult {
  const graph = sanitizeGraph(raw);
  const clusters = buildClustersFromOriginalGroups(raw, graph, options);

  const result = runCompoundLayout(raw, clusters, direction, {
    ...options,
    nodesep: mode === 'advanced' ? 48 : 58,
    ranksep: mode === 'advanced' ? 84 : 96
  });

  const sourceGroups = raw.groups || [];
  const organizedGroups: ComfyGroup[] = [];
  sourceGroups.forEach((grp, idx) => {
    const gId = String(grp.id || `group_${idx}`);
    const bounds = result.groupPositions[gId];
    if (!bounds) return;
    organizedGroups.push({
      ...grp,
      id: gId,
      bounding: bounds
    });
  });

  return {
    ...result,
    organizedGroups: sourceGroups.length > 0 ? organizedGroups : undefined
  };
}

export function computeSemanticAutoGroupLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: CompoundLayoutOptions
): OrganizeLayoutResult {
  const { classifications, assignments } = classifyAndGroupWorkflow(raw);
  const assignedIds = new Set<string>();
  assignments.forEach(a => a.nodeIds.forEach(id => assignedIds.add(id)));

  const clusters: ClusterSpec[] = assignments.map(a => ({
    id: a.groupId,
    title: a.title,
    color: a.color,
    order: a.order,
    nodeIds: a.nodeIds,
    isSingleton: false
  }));

  raw.nodes.forEach(n => {
    const id = String(n.id);
    if (!assignedIds.has(id)) {
      clusters.push({
        id: `__single_${id}`,
        title: n.title || n.type,
        color: 'var(--color-text-muted)',
        nodeIds: [id],
        isSingleton: true
      });
    }
  });

  const { nodePositions, groupPositions } = runCompoundLayout(raw, clusters, direction, {
    ...options,
    nodesep: 56,
    ranksep: 92
  });

  const organizedGroups: ComfyGroup[] = assignments
    .filter(a => Boolean(groupPositions[a.groupId]))
    .map(a => ({
      id: a.groupId,
      title: a.title,
      color: a.color,
      font_size: 14,
      bounding: groupPositions[a.groupId]
    }));

  return { nodePositions, groupPositions, organizedGroups, classifications };
}

export function computeFunctionalAutoGroupLayout(
  raw: ComfyWorkflowRaw,
  direction: LayoutDirection = 'LR',
  options?: CompoundLayoutOptions
): OrganizeLayoutResult {
  const { assignments } = classifyAndGroupFunctionalModules(raw);
  const assignedIds = new Set<string>();
  assignments.forEach(a => a.nodeIds.forEach(id => assignedIds.add(id)));

  const clusters: ClusterSpec[] = assignments.map(a => ({
    id: a.groupId,
    title: a.title,
    color: a.color,
    order: a.order,
    nodeIds: a.nodeIds,
    isSingleton: false
  }));

  raw.nodes.forEach(n => {
    const id = String(n.id);
    if (!assignedIds.has(id)) {
      clusters.push({
        id: `__single_${id}`,
        title: n.title || n.type,
        color: 'var(--color-text-muted)',
        nodeIds: [id],
        isSingleton: true
      });
    }
  });

  const { nodePositions, groupPositions } = runCompoundLayout(raw, clusters, direction, {
    ...options,
    nodesep: 56,
    ranksep: 96
  });

  const organizedGroups: ComfyGroup[] = assignments
    .filter(a => Boolean(groupPositions[a.groupId]))
    .map(a => ({
      id: a.groupId,
      title: a.title,
      color: a.color,
      font_size: 14,
      bounding: groupPositions[a.groupId]
    }));

  return { nodePositions, groupPositions, organizedGroups };
}

export function extractOriginalLayoutResult(raw: ComfyWorkflowRaw): OrganizeLayoutResult {
  const nodePositions: Record<string, { x: number; y: number }> = {};
  const groupPositions: Record<string, [number, number, number, number]> = {};

  (raw.nodes || []).forEach(node => {
    const id = String(node.id);
    nodePositions[id] = getSafePos(node);
  });

  (raw.groups || []).forEach((g, idx) => {
    const gId = String(g.id || `group_${idx}`);
    groupPositions[gId] = getSafeGroupBounds(g);
  });

  return { nodePositions, groupPositions, organizedGroups: undefined };
}
