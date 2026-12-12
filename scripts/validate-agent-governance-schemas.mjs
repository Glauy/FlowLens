#!/usr/bin/env node
/**
 * Static checks for the Agent Governance Kit JSON Schemas.
 *
 * This is intentionally dependency-free: it catches malformed JSON, duplicate
 * `$id` values and top-level `required` entries that are not declared. Runtime
 * JSON Schema validation is handled later by the governance validator.
 */

import fs from 'node:fs';
import path from 'node:path';

const specDir = path.resolve(import.meta.dirname, '..', 'packages', 'agent-governance', 'spec');
const files = fs
  .readdirSync(specDir)
  .filter(file => file.endsWith('.json'))
  .sort();

const errors = [];
const ids = new Set();

for (const file of files) {
  const filePath = path.join(specDir, file);
  let schema;
  try {
    schema = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    errors.push(`${file}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
    continue;
  }

  if (typeof schema.$schema !== 'string' || !schema.$schema.includes('json-schema.org')) {
    errors.push(`${file}: missing or invalid $schema`);
  }
  if (typeof schema.$id !== 'string' || schema.$id.length === 0) {
    errors.push(`${file}: missing $id`);
  } else if (ids.has(schema.$id)) {
    errors.push(`${file}: duplicate $id "${schema.$id}"`);
  } else {
    ids.add(schema.$id);
  }
  if (typeof schema.title !== 'string' || schema.title.length === 0) {
    errors.push(`${file}: missing title`);
  }
  if (!schema.properties || typeof schema.properties !== 'object') {
    errors.push(`${file}: missing properties`);
    continue;
  }
  for (const required of schema.required ?? []) {
    if (!(required in schema.properties)) {
      errors.push(`${file}: required field "${required}" is not declared in properties`);
    }
  }
}

if (errors.length > 0) {
  console.error('[agent-governance] schema validation failed:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`[agent-governance] OK schemas=${files.length}`);
