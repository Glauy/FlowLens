/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyGroup, ComfyNode, ComfyWorkflowRaw, SubgraphDefinition } from '../../../types/workflow';
import { classifyAndGroupWorkflow, SEMANTIC_STAGES } from '../nodeTaxonomyRules';
import { classifyAndGroupFunctionalModules } from '../functionalClustering';

export interface ProjectedGraphResult {
  projectedRaw: ComfyWorkflowRaw;
  projectedGroups: ComfyGroup[];
  subgraphMap: Map<string, SubgraphDefinition>;
}

export interface SubgraphInteriorResult {
  interiorRaw: ComfyWorkflowRaw;
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
}

export function getSafeSubgraphPos(node: ComfyNode): { x: number; y: number } {
  if (Array.isArray(node.pos)) {
    return { x: Number(node.pos[0]) || 0, y: Number(node.pos[1]) || 0 };
  }
  if (node.pos && typeof node.pos === 'object') {
    const p = node.pos as unknown as { 0?: number; 1?: number };
    return { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
  }
  return { x: 0, y: 0 };
}

export function cloneComfyNode(node: ComfyNode): ComfyNode {
  return {
    ...node,
    inputs: node.inputs ? node.inputs.map(inp => ({ ...inp })) : undefined,
    outputs: node.outputs
      ? node.outputs.map(out => ({ ...out, links: out.links ? [...out.links] : null }))
      : undefined,
    properties: node.properties ? { ...node.properties } : undefined,
    widgets_values: node.widgets_values ? [...node.widgets_values] : undefined
  };
}

export function buildAutoStageSubgraphs(
  raw: ComfyWorkflowRaw,
  mode: 'semantic' | 'functional' = 'semantic',
  explicitGroups?: ComfyGroup[],
  nodePositions?: Record<string, { x: number; y: number }>
): SubgraphDefinition[] {
  const hasLlmGroups = Boolean(
    explicitGroups?.some(g => String(g.id || '').startsWith('func_llm_')) && nodePositions
  );

  let assignments: Array<{ groupId: string; title: string; color: string; nodeIds: string[] }>;
  if (hasLlmGroups && explicitGroups && nodePositions) {
    assignments = explicitGroups
      .filter(g => String(g.id || '') !== 'func_utility' && Array.isArray(g.bounding) && g.bounding.length === 4)
      .map((g, idx) => {
        const [gx, gy, gw, gh] = g.bounding;
        const nodeIds = (raw.nodes || [])
          .filter(n => {
            const nid = String(n.id);
            const pos = nodePositions[nid];
            const x = pos ? pos.x : n.pos?.[0] ?? 0;
            const y = pos ? pos.y : n.pos?.[1] ?? 0;
            const w = Array.isArray(n.size) ? n.size[0] : 220;
            const h = Array.isArray(n.size) ? n.size[1] : 110;
            const cx = x + w / 2;
            const cy = y + h / 2;
            return cx >= gx && cx <= gx + gw && cy >= gy && cy <= gy + gh;
          })
          .map(n => String(n.id));
        return {
          groupId: String(g.id || `func_llm_${idx + 1}`),
          title: g.title || `模块 ${idx + 1}`,
          color: g.color || 'var(--color-primary-text)',
          nodeIds
        };
      });
  } else {
    assignments =
      mode === 'functional'
        ? classifyAndGroupFunctionalModules(raw).assignments
        : classifyAndGroupWorkflow(raw).assignments;
  }

  const subgraphs: SubgraphDefinition[] = [];
  for (const assignment of assignments) {
    if (assignment.nodeIds.length < 2) continue;
    subgraphs.push({
      id: `sg_${assignment.groupId}`,
      title: assignment.title,
      color: assignment.color,
      stage: assignment.groupId,
      nodeIds: [...assignment.nodeIds],
      collapsed: true,
      source: 'auto'
    });
  }
  return subgraphs;
}

export function createSubgraphFromSelection(
  raw: ComfyWorkflowRaw,
  selectedIds: string[],
  existingSubgraphs: SubgraphDefinition[],
  customTitle?: string
): { created: SubgraphDefinition; nextSubgraphs: SubgraphDefinition[] } | null {
  const validRawNodeIds = new Set((raw.nodes || []).map(n => String(n.id)));
  const existingById = new Map(existingSubgraphs.map(s => [s.id, s]));

  const expandedIds = new Set<string>();
  for (const id of selectedIds) {
    const sg = existingById.get(id);
    if (sg) {
      sg.nodeIds.forEach(nid => {
        if (validRawNodeIds.has(nid)) expandedIds.add(nid);
      });
    } else if (validRawNodeIds.has(id)) {
      expandedIds.add(id);
    }
  }

  const nodeIds = Array.from(expandedIds);
  if (nodeIds.length < 2) return null;

  const { classifications } = classifyAndGroupWorkflow(raw);
  const stageByNode = new Map(classifications.map(c => [c.nodeId, c.stage]));
  const stageCounts = new Map<string, number>();
  for (const nid of nodeIds) {
    const st = stageByNode.get(nid) || 'utility';
    stageCounts.set(st, (stageCounts.get(st) || 0) + 1);
  }
  let topStage: keyof typeof SEMANTIC_STAGES = 'utility';
  let bestCount = -1;
  stageCounts.forEach((cnt, st) => {
    if (cnt > bestCount && st in SEMANTIC_STAGES) {
      bestCount = cnt;
      topStage = st as keyof typeof SEMANTIC_STAGES;
    }
  });

  const stageMeta = SEMANTIC_STAGES[topStage] || SEMANTIC_STAGES.utility;
  const existingCustomCount = existingSubgraphs.filter(s => s.source === 'custom').length;
  const defaultTitle =
    customTitle?.trim() ||
    `子图 #${existingCustomCount + 1} · ${stageMeta.title.replace(/^\d+\s*·\s*/, '')}`;

  const created: SubgraphDefinition = {
    id: `sg_custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    title: defaultTitle,
    color: stageMeta.color,
    stage: topStage,
    nodeIds,
    collapsed: true,
    source: 'custom'
  };

  const assignedSet = new Set(nodeIds);
  const nextSubgraphs: SubgraphDefinition[] = [];
  for (const prev of existingSubgraphs) {
    const remaining = prev.nodeIds.filter(nid => !assignedSet.has(nid));
    if (remaining.length >= 2) {
      nextSubgraphs.push({ ...prev, nodeIds: remaining });
    }
  }
  nextSubgraphs.push(created);

  return { created, nextSubgraphs };
}
