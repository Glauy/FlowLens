/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRuntimeConfig } from '../../storage/workspaceRouter.ts';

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

const EMPTY_OVERRIDES: AgentRegistryOverridesFile = {
  schemaVersion: 1,
  prompts: {},
  skills: {}
};

let memoryCache: AgentRegistryOverridesFile | null = null;
let cachedFilePath: string | null = null;

function resolveOverridesFilePath(): { filePath: string; label: string } {
  const wsCfg = getWorkspaceRuntimeConfig();
  if (wsCfg.configured && wsCfg.workspaceDir) {
    return {
      filePath: path.join(wsCfg.workspaceDir, '.flowlens', 'agent_registry_overrides.json'),
      label: `${wsCfg.workspaceDir}/.flowlens/agent_registry_overrides.json`
    };
  }
  return {
    filePath: path.resolve(process.cwd(), '.flowlens-dev', 'agent_registry_overrides.json'),
    label: '.flowlens-dev/agent_registry_overrides.json'
  };
}

export function getOverrideStoreLabel(): string {
  return resolveOverridesFilePath().label;
}

export function loadRegistryOverrides(): AgentRegistryOverridesFile {
  const { filePath } = resolveOverridesFilePath();
  if (memoryCache && cachedFilePath === filePath) {
    return memoryCache;
  }

  cachedFilePath = filePath;
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AgentRegistryOverridesFile>;
      memoryCache = {
        schemaVersion: 1,
        prompts: parsed.prompts && typeof parsed.prompts === 'object' ? parsed.prompts : {},
        skills: parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {}
      };
      return memoryCache;
    }
  } catch {
    // Fallback to empty defaults if file is unreadable
  }

  memoryCache = {
    schemaVersion: 1,
    prompts: {},
    skills: {}
  };
  return memoryCache;
}

export function saveRegistryOverrides(next: AgentRegistryOverridesFile): void {
  const { filePath } = resolveOverridesFilePath();
  cachedFilePath = filePath;
  memoryCache = next;

  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // Keep in-memory override active even if filesystem is read-only
  }
}

export function clearRegistryOverrideCache(): void {
  memoryCache = { ...EMPTY_OVERRIDES, prompts: {}, skills: {} };
}
