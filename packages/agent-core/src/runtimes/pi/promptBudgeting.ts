/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ToolObservation {
  step: number;
  toolName: string;
  toolInput: Record<string, unknown>;
  result: unknown;
}

const MAX_SINGLE_OBSERVATION_CHARS = 3_600;
const MAX_TOTAL_OBSERVATIONS_CHARS = 14_000;

export function compactObservationForPrompt(
  result: unknown,
  maxChars: number = MAX_SINGLE_OBSERVATION_CHARS
): unknown {
  if (result === null || result === undefined) return result;
  try {
    const serialized = JSON.stringify(result);
    if (serialized.length <= maxChars) return result;

    if (typeof result === 'object' && !Array.isArray(result)) {
      const obj = result as Record<string, unknown>;
      const compactSummary: Record<string, unknown> = {
        _truncated: true,
        _originalChars: serialized.length
      };
      for (const key of ['available', 'ok', 'count', 'mode', 'workflowId', 'error', 'note', 'summary']) {
        if (obj[key] !== undefined) {
          compactSummary[key] = obj[key];
        }
      }
      const remaining = Math.max(400, maxChars - JSON.stringify(compactSummary).length - 64);
      compactSummary.preview = `${serialized.slice(0, remaining)}... [已按预算截断]`;
      return compactSummary;
    }

    return {
      _truncated: true,
      _originalChars: serialized.length,
      preview: `${serialized.slice(0, Math.max(400, maxChars - 120))}... [已按预算截断]`
    };
  } catch {
    return String(result).slice(0, maxChars);
  }
}

export function buildBudgetedObservations(observations: ToolObservation[]): ToolObservation[] {
  if (observations.length === 0) return [];
  const totalLen = JSON.stringify(observations).length;
  if (totalLen <= MAX_TOTAL_OBSERVATIONS_CHARS) return observations;

  return observations.map((obs, idx) => {
    const isLatest = idx === observations.length - 1;
    const budget = isLatest ? MAX_SINGLE_OBSERVATION_CHARS : 1_400;
    return {
      ...obs,
      result: compactObservationForPrompt(obs.result, budget)
    };
  });
}
