/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Run the built-in Golden Eval cases against multiple agent runtimes and emit
 * a comparison report.
 *
 * Usage:
 *   npm run eval:runtimes
 *   EVAL_RUNTIMES=pi-embedded,opencode EVAL_CASE_IDS=builtin_guided_tour npm run eval:runtimes
 *
 * Requirements:
 *  - NODE_ENV is forced to development for the eval suite.
 *  - Pi needs its normal LLM provider credentials.
 *  - OpenCode needs OPENCODE_SERVER_URL and the flowlens-copilot agent.
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { compareEvalRuns, formatEvalComparisonMarkdown } from '@agent-core/core';
import { runEvalSuite } from '../server/agent/hosts/flowlens/observability/evalSuite.ts';

process.env.NODE_ENV = 'development';

const runtimeIds = (process.env.EVAL_RUNTIMES || 'pi-embedded,opencode')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean);
const caseIds = (process.env.EVAL_CASE_IDS || '')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean);

if (runtimeIds.length < 2) {
  console.error('EVAL_RUNTIMES 至少需要两个运行时，例如 pi-embedded,opencode');
  process.exit(2);
}

const runs = [];
for (const runtimeId of runtimeIds) {
  process.env.AGENT_RUNTIME = runtimeId;
  console.log(`[eval] running ${runtimeId}${caseIds.length ? ` (${caseIds.join(', ')})` : ''}`);
  const summary = await runEvalSuite(caseIds.length ? { caseIds } : undefined);
  console.log(
    `[eval] ${runtimeId}: ${summary.passed}/${summary.total} passed, ${summary.totalDurationMs ?? 0}ms`
  );
  runs.push({ runtimeId, summary });
}

const comparison = compareEvalRuns(runs[0], runs[1]);
const markdown = formatEvalComparisonMarkdown(comparison);

const outputDir = path.resolve('.flowlens-dev', 'eval');
fs.mkdirSync(outputDir, { recursive: true });
const outputPath = path.resolve(
  process.env.EVAL_OUTPUT || path.join(outputDir, `agent-eval-${Date.now()}.json`)
);
fs.writeFileSync(
  outputPath,
  JSON.stringify({ comparison, runs }, null, 2),
  'utf8'
);

console.log('');
console.log(markdown);
console.log('');
console.log(`[eval] report written to ${outputPath}`);
