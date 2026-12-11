/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Product-owned override model. Persistence is injected by the Host so the
 * pack never imports filesystem, SQLite or workspace configuration.
 */

export interface PromptOverrideEntry {
  policy: string;
  updatedAt: number;
}

export interface SkillOverrideEntry {
  enabled?: boolean;
  instructions?: string;
  triggers?: string[];
  updatedAt: number;
}

export interface AgentRegistryOverridesFile {
  schemaVersion: 1;
  prompts: Record<string, PromptOverrideEntry>;
  skills: Record<string, SkillOverrideEntry>;
}

export interface RegistryOverrideStore {
  getLabel(): string;
  load(): AgentRegistryOverridesFile;
  save(next: AgentRegistryOverridesFile): void;
}

export function createMemoryRegistryOverrideStore(
  initial?: AgentRegistryOverridesFile
): RegistryOverrideStore {
  let state: AgentRegistryOverridesFile = initial ?? {
    schemaVersion: 1,
    prompts: {},
    skills: {}
  };
  return {
    getLabel: () => 'memory',
    load: () => state,
    save: next => {
      state = next;
    }
  };
}

let activeStore: RegistryOverrideStore = createMemoryRegistryOverrideStore();

export function configureRegistryOverrideStore(store: RegistryOverrideStore): void {
  activeStore = store;
}

export function resetRegistryOverrideStore(): void {
  activeStore = createMemoryRegistryOverrideStore();
}

export function loadRegistryOverrides(): AgentRegistryOverridesFile {
  return activeStore.load();
}

export function saveRegistryOverrides(next: AgentRegistryOverridesFile): void {
  activeStore.save(next);
}

export function getRegistryOverrideStoreLabel(): string {
  return activeStore.getLabel();
}
