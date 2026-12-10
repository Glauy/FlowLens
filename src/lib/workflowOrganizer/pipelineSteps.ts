/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyGroup, ComfyNode, ComfyWorkflowRaw } from '../../types/workflow';
import { classifyAndGroupWorkflow, SEMANTIC_STAGES } from './nodeTaxonomyRules';
import { classifyAndGroupFunctionalModules } from './functionalClustering';
import { SemanticStageId } from './organizerTypes';

export interface GuidedNodeParam {
  label: string;
  value: string;
}

export interface GuidedNodeDigest {
  id: string;
  title: string;
  type: string;
  prompts: string[];
  models: string[];
  params: GuidedNodeParam[];
}

export interface GuidedStepConnection {
  stepIndex: number;
  stepTitle: string;
  types: string[];
}

export interface GuidedPipelineStep {
  id: string;
  index: number;
  stage: SemanticStageId;
  title: string;
  shortTitle: string;
  description: string;
  color: string;
  nodeIds: string[];
  nodes: GuidedNodeDigest[];
  incomingSteps: GuidedStepConnection[];
  outgoingSteps: GuidedStepConnection[];
  allPromptsCount: number;
  allModelsCount: number;
}

const KNOWN_WIDGET_LABELS: Record<string, string[]> = {
  KSampler: ['seed', 'control', 'steps', 'cfg', 'sampler', 'scheduler', 'denoise'],
  KSamplerAdvanced: ['add_noise', 'seed', 'control', 'steps', 'cfg', 'sampler', 'scheduler', 'start_step', 'end_step'],
  EmptyLatentImage: ['width', 'height', 'batch'],
  EmptySD3LatentImage: ['width', 'height', 'batch'],
  CheckpointLoaderSimple: ['ckpt'],
  UNETLoader: ['unet', 'dtype'],
  CLIPLoader: ['clip', 'type'],
  DualCLIPLoader: ['clip_1', 'clip_2', 'type'],
  VAELoader: ['vae'],
  LoraLoader: ['lora', 'model_str', 'clip_str'],
  LoraLoaderModelOnly: ['lora', 'strength'],
  FluxGuidance: ['guidance'],
  ModelSamplingFlux: ['max_shift', 'base_shift', 'width', 'height'],
  ModelSamplingAuraFlow: ['shift'],
  ImageScale: ['method', 'width', 'height', 'crop'],
  SaveImage: ['prefix']
};

function isModelFilename(val: string): boolean {
  const lower = val.toLowerCase().trim();
  return (
    lower.endsWith('.safetensors') ||
    lower.endsWith('.ckpt') ||
    lower.endsWith('.pt') ||
    lower.endsWith('.pth') ||
    lower.endsWith('.bin') ||
    lower.endsWith('.gguf') ||
    lower.endsWith('.onnx')
  );
}

function extractNodeDigest(node: ComfyNode): GuidedNodeDigest {
  const prompts: string[] = [];
  const models: string[] = [];
  const params: GuidedNodeParam[] = [];

  const knownLabels = KNOWN_WIDGET_LABELS[node.type] || [];
  const widgets = node.widgets_values || [];

  widgets.forEach((val, idx) => {
    if (val === null || val === undefined || typeof val === 'object') return;
    const str = String(val).trim();
    if (!str) return;

    if (typeof val === 'string' && isModelFilename(val)) {
      models.push(str);
      return;
    }

    if (typeof val === 'string' && val.length > 26 && !str.includes('.png') && !str.includes('.jpg')) {
      prompts.push(str);
      return;
    }

    const label = knownLabels[idx] || `p${idx}`;
    // Skip control_after_generate noise if redundant, keep useful parameters
    if (label === 'control' && (str === 'randomize' || str === 'fixed' || str === 'increment' || str === 'decrement')) {
      params.push({ label: 'seed_mode', value: str });
      return;
    }
    params.push({ label, value: str });
  });

  return {
    id: String(node.id),
    title: node.title || node.type,
    type: node.type,
    prompts,
    models,
    params: params.slice(0, 8)
  };
}

function extractAssignmentsFromLiveLlmGroups(
  raw: ComfyWorkflowRaw,
  activeGroups: ComfyGroup[],
  nodePositions?: Record<string, { x: number; y: number }>
): { groupId: string; title: string; stage: SemanticStageId; order: number; color: string; nodeIds: string[] }[] | null {
  if (!nodePositions) return null;
  const llmGroups = activeGroups.filter(
    g =>
      (String(g.id || '').startsWith('func_llm_') || String(g.id || '') === 'func_utility') &&
      Array.isArray(g.bounding) &&
      g.bounding.length === 4
  );
  if (llmGroups.length === 0) return null;

  const assignments = llmGroups.map((g, idx) => {
    const id = String(g.id || `func_llm_${idx + 1}`);
    const isUtil = id === 'func_utility';
    const stageMatch = id.match(/^func_llm_\d+_([a-z_]+)$/);
    const parsedStage = (stageMatch?.[1] || (isUtil ? 'utility' : 'sampling')) as SemanticStageId;
    const stage: SemanticStageId = SEMANTIC_STAGES[parsedStage] ? parsedStage : 'sampling';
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
    const orderMatch = (g.title || '').match(/^(\d+)/);
    return {
      groupId: id,
      title: g.title || id,
      stage,
      order: isUtil ? 0 : orderMatch ? Number(orderMatch[1]) : idx + 1,
      color: g.color || 'var(--color-primary-text)',
      nodeIds
    };
  }).filter(a => a.nodeIds.length > 0);

  return assignments.length > 0 ? assignments : null;
}

/**
 * Builds an ordered sequence of digestible pipeline steps for the Guided Step Reader mode.
 * Works on any workflow (grouped or ungrouped) without mutating raw workflow data.
 */
export function buildGuidedPipelineSteps(
  raw: ComfyWorkflowRaw | null,
  activeGroups?: ComfyGroup[],
  nodePositions?: Record<string, { x: number; y: number }>
): GuidedPipelineStep[] {
  if (!raw || !raw.nodes || raw.nodes.length === 0) return [];

  const nodeMap = new Map<string, ComfyNode>();
  raw.nodes.forEach(n => nodeMap.set(String(n.id), n));

  const liveLlmAssignments = activeGroups
    ? extractAssignmentsFromLiveLlmGroups(raw, activeGroups, nodePositions)
    : null;
  const isFunctionalActive = Boolean(
    activeGroups?.some(g => String(g.id || '').startsWith('func_'))
  );
  const { assignments } = liveLlmAssignments
    ? { assignments: liveLlmAssignments }
    : isFunctionalActive
    ? classifyAndGroupFunctionalModules(raw)
    : classifyAndGroupWorkflow(raw);
  const assignedSet = new Set<string>();
  assignments.forEach(a => a.nodeIds.forEach(id => assignedSet.add(id)));

  // Collect any leftover nodes not in assignments (e.g. a lone utility note)
  const leftoverIds = raw.nodes
    .map(n => String(n.id))
    .filter(id => !assignedSet.has(id));

  const combinedGroups = [...assignments];
  if (leftoverIds.length > 0) {
    const existingUtil = combinedGroups.find(g => g.stage === 'utility');
    if (existingUtil) {
      existingUtil.nodeIds.push(...leftoverIds);
    } else if (combinedGroups.length > 0) {
      combinedGroups[0].nodeIds.push(...leftoverIds);
    } else {
      const meta = SEMANTIC_STAGES.utility;
      combinedGroups.push({
        groupId: 'semantic_utility',
        title: meta.title,
        stage: 'utility',
        order: meta.order,
        color: meta.color,
        nodeIds: leftoverIds
      });
    }
  }

  // Sort predictably in logical pipeline order: 1..6 then utility at end if standalone
  combinedGroups.sort((a, b) => {
    const oa = a.stage === 'utility' ? 99 : a.order || 50;
    const ob = b.stage === 'utility' ? 99 : b.order || 50;
    return oa - ob;
  });

  const nodeToStepIdx = new Map<string, number>();
  combinedGroups.forEach((grp, idx) => {
    grp.nodeIds.forEach(nid => nodeToStepIdx.set(nid, idx));
  });

  // Compute cross-step data flow connections
  const incomingByStep = new Map<number, Map<number, Set<string>>>();
  const outgoingByStep = new Map<number, Map<number, Set<string>>>();
  combinedGroups.forEach((_, idx) => {
    incomingByStep.set(idx, new Map());
    outgoingByStep.set(idx, new Map());
  });

  for (const link of raw.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const oStep = nodeToStepIdx.get(String(link[1]));
    const tStep = nodeToStepIdx.get(String(link[3]));
    if (oStep === undefined || tStep === undefined || oStep === tStep) continue;
    const slotType = String(link[5] || 'DATA').toUpperCase();

    const outMap = outgoingByStep.get(oStep)!;
    if (!outMap.has(tStep)) outMap.set(tStep, new Set());
    outMap.get(tStep)!.add(slotType);

    const inMap = incomingByStep.get(tStep)!;
    if (!inMap.has(oStep)) inMap.set(oStep, new Set());
    inMap.get(oStep)!.add(slotType);
  }

  // Build steps
  return combinedGroups.map((grp, idx) => {
    const meta = SEMANTIC_STAGES[grp.stage] || SEMANTIC_STAGES.utility;
    const stepNodes = grp.nodeIds
      .map(id => nodeMap.get(id))
      .filter((n): n is ComfyNode => Boolean(n))
      // Put primary/connected nodes first, Reroute/Utility last inside each step
      .sort((a, b) => {
        const aUtil = a.type === 'Reroute' || a.type === 'Note' ? 1 : 0;
        const bUtil = b.type === 'Reroute' || b.type === 'Note' ? 1 : 0;
        return aUtil - bUtil;
      })
      .map(extractNodeDigest);

    const incomingSteps: GuidedStepConnection[] = [];
    incomingByStep.get(idx)?.forEach((typesSet, srcIdx) => {
      incomingSteps.push({
        stepIndex: srcIdx,
        stepTitle: combinedGroups[srcIdx].title.replace(/^\d+\s*·\s*/, ''),
        types: Array.from(typesSet)
      });
    });
    incomingSteps.sort((a, b) => a.stepIndex - b.stepIndex);

    const outgoingSteps: GuidedStepConnection[] = [];
    outgoingByStep.get(idx)?.forEach((typesSet, tgtIdx) => {
      outgoingSteps.push({
        stepIndex: tgtIdx,
        stepTitle: combinedGroups[tgtIdx].title.replace(/^\d+\s*·\s*/, ''),
        types: Array.from(typesSet)
      });
    });
    outgoingSteps.sort((a, b) => a.stepIndex - b.stepIndex);

    const cleanTitle = grp.title.replace(/^\d+\s*·\s*/, '');
    return {
      id: grp.groupId,
      index: idx,
      stage: grp.stage,
      title: cleanTitle,
      shortTitle: cleanTitle.slice(0, 8),
      description: meta.description,
      color: grp.color,
      nodeIds: grp.nodeIds,
      nodes: stepNodes,
      incomingSteps,
      outgoingSteps,
      allPromptsCount: stepNodes.reduce((sum, n) => sum + n.prompts.length, 0),
      allModelsCount: stepNodes.reduce((sum, n) => sum + n.models.length, 0)
    };
  });
}
