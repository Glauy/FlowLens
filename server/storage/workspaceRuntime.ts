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
  return '';
}

export function getWorkspaceRuntimeConfig(): WorkspaceRuntimeConfig {
  const configuredDir = sanitizeWorkspaceDir(process.env.FLOWLENS_WORKSPACE_DIR);
  if (!configuredDir) {
    return {
      configured: false,
      workspaceDir: '',
      sqlitePath: ''
    };
  }
  const repo = getConfiguredWorkspaceRepository();
  return repo
    ? repo.getConfig()
    : {
        configured: false,
        workspaceDir: '',
        sqlitePath: ''
      };
}

export function getConfiguredWorkspaceRepository(): IWorkspaceRepository | null {
  const configuredDir = sanitizeWorkspaceDir(process.env.FLOWLENS_WORKSPACE_DIR);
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
