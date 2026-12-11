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
import type { modelProfileSchema, taskDefinitionSchema } from './schema.ts';

export type ComfyModelProfile = z.infer<typeof modelProfileSchema>;
export type ComfyTaskDefinition = z.infer<typeof taskDefinitionSchema>;
export type ComfyKnowledgeTaskKind = ComfyModelProfile['tasks'][number];
export type ComfyLoaderProfile = ComfyModelProfile['loaders'];
export type ComfySamplingProfile = NonNullable<ComfyModelProfile['sampling']>;

export interface ComfyKnowledgeCatalog {
  schemaVersion: number;
  knowledgeVersion: string;
  tasks: readonly ComfyTaskDefinition[];
  models: readonly ComfyModelProfile[];
  modelById: ReadonlyMap<string, ComfyModelProfile>;
  modelByAlias: ReadonlyMap<string, ComfyModelProfile>;
  taskById: ReadonlyMap<string, ComfyTaskDefinition>;
}

export interface ComfyKnowledgeCatalogInput {
  schemaVersion: number;
  knowledgeVersion: string;
  tasks: ComfyTaskDefinition[];
  models: ComfyModelProfile[];
}
