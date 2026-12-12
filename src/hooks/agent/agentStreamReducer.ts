/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  sanitizeRichArtifact,
  validateAndSanitizeProposal,
  type AgentConversationTurn,
  type BackendStreamEvent
} from '../../lib/backend';
import type { ComfyWorkflowRaw } from '../../types/workflow';
import type { AgentExecutionMode, AgentMessage } from './agentTypes';

export function buildConversationHistoryPayload(messages: AgentMessage[]): AgentConversationTurn[] {
  return messages
    .filter(m => !m.error && (m.text || '').trim().length > 0)
    .slice(-8)
    .map(m => {
      let actionsSummary: string | undefined;
      if (m.role === 'assistant' && m.proposal && m.proposal.actions.length > 0) {
        actionsSummary = m.proposal.actions
          .map((act, idx) => {
            const st = m.proposal!.statuses[idx];
            const res = m.proposal!.results[idx];
            return `${act.type}(${st}${res ? `:${res}` : ''})`;
          })
          .join('; ')
          .slice(0, 260);
      }
      return {
        role: m.role,
        text: m.text.trim().slice(0, 800),
        ...(actionsSummary ? { actionsSummary } : {})
      };
    });
}

export function applyAgentStreamEventToMessage(
  msg: AgentMessage,
  ev: BackendStreamEvent,
  context: {
    activeRaw: ComfyWorkflowRaw | null;
    activeWorkflowId?: string;
    executionMode: AgentExecutionMode;
    onFlagAutoApply: () => void;
  }
): AgentMessage {
  const { activeRaw, activeWorkflowId, executionMode, onFlagAutoApply } = context;

  switch (ev.event) {
    case 'stage':
      return { ...msg, stage: ev.stage, stageMessage: ev.message };
    case 'plan':
      return { ...msg, planSteps: ev.steps };
    case 'plan_step_update':
      return {
        ...msg,
        planSteps: (msg.planSteps || []).map(step =>
          step.id === ev.stepId
            ? { ...step, status: ev.status, detail: ev.detail ?? step.detail }
            : step
        )
      };
    case 'tool_call':
      return {
        ...msg,
        toolTraces: [
          ...(msg.toolTraces || []),
          { toolName: ev.toolName, detail: ev.detail }
        ]
      };
    case 'delta_text':
      return { ...msg, text: msg.text + ev.text };
    case 'artifact': {
      const targetMatchesActive =
        activeRaw &&
        'workflowId' in ev.artifact &&
        ev.artifact.workflowId === activeWorkflowId;
      const cleanArtifact = sanitizeRichArtifact(
        targetMatchesActive ? activeRaw : null,
        ev.artifact
      );
      return {
        ...msg,
        artifacts: [...(msg.artifacts || []), cleanArtifact]
      };
    }
    case 'proposal': {
      const targetIsActive =
        activeRaw &&
        ev.actions.some(
          a => !('workflowId' in a) || !a.workflowId || a.workflowId === activeWorkflowId
        );
      const { validActions } = validateAndSanitizeProposal(
        targetIsActive ? activeRaw : null,
        ev.actions
      );
      if (executionMode === 'auto' && validActions.length > 0) {
        onFlagAutoApply();
      }
      return {
        ...msg,
        proposal: {
          summary: ev.summary,
          actions: validActions,
          statuses: validActions.map(() => 'pending'),
          results: validActions.map(() => undefined),
          createdWorkflowIds: validActions.map(() => undefined),
          undoSnapshots: validActions.map(() => undefined)
        }
      };
    }
    case 'error':
      return {
        ...msg,
        error: ev.message,
        errorCandidates: ev.candidates,
        errorTaskCandidates: ev.taskCandidates,
        errorTask: ev.task,
        errorModelId: ev.modelId,
        errorModelName: ev.modelName
      };
    case 'done':
      return { ...msg, stage: 'completed', stageMessage: undefined };
    default:
      return msg;
  }
}
