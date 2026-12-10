/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyGroup,
  ComfyLink,
  ComfyNode,
  ComfyNodeInput,
  ComfyNodeOutput,
  ComfyWorkflowRaw,
  SubgraphDefinition
} from '../../types/workflow';
import {
  buildAutoStageSubgraphs,
  cloneComfyNode,
  createSubgraphFromSelection,
  getSafeSubgraphPos,
  ProjectedGraphResult,
  SubgraphInteriorResult
} from './projection/subgraphBuilders';
import { projectSubgraphInterior } from './projection/subgraphInteriorProjector';

export type { ProjectedGraphResult, SubgraphInteriorResult };
export { buildAutoStageSubgraphs, createSubgraphFromSelection, projectSubgraphInterior };

/**
 * Projects a raw ComfyWorkflowRaw by collapsing active SubgraphDefinitions into composite Subgraph nodes
 * with cleanly wired external boundary ports and filtered groups.
 */
export function projectGraphWithSubgraphs(
  raw: ComfyWorkflowRaw,
  subgraphs: SubgraphDefinition[],
  activeGroups?: ComfyGroup[],
  nodePositionsHint?: Record<string, { x: number; y: number }>,
  groupPositionsHint?: Record<string, [number, number, number, number]>
): ProjectedGraphResult {
  const subgraphMap = new Map<string, SubgraphDefinition>();
  subgraphs.forEach(sg => subgraphMap.set(sg.id, sg));

  const collapsedSubgraphs = subgraphs.filter(sg => sg.collapsed && sg.nodeIds.length > 0);
  const baseGroups = activeGroups ?? raw.groups ?? [];

  if (collapsedSubgraphs.length === 0) {
    return {
      projectedRaw: raw,
      projectedGroups: baseGroups,
      subgraphMap
    };
  }

  const rawNodeMap = new Map<string, ComfyNode>();
  (raw.nodes || []).forEach(n => rawNodeMap.set(String(n.id), n));

  const nodeToCollapsedSg = new Map<string, SubgraphDefinition>();
  const validCollapsed: SubgraphDefinition[] = [];

  for (const sg of collapsedSubgraphs) {
    const validMembers = sg.nodeIds.filter(nid => rawNodeMap.has(nid) && !nodeToCollapsedSg.has(nid));
    if (validMembers.length === 0) continue;
    validMembers.forEach(nid => nodeToCollapsedSg.set(nid, sg));
    validCollapsed.push({ ...sg, nodeIds: validMembers });
  }

  if (validCollapsed.length === 0) {
    return {
      projectedRaw: raw,
      projectedGroups: baseGroups,
      subgraphMap
    };
  }

  interface BoundaryInPort {
    key: string;
    name: string;
    type: string;
    targetKeys: Set<string>;
  }

  interface BoundaryOutPort {
    key: string;
    name: string;
    type: string;
  }

  const sgIncomingMap = new Map<string, BoundaryInPort[]>();
  const sgIncomingLookup = new Map<string, Map<string, number>>();
  const sgIncomingOriginLookup = new Map<string, Map<string, number>>();

  const sgOutgoingMap = new Map<string, BoundaryOutPort[]>();
  const sgOutgoingLookup = new Map<string, Map<string, number>>();

  validCollapsed.forEach(sg => {
    sgIncomingMap.set(sg.id, []);
    sgIncomingLookup.set(sg.id, new Map());
    sgIncomingOriginLookup.set(sg.id, new Map());
    sgOutgoingMap.set(sg.id, []);
    sgOutgoingLookup.set(sg.id, new Map());
  });

  const disambiguatePortName = (
    rawName: string,
    node: ComfyNode | undefined,
    existingNames: Set<string>
  ): string => {
    const clean = rawName.trim() || 'DATA';
    if (!existingNames.has(clean)) {
      existingNames.add(clean);
      return clean;
    }
    const prefix = (node?.title || node?.type || `#${node?.id || ''}`).slice(0, 10);
    let candidate = `${prefix}·${clean}`;
    let counter = 2;
    while (existingNames.has(candidate)) {
      candidate = `${prefix}·${clean}_${counter++}`;
    }
    existingNames.add(candidate);
    return candidate;
  };

  const usedInputNamesPerSg = new Map<string, Set<string>>();
  const usedOutputNamesPerSg = new Map<string, Set<string>>();
  validCollapsed.forEach(sg => {
    usedInputNamesPerSg.set(sg.id, new Set());
    usedOutputNamesPerSg.set(sg.id, new Set());
  });

  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const [, originIdRaw, originSlot, targetIdRaw, targetSlot, linkType] = link;
    const oId = String(originIdRaw);
    const tId = String(targetIdRaw);
    const originNode = rawNodeMap.get(oId);
    const targetNode = rawNodeMap.get(tId);
    if (!originNode || !targetNode) continue;

    const originSg = nodeToCollapsedSg.get(oId);
    const targetSg = nodeToCollapsedSg.get(tId);
    if (originSg && targetSg && originSg.id === targetSg.id) continue;

    if (originSg) {
      const outKey = `${oId}::${originSlot}`;
      const lookup = sgOutgoingLookup.get(originSg.id)!;
      if (!lookup.has(outKey)) {
        const origPort = originNode.outputs?.[originSlot];
        const portType = String(linkType || origPort?.type || 'ANY');
        const rawLabel = origPort?.name || portType;
        const name = disambiguatePortName(rawLabel, originNode, usedOutputNamesPerSg.get(originSg.id)!);
        const list = sgOutgoingMap.get(originSg.id)!;
        const idx = list.length;
        list.push({ key: outKey, name, type: portType });
        lookup.set(outKey, idx);
      }
    }

    if (targetSg) {
      const originKey = `${oId}::${originSlot}`;
      const targetKey = `${tId}::${targetSlot}`;
      const originLookup = sgIncomingOriginLookup.get(targetSg.id)!;
      const targetLookup = sgIncomingLookup.get(targetSg.id)!;

      if (originLookup.has(originKey)) {
        const existingIdx = originLookup.get(originKey)!;
        sgIncomingMap.get(targetSg.id)![existingIdx].targetKeys.add(targetKey);
        targetLookup.set(targetKey, existingIdx);
      } else {
        const tgtPort = targetNode.inputs?.[targetSlot];
        const origPort = originNode.outputs?.[originSlot];
        const portType = String(linkType || tgtPort?.type || origPort?.type || 'ANY');
        const rawLabel = tgtPort?.name || origPort?.name || portType;
        const name = disambiguatePortName(rawLabel, targetNode, usedInputNamesPerSg.get(targetSg.id)!);
        const list = sgIncomingMap.get(targetSg.id)!;
        const idx = list.length;
        list.push({
          key: originKey,
          name,
          type: portType,
          targetKeys: new Set([targetKey])
        });
        originLookup.set(originKey, idx);
        targetLookup.set(targetKey, idx);
      }
    }
  }

  const projectedNodes: ComfyNode[] = [];
  const projectedNodeMap = new Map<string, ComfyNode>();

  for (const node of raw.nodes || []) {
    const id = String(node.id);
    if (nodeToCollapsedSg.has(id)) continue;
    const cloned = cloneComfyNode(node);
    cloned.inputs?.forEach(inp => {
      inp.link = null;
    });
    cloned.outputs?.forEach(out => {
      out.links = [];
    });
    projectedNodes.push(cloned);
    projectedNodeMap.set(id, cloned);
  }

  for (const sg of validCollapsed) {
    const members = sg.nodeIds
      .map(nid => rawNodeMap.get(nid))
      .filter((n): n is ComfyNode => Boolean(n));

    let sumX = 0;
    let sumY = 0;
    members.forEach(m => {
      const p = nodePositionsHint?.[String(m.id)] || getSafeSubgraphPos(m);
      sumX += p.x;
      sumY += p.y;
    });
    const centroidX = Math.round(sumX / Math.max(1, members.length));
    const centroidY = Math.round(sumY / Math.max(1, members.length));

    const summarySet = new Set<string>();
    const summaryItems: string[] = [];
    for (const m of members) {
      const label = (m.title || m.type || '').trim();
      if (label && !summarySet.has(label)) {
        summarySet.add(label);
        summaryItems.push(label);
      }
      if (summaryItems.length >= 6) break;
    }

    const inputs: ComfyNodeInput[] = (sgIncomingMap.get(sg.id) || []).map((p, idx) => ({
      name: p.name,
      type: p.type,
      link: null,
      slot_index: idx
    }));

    const outputs: ComfyNodeOutput[] = (sgOutgoingMap.get(sg.id) || []).map((p, idx) => ({
      name: p.name,
      type: p.type,
      links: [],
      slot_index: idx
    }));

    const syntheticNode: ComfyNode = {
      id: sg.id,
      type: 'Subgraph',
      title: sg.title,
      pos: [centroidX, centroidY],
      size: [276, 176],
      inputs,
      outputs,
      properties: {
        isSubgraph: true,
        subgraphId: sg.id,
        subgraphColor: sg.color,
        subgraphStage: sg.stage,
        memberCount: members.length,
        memberNodeIds: members.map(m => String(m.id)),
        summaryItems
      }
    };

    projectedNodes.push(syntheticNode);
    projectedNodeMap.set(sg.id, syntheticNode);
  }

  const projectedLinks: ComfyLink[] = [];
  const seenProjectedWires = new Set<string>();
  let nextLinkId = (raw.last_link_id || 1000) + 1;

  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const [origLinkId, originIdRaw, originSlot, targetIdRaw, targetSlot, linkType] = link;
    const oId = String(originIdRaw);
    const tId = String(targetIdRaw);
    if (!rawNodeMap.has(oId) || !rawNodeMap.has(tId)) continue;

    const originSg = nodeToCollapsedSg.get(oId);
    const targetSg = nodeToCollapsedSg.get(tId);
    if (originSg && targetSg && originSg.id === targetSg.id) continue;

    const projOriginId: number | string = originSg ? originSg.id : originIdRaw;
    const projOriginSlot: number = originSg
      ? sgOutgoingLookup.get(originSg.id)!.get(`${oId}::${originSlot}`) ?? 0
      : originSlot;

    const projTargetId: number | string = targetSg ? targetSg.id : targetIdRaw;
    const projTargetSlot: number = targetSg
      ? sgIncomingLookup.get(targetSg.id)!.get(`${tId}::${targetSlot}`) ?? 0
      : targetSlot;

    const wireSig = `${projOriginId}:${projOriginSlot}->${projTargetId}:${projTargetSlot}`;
    if (seenProjectedWires.has(wireSig)) continue;
    seenProjectedWires.add(wireSig);

    const assignedLinkId = Number(origLinkId) || nextLinkId++;
    const resolvedType = String(linkType || 'ANY');
    projectedLinks.push([
      assignedLinkId,
      projOriginId,
      projOriginSlot,
      projTargetId,
      projTargetSlot,
      resolvedType
    ]);

    const pOriginNode = projectedNodeMap.get(String(projOriginId));
    const pTargetNode = projectedNodeMap.get(String(projTargetId));
    if (pOriginNode?.outputs?.[projOriginSlot]) {
      if (!Array.isArray(pOriginNode.outputs[projOriginSlot].links)) {
        pOriginNode.outputs[projOriginSlot].links = [];
      }
      pOriginNode.outputs[projOriginSlot].links!.push(assignedLinkId);
    }
    if (pTargetNode?.inputs?.[projTargetSlot]) {
      pTargetNode.inputs[projTargetSlot].link = assignedLinkId;
    }
  }

  const collapsedStageSet = new Set(validCollapsed.map(sg => sg.stage).filter(Boolean));
  const collapsedSgIdSet = new Set(validCollapsed.map(sg => sg.id));
  const visibleNodePositions = new Map<string, { x: number; y: number }>();
  for (const n of raw.nodes || []) {
    const id = String(n.id);
    if (nodeToCollapsedSg.has(id)) continue;
    visibleNodePositions.set(id, nodePositionsHint?.[id] || getSafeSubgraphPos(n));
  }

  const projectedGroups = baseGroups.filter((grp, idx) => {
    const gId = String(grp.id || `group_${idx}`);
    if (collapsedSgIdSet.has(`sg_${gId}`) || collapsedStageSet.has(gId)) {
      return false;
    }
    if (gId.startsWith('semantic_')) {
      const stage = gId.replace('semantic_', '');
      if (collapsedStageSet.has(stage)) return false;
    }
    const bounds = groupPositionsHint?.[gId] || grp.bounding;
    if (Array.isArray(bounds) && bounds.length >= 4) {
      const [gx, gy, gw, gh] = bounds;
      let hasVisibleMember = false;
      for (const [, pos] of visibleNodePositions.entries()) {
        if (pos.x >= gx - 40 && pos.x <= gx + gw + 40 && pos.y >= gy - 40 && pos.y <= gy + gh + 40) {
          hasVisibleMember = true;
          break;
        }
      }
      if (!hasVisibleMember && visibleNodePositions.size > 0) return false;
    }
    return true;
  });

  return {
    projectedRaw: {
      ...raw,
      nodes: projectedNodes,
      links: projectedLinks,
      groups: projectedGroups
    },
    projectedGroups,
    subgraphMap
  };
}
