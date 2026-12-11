/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Product-owned read port for the FlowLens workspace.
 *
 * The pack describes what data it needs; persistence (SQLite, filesystem,
 * future Python backend) is implemented by the host and injected. This keeps
 * the pack free of storage, filesystem and workspace configuration imports.
 */

export interface WorkspaceWorkflowSnapshot {
  id: string;
  name: string;
  modelInfo: string;
  nodeCount: number;
  linkCount: number;
  rawJson: string;
}

export interface WorkspaceTextAsset {
  id: string;
  name: string;
  assetType: string;
  content: string;
}

export interface WorkspaceReadPort {
  getWorkflowById(id: string): Promise<WorkspaceWorkflowSnapshot | null>;
  getWorkflowNote(workflowId: string): Promise<string>;
  /** Text-like assets linked to a workflow, newest first. */
  listWorkflowTextAssets(workflowId: string, limit?: number): Promise<WorkspaceTextAsset[]>;
}
