/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw, WorkflowRecord } from '../../types/workflow';
import {
  AgentImageAttachment,
  AgentModelCandidate,
  AgentPlanStep,
  AgentRichArtifact,
  AgentTaskCandidate,
  BackendAssistStage,
  WorkflowProposalAction
} from '../../lib/backend';
import { SemanticGroupAssignment } from '../../lib/workflowOrganizer';

export type ActionExecStatus = 'pending' | 'applying' | 'applied' | 'undone' | 'error';
export type AgentExecutionMode = 'confirm' | 'auto';

export interface AgentToolTrace {
  toolName: string;
  detail: string;
}

export type UndoSnapshot =
  | { type: 'DELETE_WORKFLOW'; workflowId: string }
  | { type: 'RESTORE_NOTE'; workflowId: string; previousMarkdown: string }
  | {
      type: 'RESTORE_TAGS';
      workflowId: string;
      previousTags: { tagId: string; isAutoDetected: boolean }[];
    }
  | {
      type: 'UNLINK_ASSET';
      workflowId: string;
      assetId: string;
      previousCoverId?: string;
    }
  | {
      type: 'RESTORE_WORKFLOW_RAW';
      workflowId: string;
      previousRawJson: string;
      previousNodeCount: number;
      previousLinkCount: number;
      previousModelInfo: string;
    }
  | { type: 'UNDO_CANVAS_GROUPS' };

export interface AgentProposalState {
  summary?: string;
  actions: WorkflowProposalAction[];
  statuses: ActionExecStatus[];
  results: (string | undefined)[];
  createdWorkflowIds: (string | undefined)[];
  undoSnapshots: (UndoSnapshot | undefined)[];
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  /** Request/task id used to correlate durable AgentTask state. */
  taskId?: string;
  text: string;
  imageAttachments?: AgentImageAttachment[];
  stage?: BackendAssistStage;
  stageMessage?: string;
  planSteps?: AgentPlanStep[];
  toolTraces?: AgentToolTrace[];
  artifacts?: AgentRichArtifact[];
  proposal?: AgentProposalState;
  error?: string;
  errorCandidates?: AgentModelCandidate[];
  errorTaskCandidates?: AgentTaskCandidate[];
  errorTask?: string;
  errorModelId?: string;
  errorModelName?: string;
  profileName?: string;
  createdAt: number;
}

export interface FocusNodesOptions {
  fitGroup?: boolean;
  spotlight?: boolean;
}

export interface SendMessageOptions {
  targetWorkflowIds?: string[];
  overrideSelectedNodeIds?: string[];
  imageAttachments?: AgentImageAttachment[];
  /** Canonical retry hint emitted by clickable model/task error candidates. */
  workflowOverride?: {
    modelId?: string;
    task?: string;
  };
}

export interface UseProductAgentOptions {
  activeView: 'library' | 'assets' | 'starred' | 'canvas';
  activeWorkflow?: WorkflowRecord | null;
  activeRaw?: ComfyWorkflowRaw | null;
  selectedNodeIds?: string[];
  onOpenWorkflow: (workflowId: string, focusNodeIds?: string[]) => void;
  onDataMutated?: () => void;
  onApplyCanvasGroups?: (assignments: SemanticGroupAssignment[]) => void;
  onDeferCanvasGroups?: (workflowId: string, assignments: SemanticGroupAssignment[]) => void;
  onUndoCanvasGroups?: () => void;
  onFocusCanvasNodes?: (nodeIds: string[], options?: FocusNodesOptions) => void;
  onPatchWorkflowRaw?: (patchedRaw: ComfyWorkflowRaw, highlightNodeIds?: string[]) => void;
  onRefreshActiveWorkflow?: () => void | Promise<void>;
}

export interface ChainedExecContext {
  lastCreatedWorkflowId?: string;
  lastCreatedWorkflowName?: string;
  lastCreatedRaw?: ComfyWorkflowRaw;
}
