/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Zod schemas for the FlowLens ComfyUI knowledge catalog.
 *
 * These schemas are the source of truth for the JSON file format. Keep the
 * shape JSON-friendly so it can be mirrored by Python/Pydantic later.
 */

import { z } from 'zod';

export const TASK_KINDS = ['t2i', 'i2i', 'inpaint', 'video', 'tts'] as const;

const widgetValueSchema = z.union([z.string(), z.number(), z.boolean()]);

const loaderNodeSchema = z
  .object({
    node: z.string().min(1),
    widgets: z.record(widgetValueSchema)
  })
  .strict();

const loaderProfileSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('split'),
      unet: loaderNodeSchema,
      clip: loaderNodeSchema,
      vae: loaderNodeSchema
    })
    .strict(),
  z
    .object({
      mode: z.literal('checkpoint'),
      checkpoint: loaderNodeSchema
    })
    .strict(),
  z
    .object({
      mode: z.literal('custom'),
      nodes: z.record(loaderNodeSchema)
    })
    .strict()
]);

const samplingProfileSchema = z
  .object({
    steps: z.number().int().positive(),
    cfg: z.number().nonnegative(),
    sampler: z.string().min(1),
    scheduler: z.string().min(1),
    denoise: z.number().min(0).max(1).optional()
  })
  .strict();

const latentProfileSchema = z
  .object({
    node: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    batchSize: z.number().int().positive().optional()
  })
  .strict();

const modelSamplingSchema = z
  .object({
    node: z.string().min(1),
    widgets: z.record(widgetValueSchema)
  })
  .strict();

const requirementsSchema = z
  .object({
    modelFiles: z.array(z.string().min(1)).optional(),
    customNodes: z.array(z.string().min(1)).optional(),
    minVramGb: z.number().positive().optional()
  })
  .strict();

const provenanceSchema = z
  .object({
    version: z.string().min(1),
    source: z.enum(['builtin', 'imported', 'user']),
    updatedAt: z.string().min(1),
    references: z.array(z.string().url()).optional()
  })
  .strict();

export const taskDefinitionSchema = z
  .object({
    id: z.enum(TASK_KINDS),
    label: z.string().min(1),
    aliases: z.array(z.string().min(1)).min(1),
    unsupportedAliases: z.array(z.string().min(1)).optional(),
    description: z.string().optional(),
    workflowName: z.string().min(1),
    tagName: z.string().min(1),
    defaultPositivePrompt: z.string().min(1),
    defaultNegativePrompt: z.string(),
    supportsLora: z.boolean(),
    supportsUpscale: z.boolean()
  })
  .strict();

export const modelProfileSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    family: z.string().min(1),
    displayName: z.string().min(1),
    aliases: z.array(z.string().min(1)).min(1),
    unsupportedAliases: z.array(z.string().min(1)).optional(),
    tasks: z.array(z.enum(TASK_KINDS)).min(1),
    loaders: loaderProfileSchema,
    sampling: samplingProfileSchema.optional(),
    latent: latentProfileSchema.optional(),
    conditioning: z
      .object({
        negative: z.enum(['text_encode', 'zero_out'])
      })
      .strict()
      .optional(),
    modelSampling: modelSamplingSchema.optional(),
    requirements: requirementsSchema,
    provenance: provenanceSchema,
    notes: z.string().optional()
  })
  .strict();

export const taskFileSchema = z.array(taskDefinitionSchema);

const recipeWidgetSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null()
]);

const recipeSlotSchema = z
  .object({
    name: z.string().min(1),
    type: z.string().min(1)
  })
  .strict();

export const recipeNodeSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9-]+$/),
    id: z.number().int().positive(),
    type: z.string().min(1),
    title: z.string().min(1),
    pos: z.tuple([z.number(), z.number()]),
    size: z.tuple([z.number(), z.number()]),
    inputs: z.array(recipeSlotSchema).optional(),
    outputs: z.array(recipeSlotSchema).optional(),
    widgets: z.array(recipeWidgetSchema).optional()
  })
  .strict();

export const recipeLinkSchema = z
  .object({
    from: z.string().regex(/^[a-z0-9-]+$/),
    fromSlot: z.string().min(1),
    to: z.string().regex(/^[a-z0-9-]+$/),
    toSlot: z.string().min(1)
  })
  .strict();

export const recipeGroupSchema = z
  .object({
    id: z.number().int().positive(),
    title: z.string().min(1),
    bounding: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    color: z.string().min(1),
    fontSize: z.number().positive().optional()
  })
  .strict();

export const workflowRecipeSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/),
    modelId: z.string().min(1),
    task: z.enum(TASK_KINDS),
    displayName: z.string().min(1),
    nodes: z.array(recipeNodeSchema).min(1),
    links: z.array(recipeLinkSchema),
    groups: z.array(recipeGroupSchema).optional(),
    provenance: provenanceSchema,
    notes: z.string().optional()
  })
  .strict();

export const knowledgeCatalogManifestSchema = z
  .object({
    schemaVersion: z.literal(2),
    knowledgeVersion: z.string().min(1),
    tasksFile: z.string().min(1),
    models: z.array(z.string().min(1)).min(1),
    recipes: z.array(z.string().min(1)).min(1)
  })
  .strict();

export type TaskFile = z.infer<typeof taskFileSchema>;
export type KnowledgeCatalogManifest = z.infer<typeof knowledgeCatalogManifestSchema>;
export type ComfyWorkflowRecipeFile = z.infer<typeof workflowRecipeSchema>;
