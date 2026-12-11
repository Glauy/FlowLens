/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentEvalCase,
  AgentEvalRunSummary
} from '../../../../../src/lib/backend/evalProtocol.ts';
import { getWorkspaceRuntimeConfig } from '../../../../storage/workspaceRuntime.ts';
import type { StoredEvalCaseRecord } from './evalFixtures.ts';

interface StoredEvalCasesFile {
  schemaVersion: 1;
  cases: StoredEvalCaseRecord[];
}

interface StoredEvalHistoryFile {
  schemaVersion: 1;
  runs: AgentEvalRunSummary[];
}

const MAX_CUSTOM_EVAL_CASES = 40;
const MAX_EVAL_HISTORY = 20;

let customCasesCache: StoredEvalCaseRecord[] | null = null;
let cachedEvalPath: string | null = null;
let historyCache: AgentEvalRunSummary[] | null = null;
let cachedHistoryPath: string | null = null;

function resolveEvalFilePath(): { filePath: string; historyPath: string; label: string } {
  const wsCfg = getWorkspaceRuntimeConfig();
  if (wsCfg.configured && wsCfg.workspaceDir) {
    return {
      filePath: path.join(wsCfg.workspaceDir, '.flowlens', 'agent_eval_cases.json'),
      historyPath: path.join(wsCfg.workspaceDir, '.flowlens', 'agent_eval_history.json'),
      label: `${wsCfg.workspaceDir}/.flowlens/agent_eval_cases.json`
    };
  }
  return {
    filePath: path.resolve(process.cwd(), '.flowlens-dev', 'agent_eval_cases.json'),
    historyPath: path.resolve(process.cwd(), '.flowlens-dev', 'agent_eval_history.json'),
    label: '.flowlens-dev/agent_eval_cases.json'
  };
}

export function getEvalStoreLabel(): string {
  return resolveEvalFilePath().label;
}

export function toPublicEvalCase(rec: StoredEvalCaseRecord): AgentEvalCase {
  const { requestPayload: _omit, ...pub } = rec;
  return pub;
}

export function loadCustomEvalCases(): StoredEvalCaseRecord[] {
  const { filePath } = resolveEvalFilePath();
  if (customCasesCache && cachedEvalPath === filePath) {
    return customCasesCache;
  }
  cachedEvalPath = filePath;
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<StoredEvalCasesFile>;
      if (Array.isArray(parsed.cases)) {
        customCasesCache = parsed.cases;
        return customCasesCache;
      }
    }
  } catch {
    // Fall back to empty custom cases
  }
  customCasesCache = [];
  return customCasesCache;
}

export function saveCustomEvalCases(cases: StoredEvalCaseRecord[]): void {
  const { filePath } = resolveEvalFilePath();
  cachedEvalPath = filePath;
  customCasesCache = cases.slice(0, MAX_CUSTOM_EVAL_CASES);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload: StoredEvalCasesFile = {
      schemaVersion: 1,
      cases: customCasesCache
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // Keep in-memory cache even if disk is read-only
  }
}

export function loadEvalHistory(): AgentEvalRunSummary[] {
  const { historyPath } = resolveEvalFilePath();
  if (historyCache && cachedHistoryPath === historyPath) {
    return historyCache;
  }
  cachedHistoryPath = historyPath;
  try {
    if (fs.existsSync(historyPath)) {
      const raw = fs.readFileSync(historyPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredEvalHistoryFile>;
      if (Array.isArray(parsed.runs)) {
        historyCache = parsed.runs.slice(0, MAX_EVAL_HISTORY);
        return historyCache;
      }
    }
  } catch {
    // Ignore unreadable history
  }
  historyCache = [];
  return historyCache;
}

export function appendEvalHistory(summary: AgentEvalRunSummary): void {
  const { historyPath } = resolveEvalFilePath();
  const prev = loadEvalHistory();
  const next = [summary, ...prev.filter(r => r.runId !== summary.runId)].slice(0, MAX_EVAL_HISTORY);
  cachedHistoryPath = historyPath;
  historyCache = next;
  try {
    fs.mkdirSync(path.dirname(historyPath), { recursive: true });
    const payload: StoredEvalHistoryFile = { schemaVersion: 1, runs: next };
    fs.writeFileSync(historyPath, JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // Keep in-memory history even if disk is read-only
  }
}
