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
  | 'semantic_group'
  | 'explain_workflow'
  | 'diagnose_graph'
  | 'suggest_metadata'
  | 'create_workflow'
  | 'link_asset';

export interface BackendAgentProfile {
  /** Opaque profile identifier managed by Python backend (e.g. "opencode-product-copilot") */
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
  /** Connected input slot names */
  connectedInputs: string[];
  /** Connected output slot names */
  connectedOutputs: string[];
  /** Truncated key widget parameters (filenames, numbers, short prompt excerpts) */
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

export interface WorkflowAssistRequest {
  requestId: string;
  workflowId?: string;
  taskType: WorkflowAssistTaskType;
  /** Optional Python-managed agent profile ID for runtime switching */
  profileId?: string;
  snapshot?: WorkflowGraphSnapshot;
  workspaceCatalog?: WorkspaceCatalogSummary;
  userIntent?: string;
}

export type WorkflowProposalAction =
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
    };

export type BackendAssistStage =
  | 'queued'
  | 'analyzing_graph'
  | 'planning'
  | 'validating'
  | 'completed';

export type BackendStreamEvent =
  | { event: 'stage'; stage: BackendAssistStage; message?: string }
  | { event: 'tool_call'; toolName: string; detail: string }
  | { event: 'delta_text'; text: string }
  | { event: 'proposal'; actions: WorkflowProposalAction[]; summary?: string }
  | { event: 'error'; code: string; message: string }
  | { event: 'done'; requestId: string };
