/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { WorkflowRecord, WorkflowSummaryRecord } from '../types/workflow';
import { findSimilarWorkflows, parseComfyUIWorkflow } from './parser';
import { extractComfyWorkflowFromImage } from './parser/comfyImageExtractor';

export interface AssetWorkflowMatchResult {
  workflow: WorkflowRecord | WorkflowSummaryRecord;
  matchType: 'exact' | 'similar';
  similarity: number;
}

/**
 * Inspects a ComfyUI output image (PNG/WebP) for embedded workflow metadata and
 * matches it against existing library workflows by exact structural fingerprint
 * or >= 0.72 Jaccard topology similarity.
 */
export function matchOutputImageToWorkflow(
  buffer: ArrayBuffer,
  workflows: (WorkflowRecord | WorkflowSummaryRecord)[]
): AssetWorkflowMatchResult | null {
  if (!workflows || workflows.length === 0) return null;

  const extracted = extractComfyWorkflowFromImage(buffer);
  if (!extracted) return null;

  let parsed: ReturnType<typeof parseComfyUIWorkflow>;
  try {
    parsed = parseComfyUIWorkflow(extracted.workflowJson);
  } catch {
    return null;
  }

  if (parsed.raw.nodes.length === 0) return null;

  const exact = workflows.find(wf => wf.fingerprint === parsed.record.fingerprint);
  if (exact) {
    return {
      workflow: exact,
      matchType: 'exact',
      similarity: 1
    };
  }

  const similar = findSimilarWorkflows(parsed.raw, workflows, {
    excludeFingerprint: parsed.record.fingerprint,
    threshold: 0.72
  });
  if (similar.length > 0) {
    const matched = workflows.find(wf => wf.id === similar[0].id);
    if (matched) {
      return {
        workflow: matched,
        matchType: 'similar',
        similarity: similar[0].similarity
      };
    }
  }

  return null;
}
