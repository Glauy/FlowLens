/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { SqliteWorkspaceRepository } from './sqliteWorkspaceRepository.ts';
import type { IWorkspaceRepository, WorkspaceRuntimeConfig } from './types.ts';

let cachedRepo: SqliteWorkspaceRepository | null = null;
let cachedDir: string | null = null;

/**
 * Server-only storage is the product default. For local/dev runs without an
 * explicit FLOWLENS_WORKSPACE_DIR we create a git-ignored workspace under
 * `.flowlens-dev/`; production deployments should set an explicit path.
 */
export const DEFAULT_WORKSPACE_DIR = path.resolve(process.cwd(), '.flowlens-dev', 'workspace');

function sanitizeWorkspaceDir(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^(\d+|xx+|oo+|test|none|null|undefined)$/i.test(trimmed)) {
    return '';
  }
  const looksLikePath =
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    trimmed.startsWith('~/') ||
    /^[a-zA-Z]:[\\/]/.test(trimmed) ||
    trimmed.includes('/') ||
    trimmed.includes('\\');
  if (looksLikePath) return trimmed;
  try {
    const resolved = path.resolve(trimmed);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      return trimmed;
    }
  } catch {
    return '';
  }
  // Accept a simple (not yet created) folder name such as `workspace`. Rejecting it
  // would silently fall back to IndexedDB and split the user's library across backends.
  if (/^[a-zA-Z0-9._-]+$/.test(trimmed) && trimmed !== '.' && trimmed !== '..') {
    return trimmed;
  }
  return '';
}

let warnedDefaultWorkspace = false;

function resolveConfiguredWorkspaceDir(): string {
  const raw = (process.env.FLOWLENS_WORKSPACE_DIR || '').trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production' && !warnedDefaultWorkspace) {
      warnedDefaultWorkspace = true;
      console.warn(
        `[FlowLens Server] FLOWLENS_WORKSPACE_DIR is empty; using the local dev workspace ${DEFAULT_WORKSPACE_DIR}. Set an explicit path in production.`
      );
    }
    return DEFAULT_WORKSPACE_DIR;
  }
  return sanitizeWorkspaceDir(raw);
}

export function getWorkspaceRuntimeConfig(): WorkspaceRuntimeConfig {
  const configuredDir = resolveConfiguredWorkspaceDir();
  if (!configuredDir) {
    return {
      configured: false,
      workspaceDir: '',
      sqlitePath: ''
    };
  }
  const repo = getConfiguredWorkspaceRepository();
  const usingDefaultDir = !(process.env.FLOWLENS_WORKSPACE_DIR || '').trim();
  return repo
    ? { ...repo.getConfig(), usingDefaultDir }
    : {
        configured: false,
        workspaceDir: '',
        sqlitePath: '',
        usingDefaultDir
      };
}

export function getConfiguredWorkspaceRepository(): IWorkspaceRepository | null {
  const configuredDir = resolveConfiguredWorkspaceDir();
  if (!configuredDir) return null;
  if (!cachedRepo || cachedDir !== configuredDir) {
    cachedDir = configuredDir;
    cachedRepo = new SqliteWorkspaceRepository(configuredDir);
  }
  return cachedRepo;
}

export function closeWorkspaceRepository(): void {
  if (cachedRepo) {
    cachedRepo.close();
    cachedRepo = null;
    cachedDir = null;
  }
}
