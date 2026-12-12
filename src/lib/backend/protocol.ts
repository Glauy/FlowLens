/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AssetType, ComfyWorkflowRaw } from '../../types/workflow';
import { SemanticGroupAssignment } from '../workflowOrganizer/organizerTypes';

/**
 * Strict Web <-> Python Backend API Contract.
 * Web NEVER communicates directly with Agent runtimes (OpenCode/LLM) and holds no Agent credentials.
 */

export type WorkflowAssistTaskType =
  | 'product_command'
  | 'guided_tour'
  | 'extract_controls'
  | 'preflight_audit'
  | 'compare_workflows'
  | 'modify_workflow'
  | 'match_workflow'
  | 'semantic_group'
  | 'explain_workflow'
  | 'diagnose_graph'
  | 'suggest_metadata'
  | 'create_workflow'
  | 'link_asset'
  | 'inspect_selection'
  | 'audit_library';

export interface BackendAgentProfile {
  /** Opaque profile identifier managed by server backend (e.g. "pi-comfy-copilot") */
  id: string;
  displayName: string;
  description?: string;
  capabilities: {
    supportsStreaming: boolean;
    supportedTasks: WorkflowAssistTaskType[];
  };
  isDefault?: boolean;
}

export interface CompactNodeSnapshot {
  id: string;
  type: string;
  title?: string;
  connectedInputs: string[];
  unconnectedInputs?: string[];
  connectedOutputs: string[];
  summaryParams: (string | number | boolean)[];
}

export interface CompactLinkSnapshot {
  originId: string;
  originSlot: string;
  targetId: string;
  targetSlot: string;
  dataType: string;
}

export interface CompactGroupSnapshot {
  id: string;
  title: string;
  nodeIds: string[];
}

export interface WorkflowGraphSnapshot {
  schemaVersion: '1.0';
  workflowId?: string;
  workflowName?: string;
  modelInfo?: string;
  nodeCount: number;
  linkCount: number;
  nodes: CompactNodeSnapshot[];
  links: CompactLinkSnapshot[];
  existingGroups: CompactGroupSnapshot[];
}

export interface CompactWorkflowRef {
  id: string;
  name: string;
  modelInfo: string;
  description?: string;
  nodeCount: number;
  linkCount: number;
  isFavorite: boolean;
  tags: string[];
  linkedAssetIds: string[];
  hasCustomNote?: boolean;
  inputNodes?: { id: string; type: string; title?: string }[];
}

export interface CompactAssetRef {
  id: string;
  name: string;
  type: AssetType;
  mimeType: string;
}

export interface WorkspaceCatalogSummary {
  activeView: 'library' | 'assets' | 'starred' | 'canvas';
  activeWorkflowId?: string;
  workflows: CompactWorkflowRef[];
  assets: CompactAssetRef[];
  availableCategories: { id: string; key: string; name: string }[];
}

export interface ServerPeerWorkflowPayload {
  id: string;
  name: string;
  modelInfo: string;
  nodeCount: number;
  linkCount: number;
  raw: ComfyWorkflowRaw;
  hasNote?: boolean;
  linkedAssetCount?: number;
}

export interface AgentConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  /** Concise summary of executed or proposed actions in this turn for follow-up reasoning */
  actionsSummary?: string;
}

export interface AgentImageAttachment {
  id?: string;
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  dataUrl: string;
  source?: 'upload' | 'paste' | 'asset';
}

export interface WorkflowTextAssetExcerpt {
  id: string;
  name: string;
  assetType: string;
  mimeType?: string;
  content: string;
}

export interface WorkflowAssistRequest {
  requestId: string;
  workflowId?: string;
  taskType: WorkflowAssistTaskType;
  profileId?: string;
  selectedNodeIds?: string[];
  snapshot?: WorkflowGraphSnapshot;
  activeRawWorkflow?: ComfyWorkflowRaw;
  peerWorkflows?: ServerPeerWorkflowPayload[];
  workspaceCatalog?: WorkspaceCatalogSummary;
  userIntent?: string;
  /** Optional up to 3 attached images (broken outputs / error screenshots) for multimodal visual troubleshooting */
  imageAttachments?: AgentImageAttachment[];
  /** Bounded recent multi-turn conversation history for follow-up reasoning */
  conversationHistory?: AgentConversationTurn[];
  /** Active workflow's user-written Markdown memo for read_workflow_note tool */
  workflowNote?: string;
  /** Lightweight excerpts of text/prompt assets (.txt/.md) linked to the active workflow */
  workflowTextAssets?: WorkflowTextAssetExcerpt[];
  /** Optional local ComfyUI server origin for live /object_info node & model verification */
  comfyUiUrl?: string;
  /** Explicit target workflow IDs (e.g. 2 workflows selected in BatchActionBar for comparison) */
  targetWorkflowIds?: string[];
  /** Canonical retry hint from clickable model/task candidates. */
  workflowOverride?: {
    modelId?: string;
    task?: string;
  };
  llmPreference?: {
    providerId?: string;
    model?: string;
  };
}

export interface AgentPlanStep {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'completed' | 'skipped';
  detail?: string;
}

/* ============================================================================
 * Structured Product-Native Agent Artifacts
 * ============================================================================ */

export interface WorkflowTourChapter {
  id: string;
  order: number;
  title: string;
  stageLabel: string;
  summary: string;
  signalFlow: string;
  nodeIds: string[];
  keyKnobs: {
    nodeId: string;
    nodeTitle: string;
    paramLabel: string;
    value: string;
  }[];
}

export interface ModelDependencyItem {
  role: string;
  fileName: string;
  precision?: string;
  nodeId: string;
}

export interface WorkflowControlKnob {
  id: string;
  category: 'prompt' | 'sampler' | 'resolution' | 'model' | 'input';
  categoryLabel: string;
  nodeId: string;
  nodeTitle: string;
  paramLabel: string;
  currentValue: string;
  /** Exact slot in node.widgets_values for live AI-App form editing */
  widgetIndex?: number;
  valueType?: 'text' | 'number' | 'select';
  editableValue?: string | number;
  options?: string[];
}

export interface PreflightDiagnostic {
  id: string;
  severity: 'critical' | 'warning' | 'ok';
  title: string;
  detail: string;
  suggestion?: string;
  nodeIds: string[];
}

export interface WorkflowDiffRow {
  dimension: string;
  leftValue: string;
  rightValue: string;
  changed: boolean;
}

export interface LibraryHealthEntry {
  workflowId: string;
  workflowName: string;
  modelInfo: string;
  nodeCount: number;
  hasNote: boolean;
  linkedAssetCount: number;
  inputSlotCount: number;
  recommendedAssetName?: string;
}

export interface WorkflowTaskMatchCandidate {
  workflowId: string;
  workflowName: string;
  modelInfo: string;
  nodeCount: number;
  scoreReason: string;
  recommendedAsset?: {
    id: string;
    name: string;
    type: AssetType;
  };
  targetNodeId?: string;
  targetNodeTitle?: string;
  controlNodeIds: string[];
}

export type AgentRichArtifact =
  | {
      kind: 'guided_tour';
      workflowId: string;
      workflowName: string;
      chapters: WorkflowTourChapter[];
    }
  | {
      kind: 'control_surface';
      workflowId: string;
      workflowName: string;
      modelFamily: string;
      estimatedVramTier: string;
      dependencies: ModelDependencyItem[];
      knobs: WorkflowControlKnob[];
    }
  | {
      kind: 'preflight_audit';
      workflowId: string;
      workflowName: string;
      modelFamily: string;
      quantization?: string;
      estimatedVramTier: string;
      diagnostics: PreflightDiagnostic[];
      dependencies: ModelDependencyItem[];
    }
  | {
      kind: 'workflow_diff';
      leftWorkflow: {
        id: string;
        name: string;
        modelInfo: string;
        nodeCount: number;
        linkCount: number;
      };
      rightWorkflow: {
        id: string;
        name: string;
        modelInfo: string;
        nodeCount: number;
        linkCount: number;
      };
      rows: WorkflowDiffRow[];
      addedNodeTypes: string[];
      removedNodeTypes: string[];
      verdict: string;
    }
  | {
      kind: 'library_health';
      totalWorkflows: number;
      totalAssets: number;
      missingNoteCount: number;
      unlinkedWorkflowCount: number;
      entries: LibraryHealthEntry[];
    }
  | {
      kind: 'task_match';
      intentSummary: string;
      candidates: WorkflowTaskMatchCandidate[];
    };

/* ============================================================================
 * Reversible State Mutation Proposals
 * ============================================================================ */

export type WorkflowProposalAction =
  | {
      type: 'MODIFY_WORKFLOW_GRAPH';
      workflowId: string;
      workflowName: string;
      summaryTitle: string;
      operationsSummary: string[];
      patchedRaw: ComfyWorkflowRaw;
      highlightedNodeIds: string[];
    }
  | {
      type: 'ASSIGN_GROUPS';
      workflowId?: string;
      assignments: SemanticGroupAssignment[];
      rationale?: string;
    }
  | {
      type: 'FOCUS_NODES';
      workflowId?: string;
      nodeIds: string[];
      reason?: string;
      fitGroup?: boolean;
      spotlight?: boolean;
    }
  | {
      type: 'SUGGEST_TAGS';
      workflowId?: string;
      workflowName?: string;
      tags: { category: string; name: string }[];
    }
  | {
      type: 'DRAFT_NOTE';
      workflowId?: string;
      workflowName?: string;
      mode?: 'replace' | 'append';
      markdown: string;
    }
  | {
      type: 'CREATE_WORKFLOW';
      name: string;
      description: string;
      modelInfo: string;
      rawWorkflow: ComfyWorkflowRaw;
      noteMarkdown: string;
      tags: { category: string; name: string }[];
    }
  | {
      type: 'LINK_ASSET';
      workflowId: string;
      workflowName: string;
      assetId: string;
      assetName: string;
      assetType: AssetType;
      nodeId?: string;
      nodeTitle?: string;
      paramName?: string;
      setAsCover?: boolean;
      caption?: string;
    }
  | {
      type: 'OPEN_WORKFLOW';
      workflowId: string;
      workflowName: string;
      reason?: string;
      focusNodeIds?: string[];
    };

export type BackendAssistStage =
  | 'queued'
  | 'analyzing_graph'
  | 'planning'
  | 'validating'
  | 'completed';

export interface AgentModelCandidate {
  id: string;
  name: string;
  tasks: string[];
}

export interface AgentTaskCandidate {
  id: string;
  label: string;
}

export type BackendStreamEvent =
  | { event: 'stage'; stage: BackendAssistStage; message?: string }
  | { event: 'plan'; steps: AgentPlanStep[] }
  | {
      event: 'plan_step_update';
      stepId: string;
      status: AgentPlanStep['status'];
      detail?: string;
    }
  | { event: 'tool_call'; toolName: string; detail: string }
  | { event: 'delta_text'; text: string }
  | { event: 'artifact'; artifact: AgentRichArtifact }
  | { event: 'proposal'; actions: WorkflowProposalAction[]; summary?: string }
  | {
      event: 'error';
      code: string;
      message: string;
      /** Model choices the user can immediately retry with. */
      candidates?: AgentModelCandidate[];
      /** Task choices the user can immediately retry with. */
      taskCandidates?: AgentTaskCandidate[];
      /** Requested task kind for candidate prompts. */
      task?: string;
      /** Known model id to combine with a task choice. */
      modelId?: string;
      /** Known model name to combine with a task choice. */
      modelName?: string;
    }
  | { event: 'done'; requestId: string };
