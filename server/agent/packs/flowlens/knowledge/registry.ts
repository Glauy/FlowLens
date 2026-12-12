/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure catalog compilation and cross-reference validation.
 */

import type {
  ComfyKnowledgeCatalog,
  ComfyKnowledgeCatalogInput,
  ComfyKnowledgeTaskKind,
  ComfyModelProfile,
  ComfyWorkflowRecipe
} from './types.ts';

function normalizeAlias(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function assertUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`Duplicate ${label}: ${value}`);
    }
    seen.add(value);
  }
}

export function createComfyKnowledgeCatalog(
  input: ComfyKnowledgeCatalogInput
): ComfyKnowledgeCatalog {
  if (input.tasks.length === 0) {
    throw new Error('Comfy knowledge catalog must contain at least one task');
  }
  if (input.models.length === 0) {
    throw new Error('Comfy knowledge catalog must contain at least one model');
  }
  if (input.recipes.length === 0) {
    throw new Error('Comfy knowledge catalog must contain at least one recipe');
  }

  const taskIds = input.tasks.map(task => task.id);
  assertUnique(taskIds, 'task id');
  const taskById = new Map(input.tasks.map(task => [task.id, task]));

  const taskAliasOwners = new Map<string, string>();
  for (const task of input.tasks) {
    for (const alias of task.aliases) {
      const key = normalizeAlias(alias);
      const owner = taskAliasOwners.get(key);
      if (owner && owner !== task.id) {
        throw new Error(`Task alias "${alias}" is shared by ${owner} and ${task.id}`);
      }
      taskAliasOwners.set(key, task.id);
    }
  }

  const taskIdentifierOwners = new Map<string, string>();
  for (const task of input.tasks) {
    for (const identifier of [task.id, task.label, ...task.aliases]) {
      const key = normalizeAlias(identifier);
      if (!key) {
        throw new Error(`Task ${task.id} contains an empty identifier`);
      }
      const owner = taskIdentifierOwners.get(key);
      if (owner && owner !== task.id) {
        throw new Error(
          `Task identifier "${identifier}" is shared by ${owner} and ${task.id}`
        );
      }
      taskIdentifierOwners.set(key, task.id);
    }
  }
  const taskIdentifiers = new Set(taskIdentifierOwners.keys());

  const unsupportedTaskAliasOwners = new Map<string, string>();
  for (const task of input.tasks) {
    for (const alias of task.unsupportedAliases ?? []) {
      const key = normalizeAlias(alias);
      if (!key) {
        throw new Error(`Task ${task.id} contains an empty unsupported alias`);
      }
      if (taskIdentifiers.has(key)) {
        throw new Error(
          `Unsupported task alias "${alias}" of ${task.id} is also a supported task identifier`
        );
      }
      const owner = unsupportedTaskAliasOwners.get(key);
      if (owner && owner !== task.id) {
        throw new Error(
          `Unsupported task alias "${alias}" is shared by ${owner} and ${task.id}`
        );
      }
      unsupportedTaskAliasOwners.set(key, task.id);
    }
  }

  const modelIds = input.models.map(model => model.id);
  assertUnique(modelIds, 'model id');
  assertUnique(
    input.models.map(model => normalizeAlias(model.displayName)),
    'model display name'
  );

  const modelByAlias = new Map<string, ComfyModelProfile>();
  const aliasOwners = new Map<string, string>();

  for (const model of input.models) {
    assertUnique(model.tasks, `task in model ${model.id}`);
    for (const task of model.tasks) {
      if (!taskById.has(task)) {
        throw new Error(`Model ${model.id} references unknown task: ${task}`);
      }
    }

    for (const alias of model.aliases) {
      const key = normalizeAlias(alias);
      if (!key) {
        throw new Error(`Model ${model.id} contains an empty alias`);
      }
      const owner = aliasOwners.get(key);
      if (owner && owner !== model.id) {
        throw new Error(`Alias "${alias}" is shared by ${owner} and ${model.id}`);
      }
      aliasOwners.set(key, model.id);
      modelByAlias.set(key, model);
    }
  }

  const modelIdentifierOwners = new Map<string, string>();
  for (const model of input.models) {
    for (const identifier of [model.id, model.displayName, ...model.aliases]) {
      const key = normalizeAlias(identifier);
      if (!key) {
        throw new Error(`Model ${model.id} contains an empty identifier`);
      }
      const owner = modelIdentifierOwners.get(key);
      if (owner && owner !== model.id) {
        throw new Error(
          `Model identifier "${identifier}" is shared by ${owner} and ${model.id}`
        );
      }
      modelIdentifierOwners.set(key, model.id);
    }
  }
  const supportedModelIdentifiers = new Set(modelIdentifierOwners.keys());

  const unsupportedModelAliasOwners = new Map<string, string>();
  for (const model of input.models) {
    for (const alias of model.unsupportedAliases ?? []) {
      const key = normalizeAlias(alias);
      if (!key) {
        throw new Error(`Model ${model.id} contains an empty unsupported alias`);
      }
      if (supportedModelIdentifiers.has(key)) {
        throw new Error(
          `Unsupported model alias "${alias}" of ${model.id} is also a supported model identifier`
        );
      }
      const owner = unsupportedModelAliasOwners.get(key);
      if (owner && owner !== model.id) {
        throw new Error(
          `Unsupported model alias "${alias}" is shared by ${owner} and ${model.id}`
        );
      }
      unsupportedModelAliasOwners.set(key, model.id);
    }
  }

  const modelById = new Map(input.models.map(model => [model.id, model]));
  const recipeIds = input.recipes.map(recipe => recipe.id);
  assertUnique(recipeIds, 'recipe id');
  const recipeById = new Map<string, ComfyWorkflowRecipe>();
  const recipeByModelTask = new Map<string, ComfyWorkflowRecipe>();

  for (const recipe of input.recipes) {
    const model = modelById.get(recipe.modelId);
    if (!model) {
      throw new Error(`Recipe ${recipe.id} references unknown model: ${recipe.modelId}`);
    }
    if (!model.tasks.includes(recipe.task)) {
      throw new Error(
        `Recipe ${recipe.id} uses task ${recipe.task}, not supported by model ${model.id}`
      );
    }

    const nodeKeys = recipe.nodes.map(node => node.key);
    assertUnique(nodeKeys, `node key in recipe ${recipe.id}`);
    const nodeIds = recipe.nodes.map(node => node.id);
    assertUnique(nodeIds.map(String), `node id in recipe ${recipe.id}`);
    const nodesByKey = new Map(recipe.nodes.map(node => [node.key, node]));

    for (const link of recipe.links) {
      const from = nodesByKey.get(link.from);
      const to = nodesByKey.get(link.to);
      if (!from) {
        throw new Error(`Recipe ${recipe.id} link references unknown node: ${link.from}`);
      }
      if (!to) {
        throw new Error(`Recipe ${recipe.id} link references unknown node: ${link.to}`);
      }
      if (!(from.outputs || []).some(slot => slot.name === link.fromSlot)) {
        throw new Error(
          `Recipe ${recipe.id} link references unknown output: ${link.from}.${link.fromSlot}`
        );
      }
      if (!(to.inputs || []).some(slot => slot.name === link.toSlot)) {
        throw new Error(
          `Recipe ${recipe.id} link references unknown input: ${link.to}.${link.toSlot}`
        );
      }
    }

    const key = `${recipe.modelId}:${recipe.task}`;
    if (recipeByModelTask.has(key)) {
      throw new Error(`Duplicate recipe for model/task: ${key}`);
    }
    recipeById.set(recipe.id, recipe);
    recipeByModelTask.set(key, recipe);
  }

  for (const model of input.models) {
    for (const task of model.tasks) {
      if (!recipeByModelTask.has(`${model.id}:${task}`)) {
        throw new Error(
          `Model ${model.id} declares task ${task} but has no workflow recipe`
        );
      }
    }
  }

  return {
    schemaVersion: input.schemaVersion,
    knowledgeVersion: input.knowledgeVersion,
    tasks: Object.freeze([...input.tasks]),
    models: Object.freeze([...input.models]),
    recipes: Object.freeze([...input.recipes]),
    modelById,
    modelByAlias,
    taskById,
    recipeById,
    recipeByModelTask
  };
}

export function listModelsForTask(
  catalog: ComfyKnowledgeCatalog,
  task: ComfyKnowledgeTaskKind
): ComfyModelProfile[] {
  return catalog.models.filter(model => model.tasks.includes(task));
}
