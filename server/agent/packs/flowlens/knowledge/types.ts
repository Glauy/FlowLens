/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure domain types for the FlowLens ComfyUI knowledge catalog.
 *
 * JSON files are validated by schema.ts; this module only exposes the
 * validated shape and immutable catalog indexes. No fs/HTTP/React imports.
 */

import type { z } from 'zod';
import type {
  modelProfileSchema,
  recipeNodeSchema,
  taskDefinitionSchema,
  workflowRecipeSchema
} from './schema.ts';

export type ComfyModelProfile = z.infer<typeof modelProfileSchema>;
export type ComfyTaskDefinition = z.infer<typeof taskDefinitionSchema>;
export type ComfyWorkflowRecipe = z.infer<typeof workflowRecipeSchema>;
export type ComfyRecipeNode = z.infer<typeof recipeNodeSchema>;
export type ComfyKnowledgeTaskKind = ComfyModelProfile['tasks'][number];
export type ComfyLoaderProfile = ComfyModelProfile['loaders'];
export type ComfySamplingProfile = NonNullable<ComfyModelProfile['sampling']>;

export interface ComfyKnowledgeCatalog {
  schemaVersion: number;
  knowledgeVersion: string;
  tasks: readonly ComfyTaskDefinition[];
  models: readonly ComfyModelProfile[];
  recipes: readonly ComfyWorkflowRecipe[];
  modelById: ReadonlyMap<string, ComfyModelProfile>;
  modelByAlias: ReadonlyMap<string, ComfyModelProfile>;
  taskById: ReadonlyMap<string, ComfyTaskDefinition>;
  recipeById: ReadonlyMap<string, ComfyWorkflowRecipe>;
  recipeByModelTask: ReadonlyMap<string, ComfyWorkflowRecipe>;
}

export interface ComfyKnowledgeCatalogInput {
  schemaVersion: number;
  knowledgeVersion: string;
  tasks: ComfyTaskDefinition[];
  models: ComfyModelProfile[];
  recipes: ComfyWorkflowRecipe[];
}

export interface ComfyModelSummary {
  id: string;
  family: string;
  displayName: string;
  tasks: readonly ComfyKnowledgeTaskKind[];
}

export interface ComfyTaskSummary {
  id: ComfyKnowledgeTaskKind;
  label: string;
}

export type WorkflowResolution =
  | {
      status: 'ready';
      model: ComfyModelProfile;
      task: ComfyKnowledgeTaskKind;
    }
  | {
      status: 'needs_model';
      task: ComfyKnowledgeTaskKind;
      candidates: ComfyModelSummary[];
      message: string;
    }
  | {
      status: 'needs_task';
      requestedModel?: ComfyModelSummary;
      candidates: ComfyTaskSummary[];
      message: string;
    }
  | {
      status: 'unsupported';
      code:
        | 'UNKNOWN_MODEL'
        | 'UNSUPPORTED_MODEL_VERSION'
        | 'UNSUPPORTED_MODEL_VARIANT'
        | 'UNSUPPORTED_TASK'
        | 'UNSUPPORTED_TASK_VARIANT'
        | 'AMBIGUOUS_MODEL';
      task?: ComfyKnowledgeTaskKind;
      requestedModel?: string;
      candidates: ComfyModelSummary[];
      message: string;
    };
