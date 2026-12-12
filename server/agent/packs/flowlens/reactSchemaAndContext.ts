/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import type {
  BackendAgentProfile,
  WorkflowAssistRequest,
  WorkflowProposalAction
} from '../../../../src/lib/backend/protocol.ts';
import type { SanitizedImageAttachmentsResult } from './attachmentSanitizer.ts';
import { applyValidatedParamPatches, type ReActParamPatch } from './paramPatchApplier.ts';

export interface PiReActStepReply {
  action?: 'call_tool' | 'final_answer';
  thought?: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  answer?: string;
  paramPatches?: ReActParamPatch[];
  draftNoteMarkdown?: string;
  suggestedTags?: { category: string; name: string }[];
  focusNodeIds?: string[];
  focusReason?: string;
  openWorkflowId?: string;
}

export const PI_REACT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    action: {
      type: Type.STRING,
      description: '二选一："call_tool"（需要调用已注册工具补充事实或加载 Skill）或 "final_answer"（信息已充分，直接返回最终答复）。'
    },
    thought: {
      type: Type.STRING,
      description: '简短推理说明（调用工具时填写）。'
    },
    toolName: {
      type: Type.STRING,
      description: '当 action 为 "call_tool" 时填写已注册工具名。'
    },
    toolInput: {
      type: Type.OBJECT,
      description: '当 action 为 "call_tool" 时填写工具入参对象。'
    },
    answer: {
      type: Type.STRING,
      description: '当 action 为 "final_answer" 时必填：面向 ComfyUI 工程师与创作者的专业中文回复。'
    },
    paramPatches: {
      type: Type.ARRAY,
      description: '仅当用户明确要求修改参数或提示词且已核实真实 nodeId 与 widgetIndex 时填写，系统将封装为可撤销改图提案。',
      items: {
        type: Type.OBJECT,
        properties: {
          nodeId: { type: Type.STRING },
          widgetIndex: { type: Type.INTEGER },
          newValue: { type: Type.STRING },
          paramLabel: { type: Type.STRING }
        },
        required: ['nodeId', 'widgetIndex', 'newValue']
      }
    },
    draftNoteMarkdown: {
      type: Type.STRING,
      description: '仅当用户要求生成清单、分析报告或沉淀文档时提供的结构化 Markdown 备忘录。'
    },
    suggestedTags: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          name: { type: Type.STRING }
        },
        required: ['category', 'name']
      }
    },
    focusNodeIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '若提及需要重点定位排查的节点，请列出其真实字符串 ID。'
    },
    focusReason: {
      type: Type.STRING
    },
    openWorkflowId: {
      type: Type.STRING,
      description: '若向用户推荐并建议打开资产库中的某个具体工作流，请填写其真实 workflowId。'
    }
  }
};

export const PI_AGENT_PROFILES: BackendAgentProfile[] = [
  {
    id: 'pi-comfy-copilot',
    displayName: 'Pi 工作流工程副驾',
    description:
      '服务端调度 ComfyUI 领域 Skill、原子工具链与多步 ReAct 推理（支持导览、控制面、体检、对比与改写）',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'product_command',
        'guided_tour',
        'extract_controls',
        'preflight_audit',
        'compare_workflows',
        'modify_workflow',
        'match_workflow',
        'inspect_selection',
        'audit_library',
        'semantic_group',
        'explain_workflow',
        'diagnose_graph',
        'link_asset',
        'create_workflow',
        'suggest_metadata'
      ]
    },
    isDefault: true
  },
  {
    id: 'fast-structured-agent',
    displayName: '快速结构化分析助手',
    description: '低延迟参数提取、版本对比与标签备忘沉淀',
    capabilities: {
      supportsStreaming: true,
      supportedTasks: [
        'product_command',
        'guided_tour',
        'extract_controls',
        'preflight_audit',
        'compare_workflows',
        'modify_workflow',
        'match_workflow',
        'inspect_selection',
        'explain_workflow',
        'link_asset',
        'create_workflow',
        'suggest_metadata'
      ]
    }
  }
];

export function shouldSkipRuleFastPath(
  request: WorkflowAssistRequest,
  hasAttachedImages: boolean
): boolean {
  return (
    hasAttachedImages ||
    Boolean(request.targetWorkflowIds && request.targetWorkflowIds.length === 2) ||
    (request.taskType === 'product_command' &&
      /提示词|prompt|改词|润色|备忘录|笔记|步数改成|cfg改成|权重改成|分辨率改成/i.test(
        request.userIntent || ''
      ))
  );
}

export function buildPiBaseContextPayload(
  request: WorkflowAssistRequest,
  imagePayload: SanitizedImageAttachmentsResult
): Record<string, unknown> {
  const hasAttachedImages = imagePayload.images.length > 0;
  const recentHistory = (request.conversationHistory || []).slice(-8).map(turn => ({
    role: turn.role,
    text: (turn.text || '').slice(0, 800),
    ...(turn.actionsSummary ? { actionsSummary: turn.actionsSummary.slice(0, 260) } : {})
  }));

  return {
    taskType: request.taskType,
    userIntent: request.userIntent || '',
    selectedNodeIds: request.selectedNodeIds || [],
    ...(hasAttachedImages
      ? {
          attachedImages: imagePayload.metadataSummary,
          visualTroubleshootingNote:
            '用户附带了 ComfyUI 出图结果或报错截图（已随多模态视觉输入一同传给你）。请直接观察画面瑕疵（如全黑、噪点、过曝、过饱和、模糊、崩坏）或截图中的报错节点/异常栈信息，结合当前工作流真实节点参数给出根因定位、focusNodeIds 与可直接应用的 paramPatches。'
        }
      : {}),
    ...(request.targetWorkflowIds && request.targetWorkflowIds.length > 0
      ? { targetWorkflowIds: request.targetWorkflowIds }
      : {}),
    ...(recentHistory.length > 0 ? { conversationHistory: recentHistory } : {}),
    activeWorkflow: request.snapshot
      ? {
          workflowId: request.snapshot.workflowId,
          workflowName: request.snapshot.workflowName,
          modelInfo: request.snapshot.modelInfo,
          nodeCount: request.snapshot.nodeCount,
          linkCount: request.snapshot.linkCount,
          hasCustomNote: Boolean(request.workflowNote && request.workflowNote.trim()),
          nodesPreview: request.snapshot.nodes.slice(0, 40)
        }
      : null,
    workspaceOverview: request.workspaceCatalog
      ? {
          activeView: request.workspaceCatalog.activeView,
          workflowCount: request.workspaceCatalog.workflows.length,
          assetCount: request.workspaceCatalog.assets.length,
          workflowListPreview: request.workspaceCatalog.workflows.slice(0, 15).map(w => ({
            id: w.id,
            name: w.name,
            modelInfo: w.modelInfo,
            nodeCount: w.nodeCount,
            tags: w.tags
          }))
        }
      : null
  };
}

export function buildPiProposalActions(
  request: WorkflowAssistRequest,
  parsed: PiReActStepReply
): WorkflowProposalAction[] {
  const actions: WorkflowProposalAction[] = [];
  const validNodeSet = new Set((request.snapshot?.nodes || []).map(n => String(n.id)));

  if (
    request.workflowId &&
    request.activeRawWorkflow &&
    Array.isArray(parsed.paramPatches) &&
    parsed.paramPatches.length > 0
  ) {
    const patched = applyValidatedParamPatches(request.activeRawWorkflow, parsed.paramPatches);
    if (patched) {
      actions.push({
        type: 'MODIFY_WORKFLOW_GRAPH',
        workflowId: request.workflowId,
        workflowName: request.snapshot?.workflowName || '当前工作流',
        summaryTitle: `精准调整 ${patched.operationsSummary.length} 项节点参数`,
        operationsSummary: patched.operationsSummary,
        patchedRaw: patched.patchedRaw,
        highlightedNodeIds: patched.highlightedNodeIds
      });
    }
  }

  if (request.workflowId && parsed.focusNodeIds && parsed.focusNodeIds.length > 0) {
    const cleanIds = parsed.focusNodeIds.map(String).filter(id => validNodeSet.has(id));
    if (cleanIds.length > 0) {
      actions.push({
        type: 'FOCUS_NODES',
        workflowId: request.workflowId,
        nodeIds: cleanIds,
        reason: parsed.focusReason || '定位关键节点',
        spotlight: true
      });
    }
  }

  if (request.workflowId && parsed.draftNoteMarkdown && parsed.draftNoteMarkdown.trim()) {
    actions.push({
      type: 'DRAFT_NOTE',
      workflowId: request.workflowId,
      workflowName: request.snapshot?.workflowName,
      mode: 'append',
      markdown: parsed.draftNoteMarkdown.trim()
    });
  }

  if (request.workflowId && parsed.suggestedTags && parsed.suggestedTags.length > 0) {
    actions.push({
      type: 'SUGGEST_TAGS',
      workflowId: request.workflowId,
      workflowName: request.snapshot?.workflowName,
      tags: parsed.suggestedTags.slice(0, 8)
    });
  }

  if (parsed.openWorkflowId && typeof parsed.openWorkflowId === 'string') {
    const targetWf = request.workspaceCatalog?.workflows.find(
      w => w.id === parsed.openWorkflowId!.trim()
    );
    if (targetWf && targetWf.id !== request.workflowId) {
      actions.push({
        type: 'OPEN_WORKFLOW',
        workflowId: targetWf.id,
        workflowName: targetWf.name,
        reason: '打开推荐的目标工作流画布'
      });
    }
  }

  return actions;
}
