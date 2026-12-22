/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens product pack.
 *
 * This is the only place that should know about ComfyUI workflows, FlowLens
 * prompts, proposal semantics and workflow context. Agent Core must never
 * import this module.
 */

import type {
  AgentRichArtifact,
  WorkflowAssistRequest
} from '../../../../src/lib/backend/protocol.ts';
import type {
  AgentStreamEvent,
  AgentTool,
  ProductPack,
  ProductStreamEvent,
  PromptProfile
} from '@agent-core/core';
import { InMemoryToolRegistry, ToolExecutor } from '@agent-core/core';
import { selectRelevantSkills } from './registry/skillRegistry.ts';
import { listPromptTemplates, renderRegisteredPrompt } from './registry/promptRegistry.ts';
import { AGENT_TOOL_REGISTRY } from './tools/domainTools.ts';
import type { RegisteredAgentTool } from './tools/catalog/toolTypes.ts';
import { projectFlowLensEvent } from './events/eventProjection.ts';
import { executeServerComfyDomainTask } from './tools/comfyDomainExecutor.ts';
import type { FlowLensPackServices } from './packServices.ts';
import {
  buildPiBaseContextPayload
} from './reactSchemaAndContext.ts';
import type { SanitizedImageAttachmentsResult } from './attachmentSanitizer.ts';
import type { WorkflowTraceHooks } from './workflowTrace.ts';

export const FLOWLENS_PACK_ID = 'flowlens';
export const FLOWLENS_PROMPT_ID = 'pi_copilot_core';

/**
 * Declarative FlowLens pack descriptor consumed by generic tooling/tests.
 *
 * Runtime flows still call the typed helpers below because they need request
 * context and host services; the descriptor exposes the stable product
 * identity, prompt defaults and read-only tool catalog.
 */
export interface FlowLensProductPack extends ProductPack {
  readonly promptId: typeof FLOWLENS_PROMPT_ID;
  readonly registeredTools: RegisteredAgentTool[];
}

/**
 * Adapt a FlowLens tool to the Core `AgentTool` contract.
 *
 * The Core context is intentionally generic; FlowLens request/services are
 * passed through `metadata` so generic orchestrators can execute the catalog.
 */
export function toCoreAgentTool(tool: RegisteredAgentTool): AgentTool {
  return {
    name: tool.name,
    description: tool.description,
    async execute(input, context) {
      const request = context.metadata?.request as WorkflowAssistRequest | undefined;
      if (!request) {
        throw new Error(`FlowLens tool "${tool.name}" requires request metadata`);
      }
      const services = context.metadata?.services as FlowLensPackServices | undefined;
      const toolInput =
        input && typeof input === 'object'
          ? (input as Record<string, unknown>)
          : {};
      return tool.execute(toolInput, {
        request,
        ...(services ? { services } : {})
      });
    }
  };
}

export const flowLensProductPack: FlowLensProductPack = {
  id: FLOWLENS_PACK_ID,
  promptId: FLOWLENS_PROMPT_ID,
  registeredTools: AGENT_TOOL_REGISTRY,
  get tools(): AgentTool[] {
    return AGENT_TOOL_REGISTRY.map(toCoreAgentTool);
  },
  get prompts(): PromptProfile[] {
    return listPromptTemplates().map(template => ({
      id: template.id,
      version: template.updatedAt ? String(template.updatedAt) : 'default',
      systemInstruction: [template.policy, template.coreContract]
        .filter(Boolean)
        .join('\n\n')
    }));
  },
  mapEvent(event: AgentStreamEvent): ProductStreamEvent[] {
    return projectFlowLensEvent(event).map(projected =>
      projected.type === 'delta_text'
        ? { type: 'delta_text', payload: { text: projected.text } }
        : {
            type: 'tool_call',
            payload: {
              toolName: projected.toolName,
              detail: projected.detail
            }
          }
    );
  }
};

export interface FlowLensToolExecution {
  registry: InMemoryToolRegistry;
  executor: ToolExecutor;
}

/**
 * Build the canonical FlowLens tool execution path from the product pack.
 * Hosts should use this instead of looking up the internal tool array.
 */
export function createFlowLensToolExecution(): FlowLensToolExecution {
  const registry = new InMemoryToolRegistry();
  for (const tool of flowLensProductPack.tools ?? []) {
    registry.register(tool);
  }
  return { registry, executor: new ToolExecutor(registry) };
}

export function runFlowLensFastPath(
  request: WorkflowAssistRequest,
  services?: FlowLensPackServices,
  trace?: WorkflowTraceHooks
) {
  return executeServerComfyDomainTask(request, services, trace);
}

export function selectFlowLensSkills(
  request: WorkflowAssistRequest,
  hasImages: boolean
) {
  return selectRelevantSkills({
    userIntent: request.userIntent || '',
    taskType: request.taskType,
    hasSnapshot: Boolean(request.snapshot),
    hasImages
  });
}

export function renderFlowLensPrompt(
  request: WorkflowAssistRequest,
  hasImages: boolean,
  availableTools: string
) {
  const skillSelection = selectFlowLensSkills(request, hasImages);
  const promptBundle = renderRegisteredPrompt(FLOWLENS_PROMPT_ID, {
    availableTools,
    loadedSkills: skillSelection.renderedSkillsBlock
  });
  return { skillSelection, promptBundle };
}

export function buildFlowLensPiContext(
  request: WorkflowAssistRequest,
  imagePayload: SanitizedImageAttachmentsResult
): Record<string, unknown> {
  return buildPiBaseContextPayload(request, imagePayload);
}

export function buildFlowLensOpenCodeContext(
  request: WorkflowAssistRequest,
  imagePayload: SanitizedImageAttachmentsResult
): Record<string, unknown> {
  const hasAttachedImages = imagePayload.images.length > 0;
  return {
    taskType: request.taskType,
    userIntent: request.userIntent || '',
    selectedNodeIds: request.selectedNodeIds || [],
    ...(hasAttachedImages ? { attachedImages: imagePayload.metadataSummary } : {}),
    ...(request.workflowNote && request.workflowNote.trim()
      ? { workflowNote: request.workflowNote.slice(0, 3000) }
      : {}),
    ...(request.conversationHistory && request.conversationHistory.length > 0
      ? { conversationHistory: request.conversationHistory.slice(-6) }
      : {}),
    ...(request.snapshot ? { snapshot: request.snapshot } : {}),
    ...(request.targetWorkflowIds && request.targetWorkflowIds.length > 0
      ? { targetWorkflowIds: request.targetWorkflowIds }
      : {}),
    ...(request.workspaceCatalog
      ? {
          workspaceCatalog: {
            activeView: request.workspaceCatalog.activeView,
            activeWorkflowId: request.workspaceCatalog.activeWorkflowId,
            workflows: request.workspaceCatalog.workflows.slice(0, 50),
            assets: request.workspaceCatalog.assets.slice(0, 50),
            availableCategories: request.workspaceCatalog.availableCategories
          }
        }
      : {}),
    ...(request.workflowTextAssets && request.workflowTextAssets.length > 0
      ? {
          workflowTextAssets: request.workflowTextAssets.slice(0, 6).map(asset => ({
            name: asset.name,
            assetType: asset.assetType,
            content: asset.content.slice(0, 2000)
          }))
        }
      : {})
  };
}

export function buildFlowLensOpenCodeSystemInstruction(
  promptBundle: ReturnType<typeof renderFlowLensPrompt>['promptBundle']
): string {
  return [
    promptBundle.systemInstruction,
    '',
    '【OpenCode 运行时约束】',
    '当前请求由 OpenCode 沙盒运行时执行，FlowLens 的确定性工作流与只读原子工具已由服务端提供。',
    '【OpenCode 流式输出偏好】若本次请求只是解释、总结、建议或自由问答，且不需要修改工作流、生成提案/标签/定位，请直接输出 Markdown 纯文本，不要输出 final_answer JSON，以便前端进行 token 级流式展示。',
    '若请求需要任何工作流修改、提案、分组、标签、定位或写操作，仍严格按系统协议输出 final_answer JSON。',
    '不要调用 shell、文件写入、文件编辑或任意网络工具修改 FlowLens 数据。'
  ].join('\n');
}

export function extractFlowLensToolArtifact(
  toolName: string,
  result: unknown
): AgentRichArtifact | null {
  if (
    toolName === 'compare_workflows' &&
    result &&
    typeof result === 'object' &&
    (result as { mode?: string; diff?: AgentRichArtifact }).mode === 'deep_graph_diff' &&
    (result as { diff?: AgentRichArtifact }).diff
  ) {
    return (result as { diff: AgentRichArtifact }).diff;
  }
  return null;
}
