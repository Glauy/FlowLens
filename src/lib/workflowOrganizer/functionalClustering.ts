/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode, ComfyWorkflowRaw } from '../../types/workflow';
import { SemanticGroupAssignment, SemanticStageId } from './organizerTypes';
import { classifyAndGroupWorkflow } from './nodeTaxonomyRules';

type FunctionalCapability =
  | 'inpaint'
  | 'edit_gen'
  | 'upscale'
  | 'detailer'
  | 'matting'
  | 'video_audio'
  | 'control'
  | 'sampling';

interface PassHub {
  id: number;
  capability: FunctionalCapability;
  seedIds: Set<string>;
  memberIds: Set<string>;
  meanRank: number;
}

const CAPABILITY_META: Record<
  FunctionalCapability,
  { label: string; stage: SemanticStageId; color: string; priority: number }
> = {
  inpaint: {
    label: '局部重绘与修复',
    stage: 'conditioning',
    color: 'var(--color-status-warning-text)',
    priority: 6
  },
  edit_gen: {
    label: '图像编辑与重绘生成',
    stage: 'sampling',
    color: 'var(--color-primary-text)',
    priority: 5
  },
  upscale: {
    label: '高清超分放大',
    stage: 'decode_upscale',
    color: 'var(--color-status-success-text)',
    priority: 4
  },
  detailer: {
    label: '面部精修与增强',
    stage: 'decode_upscale',
    color: 'var(--color-status-success-text)',
    priority: 5
  },
  matting: {
    label: '抠图与遮罩提取',
    stage: 'inputs',
    color: 'var(--color-status-info-text)',
    priority: 3
  },
  video_audio: {
    label: '音视频生成与合成',
    stage: 'sampling',
    color: 'var(--color-primary-text)',
    priority: 4
  },
  control: {
    label: '参考引导与控制',
    stage: 'conditioning',
    color: 'var(--color-status-warning-text)',
    priority: 2
  },
  sampling: {
    label: '核心采样生成',
    stage: 'sampling',
    color: 'var(--color-primary-text)',
    priority: 1
  }
};

function getTextSignature(node: ComfyNode): string {
  return `${node.type || ''} ${node.title || ''}`.toLowerCase();
}

function getWidgetTextSample(node: ComfyNode): string {
  if (!Array.isArray(node.widgets_values)) return '';
  return node.widgets_values
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toLowerCase()
    .slice(0, 400);
}

/**
 * Pure standalone annotations/notes (never nodes that carry active data wires).
 */
function isStandaloneNoteNode(node: ComfyNode): boolean {
  const type = (node.type || '').toLowerCase();
  return type === 'note' || type === 'markdownnote' || type.includes('note');
}

function isLoaderNode(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  if (
    sig.includes('checkpointloader') ||
    sig.includes('unetloader') ||
    sig.includes('cliploader') ||
    sig.includes('dualcliploader') ||
    sig.includes('vaeloader') ||
    sig.includes('loraloader') ||
    sig.includes('controlnetloader') ||
    sig.includes('ipadapterloader') ||
    sig.includes('upscalemodelloader') ||
    sig.includes('ggufloader') ||
    sig.includes('modelsampling') ||
    sig.includes('cfgnorm') ||
    sig.includes('freeu') ||
    sig.includes('teacache') ||
    sig.includes('sageattention') ||
    sig.includes('torchcompile') ||
    sig.includes('patchmodel')
  ) {
    return true;
  }

  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));
  const outTypes = new Set((node.outputs || []).map(o => (o.type || '').toUpperCase()));
  return (
    (outTypes.has('MODEL') ||
      outTypes.has('CLIP') ||
      outTypes.has('VAE') ||
      outTypes.has('CONTROL_NET') ||
      outTypes.has('UPSCALE_MODEL')) &&
    !inTypes.has('LATENT') &&
    !inTypes.has('IMAGE') &&
    !inTypes.has('CONDITIONING')
  );
}

function isMediaSourceNode(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  return (
    sig.includes('loadimage') ||
    sig.includes('loadvideo') ||
    sig.includes('loadaudio') ||
    sig.includes('vhs_load') ||
    sig.includes('emptylatent') ||
    sig.includes('sd3emptylatent') ||
    sig.includes('fluxemptylatent')
  );
}

function isTerminalSinkNode(node: ComfyNode, adjOut: Map<string, Set<string>>): boolean {
  const id = String(node.id);
  if ((adjOut.get(id)?.size || 0) > 0) return false;
  const sig = getTextSignature(node);
  if (
    sig.includes('saveimage') ||
    sig.includes('previewimage') ||
    sig.includes('saveaudio') ||
    sig.includes('previewaudio') ||
    sig.includes('previewvideo') ||
    sig.includes('videocombine') ||
    sig.includes('saveanimated') ||
    sig.includes('savelatent') ||
    sig.includes('maskpreview') ||
    sig.includes('imagecompare') ||
    sig.includes('showtext') ||
    sig.includes('displaytext')
  ) {
    return true;
  }
  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));
  return inTypes.has('IMAGE') || inTypes.has('AUDIO') || inTypes.has('VIDEO') || inTypes.has('MASK');
}

function isSamplerHub(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  return (
    sig.includes('ksampler') ||
    sig.includes('samplercustom') ||
    (sig.includes('sampler') && !sig.includes('modelsampling'))
  );
}

function detectNodeCapability(node: ComfyNode): FunctionalCapability | null {
  if (isLoaderNode(node) || isStandaloneNoteNode(node)) return null;
  const sig = getTextSignature(node);
  const wText = getWidgetTextSample(node);
  const inTypes = new Set((node.inputs || []).map(i => (i.type || '').toUpperCase()));

  if (
    sig.includes('inpaint') ||
    sig.includes('lama') ||
    sig.includes('watermark') ||
    sig.includes('去水印') ||
    sig.includes('局部重绘') ||
    sig.includes('erase') ||
    sig.includes('cropandstitch') ||
    sig.includes('inpaintstitch') ||
    sig.includes('setlatentnoisemask')
  ) {
    return 'inpaint';
  }

  if (
    sig.includes('facedetailer') ||
    sig.includes('detailer') ||
    sig.includes('reactor') ||
    sig.includes('faceswap') ||
    sig.includes('pulid') ||
    sig.includes('instantid') ||
    sig.includes('面部') ||
    sig.includes('精修') ||
    sig.includes('换脸')
  ) {
    return 'detailer';
  }

  // Image-edit / instruction-edit conditioning (e.g., QwenImageEdit, FluxKontext, or prompt mentions edit/remove)
  if (
    sig.includes('imageedit') ||
    sig.includes('kontext') ||
    ((sig.includes('textencode') || sig.includes('cliptext')) &&
      (inTypes.has('IMAGE') ||
        /\b(remove|erase|replace|edit|watermark|inpaint)\b|去水印|消除|替换|修改/.test(wText)))
  ) {
    return 'edit_gen';
  }

  if (
    sig.includes('upscale') ||
    sig.includes('esrgan') ||
    sig.includes('supir') ||
    sig.includes('ultimate') ||
    sig.includes('tiled') ||
    sig.includes('超分') ||
    sig.includes('高清放大')
  ) {
    return 'upscale';
  }

  if (
    sig.includes('rembg') ||
    sig.includes('birefnet') ||
    /\bsam\b|segmentanything|sam2|sam_model/.test(sig) ||
    sig.includes('segment') ||
    sig.includes('groundingdino') ||
    sig.includes('matting') ||
    sig.includes('抠图') ||
    sig.includes('去背') ||
    sig.includes('分割') ||
    sig.includes('drawmask')
  ) {
    return 'matting';
  }

  if (
    sig.includes('videocombine') ||
    sig.includes('animatediff') ||
    sig.includes('rife') ||
    sig.includes('indextts') ||
    sig.includes('cosyvoice') ||
    sig.includes('tts') ||
    sig.includes('视频合成') ||
    sig.includes('插帧') ||
    sig.includes('语音')
  ) {
    return 'video_audio';
  }

  if (
    sig.includes('controlnetapply') ||
    sig.includes('applycontrolnet') ||
    sig.includes('ipadapterapply') ||
    sig.includes('preprocessor') ||
    sig.includes('openpose') ||
    sig.includes('canny') ||
    sig.includes('depth') ||
    sig.includes('lineart')
  ) {
    return 'control';
  }

  if (isSamplerHub(node)) {
    return 'sampling';
  }

  return null;
}

function isDecodeOrPostBridge(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  return (
    sig.includes('vaedecode') ||
    sig.includes('inpaintstitch') ||
    sig.includes('stitch') ||
    sig.includes('colorcorrect') ||
    sig.includes('filmgrain')
  );
}

function isEncodeOrPreBridge(node: ComfyNode): boolean {
  const sig = getTextSignature(node);
  return (
    sig.includes('vaeencode') ||
    sig.includes('upscale') ||
    sig.includes('imagescale') ||
    sig.includes('imageresize') ||
    sig.includes('imagecrop') ||
    sig.includes('inpaintmodelconditioning')
  );
}

function resolveWirelessSetGetKey(node: ComfyNode): { kind: 'set' | 'get'; key: string } | null {
  const type = (node.type || '').toLowerCase();
  const isSet = type === 'setnode' || type === 'easy setnode' || /^set_?node/.test(type);
  const isGet = type === 'getnode' || type === 'easy getnode' || /^get_?node/.test(type);
  if (!isSet && !isGet) return null;

  const val = Array.isArray(node.widgets_values) ? String(node.widgets_values[0] || '').trim() : '';
  const fallback = (node.title || '').replace(/^(Set_|Get_|Set\s+|Get\s+)/i, '').trim();
  const key = (val || fallback).toLowerCase();
  if (!key) return null;
  return { kind: isSet ? 'set' : 'get', key };
}

/**
 * Classifies and partitions a ComfyUI workflow into Subgraph-like Functional Sub-Pipelines.
 * Built on universal ComfyUI port-flow contracts (MODEL/CLIP/VAE -> CONDITIONING -> LATENT -> IMAGE/AUDIO/VIDEO),
 * wireless Set/Get resolution, and fixed-point component propagation so NO wired node is misfiled into utility.
 */
export function classifyAndGroupFunctionalModules(raw: ComfyWorkflowRaw): {
  assignments: SemanticGroupAssignment[];
} {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.filter(Boolean) : [];
  if (nodes.length === 0) return { assignments: [] };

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

  // Resolve virtual SetNode -> GetNode wireless routing edges so cross-graph routing never breaks dataflow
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

  // Compute cycle-safe topological rank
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

  // Step 1: Discover Pass Hubs (samplers + standalone processing hubs)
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
    return { assignments: classifyAndGroupWorkflow(raw).assignments };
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

  // Create primary hubs around Samplers, inspecting UPSTREAM conditioning/input (never downstream upscale!)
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
      // Adopt 'upscale' ONLY if upstream node feeding THIS sampler is upscale AND sampler also takes encoded latent from it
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

    // Also inspect 1-2 hop downstream ONLY for inpaint Stitch / Detailer finishing the same latent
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

  // Promote standalone non-sampler hubs (or bind direct conditioning/edit/matting nodes into their sampler)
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

  // Sort hubs topologically and normalize IDs
  hubs.sort((a, b) => a.meanRank - b.meanRank || a.id - b.id);
  const oldToNewHubId = new Map<number, number>();
  hubs.forEach((h, newIdx) => {
    oldToNewHubId.set(h.id, newIdx);
    h.id = newIdx;
  });
  nodeToHub.forEach((oldId, nid) => {
    nodeToHub.set(nid, oldToNewHubId.get(oldId)!);
  });

  // Step 2: Primary Reachability without crossing through OTHER hubs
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

  // Step 3: Assign direct upstream/downstream/bridge nodes first
  type SpecialBucket = 'shared_base' | 'shared_cond' | 'outputs' | 'utility';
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

    // Pure upstream node (not produced by any hub)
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

    // Pure downstream node (after hubs)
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

    // Bridge node between hubs
    if (up.size > 0 && down.size > 0) {
      if (up.size === 1 && down.size === 1) {
        const srcHub = Array.from(up)[0];
        const tgtHub = Array.from(down)[0];
        if (srcHub === tgtHub) {
          hubs[srcHub].memberIds.add(id);
          nodeToHub.set(id, srcHub);
        } else if (isDecodeOrPostBridge(n)) {
          hubs[srcHub].memberIds.add(id);
          nodeToHub.set(id, srcHub);
        } else if (isEncodeOrPreBridge(n)) {
          hubs[tgtHub].memberIds.add(id);
          nodeToHub.set(id, tgtHub);
        } else {
          hubs[srcHub].memberIds.add(id);
          nodeToHub.set(id, srcHub);
        }
      } else {
        const fallbackHub = Math.min(...Array.from(down));
        hubs[fallbackHub].memberIds.add(id);
        nodeToHub.set(id, fallbackHub);
      }
    }
  });

  // Step 3B: Fixed-Point Propagation for side-inputs & side-branches (e.g., SimpleMath+/Primitive feeding ImageScale,
  // VAELoader -> VAEEncode, ImageBlend side chains) so NO wired node is EVER left behind in utility!
  for (let pass = 0; pass < 16; pass++) {
    let changed = false;

    for (const n of nodes) {
      const id = String(n.id);
      if (nodeToHub.has(id) || specialOwner.has(id)) continue;

      // Prefer consumer owner (pull side-inputs into the node they feed)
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

      // Fallback: check upstream producer owner (push side-outputs/previews into their producer)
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
        const sp = Array.from(inSpecialOwners)[0];
        specialOwner.set(id, sp);
        changed = true;
        continue;
      }
    }

    if (!changed) break;
  }

  // Remaining completely unassigned nodes: only truly isolated nodes (or pure notes) become utility
  const sharedBaseIds: string[] = [];
  const sharedConditionIds: string[] = [];
  const finalOutputIds: string[] = [];
  const utilityIds: string[] = [];

  nodes.forEach(n => {
    const id = String(n.id);
    if (nodeToHub.has(id)) return;
    const sp = specialOwner.get(id);
    if (sp === 'shared_base') {
      sharedBaseIds.push(id);
    } else if (sp === 'shared_cond') {
      sharedConditionIds.push(id);
    } else if (sp === 'outputs') {
      finalOutputIds.push(id);
    } else {
      // Truly disconnected component
      if (isLoaderNode(n) || isMediaSourceNode(n)) {
        sharedBaseIds.push(id);
      } else {
        utilityIds.push(id);
      }
    }
  });

  // Step 4: Decompose any oversized pass (>= 10 nodes) by separating its pure front-end resources
  // (Model/LoRA loaders + media source LoadImage/resize) from the core prompt/sampling/decode pass
  const activeHubs = hubs.filter(h => h.memberIds.size > 0);
  if (sharedBaseIds.length === 0 && activeHubs.length >= 1) {
    const firstBigHub = activeHubs.find(h => h.memberIds.size >= 10) || (activeHubs.length === 1 && activeHubs[0].memberIds.size >= 7 ? activeHubs[0] : null);
    if (firstBigHub) {
      const frontResources: string[] = [];
      for (const mid of Array.from(firstBigHub.memberIds)) {
        if (firstBigHub.seedIds.has(mid)) continue;
        const node = nodeMap.get(mid);
        if (!node) continue;
        const isPureFrontNode =
          isLoaderNode(node) ||
          isMediaSourceNode(node) ||
          ((adjIn.get(mid)?.size || 0) === 0 && !getTextSignature(node).includes('textencode'));
        if (isPureFrontNode) {
          frontResources.push(mid);
        }
      }
      // Pull pre-conditioning image resize/scale nodes whose ONLY inputs are frontResources
      let addedPrep = true;
      const frontSet = new Set(frontResources);
      while (addedPrep) {
        addedPrep = false;
        for (const mid of Array.from(firstBigHub.memberIds)) {
          if (frontSet.has(mid) || firstBigHub.seedIds.has(mid)) continue;
          const node = nodeMap.get(mid);
          if (!node) continue;
          const sig = getTextSignature(node);
          if (sig.includes('textencode') || sig.includes('conditioning') || sig.includes('vaedecode')) continue;
          const ins = Array.from(adjIn.get(mid) || []);
          if (ins.length > 0 && ins.every(pid => frontSet.has(pid)) && (sig.includes('scale') || sig.includes('resize') || sig.includes('crop') || sig.includes('aspect'))) {
            frontSet.add(mid);
            frontResources.push(mid);
            addedPrep = true;
          }
        }
      }

      if (frontResources.length >= 3 && firstBigHub.memberIds.size - frontResources.length >= 3) {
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

  // Merge small sharedConditionIds (<2 nodes) into sharedBaseIds to avoid tiny 1-node boxes
  if (sharedConditionIds.length > 0 && (sharedBaseIds.length > 0 || sharedConditionIds.length === 1)) {
    sharedBaseIds.push(...sharedConditionIds);
    sharedConditionIds.length = 0;
  }

  // Step 5: Build ordered Functional SemanticGroupAssignments
  interface RawFunctionalBucket {
    idSuffix: string;
    baseLabel: string;
    stage: SemanticStageId;
    color: string;
    nodeIds: string[];
    sortRank: number;
  }

  const buckets: RawFunctionalBucket[] = [];

  const avgRank = (ids: string[]): number => {
    if (ids.length === 0) return 0;
    return ids.reduce((s, id) => s + (rank.get(id) || 0), 0) / ids.length;
  };

  if (sharedBaseIds.length > 0) {
    buckets.push({
      idSuffix: 'shared_base',
      baseLabel: activeHubs.length > 1 ? '模型加载与素材准备' : '基础模型与素材准备',
      stage: 'loaders',
      color: 'var(--color-primary-text)',
      nodeIds: sharedBaseIds,
      sortRank: avgRank(sharedBaseIds) - 0.5
    });
  }

  if (sharedConditionIds.length > 0) {
    buckets.push({
      idSuffix: 'shared_cond',
      baseLabel: '共享提示词与条件',
      stage: 'conditioning',
      color: 'var(--color-status-warning-text)',
      nodeIds: sharedConditionIds,
      sortRank: avgRank(sharedConditionIds)
    });
  }

  activeHubs.forEach(hub => {
    const members = Array.from(hub.memberIds);
    if (members.length === 0) return;
    const meta = CAPABILITY_META[hub.capability];

    buckets.push({
      idSuffix: `module_${hub.id}_${hub.capability}`,
      baseLabel: meta.label,
      stage: meta.stage,
      color: meta.color,
      nodeIds: members,
      sortRank: avgRank(members)
    });
  });

  if (finalOutputIds.length > 0) {
    buckets.push({
      idSuffix: 'outputs',
      baseLabel: multiHubOutputsExist ? '成果对比与最终输出' : '成果预览与导出',
      stage: 'output',
      color: 'var(--color-status-success-text)',
      nodeIds: finalOutputIds,
      sortRank: avgRank(finalOutputIds) + 0.5
    });
  }

  // Merge any remaining 1-node processing bucket into nearest neighbor
  if (buckets.length > 2) {
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (buckets[i].nodeIds.length === 1 && buckets[i].idSuffix !== 'outputs') {
        const loneId = buckets[i].nodeIds[0];
        let targetBucketIdx = -1;
        for (const nbr of [...(adjOut.get(loneId) || []), ...(adjIn.get(loneId) || [])]) {
          const foundIdx = buckets.findIndex((b, bIdx) => bIdx !== i && b.nodeIds.includes(nbr));
          if (foundIdx !== -1) {
            targetBucketIdx = foundIdx;
            break;
          }
        }
        if (targetBucketIdx !== -1) {
          buckets[targetBucketIdx].nodeIds.push(loneId);
          buckets.splice(i, 1);
        }
      }
    }
  }

  buckets.sort((a, b) => a.sortRank - b.sortRank);

  // Disambiguate capability labels only AFTER merging tiny buckets
  const finalLabelCount = new Map<string, number>();
  buckets.forEach(b => finalLabelCount.set(b.baseLabel, (finalLabelCount.get(b.baseLabel) || 0) + 1));
  const finalLabelCursor = new Map<string, number>();

  const assignments: SemanticGroupAssignment[] = buckets.map((b, idx) => {
    const order = idx + 1;
    const prefix = String(order).padStart(2, '0');
    const totalSame = finalLabelCount.get(b.baseLabel) || 1;
    const cur = (finalLabelCursor.get(b.baseLabel) || 0) + 1;
    finalLabelCursor.set(b.baseLabel, cur);
    const displayLabel = totalSame > 1 ? `${b.baseLabel} #${cur}` : b.baseLabel;
    return {
      groupId: `func_${b.idSuffix}`,
      title: `${prefix} · ${displayLabel}`,
      stage: b.stage,
      order,
      color: b.color,
      nodeIds: b.nodeIds
    };
  });

  if (utilityIds.length > 0) {
    assignments.push({
      groupId: 'func_utility',
      title: '独立注释与孤立节点',
      stage: 'utility',
      order: 0,
      color: 'var(--color-text-muted)',
      nodeIds: utilityIds
    });
  }

  return { assignments };
}
