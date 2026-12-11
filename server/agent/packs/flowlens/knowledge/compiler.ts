/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Declarative ComfyUI recipe compiler.
 *
 * Recipes describe topology and reference model/profile values. The compiler
 * resolves those references, builds a ComfyWorkflowRaw, and applies optional
 * LoRA / upscale post-processors. No model-specific if/else belongs here.
 */

import type {
  ComfyGroup,
  ComfyLink,
  ComfyNode,
  ComfyWorkflowRaw
} from '../../../../../src/types/workflow.ts';
import type {
  ComfyKnowledgeCatalog,
  ComfyModelProfile,
  ComfyWorkflowRecipe
} from './types.ts';

export interface CompileWorkflowParams {
  positivePrompt: string;
  negativePrompt: string;
  seed?: number;
  width?: number;
  height?: number;
  batchSize?: number;
  videoWidth?: number;
  videoHeight?: number;
  frames?: number;
  inputImageName?: string;
  includeLora?: boolean;
  includeUpscale?: boolean;
}

export interface CompiledWorkflow {
  raw: ComfyWorkflowRaw;
  workflowName: string;
  description: string;
  noteMarkdown: string;
  tags: { category: string; name: string }[];
  modelId: string;
  recipeId: string;
  knowledgeVersion: string;
}

const TASK_WORKFLOW_NAMES: Record<ComfyWorkflowRecipe['task'], string> = {
  t2i: '文生图',
  i2i: '图生图参考生成',
  inpaint: '局部遮罩重绘',
  video: '图生视频工作流',
  tts: '零样本语音克隆'
};

const TASK_TAG_NAMES: Record<ComfyWorkflowRecipe['task'], string> = {
  t2i: '文生图',
  i2i: '图生图',
  inpaint: '局部重绘',
  video: '视频生成',
  tts: '语音合成 (TTS)'
};

function shouldApplyLora(
  task: ComfyWorkflowRecipe['task'],
  params: CompileWorkflowParams
): boolean {
  return Boolean(params.includeLora) && task !== 'tts';
}

function shouldApplyUpscale(
  task: ComfyWorkflowRecipe['task'],
  params: CompileWorkflowParams
): boolean {
  return Boolean(params.includeUpscale) && task !== 'video' && task !== 'tts';
}

function getPath(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const part of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function resolveTemplateValue(
  value: unknown,
  context: Record<string, unknown>
): unknown {
  if (typeof value !== 'string' || !value.startsWith('$')) return value;
  const resolved = getPath(context, value.slice(1));
  if (resolved === undefined) {
    throw new Error(`Unknown recipe reference: ${value}`);
  }
  return resolved;
}

function buildReferenceContext(
  model: ComfyModelProfile,
  params: Required<
    Pick<
      CompileWorkflowParams,
      | 'positivePrompt'
      | 'negativePrompt'
      | 'seed'
      | 'width'
      | 'height'
      | 'batchSize'
      | 'videoWidth'
      | 'videoHeight'
      | 'frames'
      | 'inputImageName'
    >
  >
): Record<string, unknown> {
  return {
    params,
    model: {
      loaders: model.loaders,
      sampling: model.sampling,
      latent: model.latent,
      modelSampling: model.modelSampling
    }
  };
}

function createNode(
  recipeNode: ComfyWorkflowRecipe['nodes'][number],
  context: Record<string, unknown>
): ComfyNode {
  const inputs = (recipeNode.inputs ?? []).map((slot, index) => ({
    name: slot.name,
    type: slot.type,
    link: null,
    slot_index: index
  }));
  const outputs = (recipeNode.outputs ?? []).map((slot, index) => ({
    name: slot.name,
    type: slot.type,
    links: [],
    slot_index: index
  }));

  return {
    id: recipeNode.id,
    type: String(resolveTemplateValue(recipeNode.type, context)),
    title: recipeNode.title,
    pos: [...recipeNode.pos],
    size: [...recipeNode.size],
    flags: {},
    order: recipeNode.id - 1,
    mode: 0,
    inputs,
    outputs,
    widgets_values: (recipeNode.widgets ?? []).map(widget =>
      resolveTemplateValue(widget, context)
    ) as NonNullable<ComfyNode['widgets_values']>
  };
}

function buildLinks(
  recipe: ComfyWorkflowRecipe,
  nodesByKey: Map<string, ComfyNode>
): ComfyLink[] {
  const links: ComfyLink[] = [];
  let nextLinkId = 1;

  for (const recipeLink of recipe.links) {
    const origin = nodesByKey.get(recipeLink.from);
    const target = nodesByKey.get(recipeLink.to);
    if (!origin || !target) {
      throw new Error(
        `Recipe ${recipe.id} link references missing node: ${recipeLink.from} -> ${recipeLink.to}`
      );
    }

    const originSlot = (origin.outputs ?? []).findIndex(
      slot => slot.name === recipeLink.fromSlot
    );
    const targetSlot = (target.inputs ?? []).findIndex(
      slot => slot.name === recipeLink.toSlot
    );
    if (originSlot < 0 || targetSlot < 0) {
      throw new Error(
        `Recipe ${recipe.id} link slot missing: ${recipeLink.from}.${recipeLink.fromSlot} -> ${recipeLink.to}.${recipeLink.toSlot}`
      );
    }

    const dataType = origin.outputs?.[originSlot]?.type || 'ANY';
    const linkId = nextLinkId++;
    links.push([linkId, origin.id, originSlot, target.id, targetSlot, dataType]);
    origin.outputs![originSlot].links!.push(linkId);
    target.inputs![targetSlot].link = linkId;
  }

  return links;
}

function applyLora(workflow: ComfyWorkflowRaw): void {
  const ksampler = workflow.nodes.find(node => node.type === 'KSampler');
  if (!ksampler) return;

  const modelSlot = (ksampler.inputs ?? []).findIndex(slot => slot.name === 'model');
  if (modelSlot < 0) return;
  const modelInput = ksampler.inputs![modelSlot];
  if (modelInput.link === null) return;
  const modelLink = workflow.links.find(link => link[0] === modelInput.link);
  if (!modelLink) return;

  const source = workflow.nodes.find(node => node.id === modelLink[1]);
  if (!source) return;

  const loraId = Math.max(0, ...workflow.nodes.map(node => Number(node.id))) + 1;
  const lora: ComfyNode = {
    id: loraId,
    type: 'LoraLoaderModelOnly',
    title: '风格 / 加速 LoRA 加载',
    pos: [370, 100],
    size: [260, 124],
    flags: {},
    order: loraId - 1,
    mode: 0,
    inputs: [{ name: 'model', type: 'MODEL', link: null, slot_index: 0 }],
    outputs: [{ name: 'MODEL', type: 'MODEL', links: [], slot_index: 0 }],
    widgets_values: ['lightning_4steps_lora.safetensors', 0.85]
  };
  workflow.nodes.push(lora);

  // Rewire the existing model link's target to the LoRA input.
  modelLink[3] = lora.id;
  modelLink[4] = 0;
  lora.inputs![0].link = modelLink[0];

  // Add LoRA -> KSampler.model.
  const newLinkId = Math.max(0, ...workflow.links.map(link => link[0])) + 1;
  workflow.links.push([newLinkId, lora.id, 0, ksampler.id, modelSlot, 'MODEL']);
  lora.outputs![0].links!.push(newLinkId);
  modelInput.link = newLinkId;

  if (Array.isArray(ksampler.widgets_values)) {
    ksampler.widgets_values[2] = 8;
  }

  workflow.last_node_id = Math.max(workflow.last_node_id || 0, loraId);
  workflow.last_link_id = Math.max(workflow.last_link_id || 0, newLinkId);
}

function applyUpscale(workflow: ComfyWorkflowRaw): void {
  if (workflow.nodes.some(node => node.type === 'ImageUpscaleWithModel')) return;

  const decode = workflow.nodes.find(node => node.type === 'VAEDecode');
  const save = workflow.nodes.find(node => node.type === 'SaveImage');
  if (!decode || !save) return;

  const imageInput = (save.inputs ?? []).find(slot => slot.name === 'images');
  if (!imageInput || imageInput.link === null) return;
  const imageLink = workflow.links.find(link => link[0] === imageInput.link);
  if (!imageLink) return;

  const maxId = Math.max(0, ...workflow.nodes.map(node => Number(node.id)));
  const loaderId = maxId + 1;
  const upscaleId = maxId + 2;
  const loader: ComfyNode = {
    id: loaderId,
    type: 'UpscaleModelLoader',
    title: '超分辨率放大模型',
    pos: [decode.pos[0], decode.pos[1] + 220],
    size: [240, 108],
    flags: {},
    order: loaderId - 1,
    mode: 0,
    inputs: [],
    outputs: [{ name: 'UPSCALE_MODEL', type: 'UPSCALE_MODEL', links: [], slot_index: 0 }],
    widgets_values: ['4x-UltraSharp.pth']
  };
  const upscale: ComfyNode = {
    id: upscaleId,
    type: 'ImageUpscaleWithModel',
    title: '图像超分放大精修',
    pos: [decode.pos[0] + 300, decode.pos[1]],
    size: [240, 118],
    flags: {},
    order: upscaleId - 1,
    mode: 0,
    inputs: [
      { name: 'upscale_model', type: 'UPSCALE_MODEL', link: null, slot_index: 0 },
      { name: 'image', type: 'IMAGE', link: null, slot_index: 1 }
    ],
    outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [], slot_index: 0 }],
    widgets_values: []
  };
  workflow.nodes.push(loader, upscale);

  // decode.IMAGE -> upscale.image
  imageLink[3] = upscale.id;
  imageLink[4] = 1;
  upscale.inputs![1].link = imageLink[0];

  let nextLinkId = Math.max(0, ...workflow.links.map(link => link[0])) + 1;
  const loaderLink = nextLinkId++;
  workflow.links.push([loaderLink, loader.id, 0, upscale.id, 0, 'UPSCALE_MODEL']);
  loader.outputs![0].links!.push(loaderLink);
  upscale.inputs![0].link = loaderLink;

  const saveLink = nextLinkId++;
  workflow.links.push([saveLink, upscale.id, 0, save.id, 0, 'IMAGE']);
  upscale.outputs![0].links!.push(saveLink);
  imageInput.link = saveLink;

  workflow.last_node_id = Math.max(workflow.last_node_id || 0, upscaleId);
  workflow.last_link_id = Math.max(workflow.last_link_id || 0, saveLink);
}

function buildGroups(recipe: ComfyWorkflowRecipe): ComfyGroup[] {
  return (recipe.groups ?? []).map(group => ({
    id: group.id,
    title: group.title,
    bounding: [...group.bounding],
    color: group.color,
    ...(group.fontSize !== undefined ? { font_size: group.fontSize } : {})
  }));
}

function buildNote(
  recipe: ComfyWorkflowRecipe,
  model: ComfyModelProfile,
  raw: ComfyWorkflowRaw,
  params: CompileWorkflowParams
): string {
  const groupTitles = (raw.groups || []).map(group => group.title).join(' → ');
  const loraApplied = shouldApplyLora(recipe.task, params);
  const upscaleApplied = shouldApplyUpscale(recipe.task, params);
  const sampling = model.sampling
    ? `${loraApplied ? 8 : model.sampling.steps} 步 · CFG ${model.sampling.cfg} · ${model.sampling.sampler}/${model.sampling.scheduler}`
    : '非扩散采样任务';
  const modelFiles = model.requirements.modelFiles?.join('、') || '未声明';
  const upscaleNote = upscaleApplied ? ' + 4x-UltraSharp 超分精修' : '';
  return [
    `## ${recipe.displayName} 结构说明`,
    '',
    `- **模型架构**：${model.family}（\`${modelFiles}\`）`,
    `- **节点规模**：${raw.nodes.length} 个核心节点 · ${raw.links.length} 条信号连线 · ${raw.groups?.length || 0} 个语义分组`,
    `- **分组阶段**：${groupTitles || '无'}`,
    `- **采样配置**：${sampling}${upscaleNote}`,
    '',
    '> 由 ComfyUI 知识库配方编译生成，可在画布中调整布局或编辑备忘。'
  ].join('\n');
}

export function findRecipeForModelTask(
  catalog: ComfyKnowledgeCatalog,
  modelId: string,
  task: ComfyWorkflowRecipe['task']
): ComfyWorkflowRecipe {
  const recipe = catalog.recipeByModelTask.get(`${modelId}:${task}`);
  if (!recipe) {
    throw new Error(`No workflow recipe for model ${modelId} and task ${task}`);
  }
  return recipe;
}

export function compileWorkflow(
  recipe: ComfyWorkflowRecipe,
  model: ComfyModelProfile,
  params: CompileWorkflowParams,
  knowledgeVersion: string
): CompiledWorkflow {
  if (recipe.modelId !== model.id) {
    throw new Error(
      `Recipe ${recipe.id} belongs to ${recipe.modelId}, not ${model.id}`
    );
  }
  if (!model.tasks.includes(recipe.task)) {
    throw new Error(`Recipe ${recipe.id} task ${recipe.task} is not supported by ${model.id}`);
  }

  const resolvedParams = {
    positivePrompt: params.positivePrompt,
    negativePrompt: params.negativePrompt,
    seed: params.seed ?? Math.floor(Math.random() * 900000000) + 100000,
    width: params.width ?? model.latent?.width ?? 1024,
    height: params.height ?? model.latent?.height ?? 1024,
    batchSize: params.batchSize ?? model.latent?.batchSize ?? 1,
    videoWidth: params.videoWidth ?? 832,
    videoHeight: params.videoHeight ?? 480,
    frames: params.frames ?? 81,
    inputImageName: params.inputImageName ?? 'input_reference.png'
  };
  const context = buildReferenceContext(model, resolvedParams);

  const nodes = recipe.nodes
    .slice()
    .sort((a, b) => a.id - b.id)
    .map(node => createNode(node, context));
  const nodesByKey = new Map<string, ComfyNode>();
  for (const recipeNode of recipe.nodes) {
    const node = nodes.find(candidate => Number(candidate.id) === recipeNode.id);
    if (!node) throw new Error(`Recipe ${recipe.id} failed to build node ${recipeNode.key}`);
    nodesByKey.set(recipeNode.key, node);
  }

  const links = buildLinks(recipe, nodesByKey);
  const raw: ComfyWorkflowRaw = {
    last_node_id: Math.max(0, ...nodes.map(node => Number(node.id))),
    last_link_id: links.length,
    nodes,
    links,
    groups: buildGroups(recipe),
    version: 0.4
  };

  if (shouldApplyLora(recipe.task, params)) {
    applyLora(raw);
  }
  if (shouldApplyUpscale(recipe.task, params)) {
    applyUpscale(raw);
  }

  const loraApplied = shouldApplyLora(recipe.task, params);
  const upscaleApplied = shouldApplyUpscale(recipe.task, params);
  const modifierSuffix = loraApplied
    ? upscaleApplied
      ? ' (LoRA+超分放大)'
      : ' (LoRA)'
    : upscaleApplied
      ? ' (超分放大)'
      : '';
  const workflowName = `${model.family} ${TASK_WORKFLOW_NAMES[recipe.task]}${modifierSuffix}`;
  const tags: { category: string; name: string }[] = [
    { category: 'model', name: model.family },
    { category: 'task', name: TASK_TAG_NAMES[recipe.task] },
    { category: 'type', name: '完整工作流' }
  ];
  if (loraApplied) {
    tags.push({ category: 'technique', name: 'LoRA' });
  }

  return {
    raw,
    workflowName,
    description: `包含 ${raw.nodes.length} 个节点与 ${raw.groups?.length || 0} 个语义分组的 ${model.family} ${TASK_TAG_NAMES[recipe.task]}工作流。`,
    noteMarkdown: buildNote(recipe, model, raw, params),
    tags,
    modelId: model.id,
    recipeId: recipe.id,
    knowledgeVersion
  };
}
