/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-side environment loader with Vite-compatible precedence:
 *   .env
 *   .env.local
 *   .env.<mode>
 *   .env.<mode>.local
 *
 * Later files override earlier files. Real process environment variables always
 * win over any file. Production deployments should provide real environment
 * variables / secrets; .env files are mainly for local development.
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export interface LoadedServerEnv {
  mode: 'development' | 'production';
  files: string[];
}

let cached: LoadedServerEnv | null = null;

export function loadServerEnv(cwd = process.cwd()): LoadedServerEnv {
  if (cached && cwd === process.cwd()) return cached;

  const mode: 'development' | 'production' =
    (process.env.NODE_ENV || '').trim().toLowerCase() === 'production'
      ? 'production'
      : 'development';
  const fileNames = [
    '.env',
    '.env.local',
    `.env.${mode}`,
    `.env.${mode}.local`
  ];

  const existingKeys = new Set(Object.keys(process.env));
  const fileValues: Record<string, string> = {};
  const loadedFiles: string[] = [];

  for (const fileName of fileNames) {
    const filePath = path.join(cwd, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const parsed = dotenv.parse(fs.readFileSync(filePath, 'utf8'));
      Object.assign(fileValues, parsed);
      loadedFiles.push(fileName);
    } catch (error) {
      console.warn(
        `[env] failed to read ${fileName}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  for (const [key, value] of Object.entries(fileValues)) {
    if (existingKeys.has(key)) continue;
    process.env[key] = value;
  }

  cached = { mode, files: loadedFiles };
  return cached;
}

export function getLoadedServerEnvFiles(): string[] {
  return [...(cached?.files || [])];
}

// Loading on import ensures environment values are available before any
// sibling server module reads process.env during module initialization.
loadServerEnv();
