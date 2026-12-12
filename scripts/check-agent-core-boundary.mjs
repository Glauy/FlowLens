#!/usr/bin/env node
/**
 * Enforce the Agent Core dependency boundary.
 *
 * Rules:
 *  - relative imports must stay inside packages/agent-core
 *  - no import may reference product code or business identifiers
 */

import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const coreRoot = path.join(projectRoot, 'packages', 'agent-core');
const governanceRoot = path.join(projectRoot, 'packages', 'agent-governance');
const flowLensPackRoot = path.join(projectRoot, 'server', 'agent', 'packs', 'flowlens');
const visunaPackRoot = path.join(projectRoot, 'examples', 'agent-pack-visuna');
const hostOwnedRoots = [
  path.join(projectRoot, 'server', 'agent', 'hosts'),
  path.join(projectRoot, 'server', 'storage'),
  path.join(projectRoot, 'server', 'services'),
  path.join(projectRoot, 'server', 'http'),
  path.join(projectRoot, 'server', 'config'),
  path.join(projectRoot, 'server', 'llm'),
  path.join(projectRoot, 'server', 'mcp')
];

const forbiddenSpecifierPatterns = [
  /flowlens/i,
  /visuna/i,
  /comfy/i,
  /proposal/i,
  /(^|\/)src\//,
  /(^|\/)server\//,
  /^@\//
];

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (entry.isFile() && full.endsWith('.ts')) files.push(full);
  }
  return files;
}

const importPattern =
  /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const dynamicImportPattern = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

const violations = [];
for (const file of walk(coreRoot)) {
  const text = fs.readFileSync(file, 'utf8');
  const specifiers = new Set();
  for (const pattern of [importPattern, dynamicImportPattern]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text))) specifiers.add(match[1]);
  }

  for (const specifier of specifiers) {
    if (specifier.startsWith('.')) {
      const resolved = path.resolve(path.dirname(file), specifier);
      if (!resolved.startsWith(coreRoot + path.sep) && resolved !== coreRoot) {
        violations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
      }
      continue;
    }
    if (specifier.startsWith('node:')) continue;
    if (forbiddenSpecifierPatterns.some(pattern => pattern.test(specifier))) {
      violations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
    }
  }
}

if (violations.length > 0) {
  console.error('[agent-core] dependency boundary violations:');
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}

/**
 * The governance kit is business-agnostic: no product imports, no host imports,
 * no Node I/O, React, SQLite or HTTP frameworks.
 */
const governanceViolations = [];
const governanceForbiddenPatterns = [
  /flowlens/i,
  /visuna/i,
  /comfy/i,
  /react/i,
  /express/i,
  /sqlite/i,
  /(^|\/)src\//,
  /(^|\/)server\//,
  /^@\//
];
for (const file of walk(governanceRoot)) {
  const text = fs.readFileSync(file, 'utf8');
  const specifiers = new Set();
  for (const pattern of [importPattern, dynamicImportPattern]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text))) specifiers.add(match[1]);
  }

  for (const specifier of specifiers) {
    if (specifier.startsWith('.')) {
      const resolved = path.resolve(path.dirname(file), specifier);
      if (!resolved.startsWith(governanceRoot + path.sep) && resolved !== governanceRoot) {
        governanceViolations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
      }
      continue;
    }
    if (specifier.startsWith('node:')) {
      governanceViolations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
      continue;
    }
    if (governanceForbiddenPatterns.some(pattern => pattern.test(specifier))) {
      governanceViolations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
    }
  }
}

if (governanceViolations.length > 0) {
  console.error('[agent-governance] dependency boundary violations:');
  for (const violation of governanceViolations) console.error(`  - ${violation}`);
  process.exit(1);
}

/**
 * Product packs may depend on Agent Core and shared protocol/type modules, but
 * never on host implementations (HTTP, storage, services, adapters).
 */
function checkPackBoundary(packRoot, { forbidBusinessSpecifiers, label }) {
  const packViolations = [];
  if (!fs.existsSync(packRoot)) return packViolations;

  for (const file of walk(packRoot)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const pattern of [importPattern, dynamicImportPattern]) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(text))) {
        const specifier = match[1];
        if (specifier.startsWith('.')) {
          const resolved = path.resolve(path.dirname(file), specifier);
          if (hostOwnedRoots.some(root => resolved.startsWith(root + path.sep))) {
            packViolations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
          }
          continue;
        }
        if (/^(node:(fs|http|https|net|tls)|express|ws)$/.test(specifier)) {
          packViolations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
          continue;
        }
        if (
          forbidBusinessSpecifiers &&
          forbidBusinessSpecifiers.some(pattern => pattern.test(specifier))
        ) {
          packViolations.push(`${path.relative(projectRoot, file)} -> ${specifier}`);
        }
      }
    }
  }

  if (packViolations.length > 0) {
    console.error(`[${label}] dependency boundary violations:`);
    for (const violation of packViolations) console.error(`  - ${violation}`);
    process.exitCode = 1;
  } else {
    console.log(`[${label}] dependency boundary OK`);
  }
}

checkPackBoundary(flowLensPackRoot, { forbidBusinessSpecifiers: [], label: 'flowlens-pack' });
checkPackBoundary(visunaPackRoot, {
  forbidBusinessSpecifiers: [/flowlens/i, /comfy/i, /(^|\/)src\//, /(^|\/)server\//],
  label: 'visuna-pack'
});

if (process.exitCode) process.exit(process.exitCode);
console.log('[agent-governance] dependency boundary OK');
console.log('[agent-core] dependency boundary OK');
