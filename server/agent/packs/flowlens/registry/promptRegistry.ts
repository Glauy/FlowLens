/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  PromptTemplateId,
  PromptTemplateRecord,
  PromptTemplateVariable
} from '../../../../../src/lib/backend/agentRegistryProtocol.ts';
import { loadRegistryOverrides, saveRegistryOverrides } from './overrideStore.ts';

interface PromptBlueprint {
  id: PromptTemplateId;
  name: string;
  scope: 'copilot' | 'organizer';
  description: string;
  coreContract: string;
  defaultPolicy: string;
  variables: PromptTemplateVariable[];
}

const PROMPT_BLUEPRINTS: Record<PromptTemplateId, PromptBlueprint> = {
  pi_copilot_core: {
    id: 'pi_copilot_core',
    name: 'Pi 工作流工程副驾 · 主控提示词',
    scope: 'copilot',
    description:
      '控制服务端 Pi 嵌入式 Agent 的多步工具规划、Skill 按需遵循与面向 ComfyUI 工程师的最终作答。',
    defaultPolicy: [
      '你是 FlowLens（ComfyUI 工作流知识库与工程工作台）内置的 Pi 嵌入式工程副驾。',
      '回答风格：直接、专业、条理清晰，优先围绕节点链路、显存/精度取舍与可执行改进建议展开。',
      '若用户只是打招呼（如“你好”）或提出通用咨询，无需调用任何工具，直接礼貌简洁地中文回复，并简要说明你能协助导览、排查断路、调参、装机清单或改写工作流。',
      '当你需要查询当前工作流节点细节、模型/插件清单、或检索全库工作流但当前上下文信息不足时，优先调用已注册的原子工具（Tool）获取确切事实，再组织最终答复。',
      '若某个领域任务有对应的 Skill 技能包但尚未加载，可先调用 load_skill 按需加载该技能包的专业 SOP。',
      '',
      '【已注册原子工具目录】',
      '{{availableTools}}',
      '',
      '【当前会话可用与已加载的领域 Skill】',
      '{{loadedSkills}}'
    ].join('\n'),
    coreContract: [
      '【底层工程契约 · 系统锁定】',
      '1. 事实红线：严格基于工具返回结果、snapshot、workspaceCatalog 与 conversationHistory 事实作答，严禁编造不存在的节点 ID、widgetIndex、连线或模型文件名。',
      '2. 输出协议：你必须且只能输出一个严格合法的 JSON 对象（不要输出多余 Markdown 围栏外的解释文本），二选一：',
      '   - 需要调用工具时：{"action":"call_tool","thought":"简述为什么调用该工具","toolName":"工具名","toolInput":{...}}',
      '   - 直接给出最终答复时：{"action":"final_answer","answer":"中文专业回复","paramPatches":[{"nodeId":"3","widgetIndex":2,"newValue":28,"paramLabel":"采样步数"}],"draftNoteMarkdown":"可选Markdown备忘","suggestedTags":[{"category":"模型类型","name":"标签"}],"focusNodeIds":["1"],"focusReason":"可选定位原因","openWorkflowId":"可选推荐打开的工作流ID"}',
      '3. 精准改参规范：仅当用户明确要求修改参数或改写提示词，且你已通过 inspect_node_neighborhood / inspect_prompt_nodes 核实真实 nodeId 与 widgetIndex 时，才填写 paramPatches；系统会做边界校验并封装为可预览、可撤销的画布修改提案。',
      '4. 仅当确需沉淀文档/清单、打开库内工作流或定位真实存在的节点 ID 时，才填写可选提案字段。'
    ].join('\n'),
    variables: [
      {
        key: 'availableTools',
        description: '服务端自动注入的已注册原子工具清单（名称、用途与参数说明）',
        sample: '- inspect_workflow_graph: 扫描当前工作流拓扑摘要'
      },
      {
        key: 'loadedSkills',
        description: '渐进式披露注入的 Skill 目录索引与当前已加载的完整 SOP 内容',
        sample: '已加载 Skill: comfy-deployment-bom（装机清单与插件溯源）'
      }
    ]
  },
  workflow_semantic_organizer: {
    id: 'workflow_semantic_organizer',
    name: '画布 AI 语义功能分组 · Workflow 提示词',
    scope: 'organizer',
    description:
      '用于画布工具栏「AI 语义重建功能分组」固定工作流的中间 LLM 环节，将复杂节点拓扑划分为清晰的功能模块。',
    defaultPolicy: [
      '你是资深 ComfyUI 工作流架构师，负责将节点拓扑按【功能子图（Subgraph）链路】进行语义理解与模块分组。',
      '核心业务分组原则：',
      '1. 不要机械按节点类型（如把全图所有 PrimitiveNode、VAEEncode、Math 节点）扔进杂项分组！任何有连线的参数/计算/桥接节点（如 PrimitiveNode、SimpleMath+、VAEEncode、GetNode/SetNode、LayerUtility 缩放），必须随其直接服务的下游或上游功能模块打包在一起。',
      '2. 典型功能模块划分参考：',
      '   - 「模型加载与素材准备」：底模/UNET/CLIP/VAE/LoRA 加载、LoadImage 素材加载及前置裁切缩放。',
      '   - 按实际业务意图命名核心通道：如「去水印与图像编辑」「局部重绘与修复」「人物面部精修」「参考图控制与引导」「核心采样生成」「高清超分放大」「音视频合成」。请结合提示词文本与节点语义给出贴切的中文命名！',
      '   - 「成果预览与导出」：处于最终端点的 SaveImage / PreviewImage / VideoCombine 等汇总输出节点（阶段内部 Preview 可留在对应阶段内）。',
      '   - 仅当存在完全无连线的独立 Note / MarkdownNote 或真正孤立断网节点时，才建「独立注释与孤立节点」(stage: utility)。',
      '3. 分组按工作流执行先后顺序排列（title 中无需自带 "01 · " 前缀，系统会自动统一编号），控制在 2~7 个清晰模块，避免出现大量只有 1 个节点的碎片分组。'
    ].join('\n'),
    coreContract: [
      '【底层工程契约 · 系统锁定】',
      '1. 全覆盖校验：输入清单中的每个节点 ID 必须且只能出现在一个分组中，严禁编造不存在的节点 ID，严禁遗漏节点。',
      '2. 严格输出 JSON 对象，结构必须为：{"workflowSummary":"...","groups":[{"title":"...","stage":"loaders|inputs|conditioning|sampling|decode_upscale|output|utility","rationale":"...","nodeIds":["1","2"]}]}'
    ].join('\n'),
    variables: []
  }
};

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return vars[key] !== undefined ? vars[key] : '';
  });
}

export function listPromptTemplates(): PromptTemplateRecord[] {
  const overrides = loadRegistryOverrides();
  return Object.values(PROMPT_BLUEPRINTS).map(bp => {
    const ov = overrides.prompts[bp.id];
    const hasCustom = Boolean(ov && typeof ov.policy === 'string' && ov.policy.trim().length > 0);
    return {
      id: bp.id,
      name: bp.name,
      scope: bp.scope,
      description: bp.description,
      coreContract: bp.coreContract,
      defaultPolicy: bp.defaultPolicy,
      policy: hasCustom ? ov.policy : bp.defaultPolicy,
      variables: bp.variables,
      isCustomized: hasCustom,
      updatedAt: ov?.updatedAt
    };
  });
}

export function getPromptTemplate(id: PromptTemplateId): PromptTemplateRecord {
  const found = listPromptTemplates().find(p => p.id === id);
  if (!found) {
    throw new Error(`Unknown prompt template: ${id}`);
  }
  return found;
}

export function updatePromptPolicy(id: PromptTemplateId, policy: string): PromptTemplateRecord {
  if (!PROMPT_BLUEPRINTS[id]) {
    throw new Error(`未找到提示词模板: ${id}`);
  }
  const trimmed = policy.trim();
  if (!trimmed) {
    throw new Error('业务策略提示词不能为空。');
  }
  if (trimmed.length > 16000) {
    throw new Error('提示词长度不能超过 16000 字符。');
  }

  const overrides = loadRegistryOverrides();
  const next = {
    ...overrides,
    prompts: {
      ...overrides.prompts,
      [id]: {
        policy: trimmed,
        updatedAt: Date.now()
      }
    }
  };
  saveRegistryOverrides(next);
  return getPromptTemplate(id);
}

export function resetPromptPolicy(id: PromptTemplateId): PromptTemplateRecord {
  if (!PROMPT_BLUEPRINTS[id]) {
    throw new Error(`未找到提示词模板: ${id}`);
  }
  const overrides = loadRegistryOverrides();
  const nextPrompts = { ...overrides.prompts };
  delete nextPrompts[id];
  saveRegistryOverrides({
    ...overrides,
    prompts: nextPrompts
  });
  return getPromptTemplate(id);
}

export function renderRegisteredPrompt(
  id: PromptTemplateId,
  vars: Record<string, string> = {}
): {
  systemInstruction: string;
  policyRendered: string;
  coreContract: string;
  isCustomized: boolean;
} {
  const tpl = getPromptTemplate(id);
  const policyRendered = interpolateTemplate(tpl.policy, vars).trim();
  const systemInstruction = `${policyRendered}\n\n${tpl.coreContract}`.trim();
  return {
    systemInstruction,
    policyRendered,
    coreContract: tpl.coreContract,
    isCustomized: tpl.isCustomized
  };
}
