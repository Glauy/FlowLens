/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic keyword-based skill selection. Product packs provide skill content;
 * the core owns trigger matching and deterministic selection.
 */

import type {
  SkillDefinition,
  SkillRegistry,
  SkillSelectionInput
} from '../contracts/prompt.ts';

export interface KeywordSkillRegistryOptions {
  maxSelected?: number;
  /**
   * Optional product scoring hook. Return 0 to exclude the skill. The core
   * still owns registration, ordering and max-selection semantics.
   */
  scoreSkill?: (skill: SkillDefinition, input: SkillSelectionInput) => number;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export class KeywordSkillRegistry implements SkillRegistry {
  private readonly skills: SkillDefinition[] = [];
  private readonly maxSelected: number;
  private readonly scoreSkill?: (
    skill: SkillDefinition,
    input: SkillSelectionInput
  ) => number;

  constructor(options: KeywordSkillRegistryOptions = {}) {
    this.maxSelected =
      Number.isFinite(options.maxSelected) && (options.maxSelected as number) > 0
        ? Math.floor(options.maxSelected as number)
        : 3;
    this.scoreSkill = options.scoreSkill;
  }

  register(skill: SkillDefinition): void {
    const id = skill.id.trim();
    if (!id) throw new Error('SkillDefinition.id must not be empty');
    if (this.skills.some(item => item.id === id)) {
      throw new Error(`Skill already registered: ${id}`);
    }
    this.skills.push({ ...skill, id });
  }

  list(): SkillDefinition[] {
    return [...this.skills];
  }

  select(input: SkillSelectionInput): SkillDefinition[] {
    const intent = normalize(input.userIntent || '');
    const taskType = normalize(input.taskType || '');
    if (!intent && !taskType) return [];

    const scored = this.skills
      .map(skill => {
        if (this.scoreSkill) {
          return { skill, score: this.scoreSkill(skill, input) };
        }
        const triggers = (skill.triggers || []).map(normalize).filter(Boolean);
        let score = 0;
        for (const trigger of triggers) {
          if (intent.includes(trigger) || taskType.includes(trigger)) score += 1;
        }
        return { skill, score };
      })
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored.slice(0, this.maxSelected).map(item => item.skill);
  }

  unregister(id: string): boolean {
    const index = this.skills.findIndex(skill => skill.id === id);
    if (index < 0) return false;
    this.skills.splice(index, 1);
    return true;
  }
}
