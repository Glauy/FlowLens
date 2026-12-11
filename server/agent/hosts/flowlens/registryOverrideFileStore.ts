/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host-side persistence for FlowLens prompt/skill overrides.
 */

import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRuntimeConfig } from '../../../storage/workspaceRouter.ts';
import type {
  AgentRegistryOverridesFile,
  RegistryOverrideStore
} from '../../packs/flowlens/registry/overrideStore.ts';

export function createFlowLensRegistryOverrideFileStore(): RegistryOverrideStore {
  let cache: AgentRegistryOverridesFile | null = null;
  let cachedPath: string | null = null;

  const resolvePath = (): { filePath: string; label: string } => {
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
  };

  const empty = (): AgentRegistryOverridesFile => ({
    schemaVersion: 1,
    prompts: {},
    skills: {}
  });

  return {
    getLabel: () => resolvePath().label,
    load() {
      const { filePath } = resolvePath();
      if (cache && cachedPath === filePath) return cache;
      cachedPath = filePath;
      try {
        if (fs.existsSync(filePath)) {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<AgentRegistryOverridesFile>;
          cache = {
            schemaVersion: 1,
            prompts: parsed.prompts && typeof parsed.prompts === 'object' ? parsed.prompts : {},
            skills: parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {}
          };
          return cache;
        }
      } catch {
        // Fall through to empty overrides.
      }
      cache = empty();
      return cache;
    },
    save(next) {
      const { filePath } = resolvePath();
      cachedPath = filePath;
      cache = next;
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8');
      } catch {
        // Keep the in-memory override active even if the workspace is read-only.
      }
    }
  };
}
