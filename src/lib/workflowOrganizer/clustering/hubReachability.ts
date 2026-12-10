/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode, ComfyWorkflowRaw } from '../../../types/workflow';
import {
  CAPABILITY_META,
  detectNodeCapability,
  FunctionalCapability,
  getTextSignature,
  isDecodeOrPostBridge,
  isEncodeOrPreBridge,
  isLoaderNode,
  isMediaSourceNode,
  isSamplerHub,
  isTerminalSinkNode,
  PassHub,
  resolveWirelessSetGetKey
} from './capabilityDetector';

export type SpecialBucket = 'shared_base' | 'shared_cond' | 'outputs' | 'utility';

export interface GraphTopologyContext {
  nodes: ComfyNode[];
  nodeMap: Map<string, ComfyNode>;
  adjOut: Map<string, Set<string>>;
  adjIn: Map<string, Set<string>>;
  rank: Map<string, number>;
}

export function buildFunctionalGraphTopology(raw: ComfyWorkflowRaw): GraphTopologyContext {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.filter(Boolean) : [];
  const nodeMap = new Map<string, ComfyNode>();
  nodes.forEach(n => nodeMap.set(String(n.id), n));

  const adjOut = new Map<string, Set<string>>();
  const adjIn = new Map<string, Set<string>>();
  nodes.forEach(n => {
    const id = String(n.id);
    adjOut.set(id, new Set());
    adjIn.set(id, new Set());
  });

  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const oId = String(link[1]);
    const tId = String(link[3]);
    if (oId === tId || !nodeMap.has(oId) || !nodeMap.has(tId)) continue;
    adjOut.get(oId)!.add(tId);
    adjIn.get(tId)!.add(oId);
  }

  // Resolve virtual SetNode -> GetNode wireless routing edges
  const setNodesByKey = new Map<string, string[]>();
  const getNodesByKey = new Map<string, string[]>();
  nodes.forEach(n => {
    const sg = resolveWirelessSetGetKey(n);
    if (!sg) return;
    const id = String(n.id);
    if (sg.kind === 'set') {
      if (!setNodesByKey.has(sg.key)) setNodesByKey.set(sg.key, []);
      setNodesByKey.get(sg.key)!.push(id);
    } else {
      if (!getNodesByKey.has(sg.key)) getNodesByKey.set(sg.key, []);
      getNodesByKey.get(sg.key)!.push(id);
    }
  });
  setNodesByKey.forEach((sets, key) => {
    const gets = getNodesByKey.get(key);
    if (!gets) return;
    sets.forEach(sId => {
      gets.forEach(gId => {
        if (sId !== gId) {
          adjOut.get(sId)!.add(gId);
          adjIn.get(gId)!.add(sId);
        }
      });
    });
  });

  const inDeg = new Map<string, number>();
  nodes.forEach(n => inDeg.set(String(n.id), adjIn.get(String(n.id))!.size));
  const queue: string[] = [];
  const rank = new Map<string, number>();
  const processed = new Set<string>();

  nodes.forEach(n => {
    const id = String(n.id);
    if ((inDeg.get(id) || 0) === 0) {
      rank.set(id, 0);
      queue.push(id);
    }
  });

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (processed.has(curr)) continue;
    processed.add(curr);
    const r = rank.get(curr) || 0;
    adjOut.get(curr)!.forEach(tgt => {
      rank.set(tgt, Math.max(rank.get(tgt) || 0, r + 1));
      const next = (inDeg.get(tgt) || 1) - 1;
      inDeg.set(tgt, next);
      if (next <= 0 && !processed.has(tgt)) queue.push(tgt);
    });
  }
  nodes.forEach(n => {
    const id = String(n.id);
    if (!rank.has(id)) rank.set(id, 0);
  });

  return { nodes, nodeMap, adjOut, adjIn, rank };
}

export function discoverPassHubs(ctx: GraphTopologyContext): {
  hubs: PassHub[];
  nodeToHub: Map<string, number>;
} {
  const { nodes, nodeMap, adjOut, adjIn, rank } = ctx;
  const capByNode = new Map<string, FunctionalCapability>();
  const samplerIds: string[] = [];
  const otherHubIds: string[] = [];

  nodes
    .slice()
    .sort((a, b) => (rank.get(String(a.id)) || 0) - (rank.get(String(b.id)) || 0))
    .forEach(n => {
      const id = String(n.id);
      const cap = detectNodeCapability(n);
      if (!cap) return;
      capByNode.set(id, cap);
      if (isSamplerHub(n)) {
        samplerIds.push(id);
      } else {
        otherHubIds.push(id);
      }
    });

  if (samplerIds.length === 0 && otherHubIds.length === 0) {
    return { hubs: [], nodeToHub: new Map() };
  }

  const hubs: PassHub[] = [];
  const nodeToHub = new Map<string, number>();

  const createHub = (seedId: string, cap: FunctionalCapability): PassHub => {
    const hub: PassHub = {
      id: hubs.length,
      capability: cap,
      seedIds: new Set([seedId]),
      memberIds: new Set([seedId]),
      meanRank: rank.get(seedId) || 0
    };
    hubs.push(hub);
    nodeToHub.set(seedId, hub.id);
    return hub;
  };

  samplerIds.forEach(sId => {
    let bestCap: FunctionalCapability = capByNode.get(sId) || 'sampling';
    const upstreamNearby = new Set<string>(adjIn.get(sId) || []);
    Array.from(adjIn.get(sId) || []).forEach(p => {
      (adjIn.get(p) || []).forEach(gp => upstreamNearby.add(gp));
    });

    upstreamNearby.forEach(nid => {
      const c = capByNode.get(nid);
      if (c && c !== 'upscale' && CAPABILITY_META[c].priority > CAPABILITY_META[bestCap].priority) {
        bestCap = c;
      }
      if (c === 'upscale') {
        const directParentOfSampler = adjIn.get(sId) || new Set();
        for (const pId of directParentOfSampler) {
          const pType = (nodeMap.get(pId)?.type || '').toLowerCase();
          if (pId === nid || (pType.includes('vaeencode') && (adjIn.get(pId)?.has(nid) || false))) {
            bestCap = 'upscale';
          }
        }
      }
    });

    const downstreamNearby = new Set<string>(adjOut.get(sId) || []);
    Array.from(adjOut.get(sId) || []).forEach(nxt => {
      (adjOut.get(nxt) || []).forEach(nnxt => downstreamNearby.add(nnxt));
    });
    downstreamNearby.forEach(nid => {
      const c = capByNode.get(nid);
      if (c === 'inpaint' && CAPABILITY_META[c].priority > CAPABILITY_META[bestCap].priority) {
        bestCap = c;
      }
    });

    createHub(sId, bestCap);
  });

  const findDirectSamplerForHubNode = (startId: string): number | null => {
    const visited = new Set<string>([startId]);
    const bfs: Array<{ id: string; crossedDecode: boolean }> = [{ id: startId, crossedDecode: false }];
    const matchedHubs = new Set<number>();

    while (bfs.length > 0) {
      const { id, crossedDecode } = bfs.shift()!;
      for (const nxt of adjOut.get(id) || []) {
        if (visited.has(nxt)) continue;
        visited.add(nxt);
        const hId = nodeToHub.get(nxt);
        if (hId !== undefined) {
          if (!crossedDecode) matchedHubs.add(hId);
          continue;
        }
        const node = nodeMap.get(nxt);
        if (node && isDecodeOrPostBridge(node)) {
          bfs.push({ id: nxt, crossedDecode: true });
        } else {
          bfs.push({ id: nxt, crossedDecode });
        }
      }
    }

    return matchedHubs.size === 1 ? Array.from(matchedHubs)[0] : null;
  };

  otherHubIds.forEach(hNodeId => {
    if (nodeToHub.has(hNodeId)) return;
    const cap = capByNode.get(hNodeId)!;

    if (cap === 'control' || cap === 'inpaint' || cap === 'matting' || cap === 'edit_gen') {
      const directSamplerHub = findDirectSamplerForHubNode(hNodeId);
      if (directSamplerHub !== null) {
        const hub = hubs[directSamplerHub];
        hub.seedIds.add(hNodeId);
        hub.memberIds.add(hNodeId);
        nodeToHub.set(hNodeId, directSamplerHub);
        if (CAPABILITY_META[cap].priority > CAPABILITY_META[hub.capability].priority) {
          hub.capability = cap;
        }
        return;
      }
    }

    if (cap === 'upscale') {
      const directSamplerHub = findDirectSamplerForHubNode(hNodeId);
      if (directSamplerHub !== null && hubs[directSamplerHub].capability === 'upscale') {
        const hub = hubs[directSamplerHub];
        hub.seedIds.add(hNodeId);
        hub.memberIds.add(hNodeId);
        nodeToHub.set(hNodeId, directSamplerHub);
        return;
      }
    }

    let mergedIntoExisting: number | null = null;
    for (const prev of adjIn.get(hNodeId) || []) {
      const prevHubId = nodeToHub.get(prev);
      if (prevHubId !== undefined && hubs[prevHubId].capability === cap) {
        mergedIntoExisting = prevHubId;
        break;
      }
    }

    if (mergedIntoExisting !== null) {
      hubs[mergedIntoExisting].seedIds.add(hNodeId);
      hubs[mergedIntoExisting].memberIds.add(hNodeId);
      nodeToHub.set(hNodeId, mergedIntoExisting);
    } else {
      createHub(hNodeId, cap);
    }
  });

  hubs.sort((a, b) => a.meanRank - b.meanRank || a.id - b.id);
  const oldToNewHubId = new Map<number, number>();
  hubs.forEach((h, newIdx) => {
    oldToNewHubId.set(h.id, newIdx);
    h.id = newIdx;
  });
  nodeToHub.forEach((oldId, nid) => {
    nodeToHub.set(nid, oldToNewHubId.get(oldId)!);
  });

  return { hubs, nodeToHub };
}

export function propagateHubOwnership(
  ctx: GraphTopologyContext,
  hubs: PassHub[],
  nodeToHub: Map<string, number>
): {
  sharedBaseIds: string[];
  sharedConditionIds: string[];
  finalOutputIds: string[];
  utilityIds: string[];
  multiHubOutputsExist: boolean;
} {
  const { nodes, nodeMap, adjOut, adjIn } = ctx;
  const downstreamHubs = new Map<string, Set<number>>();
  const upstreamHubs = new Map<string, Set<number>>();
  nodes.forEach(n => {
    const id = String(n.id);
    downstreamHubs.set(id, new Set());
    upstreamHubs.set(id, new Set());
  });

  hubs.forEach(hub => {
    const visited = new Set<string>(hub.seedIds);
    const q = Array.from(hub.seedIds);
    while (q.length > 0) {
      const curr = q.shift()!;
      for (const nxt of adjOut.get(curr) || []) {
        if (visited.has(nxt)) continue;
        const owner = nodeToHub.get(nxt);
        if (owner !== undefined && owner !== hub.id) continue;
        visited.add(nxt);
        upstreamHubs.get(nxt)!.add(hub.id);
        q.push(nxt);
      }
    }
  });

  hubs.forEach(hub => {
    const visited = new Set<string>(hub.seedIds);
    const q = Array.from(hub.seedIds);
    while (q.length > 0) {
      const curr = q.shift()!;
      for (const prev of adjIn.get(curr) || []) {
        if (visited.has(prev)) continue;
        const owner = nodeToHub.get(prev);
        if (owner !== undefined && owner !== hub.id) continue;
        visited.add(prev);
        downstreamHubs.get(prev)!.add(hub.id);
        q.push(prev);
      }
    }
  });

  const specialOwner = new Map<string, SpecialBucket>();
  const multiHubOutputsExist = nodes.some(n => {
    const id = String(n.id);
    return isTerminalSinkNode(n, adjOut) && (upstreamHubs.get(id)?.size || 0) >= 2;
  });

  nodes.forEach(n => {
    const id = String(n.id);
    if (nodeToHub.has(id)) return;

    const up = upstreamHubs.get(id)!;
    const down = downstreamHubs.get(id)!;

    if (up.size === 0 && down.size > 0) {
      if (down.size === 1) {
        const targetHub = Array.from(down)[0];
        hubs[targetHub].memberIds.add(id);
        nodeToHub.set(id, targetHub);
      } else if (isLoaderNode(n) || isMediaSourceNode(n) || !getTextSignature(n).includes('textencode')) {
        specialOwner.set(id, 'shared_base');
      } else {
        specialOwner.set(id, 'shared_cond');
      }
      return;
    }

    if (up.size > 0 && down.size === 0) {
      if (up.size >= 2) {
        specialOwner.set(id, 'outputs');
        return;
      }
      const srcHub = Array.from(up)[0];
      if (isTerminalSinkNode(n, adjOut) && (multiHubOutputsExist || (hubs.length >= 2 && srcHub === hubs.length - 1))) {
        specialOwner.set(id, 'outputs');
      } else {
        hubs[srcHub].memberIds.add(id);
        nodeToHub.set(id, srcHub);
      }
      return;
    }

    if (up.size > 0 && down.size > 0) {
      if (up.size === 1 && down.size === 1) {
        const srcHub = Array.from(up)[0];
        const tgtHub = Array.from(down)[0];
        if (srcHub === tgtHub || isDecodeOrPostBridge(n) || !isEncodeOrPreBridge(n)) {
          hubs[srcHub].memberIds.add(id);
          nodeToHub.set(id, srcHub);
        } else {
          hubs[tgtHub].memberIds.add(id);
          nodeToHub.set(id, tgtHub);
        }
      } else {
        const fallbackHub = Math.min(...Array.from(down));
        hubs[fallbackHub].memberIds.add(id);
        nodeToHub.set(id, fallbackHub);
      }
    }
  });

  // Fixed-point propagation for side-inputs & side-branches
  for (let pass = 0; pass < 16; pass++) {
    let changed = false;

    for (const n of nodes) {
      const id = String(n.id);
      if (nodeToHub.has(id) || specialOwner.has(id)) continue;

      const outHubOwners = new Set<number>();
      const outSpecialOwners = new Set<SpecialBucket>();
      for (const nxt of adjOut.get(id) || []) {
        const h = nodeToHub.get(nxt);
        if (h !== undefined) outHubOwners.add(h);
        const sp = specialOwner.get(nxt);
        if (sp && sp !== 'utility') outSpecialOwners.add(sp);
      }

      if (outHubOwners.size === 1 && outSpecialOwners.size === 0) {
        const h = Array.from(outHubOwners)[0];
        hubs[h].memberIds.add(id);
        nodeToHub.set(id, h);
        changed = true;
        continue;
      }
      if (outHubOwners.size > 1) {
        specialOwner.set(id, isLoaderNode(n) || isMediaSourceNode(n) ? 'shared_base' : 'shared_cond');
        changed = true;
        continue;
      }
      if (outSpecialOwners.size >= 1) {
        const sp = outSpecialOwners.has('outputs')
          ? 'outputs'
          : outSpecialOwners.has('shared_base')
          ? 'shared_base'
          : Array.from(outSpecialOwners)[0];
        specialOwner.set(id, sp);
        changed = true;
        continue;
      }

      const inHubOwners = new Set<number>();
      const inSpecialOwners = new Set<SpecialBucket>();
      for (const prev of adjIn.get(id) || []) {
        const h = nodeToHub.get(prev);
        if (h !== undefined) inHubOwners.add(h);
        const sp = specialOwner.get(prev);
        if (sp && sp !== 'utility') inSpecialOwners.add(sp);
      }

      if (inHubOwners.size >= 1) {
        const h = Math.max(...Array.from(inHubOwners));
        hubs[h].memberIds.add(id);
        nodeToHub.set(id, h);
        changed = true;
        continue;
      }
      if (inSpecialOwners.size >= 1) {
        specialOwner.set(id, Array.from(inSpecialOwners)[0]);
        changed = true;
        continue;
      }
    }

    if (!changed) break;
  }

  const sharedBaseIds: string[] = [];
  const sharedConditionIds: string[] = [];
  const finalOutputIds: string[] = [];
  const utilityIds: string[] = [];

  nodes.forEach(n => {
    const id = String(n.id);
    if (nodeToHub.has(id)) return;
    const sp = specialOwner.get(id);
    if (sp === 'shared_base') sharedBaseIds.push(id);
    else if (sp === 'shared_cond') sharedConditionIds.push(id);
    else if (sp === 'outputs') finalOutputIds.push(id);
    else if (isLoaderNode(n) || isMediaSourceNode(n)) sharedBaseIds.push(id);
    else utilityIds.push(id);
  });

  // Decompose any oversized pass (>= 10 nodes) by separating front-end resources
  const activeHubs = hubs.filter(h => h.memberIds.size > 0);
  if (sharedBaseIds.length <= 2 && activeHubs.length >= 1) {
    const firstBigHub =
      activeHubs.find(h => h.memberIds.size >= 10) ||
      (activeHubs.length === 1 && activeHubs[0].memberIds.size >= 7 ? activeHubs[0] : null);
    if (firstBigHub) {
      const frontResources: string[] = [];
      const frontSet = new Set<string>(sharedBaseIds);
      for (const mid of Array.from(firstBigHub.memberIds)) {
        if (firstBigHub.seedIds.has(mid)) continue;
        const node = nodeMap.get(mid);
        if (!node) continue;
        if (isLoaderNode(node) || isMediaSourceNode(node)) {
          frontResources.push(mid);
          frontSet.add(mid);
        }
      }

      let addedPrep = true;
      while (addedPrep) {
        addedPrep = false;
        for (const mid of Array.from(firstBigHub.memberIds)) {
          if (frontSet.has(mid) || firstBigHub.seedIds.has(mid)) continue;
          const node = nodeMap.get(mid);
          if (!node) continue;
          const sig = getTextSignature(node);
          if (sig.includes('textencode') || sig.includes('conditioning') || sig.includes('vaedecode')) continue;

          const ins = Array.from(adjIn.get(mid) || []);
          const outs = Array.from(adjOut.get(mid) || []);
          const isPrepOp =
            sig.includes('scale') ||
            sig.includes('resize') ||
            sig.includes('crop') ||
            sig.includes('aspect') ||
            sig.includes('pad') ||
            resolveWirelessSetGetKey(node)?.kind === 'set';

          if (
            isPrepOp &&
            ins.length > 0 &&
            ins.every(pid => {
              if (frontSet.has(pid)) return true;
              const pNode = nodeMap.get(pid);
              const pIn = adjIn.get(pid)?.size || 0;
              return Boolean(pNode && pIn === 0 && !getTextSignature(pNode).includes('textencode'));
            })
          ) {
            frontSet.add(mid);
            frontResources.push(mid);
            for (const pid of ins) {
              if (!frontSet.has(pid) && firstBigHub.memberIds.has(pid) && !firstBigHub.seedIds.has(pid)) {
                const pOuts = Array.from(adjOut.get(pid) || []);
                if (pOuts.every(oid => frontSet.has(oid))) {
                  frontSet.add(pid);
                  frontResources.push(pid);
                }
              }
            }
            addedPrep = true;
          } else if (ins.length === 0 && outs.length > 0 && outs.every(oid => frontSet.has(oid))) {
            frontSet.add(mid);
            frontResources.push(mid);
            addedPrep = true;
          }
        }
      }

      if (
        sharedBaseIds.length + frontResources.length >= 3 &&
        firstBigHub.memberIds.size - frontResources.length >= 3
      ) {
        frontResources.forEach(id => {
          firstBigHub.memberIds.delete(id);
          sharedBaseIds.push(id);
        });
      }

      if (activeHubs.length === 1 && finalOutputIds.length === 0) {
        const terminalOutputs: string[] = [];
        for (const mid of Array.from(firstBigHub.memberIds)) {
          if (firstBigHub.seedIds.has(mid)) continue;
          const node = nodeMap.get(mid);
          if (node && isTerminalSinkNode(node, adjOut)) {
            terminalOutputs.push(mid);
          }
        }
        if (terminalOutputs.length >= 2) {
          terminalOutputs.forEach(id => {
            firstBigHub.memberIds.delete(id);
            finalOutputIds.push(id);
          });
        }
      }
    }
  }

  return {
    sharedBaseIds,
    sharedConditionIds,
    finalOutputIds,
    utilityIds,
    multiHubOutputsExist
  };
}
