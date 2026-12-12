/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';

export interface SimApiPromptNode {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: { title?: string };
}

export interface PlannedSimNode {
  nodeId: string;
  classType: string;
  title: string;
  isOutputNode: boolean;
  isSampler: boolean;
  samplerSteps: number;
  baseDurationMs: number;
  signatureHash: string;
  uploadedInputRef?: string;
  seed?: number;
}

export interface SimExecutionPlan {
  orderedNodes: PlannedSimNode[];
  outputNodeIds: string[];
  prunedNodeIds: string[];
  /** Deterministic hash of the submitted API prompt (for preview variation). */
  promptHash: string;
  /** Best-effort output dimensions inferred from latent nodes. */
  outputWidth?: number;
  outputHeight?: number;
}

const OUTPUT_CLASS_HINTS = [
  'saveimage',
  'previewimage',
  'saveaudio',
  'previewaudio',
  'videocombine',
  'vhs_videocombine',
  'saveanimatedwebp',
  'savelatent',
  'previewlatent',
  'showtext',
  'displaytext',
  'imagecompare'
];

const SAMPLER_CLASS_HINTS = ['ksampler', 'sampler', 'samplercustom'];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function isSimOutputClassType(classType: string): boolean {
  const lower = classType.toLowerCase();
  return OUTPUT_CLASS_HINTS.some(h => lower.includes(h));
}

export function isSimSamplerClassType(classType: string): boolean {
  const lower = classType.toLowerCase();
  return SAMPLER_CLASS_HINTS.some(h => lower.includes(h));
}

function estimateNodeBaseDurationMs(classType: string, samplerSteps: number): { durationMs: number; isSampler: boolean; steps: number } {
  const lower = classType.toLowerCase();
  if (isSimSamplerClassType(classType)) {
    const steps = Math.max(4, Math.min(40, samplerSteps));
    return {
      isSampler: true,
      steps,
      durationMs: Math.max(1200, Math.min(3600, steps * 110))
    };
  }
  if (lower.includes('checkpoint') || lower.includes('unetloader') || lower.includes('loraloader') || lower.includes('vaeloader')) {
    return { isSampler: false, steps: 0, durationMs: 420 };
  }
  if (lower.includes('vaedecode') || lower.includes('vaeencode') || lower.includes('upscale')) {
    return { isSampler: false, steps: 0, durationMs: 480 };
  }
  if (isSimOutputClassType(classType)) {
    return { isSampler: false, steps: 0, durationMs: 360 };
  }
  return { isSampler: false, steps: 0, durationMs: 280 };
}

/**
 * Compiles a standard ComfyUI API Prompt JSON `{ [nodeId]: { class_type, inputs } }`
 * into a demand-driven, topologically sorted execution plan matching ComfyUI `execution.py`:
 * 1. Discovers output nodes (demand roots; falls back to sink nodes if none)
 * 2. Backward crawls link tuples `[upstreamNodeId, slotIdx]` to prune dead subgraphs
 * 3. Topologically sorts reachable nodes with deterministic Kahn tie-breaking
 * 4. Computes stable per-node execution hashes for `execution_cached` detection
 */
export function buildSimExecutionPlan(
  prompt: Record<string, SimApiPromptNode>
): SimExecutionPlan {
  const nodeIds = Object.keys(prompt);
  if (nodeIds.length === 0) {
    return {
      orderedNodes: [],
      outputNodeIds: [],
      prunedNodeIds: [],
      promptHash: crypto.createHash('sha1').update('{}').digest('hex').slice(0, 12)
    };
  }

  const nodeIdSet = new Set(nodeIds);
  const promptHash = crypto
    .createHash('sha1')
    .update(JSON.stringify(prompt))
    .digest('hex')
    .slice(0, 12);

  let outputWidth: number | undefined;
  let outputHeight: number | undefined;
  for (const id of nodeIds) {
    const def = prompt[id];
    const inputs = isPlainObject(def.inputs) ? def.inputs : {};
    const type = def.class_type.toLowerCase();
    if (!type.includes('latent') && !type.includes('empty')) continue;
    const width = typeof inputs.width === 'number' ? inputs.width : undefined;
    const height = typeof inputs.height === 'number' ? inputs.height : undefined;
    if (width && height && width > 0 && height > 0) {
      outputWidth = Math.round(width);
      outputHeight = Math.round(height);
      break;
    }
  }

  const incomingDeps = new Map<string, string[]>();
  const outgoingDeps = new Map<string, string[]>();
  for (const id of nodeIds) {
    incomingDeps.set(id, []);
    outgoingDeps.set(id, []);
  }

  for (const id of nodeIds) {
    const def = prompt[id];
    const inputs = isPlainObject(def.inputs) ? def.inputs : {};
    for (const val of Object.values(inputs)) {
      if (Array.isArray(val) && val.length >= 2) {
        const upstreamId = String(val[0]);
        if (nodeIdSet.has(upstreamId) && upstreamId !== id) {
          incomingDeps.get(id)!.push(upstreamId);
          outgoingDeps.get(upstreamId)!.push(id);
        }
      }
    }
  }

  let outputNodeIds = nodeIds.filter(id => isSimOutputClassType(prompt[id].class_type));
  if (outputNodeIds.length === 0) {
    outputNodeIds = nodeIds.filter(id => (outgoingDeps.get(id)?.length || 0) === 0);
  }
  if (outputNodeIds.length === 0) {
    outputNodeIds = [...nodeIds];
  }

  // Backward demand-driven reachability
  const reachable = new Set<string>(outputNodeIds);
  const bq = [...outputNodeIds];
  while (bq.length > 0) {
    const curr = bq.shift()!;
    for (const up of incomingDeps.get(curr) || []) {
      if (!reachable.has(up)) {
        reachable.add(up);
        bq.push(up);
      }
    }
  }

  const prunedNodeIds = nodeIds.filter(id => !reachable.has(id));

  // Topological sort on active subgraph
  const inDegree = new Map<string, number>();
  const activeOut = new Map<string, string[]>();
  for (const id of reachable) {
    inDegree.set(id, 0);
    activeOut.set(id, []);
  }
  for (const id of reachable) {
    for (const up of incomingDeps.get(id) || []) {
      if (reachable.has(up)) {
        inDegree.set(id, (inDegree.get(id) || 0) + 1);
        activeOut.get(up)!.push(id);
      }
    }
  }

  const ready: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) ready.push(id);
  }
  ready.sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));

  const topoOrder: string[] = [];
  while (ready.length > 0) {
    const curr = ready.shift()!;
    topoOrder.push(curr);
    for (const nxt of activeOut.get(curr) || []) {
      const nextDeg = (inDegree.get(nxt) || 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) {
        ready.push(nxt);
        ready.sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
      }
    }
  }

  // Fallback for cyclic graphs
  for (const id of reachable) {
    if (!topoOrder.includes(id)) topoOrder.push(id);
  }

  // Compute cascading Merkle-like signature hash per node
  const nodeHashMap = new Map<string, string>();
  const orderedNodes: PlannedSimNode[] = topoOrder.map(nodeId => {
    const def = prompt[nodeId];
    const inputs = isPlainObject(def.inputs) ? def.inputs : {};

    const resolvedDeps = Object.entries(inputs)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => {
        if (Array.isArray(val) && val.length >= 2) {
          const upId = String(val[0]);
          return [key, [nodeHashMap.get(upId) || upId, val[1]]];
        }
        return [key, val];
      });

    const signatureHash = crypto
      .createHash('sha1')
      .update(JSON.stringify({ classType: def.class_type, inputs: resolvedDeps }))
      .digest('hex');
    nodeHashMap.set(nodeId, signatureHash);

    const rawSteps = typeof inputs.steps === 'number' ? inputs.steps : 16;
    const timing = estimateNodeBaseDurationMs(def.class_type, rawSteps);
    const seed = typeof inputs.seed === 'number' ? inputs.seed : typeof inputs.noise_seed === 'number' ? inputs.noise_seed : undefined;
    const uploadedInputRef =
      typeof inputs.image === 'string' && inputs.image.trim() ? inputs.image.trim() : undefined;

    return {
      nodeId,
      classType: def.class_type,
      title: typeof def._meta?.title === 'string' && def._meta.title.trim() ? def._meta.title.trim() : def.class_type,
      isOutputNode: outputNodeIds.includes(nodeId) && isSimOutputClassType(def.class_type),
      isSampler: timing.isSampler,
      samplerSteps: timing.steps,
      baseDurationMs: timing.durationMs,
      signatureHash,
      uploadedInputRef,
      seed
    };
  });

  return {
    orderedNodes,
    outputNodeIds,
    prunedNodeIds,
    promptHash,
    outputWidth,
    outputHeight
  };
}
