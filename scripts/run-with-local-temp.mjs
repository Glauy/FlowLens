#!/usr/bin/env node
/**
 * Run a child command with TEMP/TMP/TMPDIR pinned to a project-local directory.
 *
 * Default: <project>/.flowlens-dev/tmp (git-ignored)
 * Override: FLOWLENS_TMP_DIR (relative paths resolve from the project root)
 *
 * This keeps SQLite, tsx, Vite and test temp files off a full/restricted
 * system drive while preserving a predictable per-project cache location.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const configured = (process.env.FLOWLENS_TMP_DIR || '').trim();
const tempDir = path.resolve(projectRoot, configured || '.flowlens-dev/tmp');

mkdirSync(tempDir, { recursive: true });

const env = {
  ...process.env,
  TEMP: tempDir,
  TMP: tempDir,
  TMPDIR: tempDir
};

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error(
    '[flowlens-temp] usage: node scripts/run-with-local-temp.mjs <command> [...args]'
  );
  process.exit(2);
}

/**
 * Resolve the local CLI entry and run it with the current Node executable.
 * This avoids `shell: true` on Windows (and its argument-escaping warning)
 * while still using the project-local toolchain.
 */
const localEntries = {
  tsx: path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
  vite: path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js'),
  tsc: path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc')
};

const localEntry = localEntries[command];
const useLocalEntry = Boolean(localEntry && existsSync(localEntry));
const child = useLocalEntry
  ? spawn(process.execPath, [localEntry, ...args], {
      stdio: 'inherit',
      env
    })
  : spawn(command, args, {
      stdio: 'inherit',
      env,
      shell: process.platform === 'win32'
    });

child.on('error', error => {
  console.error(`[flowlens-temp] failed to start ${command}:`, error);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
