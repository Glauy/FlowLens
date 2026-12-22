/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens Agent workflow catalog.
 *
 * This is the product-facing inventory of fixed workflows. It is intentionally
 * descriptive first: it makes the current product behavior inspectable and
 * gives traces a stable workflow identity. Execution migration to the generic
 * governance engine happens incrementally behind this catalog.
 */

import type {
  AgentProductInfo,
  AgentWorkflowCatalogRecord
} from '../../../../../src/lib/backend/agentRegistryProtocol.ts';
import type { WorkflowAssistRequest } from '../../../../../src/lib/backend/protocol.ts';
import { detectServerIntentKind } from '../tools/comfyIntentHelpers.ts';

export const FLOWLENS_AGENT_PRODUCT: AgentProductInfo = {
  id: 'flowlens',
  name: 'FlowLens Agent',
  version: '2026.12.13'
};

const WORKFLOW_CATALOG: AgentWorkflowCatalogRecord[] = [
  {
    id: 'product_command',
    version: '1.0.0',
    title: '自由指令入口',
    description: '自然语言入口；先做意图识别，再路由到固定 Workflow 或有界 Agent Loop。',
    category: '入口',
    status: 'entry',
    execution: 'agent',
    routing: ['product_command'],
    requiresContext: [],
    stages: [{ id: 'route', title: '意图识别与任务路由' }],
    skills: [],
    prompts: ['pi_copilot_core'],
    outputs: { artifacts: [], proposals: [], text: true },
    source: 'server/agent/packs/flowlens/tools/comfyIntentHelpers.ts'
  },
  {
    id: 'guided_tour',
    version: '1.0.0',
    title: '分步画布导览',
    description: '按执行拓扑把工作流拆成顺序章节，输出可聚光灯定位的导览卡片。',
    category: '阅读',
    status: 'active',
    execution: 'deterministic',
    routing: ['guided_tour'],
    requiresContext: ['snapshot'],
    stages: [
      { id: 'scan', title: '扫描节点与连线' },
      { id: 'chapters', title: '生成章节与说明' },
      { id: 'focus', title: '生成节点聚焦提案' }
    ],
    skills: ['comfy-graph-reading'],
    prompts: [],
    outputs: { artifacts: ['guided_tour'], proposals: ['FOCUS_NODES'] },
    source: 'server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts',
    evals: ['builtin_guided_tour']
  },
  {
    id: 'extract_controls',
    version: '1.0.0',
    title: '可调参数控制面',
    description: '提取提示词、步数、CFG、分辨率、模型与 LoRA 等核心可调控件。',
    category: '阅读',
    status: 'active',
    execution: 'deterministic',
    routing: ['extract_controls'],
    requiresContext: ['snapshot'],
    stages: [
      { id: 'scan', title: '扫描参数节点' },
      { id: 'extract', title: '抽取控制面与依赖' },
      { id: 'surface', title: '生成控制面卡片' }
    ],
    skills: ['comfy-graph-reading'],
    prompts: [],
    outputs: { artifacts: ['control_surface'], proposals: [] },
    source: 'server/agent/packs/flowlens/tools/domain/workflowTaskHandlers.ts',
    evals: ['builtin_control_surface']
  },
  {
    id: 'preflight_audit',
    version: '1.0.0',
    title: '运行前体检',
    description: '检查断路、孤立节点、显存风险、加速 LoRA 与 steps/CFG 冲突。',
    category: '诊断',
    status: 'active',
    execution: 'deterministic',
    routing: ['preflight_audit'],
    requiresContext: ['snapshot'],
    stages: [
      { id: 'scan', title: '扫描图与输入槽位' },
      { id: 'rules', title: '执行确定性体检规则' },
      { id: 'report', title: '生成体检卡与聚焦提案' }
    ],
    skills: ['comfy-preflight-diagnostics'],
    prompts: [],
    outputs: { artifacts: ['preflight_audit'], proposals: ['FOCUS_NODES', 'DRAFT_NOTE'] },
    source: 'server/agent/packs/flowlens/workflows/preflightAuditWorkflow.ts',
    evals: ['builtin_preflight_conflict']
  },
  {
    id: 'diagnose_graph',
    version: '1.0.0',
    title: '图诊断（别名）',
    description: '运行前体检的兼容别名。',
    category: '诊断',
    status: 'alias',
    execution: 'deterministic',
    routing: ['diagnose_graph'],
    requiresContext: ['snapshot'],
    stages: [{ id: 'delegate', title: '转交运行前体检' }],
    skills: ['comfy-preflight-diagnostics'],
    prompts: [],
    outputs: { artifacts: ['preflight_audit'], proposals: ['FOCUS_NODES'] },
    source: 'server/agent/packs/flowlens/tools/comfyDomainExecutor.ts',
    aliasOf: 'preflight_audit'
  },
  {
    id: 'compare_workflows',
    version: '1.0.0',
    title: '双工作流工程对比',
    description: '对比两个工作流的节点、模型、采样参数与拓扑差异，输出对比卡。',
    category: '对比',
    status: 'active',
    execution: 'deterministic',
    routing: ['compare_workflows'],
    requiresContext: ['workspaceCatalog'],
    stages: [
      { id: 'pair', title: '选择对比工作流' },
      { id: 'diff', title: '计算结构差异' },
      { id: 'summary', title: '生成对比卡' }
    ],
    skills: ['comfy-library-curation'],
    prompts: [],
    outputs: { artifacts: ['workflow_diff'], proposals: [] },
    source: 'server/agent/packs/flowlens/tools/domain/inspectionHandlers.ts'
  },
  {
    id: 'create_workflow',
    version: '1.0.0',
    title: '创建标准骨架工作流',
    description: '解析模型与任务，经过 ComfyUI 能力目录 resolver / compiler 生成骨架提案。',
    category: '创建',
    status: 'active',
    execution: 'deterministic',
    routing: ['create_workflow'],
    requiresContext: ['userIntent'],
    stages: [
      { id: 'resolve', title: '解析模型与任务' },
      { id: 'guard', title: '校验任务定义' },
      { id: 'compile', title: '编译节点拓扑' },
      { id: 'proposal', title: '生成创建提案' }
    ],
    skills: ['comfy-graph-authoring', 'comfy-deployment-bom'],
    prompts: [],
    outputs: { artifacts: [], proposals: ['CREATE_WORKFLOW'], text: true },
    source: 'server/agent/packs/flowlens/workflows/createWorkflow.ts',
    evals: ['builtin_create_workflow', 'builtin_create_model_required', 'builtin_create_task_required']
  },
  {
    id: 'modify_workflow',
    version: '1.0.0',
    title: '画布局部改写',
    description: '定位上下游与参数槽位，生成可预览、可撤销的局部改写提案。',
    category: '改写',
    status: 'active',
    execution: 'deterministic',
    routing: ['modify_workflow'],
    requiresContext: ['snapshot', 'activeRawWorkflow'],
    stages: [
      { id: 'intent', title: '解析改写意图' },
      { id: 'locate', title: '定位节点与端口' },
      { id: 'patch', title: '生成并校验补丁' },
      { id: 'proposal', title: '生成改写提案' }
    ],
    skills: ['comfy-graph-authoring'],
    prompts: [],
    outputs: { artifacts: [], proposals: ['MODIFY_WORKFLOW_GRAPH'], text: true },
    source: 'src/lib/backend/comfyGraphMutator.ts'
  },
  {
    id: 'semantic_group',
    version: '1.0.0',
    title: '阶段分组与防重叠排版',
    description: '按 ComfyUI 执行阶段做确定性分组，输出 ASSIGN_GROUPS 提案。',
    category: '整理',
    status: 'active',
    execution: 'deterministic',
    routing: ['semantic_group'],
    requiresContext: ['snapshot', 'activeRawWorkflow'],
    stages: [
      { id: 'classify', title: '按阶段分类节点' },
      { id: 'group', title: '生成排他分组与报告' },
      { id: 'proposal', title: '生成分组提案' }
    ],
    skills: ['comfy-graph-reading'],
    prompts: [],
    outputs: { artifacts: [], proposals: ['ASSIGN_GROUPS'], text: true },
    source: 'server/agent/packs/flowlens/workflows/semanticGroupWorkflow.ts',
    evals: ['builtin_semantic_group']
  },
  {
    id: 'semantic_group_llm',
    version: '1.0.0',
    title: 'AI 语义功能分组',
    description: '画布“AI 语义重建功能分组”链路：LLM 理解节点语义，再确定性修复分组。',
    category: '整理',
    status: 'prototype',
    execution: 'hybrid',
    routing: [],
    requiresContext: ['snapshot'],
    stages: [
      { id: 'compact', title: '压缩节点上下文' },
      { id: 'organize', title: 'LLM 语义分组' },
      { id: 'repair', title: '确定性修复与排他校验' },
      { id: 'proposal', title: '生成分组提案' }
    ],
    skills: ['comfy-graph-reading'],
    prompts: ['workflow_semantic_organizer'],
    outputs: { artifacts: [], proposals: ['ASSIGN_GROUPS'], text: true },
    source: 'server/services/workflowSemanticOrganizer.ts'
  },
  {
    id: 'match_workflow',
    version: '1.0.0',
    title: '素材匹配与工作流召回',
    description: '按素材与任务召回候选工作流，匹配输入槽位并生成装配提案。',
    category: '检索',
    status: 'active',
    execution: 'deterministic',
    routing: ['match_workflow'],
    requiresContext: ['workspaceCatalog'],
    stages: [
      { id: 'intent', title: '解析素材与任务' },
      { id: 'score', title: '召回与评分' },
      { id: 'slot', title: '匹配输入槽位' },
      { id: 'proposal', title: '生成装配提案' }
    ],
    skills: ['comfy-library-curation'],
    prompts: [],
    outputs: {
      artifacts: ['task_match'],
      proposals: ['LINK_ASSET']
    },
    source: 'server/agent/packs/flowlens/tools/domain/retrievalHandlers.ts'
  },
  {
    id: 'link_asset',
    version: '1.0.0',
    title: '素材绑定',
    description: '把素材库中的图片、视频或音频绑定到工作流输入节点。',
    category: '素材',
    status: 'active',
    execution: 'deterministic',
    routing: ['link_asset'],
    requiresContext: ['snapshot', 'workspaceCatalog'],
    stages: [
      { id: 'asset', title: '选择素材' },
      { id: 'slot', title: '定位输入槽位' },
      { id: 'proposal', title: '生成绑定提案' }
    ],
    skills: ['comfy-library-curation'],
    prompts: [],
    outputs: { artifacts: [], proposals: ['LINK_ASSET'] },
    source: 'server/agent/packs/flowlens/tools/domain/retrievalHandlers.ts'
  },
  {
    id: 'audit_library',
    version: '1.0.0',
    title: '全库文档与素材巡检',
    description: '扫描工作流资产库，找出缺备忘、缺素材、孤立条目的健康度问题。',
    category: '检索',
    status: 'active',
    execution: 'deterministic',
    routing: ['audit_library'],
    requiresContext: ['workspaceCatalog'],
    stages: [
      { id: 'scan', title: '扫描工作流与素材' },
      { id: 'health', title: '计算健康度' },
      { id: 'report', title: '生成巡检卡' }
    ],
    skills: ['comfy-library-curation'],
    prompts: [],
    outputs: { artifacts: ['library_health'], proposals: [] },
    source: 'server/agent/packs/flowlens/tools/domain/inspectionHandlers.ts'
  },
  {
    id: 'inspect_selection',
    version: '1.0.0',
    title: '选区局部精读',
    description: '解释当前选中节点的上下游、参数与连接关系，并聚焦画布。',
    category: '阅读',
    status: 'active',
    execution: 'deterministic',
    routing: ['inspect_selection'],
    requiresContext: ['snapshot', 'selectedNodeIds'],
    stages: [
      { id: 'resolve', title: '解析选区' },
      { id: 'explain', title: '解释节点与链路' },
      { id: 'focus', title: '生成聚焦提案' }
    ],
    skills: ['comfy-graph-reading'],
    prompts: [],
    outputs: { artifacts: [], proposals: ['FOCUS_NODES'], text: true },
    source: 'server/agent/packs/flowlens/tools/domain/inspectionHandlers.ts'
  },
  {
    id: 'suggest_metadata',
    version: '1.0.0',
    title: '标签与备忘建议',
    description: '结合工作流上下文生成检索标签与工程备忘建议。',
    category: '整理',
    status: 'prototype',
    execution: 'agent',
    routing: ['suggest_metadata'],
    requiresContext: ['snapshot'],
    stages: [
      { id: 'inspect', title: '读取图与备忘' },
      { id: 'suggest', title: 'LLM 生成标签与备忘' },
      { id: 'proposal', title: '生成建议提案' }
    ],
    skills: ['comfy-library-curation'],
    prompts: ['pi_copilot_core'],
    outputs: {
      artifacts: [],
      proposals: ['SUGGEST_TAGS', 'DRAFT_NOTE'],
      text: true
    },
    source: 'server/agent/hosts/flowlens/adapters/piEmbeddedAdapter.ts'
  },
  {
    id: 'explain_workflow',
    version: '1.0.0',
    title: '开放式工作流解释',
    description: '通过有界 ReAct、领域 Skill 与只读工具回答工作流相关问题。',
    category: '阅读',
    status: 'active',
    execution: 'agent',
    routing: ['explain_workflow'],
    requiresContext: ['snapshot'],
    stages: [
      { id: 'skill', title: '匹配领域 Skill' },
      { id: 'react', title: '有界 ReAct 推理与工具调用' },
      { id: 'answer', title: '生成回答与可选提案' }
    ],
    skills: ['comfy-graph-reading'],
    prompts: ['pi_copilot_core'],
    outputs: { artifacts: [], proposals: ['FOCUS_NODES'], text: true },
    source: 'server/agent/hosts/flowlens/adapters/piEmbeddedAdapter.ts'
  },
  {
    id: 'compound_create_and_link',
    version: '1.0.0',
    title: '创建并绑定素材',
    description: '创建标准骨架工作流后，自动匹配素材并生成绑定提案。',
    category: '创建',
    status: 'active',
    execution: 'deterministic',
    routing: ['compound_create_and_link'],
    requiresContext: ['workspaceCatalog'],
    stages: [
      { id: 'resolve', title: '解析模型与任务' },
      { id: 'guard', title: '校验任务定义' },
      { id: 'compile', title: '编译节点拓扑' },
      { id: 'match', title: '匹配素材与输入槽位' },
      { id: 'proposal', title: '生成创建与绑定提案' }
    ],
    skills: ['comfy-graph-authoring', 'comfy-library-curation'],
    prompts: [],
    outputs: {
      artifacts: [],
      proposals: ['CREATE_WORKFLOW', 'LINK_ASSET', 'OPEN_WORKFLOW'],
      text: true
    },
    source: 'server/agent/packs/flowlens/workflows/createWorkflow.ts'
  },
  {
    id: 'compound_full_organize',
    version: '1.0.0',
    title: '分组、报告与标签一条龙',
    description: '阶段分组、工程分析报告与标签建议组合输出。',
    category: '整理',
    status: 'active',
    execution: 'deterministic',
    routing: ['compound_full_organize'],
    requiresContext: ['snapshot', 'activeRawWorkflow'],
    stages: [
      { id: 'classify', title: '按阶段分类节点' },
      { id: 'group', title: '生成排他分组与报告' },
      { id: 'proposal', title: '生成分组、报告与标签提案' }
    ],
    skills: ['comfy-graph-reading', 'comfy-library-curation'],
    prompts: [],
    outputs: {
      artifacts: [],
      proposals: ['ASSIGN_GROUPS', 'DRAFT_NOTE', 'SUGGEST_TAGS'],
      text: true
    },
    source: 'server/agent/packs/flowlens/workflows/semanticGroupWorkflow.ts'
  },
  {
    id: 'library_query',
    version: '1.0.0',
    title: '资产库结构化检索',
    description: '按模型、标签、节点数或关键词检索工作流资产库。',
    category: '检索',
    status: 'active',
    execution: 'deterministic',
    routing: ['library_query'],
    requiresContext: ['workspaceCatalog'],
    stages: [
      { id: 'filter', title: '解析检索条件' },
      { id: 'answer', title: '返回候选与理由' }
    ],
    skills: ['comfy-library-curation'],
    prompts: [],
    outputs: { artifacts: [], proposals: [], text: true },
    source: 'server/agent/packs/flowlens/tools/domain/retrievalHandlers.ts'
  }
];

const WORKFLOW_BY_ID = new Map(WORKFLOW_CATALOG.map(workflow => [workflow.id, workflow]));

export function listWorkflowCatalog(): AgentWorkflowCatalogRecord[] {
  return WORKFLOW_CATALOG.map(workflow => ({ ...workflow }));
}

export function getWorkflowCatalogEntry(
  id: string
): AgentWorkflowCatalogRecord | undefined {
  const found = WORKFLOW_BY_ID.get(id);
  return found ? { ...found } : undefined;
}

/**
 * Best-effort resolution for trace metadata. Execution still belongs to the
 * existing product handlers until the governance engine migration is complete.
 */
export function resolveWorkflowCatalogEntry(
  request: WorkflowAssistRequest
): AgentWorkflowCatalogRecord | undefined {
  const resolved = detectServerIntentKind(request);
  return (
    getWorkflowCatalogEntry(resolved) ??
    getWorkflowCatalogEntry(request.taskType) ??
    getWorkflowCatalogEntry('product_command')
  );
}
