/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface PromptProfile {
  id: string;
  version?: string;
  systemInstruction: string;
}

export interface PromptRegistry {
  get(id: string): PromptProfile | undefined;
  list(): PromptProfile[];
}

export interface SkillDefinition {
  id: string;
  name: string;
  description?: string;
  content: string;
  triggers?: string[];
}

export interface SkillSelectionInput {
  userIntent: string;
  taskType?: string;
  hasSnapshot?: boolean;
  hasImages?: boolean;
}

export interface SkillRegistry {
  select(input: SkillSelectionInput): SkillDefinition[];
}
