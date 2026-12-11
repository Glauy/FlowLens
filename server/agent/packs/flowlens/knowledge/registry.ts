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
  ComfyModelProfile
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

  const taskIds = input.tasks.map(task => task.id);
  assertUnique(taskIds, 'task id');
  const taskById = new Map(input.tasks.map(task => [task.id, task]));

  const modelIds = input.models.map(model => model.id);
  assertUnique(modelIds, 'model id');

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

  return {
    schemaVersion: input.schemaVersion,
    knowledgeVersion: input.knowledgeVersion,
    tasks: Object.freeze([...input.tasks]),
    models: Object.freeze([...input.models]),
    modelById: new Map(input.models.map(model => [model.id, model])),
    modelByAlias,
    taskById
  };
}

export function listModelsForTask(
  catalog: ComfyKnowledgeCatalog,
  task: ComfyKnowledgeTaskKind
): ComfyModelProfile[] {
  return catalog.models.filter(model => model.tasks.includes(task));
}
