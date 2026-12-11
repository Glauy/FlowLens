/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic prompt registry. Product packs provide the prompt content; hosts may
 * persist overrides behind the same interface.
 */

import type { PromptProfile, PromptRegistry } from '../contracts/prompt.ts';

export class InMemoryPromptRegistry implements PromptRegistry {
  private readonly prompts = new Map<string, PromptProfile>();

  register(profile: PromptProfile): void {
    const id = profile.id.trim();
    if (!id) throw new Error('PromptProfile.id must not be empty');
    if (this.prompts.has(id)) {
      throw new Error(`Prompt profile already registered: ${id}`);
    }
    this.prompts.set(id, { ...profile, id });
  }

  get(id: string): PromptProfile | undefined {
    return this.prompts.get(id);
  }

  list(): PromptProfile[] {
    return Array.from(this.prompts.values());
  }

  upsert(profile: PromptProfile): void {
    const id = profile.id.trim();
    if (!id) throw new Error('PromptProfile.id must not be empty');
    this.prompts.set(id, { ...profile, id });
  }

  unregister(id: string): boolean {
    return this.prompts.delete(id);
  }
}
