/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentToolPublicMeta } from '../../../../../src/lib/backend/agentRegistryProtocol.ts';
import {
  computeDeploymentBom,
  extractDeploymentBomTool,
  verifyLocalComfyUiEnvTool,
  type CustomNodePackageHint,
  type DeploymentBomReport,
  type DeploymentModelEntry
} from './catalog/bomTools.ts';
import {
  inspectNodeNeighborhoodTool,
  inspectPromptNodesTool,
  inspectWorkflowSummaryTool
} from './catalog/graphTools.ts';
import type { RegisteredAgentTool } from './catalog/toolTypes.ts';
import {
  compareWorkflowsTool,
  loadSkillTool,
  readWorkflowNoteTool,
  readWorkflowTextAssetsTool,
  searchWorkspaceWorkflowsTool
} from './catalog/workspaceTools.ts';

export type {
  CustomNodePackageHint,
  DeploymentBomReport,
  DeploymentModelEntry,
  RegisteredAgentTool
};

export {
  compareWorkflowsTool,
  computeDeploymentBom,
  extractDeploymentBomTool,
  inspectNodeNeighborhoodTool,
  inspectPromptNodesTool,
  inspectWorkflowSummaryTool,
  loadSkillTool,
  readWorkflowNoteTool,
  readWorkflowTextAssetsTool,
  searchWorkspaceWorkflowsTool,
  verifyLocalComfyUiEnvTool
};

export const AGENT_TOOL_REGISTRY: RegisteredAgentTool[] = [
  inspectWorkflowSummaryTool,
  extractDeploymentBomTool,
  verifyLocalComfyUiEnvTool,
  searchWorkspaceWorkflowsTool,
  inspectNodeNeighborhoodTool,
  readWorkflowNoteTool,
  readWorkflowTextAssetsTool,
  inspectPromptNodesTool,
  compareWorkflowsTool,
  loadSkillTool
];

export function findRegisteredTool(name: string): RegisteredAgentTool | undefined {
  return AGENT_TOOL_REGISTRY.find(t => t.name === name);
}

export function listRegisteredToolsPublicMeta(): AgentToolPublicMeta[] {
  return AGENT_TOOL_REGISTRY.map(t => ({
    name: t.name,
    label: t.label,
    description: t.description,
    inputHint: t.inputHint,
    readonly: t.readonlyTool
  }));
}

export function formatToolsPromptCatalog(): string {
  return AGENT_TOOL_REGISTRY.map(
    t => `- ${t.name} (${t.label}): ${t.description} | 入参: ${t.inputHint}`
  ).join('\n');
}
