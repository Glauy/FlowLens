/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../types/workflow';
import { buildConnectedPortsMap } from '../../utils/graphGeometry';
import {
  CompactGroupSnapshot,
  CompactLinkSnapshot,
  CompactNodeSnapshot,
  WorkflowGraphSnapshot
} from './protocol';

const MAX_PARAM_STR_LEN = 120;
const MAX_SUMMARY_PARAMS = 8;

function summarizeWidgetValue(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    // Strip data URLs / base64 payloads
    if (trimmed.startsWith('data:')) return '[media_data_uri]';
    if (trimmed.length > MAX_PARAM_STR_LEN) {
      return `${trimmed.slice(0, MAX_PARAM_STR_LEN)}...`;
    }
    return trimmed;
  }
  return null;
}

/**
 * Compresses raw ComfyUI workflow JSON into a compact, read-only topological snapshot
 * suitable for sending to the Python backend (removes pixel coords, UI flags, and huge blobs).
 */
export function serializeWorkflowSnapshot(
  raw: ComfyWorkflowRaw,
  meta?: { workflowId?: string; workflowName?: string; modelInfo?: string }
): WorkflowGraphSnapshot {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const rawLinks = Array.isArray(raw.links) ? raw.links : [];
  const nodeMap = new Map(nodes.map(n => [String(n.id), n]));
  const connectedMap = buildConnectedPortsMap(raw);

  const compactNodes: CompactNodeSnapshot[] = nodes.map(node => {
    const id = String(node.id);
    const conn = connectedMap.get(id);

    const connectedInputs = (node.inputs || [])
      .filter((_, idx) => conn?.inputs.has(idx))
      .map(inp => inp.name);

    const unconnectedInputs = (node.inputs || [])
      .filter((_, idx) => !conn?.inputs.has(idx))
      .map(inp => inp.name);

    const connectedOutputs = (node.outputs || [])
      .filter((_, idx) => conn?.outputs.has(idx))
      .map(out => out.name);

    const summaryParams: (string | number | boolean)[] = [];
    for (const w of node.widgets_values || []) {
      if (summaryParams.length >= MAX_SUMMARY_PARAMS) break;
      const summarized = summarizeWidgetValue(w);
      if (summarized !== null) {
        summaryParams.push(summarized);
      }
    }

    return {
      id,
      type: node.type,
      ...(node.title && node.title !== node.type ? { title: node.title } : {}),
      connectedInputs,
      ...(unconnectedInputs.length > 0 ? { unconnectedInputs } : {}),
      connectedOutputs,
      summaryParams
    };
  });

  const compactLinks: CompactLinkSnapshot[] = [];
  for (const link of rawLinks) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const oId = String(link[1]);
    const oSlotIdx = Number(link[2]);
    const tId = String(link[3]);
    const tSlotIdx = Number(link[4]);
    const originNode = nodeMap.get(oId);
    const targetNode = nodeMap.get(tId);
    if (!originNode || !targetNode) continue;

    compactLinks.push({
      originId: oId,
      originSlot: originNode.outputs?.[oSlotIdx]?.name || `slot_${oSlotIdx}`,
      targetId: tId,
      targetSlot: targetNode.inputs?.[tSlotIdx]?.name || `slot_${tSlotIdx}`,
      dataType: String(link[5] || 'ANY')
    });
  }

  const existingGroups: CompactGroupSnapshot[] = (raw.groups || []).map((grp, idx) => {
    const [gx, gy, gw, gh] = Array.isArray(grp.bounding) ? grp.bounding : [0, 0, 0, 0];
    const memberIds = nodes
      .filter(n => {
        const pos = Array.isArray(n.pos) ? n.pos : [0, 0];
        return pos[0] >= gx - 30 && pos[0] <= gx + gw + 30 && pos[1] >= gy - 30 && pos[1] <= gy + gh + 30;
      })
      .map(n => String(n.id));

    return {
      id: String(grp.id || `group_${idx}`),
      title: grp.title || `Group ${idx + 1}`,
      nodeIds: memberIds
    };
  });

  return {
    schemaVersion: '1.0',
    workflowId: meta?.workflowId,
    workflowName: meta?.workflowName,
    modelInfo: meta?.modelInfo,
    nodeCount: compactNodes.length,
    linkCount: compactLinks.length,
    nodes: compactNodes,
    links: compactLinks,
    existingGroups
  };
}
