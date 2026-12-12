/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ComfyKnowledgeTask {
  id: string;
  label: string;
  aliases: string[];
  description?: string;
}

export interface ComfyKnowledgeModel {
  id: string;
  family: string;
  displayName: string;
  aliases: string[];
  unsupportedAliases?: string[];
  tasks: string[];
  requirements: {
    modelFiles?: string[];
    customNodes?: string[];
    minVramGb?: number;
  };
  provenance: {
    version: string;
    source: 'builtin' | 'imported' | 'user';
    updatedAt: string;
    references?: string[];
  };
}

export interface ComfyKnowledgeRecipe {
  id: string;
  modelId: string;
  task: string;
  displayName: string;
  nodeCount: number;
  linkCount: number;
}

export interface ComfyKnowledgeCatalogResponse {
  schemaVersion: number;
  knowledgeVersion: string;
  tasks: ComfyKnowledgeTask[];
  models: ComfyKnowledgeModel[];
  recipes: ComfyKnowledgeRecipe[];
}
