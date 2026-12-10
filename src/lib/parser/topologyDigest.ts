/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyNode,
  ComfyWorkflowRaw,
  ComfyWorkflowTopologyDigest,
  WorkflowRecord,
  WorkflowSummaryRecord
} from '../../types/workflow';

export interface SimilarWorkflowMatch {
  id: string;
  name: string;
  modelInfo: string;
  similarity: number;
}

export function computeFingerprint(raw: ComfyWorkflowRaw): string {
  try {
    const nodeSignatures = raw.nodes
      .map(n => `${n.type}:${(n.inputs || []).map(i => `${i.name}:${i.type}`).join(',')}`)
      .sort()
      .join('|');
    const linkSignatures = raw.links
      .map(l => `${l[1]}-${l[2]}->${l[3]}-${l[4]}`)
      .sort()
      .join(';');

    let hash = 0;
    const str = `${nodeSignatures}#${linkSignatures}`;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0;
    }
    return 'fp_' + Math.abs(hash).toString(16).padStart(8, '0');
  } catch {
    return 'fp_' + Math.random().toString(36).substring(2, 10);
  }
}

/**
 * Computes Jaccard similarity (0..1) between two ComfyUI workflows using their
 * node-type multisets, resilient to minor parameter edits or layout shifts.
 */
export function computeTopologySimilarity(
  rawA: ComfyWorkflowRaw,
  rawB: ComfyWorkflowRaw
): number {
  const nodesA = Array.isArray(rawA?.nodes) ? rawA.nodes : [];
  const nodesB = Array.isArray(rawB?.nodes) ? rawB.nodes : [];
  if (nodesA.length === 0 || nodesB.length === 0) return 0;

  const countMap = (nodes: ComfyNode[]) => {
    const m = new Map<string, number>();
    for (const n of nodes) {
      const key = String(n.type || 'Unknown').trim();
      m.set(key, (m.get(key) || 0) + 1);
    }
    return m;
  };

  const mapA = countMap(nodesA);
  const mapB = countMap(nodesB);
  const allTypes = new Set<string>([...mapA.keys(), ...mapB.keys()]);

  let intersection = 0;
  let union = 0;
  for (const t of allTypes) {
    const a = mapA.get(t) || 0;
    const b = mapB.get(t) || 0;
    intersection += Math.min(a, b);
    union += Math.max(a, b);
  }
  return union === 0 ? 0 : Number((intersection / union).toFixed(3));
}

export function buildTopologyDigest(rawJson?: string): ComfyWorkflowTopologyDigest | undefined {
  if (!rawJson) return undefined;
  try {
    const parsed = JSON.parse(rawJson) as Partial<ComfyWorkflowRaw>;
    const nodes = Array.isArray(parsed?.nodes)
      ? parsed.nodes.map(n => ({
          id: n.id,
          type: String(n.type || ''),
          ...(n.title ? { title: String(n.title) } : {}),
          pos: Array.isArray(n.pos)
            ? ([Number(n.pos[0]) || 0, Number(n.pos[1]) || 0] as [number, number])
            : ([0, 0] as [number, number]),
          size: Array.isArray(n.size) || (n.size && typeof n.size === 'object')
            ? n.size
            : ([220, 120] as [number, number])
        }))
      : [];
    const links = Array.isArray(parsed?.links) ? parsed.links : [];
    const groups = Array.isArray(parsed?.groups) ? parsed.groups : undefined;
    return {
      nodes,
      links,
      ...(groups && groups.length > 0 ? { groups } : {})
    };
  } catch {
    return undefined;
  }
}

export function findSimilarWorkflows(
  raw: ComfyWorkflowRaw,
  candidates: (WorkflowRecord | WorkflowSummaryRecord)[],
  options?: { excludeId?: string; excludeFingerprint?: string; threshold?: number }
): SimilarWorkflowMatch[] {
  const threshold = options?.threshold ?? 0.72;
  if (!raw?.nodes || raw.nodes.length < 3) return [];

  const matches: SimilarWorkflowMatch[] = [];
  for (const wf of candidates) {
    if (options?.excludeId && wf.id === options.excludeId) continue;
    if (options?.excludeFingerprint && wf.fingerprint === options.excludeFingerprint) continue;

    let candidateRaw: ComfyWorkflowRaw | null = null;
    const digest = 'topologyDigest' in wf ? wf.topologyDigest : undefined;
    if (digest && Array.isArray(digest.nodes)) {
      candidateRaw = {
        nodes: digest.nodes as ComfyNode[],
        links: digest.links || []
      };
    } else if (wf.rawJson) {
      try {
        candidateRaw = JSON.parse(wf.rawJson) as ComfyWorkflowRaw;
      } catch {
        candidateRaw = null;
      }
    }

    if (!candidateRaw || !Array.isArray(candidateRaw.nodes) || candidateRaw.nodes.length < 3) continue;
    const similarity = computeTopologySimilarity(raw, candidateRaw);
    if (similarity >= threshold) {
      matches.push({
        id: wf.id,
        name: wf.name,
        modelInfo: wf.modelInfo,
        similarity
      });
    }
  }
  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 3);
}

/**
 * Normalizes node size to [width, height]
 */
export function getNodeDimensions(node: ComfyNode): [number, number] {
  if (Array.isArray(node.size)) {
    return [Math.max(160, node.size[0] || 220), Math.max(80, node.size[1] || 120)];
  } else if (node.size && typeof node.size === 'object') {
    const s = node.size as { 0: number; 1: number };
    return [Math.max(160, s[0] || 220), Math.max(80, s[1] || 120)];
  }
  return [220, 120];
}
