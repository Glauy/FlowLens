/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host-side loader for the FlowLens ComfyUI knowledge catalog.
 *
 * The Pack owns the domain data and schema; the Host owns filesystem access.
 * Loads are validated and cross-referenced before the catalog is exposed.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  createComfyKnowledgeCatalog
} from '../../packs/flowlens/knowledge/registry.ts';
import {
  knowledgeCatalogManifestSchema,
  modelProfileSchema,
  taskFileSchema,
  workflowRecipeSchema
} from '../../packs/flowlens/knowledge/schema.ts';
import type { ComfyKnowledgeCatalog } from '../../packs/flowlens/knowledge/types.ts';

const DEFAULT_DATA_DIR = path.resolve(
  import.meta.dirname,
  '../../packs/flowlens/knowledge/data'
);

function readJson(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(
      `Failed to read Comfy knowledge file ${filePath}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

function assertSafeRelativeJsonFile(fileName: string, label: string): void {
  if (fileName !== path.basename(fileName) || !fileName.endsWith('.json')) {
    throw new Error(`Invalid ${label} path in Comfy knowledge catalog: ${fileName}`);
  }
}

export function loadComfyKnowledge(
  dataDir: string = DEFAULT_DATA_DIR
): ComfyKnowledgeCatalog {
  const manifestPath = path.join(dataDir, 'catalog.json');
  const manifest = knowledgeCatalogManifestSchema.parse(readJson(manifestPath));

  assertSafeRelativeJsonFile(manifest.tasksFile, 'tasksFile');
  const tasks = taskFileSchema.parse(
    readJson(path.join(dataDir, manifest.tasksFile))
  );

  const models = manifest.models.map(fileName => {
    assertSafeRelativeJsonFile(fileName, 'model file');
    return modelProfileSchema.parse(
      readJson(path.join(dataDir, 'models', fileName))
    );
  });

  const recipes = manifest.recipes.map(fileName => {
    assertSafeRelativeJsonFile(fileName, 'recipe file');
    return workflowRecipeSchema.parse(
      readJson(path.join(dataDir, 'recipes', fileName))
    );
  });

  return createComfyKnowledgeCatalog({
    schemaVersion: manifest.schemaVersion,
    knowledgeVersion: manifest.knowledgeVersion,
    tasks,
    models,
    recipes
  });
}

export { DEFAULT_DATA_DIR as DEFAULT_COMFY_KNOWLEDGE_DIR };

let defaultCatalog: ComfyKnowledgeCatalog | null = null;

export function getDefaultComfyKnowledge(): ComfyKnowledgeCatalog {
  if (!defaultCatalog) {
    defaultCatalog = loadComfyKnowledge();
  }
  return defaultCatalog;
}

/**
 * Re-read and re-validate the builtin catalog. Used by the read-only catalog
 * refresh action so editing JSON does not require restarting the host.
 */
export function reloadDefaultComfyKnowledge(): ComfyKnowledgeCatalog {
  defaultCatalog = loadComfyKnowledge();
  return defaultCatalog;
}
