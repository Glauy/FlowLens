/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BackendStreamEvent } from '../../../../../src/lib/backend/protocol.ts';
import type {
  ComfyModelSummary,
  ComfyTaskSummary,
  WorkflowResolution
} from './types.ts';

function toErrorCandidates(candidates: ComfyModelSummary[]) {
  return candidates.map(candidate => ({
    id: candidate.id,
    name: candidate.displayName,
    tasks: [...candidate.tasks]
  }));
}

function toErrorTaskCandidates(candidates: ComfyTaskSummary[]) {
  return candidates.map(candidate => ({
    id: candidate.id,
    label: candidate.label
  }));
}

export function toResolutionErrorEvents(
  resolution: Exclude<WorkflowResolution, { status: 'ready' }>,
  requestId: string
): BackendStreamEvent[] {
  if (resolution.status === 'needs_task') {
    return [
      {
        event: 'error',
        code: 'TASK_REQUIRED',
        message: resolution.message,
        taskCandidates: toErrorTaskCandidates(resolution.candidates),
        modelId: resolution.requestedModel?.id,
        modelName: resolution.requestedModel?.displayName
      },
      { event: 'done', requestId }
    ];
  }

  if (resolution.status === 'needs_model') {
    return [
      {
        event: 'error',
        code: 'MODEL_REQUIRED',
        message: resolution.message,
        candidates: toErrorCandidates(resolution.candidates),
        task: resolution.task
      },
      { event: 'done', requestId }
    ];
  }

  return [
    {
      event: 'error',
      code:
        resolution.code === 'UNKNOWN_MODEL'
          ? 'UNSUPPORTED_MODEL'
          : resolution.code,
      message: resolution.message,
      candidates: toErrorCandidates(resolution.candidates),
      task: resolution.task
    },
    { event: 'done', requestId }
  ];
}
