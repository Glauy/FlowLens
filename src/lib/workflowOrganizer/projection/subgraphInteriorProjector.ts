/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyLink,
  ComfyNativeSubgraph,
  ComfyNode,
  ComfyNodeInput,
  ComfyNodeOutput,
  ComfyWorkflowRaw,
  LayoutDirection,
  SubgraphDefinition
} from '../../../types/workflow';
import { computeGroupAwareLayout } from '../compoundLayout';
import { cloneComfyNode, SubgraphInteriorResult } from './subgraphBuilders';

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
    const interiorNodes = (nativeSubgraph.nodes || []).map(cloneComfyNode);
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
    const cloned = cloneComfyNode(node);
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
  const proxyInLookup = new Map<string, number>();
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
