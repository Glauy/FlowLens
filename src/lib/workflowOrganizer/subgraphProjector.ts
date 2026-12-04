/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyGroup,
  ComfyLink,
  ComfyNativeSubgraph,
  ComfyNode,
  ComfyNodeInput,
  ComfyNodeOutput,
  ComfyWorkflowRaw,
  LayoutDirection,
  SubgraphDefinition
} from '../../types/workflow';
import { classifyAndGroupWorkflow, SEMANTIC_STAGES } from './nodeTaxonomyRules';
import { classifyAndGroupFunctionalModules } from './functionalClustering';
import { computeGroupAwareLayout } from './compoundLayout';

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

function getSafePos(node: ComfyNode): { x: number; y: number } {
  if (Array.isArray(node.pos)) {
    return { x: Number(node.pos[0]) || 0, y: Number(node.pos[1]) || 0 };
  }
  if (node.pos && typeof node.pos === 'object') {
    const p = node.pos as unknown as { 0?: number; 1?: number };
    return { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
  }
  return { x: 0, y: 0 };
}

function cloneNode(node: ComfyNode): ComfyNode {
  return {
    ...node,
    inputs: node.inputs ? node.inputs.map(inp => ({ ...inp })) : undefined,
    outputs: node.outputs ? node.outputs.map(out => ({ ...out, links: out.links ? [...out.links] : null })) : undefined,
    properties: node.properties ? { ...node.properties } : undefined,
    widgets_values: node.widgets_values ? [...node.widgets_values] : undefined
  };
}

/**
 * Automatically packs semantic stages or functional modules with >= 2 nodes into collapsible Subgraph modules.
 */
export function buildAutoStageSubgraphs(
  raw: ComfyWorkflowRaw,
  mode: 'semantic' | 'functional' = 'semantic'
): SubgraphDefinition[] {
  const { assignments } =
    mode === 'functional' ? classifyAndGroupFunctionalModules(raw) : classifyAndGroupWorkflow(raw);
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

/**
 * Resolves raw node IDs from a user selection (expanding any synthetic Subgraph node ID back into its underlying nodes)
 * and creates a new collapsed custom SubgraphDefinition.
 */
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

  // Infer best semantic stage label from selected nodes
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

  // Remove reassigned nodes from any previous subgraphs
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

  // Map every internal node ID to its collapsed Subgraph owner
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

  // Track boundary input & output ports per collapsed Subgraph
  interface BoundaryInPort {
    key: string; // `${originId}::${originSlot}`
    name: string;
    type: string;
    targetKeys: Set<string>; // `${targetId}::${targetSlot}`
  }

  interface BoundaryOutPort {
    key: string; // `${originId}::${originSlot}`
    name: string;
    type: string;
  }

  const sgIncomingMap = new Map<string, BoundaryInPort[]>();
  const sgIncomingLookup = new Map<string, Map<string, number>>(); // sgId -> `${targetId}::${targetSlot}` -> inputIdx
  const sgIncomingOriginLookup = new Map<string, Map<string, number>>(); // sgId -> `${originId}::${originSlot}` -> inputIdx

  const sgOutgoingMap = new Map<string, BoundaryOutPort[]>();
  const sgOutgoingLookup = new Map<string, Map<string, number>>(); // sgId -> `${originId}::${originSlot}` -> outputIdx

  validCollapsed.forEach(sg => {
    sgIncomingMap.set(sg.id, []);
    sgIncomingLookup.set(sg.id, new Map());
    sgIncomingOriginLookup.set(sg.id, new Map());
    sgOutgoingMap.set(sg.id, []);
    sgOutgoingLookup.set(sg.id, new Map());
  });

  // Helper to produce concise, collision-free port labels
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

    // Outgoing boundary from originSg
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

    // Incoming boundary into targetSg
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

  // Build projected visible nodes
  const projectedNodes: ComfyNode[] = [];
  const projectedNodeMap = new Map<string, ComfyNode>();

  for (const node of raw.nodes || []) {
    const id = String(node.id);
    if (nodeToCollapsedSg.has(id)) continue;
    const cloned = cloneNode(node);
    // Clear link references cleanly so we re-bind only surviving projected links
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
      const p = nodePositionsHint?.[String(m.id)] || getSafePos(m);
      sumX += p.x;
      sumY += p.y;
    });
    const centroidX = Math.round(sumX / Math.max(1, members.length));
    const centroidY = Math.round(sumY / Math.max(1, members.length));

    // Summarize member node types (deduped up to 4 + overflow count inside UI)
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

  // Remap links cleanly & deduplicate fan-in to same Subgraph boundary port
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

  // Filter out groups whose member nodes are completely collapsed inside Subgraphs
  const collapsedStageSet = new Set(validCollapsed.map(sg => sg.stage).filter(Boolean));
  const collapsedSgIdSet = new Set(validCollapsed.map(sg => sg.id));
  const visibleNodePositions = new Map<string, { x: number; y: number }>();
  for (const n of raw.nodes || []) {
    const id = String(n.id);
    if (nodeToCollapsedSg.has(id)) continue;
    visibleNodePositions.set(id, nodePositionsHint?.[id] || getSafePos(n));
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

/**
 * Builds an isolated, cleanly laid out canvas view of a Subgraph's interior,
 * synthesizing boundary Input/Output proxy nodes so external connections remain legible.
 */
export function projectSubgraphInterior(
  raw: ComfyWorkflowRaw,
  subgraph: SubgraphDefinition,
  direction: LayoutDirection = 'LR',
  nativeSubgraph?: ComfyNativeSubgraph
): SubgraphInteriorResult {
  if (nativeSubgraph) {
    const interiorNodes = (nativeSubgraph.nodes || []).map(cloneNode);
    const interiorLinks = (nativeSubgraph.links || []).map(l => [...l] as ComfyLink);
    const interiorRaw: ComfyWorkflowRaw = {
      nodes: interiorNodes,
      links: interiorLinks,
      groups: nativeSubgraph.groups || []
    };
    const layout = computeGroupAwareLayout(interiorRaw, direction, 'smart', {
      hideUnconnectedPorts: false
    });
    return {
      interiorRaw,
      nodePositions: layout.nodePositions,
      groupPositions: layout.groupPositions
    };
  }

  const memberSet = new Set(subgraph.nodeIds);
  const rawNodeMap = new Map<string, ComfyNode>();
  (raw.nodes || []).forEach(n => rawNodeMap.set(String(n.id), n));

  const interiorNodes: ComfyNode[] = [];
  const interiorNodeMap = new Map<string, ComfyNode>();

  for (const nid of subgraph.nodeIds) {
    const node = rawNodeMap.get(nid);
    if (!node) continue;
    const cloned = cloneNode(node);
    cloned.inputs?.forEach(i => {
      i.link = null;
    });
    cloned.outputs?.forEach(o => {
      o.links = [];
    });
    interiorNodes.push(cloned);
    interiorNodeMap.set(nid, cloned);
  }

  const interiorLinks: ComfyLink[] = [];
  const proxyInOutputs: ComfyNodeOutput[] = [];
  const proxyOutInputs: ComfyNodeInput[] = [];
  const proxyInLookup = new Map<string, number>(); // `${oId}::${oSlot}` -> proxyOutIdx
  let syntheticLinkId = (raw.last_link_id || 5000) + 100;

  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const [origLinkId, originIdRaw, originSlot, targetIdRaw, targetSlot, linkType] = link;
    const oId = String(originIdRaw);
    const tId = String(targetIdRaw);
    const oIn = memberSet.has(oId);
    const tIn = memberSet.has(tId);

    if (oIn && tIn) {
      const linkId = Number(origLinkId) || syntheticLinkId++;
      const resolvedType = String(linkType || 'ANY');
      interiorLinks.push([linkId, originIdRaw, originSlot, targetIdRaw, targetSlot, resolvedType]);
      const oNode = interiorNodeMap.get(oId);
      const tNode = interiorNodeMap.get(tId);
      if (oNode?.outputs?.[originSlot]) {
        if (!Array.isArray(oNode.outputs[originSlot].links)) oNode.outputs[originSlot].links = [];
        oNode.outputs[originSlot].links!.push(linkId);
      }
      if (tNode?.inputs?.[targetSlot]) {
        tNode.inputs[targetSlot].link = linkId;
      }
    } else if (!oIn && tIn) {
      // External -> Internal (create output port on __sg_proxy_in)
      const extOrigin = rawNodeMap.get(oId);
      const intTarget = interiorNodeMap.get(tId);
      const key = `${oId}::${originSlot}`;
      const portType = String(
        linkType || extOrigin?.outputs?.[originSlot]?.type || intTarget?.inputs?.[targetSlot]?.type || 'ANY'
      );

      let proxyOutIdx = proxyInLookup.get(key);
      if (proxyOutIdx === undefined) {
        const extTitle = (extOrigin?.title || extOrigin?.type || `#${oId}`).slice(0, 12);
        const portName = intTarget?.inputs?.[targetSlot]?.name || portType;
        proxyOutIdx = proxyInOutputs.length;
        proxyInOutputs.push({
          name: `${extTitle} · ${portName}`,
          type: portType,
          links: [],
          slot_index: proxyOutIdx
        });
        proxyInLookup.set(key, proxyOutIdx);
      }

      const linkId = syntheticLinkId++;
      interiorLinks.push([linkId, '__sg_proxy_in', proxyOutIdx, targetIdRaw, targetSlot, portType]);
      proxyInOutputs[proxyOutIdx].links!.push(linkId);
      if (intTarget?.inputs?.[targetSlot]) {
        intTarget.inputs[targetSlot].link = linkId;
      }
    } else if (oIn && !tIn) {
      // Internal -> External (create input port on __sg_proxy_out)
      const intOrigin = interiorNodeMap.get(oId);
      const extTarget = rawNodeMap.get(tId);
      const portType = String(
        linkType || intOrigin?.outputs?.[originSlot]?.type || extTarget?.inputs?.[targetSlot]?.type || 'ANY'
      );
      const extTitle = (extTarget?.title || extTarget?.type || `#${tId}`).slice(0, 12);
      const portName = intOrigin?.outputs?.[originSlot]?.name || portType;
      const proxyInIdx = proxyOutInputs.length;
      const linkId = syntheticLinkId++;

      proxyOutInputs.push({
        name: `${portName} → ${extTitle}`,
        type: portType,
        link: linkId,
        slot_index: proxyInIdx
      });

      interiorLinks.push([linkId, originIdRaw, originSlot, '__sg_proxy_out', proxyInIdx, portType]);
      if (intOrigin?.outputs?.[originSlot]) {
        if (!Array.isArray(intOrigin.outputs[originSlot].links)) intOrigin.outputs[originSlot].links = [];
        intOrigin.outputs[originSlot].links!.push(linkId);
      }
    }
  }

  const finalNodes: ComfyNode[] = [];
  if (proxyInOutputs.length > 0) {
    finalNodes.push({
      id: '__sg_proxy_in',
      type: 'SubgraphInput',
      title: '外部输入接口',
      pos: [0, 0],
      size: [220, 100],
      outputs: proxyInOutputs,
      properties: { isBoundaryProxy: true }
    });
  }
  finalNodes.push(...interiorNodes);
  if (proxyOutInputs.length > 0) {
    finalNodes.push({
      id: '__sg_proxy_out',
      type: 'SubgraphOutput',
      title: '外部输出接口',
      pos: [0, 0],
      size: [220, 100],
      inputs: proxyOutInputs,
      properties: { isBoundaryProxy: true }
    });
  }

  const interiorRaw: ComfyWorkflowRaw = {
    nodes: finalNodes,
    links: interiorLinks,
    groups: []
  };

  const layout = computeGroupAwareLayout(interiorRaw, direction, 'smart', {
    hideUnconnectedPorts: false
  });

  return {
    interiorRaw,
    nodePositions: layout.nodePositions,
    groupPositions: {}
  };
}
