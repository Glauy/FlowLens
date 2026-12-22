/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { serializeWorkflowSnapshot } from '../../../../../src/lib/backend/contextSerializer.ts';
import type {
  BackendStreamEvent,
  WorkflowAssistRequest
} from '../../../../../src/lib/backend/protocol.ts';
import type { FlowLensPackServices } from '../packServices.ts';
import {
  detectServerIntentKind,
  findMatchingWorkflow,
  type ServerResolvedIntentKind
} from './comfyIntentHelpers.ts';
import {
  handleAuditLibrary,
  handleCompareWorkflows,
  handleInspectSelection
} from './domain/inspectionHandlers.ts';
import {
  handleLibraryQuery,
  handleLinkAsset,
  handleMatchWorkflow
} from './domain/retrievalHandlers.ts';
import { findPeerPayload } from './domain/sharedHelpers.ts';
import type { WorkflowTraceHooks } from '../workflowTrace.ts';
import {
  handleCreateWorkflow,
  handleExtractControls,
  handleGuidedTour,
  handleModifyWorkflow,
  handlePreflightAudit,
  handleSemanticGroup,
  type ResolvedWorkflowGraphContext
} from './domain/workflowTaskHandlers.ts';

export { detectServerIntentKind, type ServerResolvedIntentKind };

/**
 * Executes deterministic ComfyUI graph domain tools cleanly inside the server runtime.
 * Returns null when the task requires free-form LLM synthesis (explain_workflow, suggest_metadata).
 */
export async function executeServerComfyDomainTask(
  request: WorkflowAssistRequest,
  services?: FlowLensPackServices,
  trace?: WorkflowTraceHooks
): Promise<BackendStreamEvent[] | null> {
  const resolvedTask = detectServerIntentKind(request);
  if (resolvedTask === 'explain_workflow' || resolvedTask === 'suggest_metadata') {
    return null;
  }

  const intent = (request.userIntent || '').trim();
  const catalog = request.workspaceCatalog;

  if (resolvedTask === 'inspect_selection' && request.snapshot) {
    return handleInspectSelection(request, trace);
  }
  if (resolvedTask === 'compare_workflows' && catalog) {
    return handleCompareWorkflows(request, intent, services, trace);
  }
  if (resolvedTask === 'audit_library' && catalog) {
    return handleAuditLibrary(request, trace);
  }
  if (resolvedTask === 'compound_create_and_link' || resolvedTask === 'create_workflow') {
    return handleCreateWorkflow(
      request,
      intent,
      resolvedTask === 'compound_create_and_link',
      services,
      trace
    );
  }
  if (resolvedTask === 'link_asset' && catalog) {
    return handleLinkAsset(request, intent, trace);
  }
  if (resolvedTask === 'match_workflow' && catalog) {
    return handleMatchWorkflow(request, intent, trace);
  }
  if (resolvedTask === 'library_query' && catalog?.workflows) {
    return handleLibraryQuery(request, intent, trace);
  }

  let targetWfId = request.workflowId || catalog?.activeWorkflowId;
  const matchedFromLib =
    !request.workflowId && catalog?.workflows && intent
      ? findMatchingWorkflow(intent, catalog.workflows, targetWfId)
      : undefined;
  if (matchedFromLib) {
    targetWfId = matchedFromLib.id;
  }

  const peerPayload = findPeerPayload(request, targetWfId);
  if (!peerPayload || !targetWfId) {
    return null;
  }

  const targetRaw = peerPayload.raw;
  const targetWfName = peerPayload.name;
  const targetModelInfo = peerPayload.modelInfo || 'Universal';
  const targetSnapshot =
    request.snapshot?.workflowId === targetWfId
      ? request.snapshot
      : serializeWorkflowSnapshot(targetRaw, {
          workflowId: targetWfId,
          workflowName: targetWfName,
          modelInfo: targetModelInfo
        });

  if (
    targetRaw.nodes.length === 0 &&
    resolvedTask !== 'modify_workflow' &&
    resolvedTask !== 'link_asset'
  ) {
    return [
      {
        event: 'delta_text',
        text: `当前 **《${targetWfName}》** 为空白工作流画布（0 节点），尚无节点可供导览、提取参数或体检。\n\n你可以直接在下方描述想要生成的工作流（例如 **“在当前空白画布搭建 Flux.1 Dev 文生图加 2x 超分链路”** 或 **“搭建 Qwen Image 2.1 文生图工作流”**），我将直接在当前画布为你构建节点与连线。`
      },
      { event: 'stage', stage: 'completed' },
      { event: 'done', requestId: request.requestId }
    ];
  }

  const ctx: ResolvedWorkflowGraphContext = {
    targetWfId,
    targetWfName,
    targetModelInfo,
    targetRaw,
    targetSnapshot,
    linkedAssetCount: peerPayload.linkedAssetCount ?? 0
  };

  if (resolvedTask === 'guided_tour') return handleGuidedTour(request, ctx, trace);
  if (resolvedTask === 'extract_controls') return handleExtractControls(request, ctx, trace);
  if (resolvedTask === 'preflight_audit' || resolvedTask === 'diagnose_graph') {
    return handlePreflightAudit(request, ctx, trace);
  }
  if (resolvedTask === 'modify_workflow') {
    return handleModifyWorkflow(request, ctx, intent, services, trace);
  }
  if (resolvedTask === 'semantic_group' || resolvedTask === 'compound_full_organize') {
    return handleSemanticGroup(
      request,
      ctx,
      resolvedTask === 'compound_full_organize',
      trace
    );
  }

  return null;
}
