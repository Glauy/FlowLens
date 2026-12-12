/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentSkillRecord,
  SkillCategory
} from '../../../../../src/lib/backend/agentRegistryProtocol.ts';
import { KeywordSkillRegistry } from '@agent-core/core';
import { loadRegistryOverrides, saveRegistryOverrides } from './overrideStore.ts';

interface SkillBlueprint {
  id: string;
  name: string;
  category: SkillCategory;
  description: string;
  defaultTriggers: string[];
  toolNames: string[];
  defaultInstructions: string;
}

const SKILL_BLUEPRINTS: SkillBlueprint[] = [
  {
    id: 'comfy-graph-reading',
    name: '工作流读图与信号溯源',
    category: 'reading',
    description:
      '按 ComfyUI 执行拓扑顺序拆解节点链路，解释关键节点输入输出信号与采样参数对画质的影响。',
    defaultTriggers: ['讲解', '解释', '原理', '信号', '链路', '怎么工作', '干什么', '上下游', '节点'],
    toolNames: ['inspect_workflow_graph', 'inspect_node_neighborhood'],
    defaultInstructions: [
      '1. 按真实数据流顺序讲解：模型/素材加载 → 提示词与条件控制 → Latent 采样 → 解码与后处理 → 导出输出。',
      '2. 涉及特定节点（如 #12 或 KSampler）时，优先调用 inspect_node_neighborhood 核实真实连线与 widgets_values，禁止猜测参数值。',
      '3. 对用户关心的关键节点，在 focusNodeIds 中返回其真实字符串 ID 以便画布一键聚光定位。'
    ].join('\n')
  },
  {
    id: 'comfy-preflight-diagnostics',
    name: '运行体检与显存避坑',
    category: 'diagnostics',
    description:
      '识别 Flux / SDXL / Qwen / Wan 显存档位、量化格式、加速 LoRA 步数/CFG 冲突与大图 VAE 解码爆显存风险。',
    defaultTriggers: [
      '体检',
      '报错',
      '显存',
      'oom',
      '冲突',
      '步数',
      'cfg',
      '排查',
      '黑图',
      '糊',
      '过曝',
      '崩坏',
      '截图',
      '出图',
      '画面',
      '优化'
    ],
    toolNames: ['inspect_workflow_graph', 'inspect_node_neighborhood', 'extract_deployment_bom', 'verify_local_comfyui_env'],
    defaultInstructions: [
      '1. 显存评估经验：Flux/Qwen FP16 常需 16-24GB，FP8/GGUF 可压至 8-12GB；Wan 2.1 14B I2V 需重点关注分辨率、帧数与量化权重。',
      '2. 采样冲突检查：检测到 Lightning / Turbo / LCM / Hyper 加速 LoRA 时，步数应控制在 4-8 步且 CFG 接近 1.0-2.0；若步数过高或 CFG>5 会产生过曝与伪影。',
      '3. 解码保护：输出分辨率 ≥ 1280px 或含高清放大时，检查是否使用了 VAEDecodeTiled 替代普通 VAEDecode 以防显存峰值溢出。',
      '4. 视觉排障 SOP（当用户附带崩图、黑图、噪点图或 ComfyUI 报错截图时）：先描述从图中识别到的视觉症状或报错关键字，再调用 inspect_node_neighborhood 核实对应采样器/VAE/LoRA/输入节点的真实参数，建立「画面问题 → 具体节点 #ID 与参数」的因果链；若可参数修复，直接输出可撤销的 paramPatches 并在 focusNodeIds 中高亮故障节点。',
      '5. 给出按严重级别排序的具体修复建议，并标注对应节点 ID。'
    ].join('\n')
  },
  {
    id: 'comfy-deployment-bom',
    name: '装机清单与插件溯源',
    category: 'deployment',
    description:
      '抽取工作流依赖的本地模型权重文件名、ComfyUI 标准落盘目录与第三方 Custom Node 插件包安装指南。',
    defaultTriggers: ['装机', '清单', 'bom', '下载', '目录', '模型文件', '插件', 'custom node', '依赖', '权重'],
    toolNames: ['extract_deployment_bom', 'verify_local_comfyui_env', 'inspect_workflow_graph'],
    defaultInstructions: [
      '1. 必须先调用 extract_deployment_bom 获取精确的模型文件名、目录映射与第三方插件列表，不要凭空记忆路径；若用户要求检查本机 ComfyUI 实际缺失哪些节点或模型，进一步调用 verify_local_comfyui_env。',
      '2. 输出清晰的 Markdown 表格或分组清单：模型角色 | 文件名 | ComfyUI 标准目录（如 models/diffusion_models/、models/text_encoders/、models/loras/、models/vae/）。',
      '3. 同步在 draftNoteMarkdown 中提供一份可直接归档到「资料与备忘」的整洁装机清单文档。'
    ].join('\n')
  },
  {
    id: 'comfy-library-curation',
    name: '资产库检索与版本选型',
    category: 'curation',
    description:
      '跨工作流资产库检索候选流、按显存/模型家族/标签筛选匹配、对比多版本差异并生成结构化检索标签。',
    defaultTriggers: ['库里', '资产库', '知识库', '哪些工作流', '推荐', '选型', '对比', '差异', '标签', '检索', '匹配'],
    toolNames: ['search_workspace_workflows', 'compare_workflows', 'read_workflow_note', 'inspect_workflow_graph'],
    defaultInstructions: [
      '1. 回答“库里有哪些/推荐哪个/按模型或显存找流”时，先调用 search_workspace_workflows 执行结构化检索。',
      '2. 涉及对比两个工作流版本差异时，优先调用 compare_workflows 获取精确参数与节点增删差异，并解释背后工程取舍（速度、显存、画质）。',
      '3. 若用户希望跳转打开推荐的工作流，在 openWorkflowId 中填入真实工作流 ID；若需沉淀标签，在 suggestedTags 中提供精准不重复的标签。'
    ].join('\n')
  },
  {
    id: 'comfy-graph-authoring',
    name: '精准调参与节点改写',
    category: 'authoring',
    description:
      '指导 ComfyUI 节点参数精准微调（步数/CFG/分辨率/LoRA 权重）、局部改写与新工作流搭建时的安全校验与可撤销边界。',
    defaultTriggers: ['搭建', '新建', '改写', '修改', '改成', '调高', '调低', '追加', '超分', 'upscale', 'lora', 'inpaint', '重绘', '骨架'],
    toolNames: ['inspect_workflow_graph', 'inspect_node_neighborhood', 'inspect_prompt_nodes', 'read_workflow_note'],
    defaultInstructions: [
      '1. 修改任意节点参数（如 KSampler 步数/CFG、EmptyLatentImage 分辨率、LoraLoader 强度）前，必须先调用 inspect_node_neighborhood 核实精确 nodeId 与 indexedWidgets 中的 widgetIndex，严禁猜测索引。',
      '2. 确认坐标后，直接在 final_answer 的 paramPatches 数组中返回变更项（nodeId、widgetIndex、newValue、paramLabel），系统会自动生成可预览确认、支持一键撤销的改图提案。',
      '3. 追加高清放大（Upscale）时应挂接在 VAEDecode 之后、SaveImage 之前；改动前可调用 read_workflow_note 确认是否违背用户已记录的避坑参数。'
    ].join('\n')
  },
  {
    id: 'comfy-prompt-engineering',
    name: '提示词工程与跨底模调优',
    category: 'authoring',
    description:
      '针对 SDXL、Flux、Qwen-Image、Wan 视频等不同底模的提示词范式，读取并精准改写画布内的正反向提示词节点。',
    defaultTriggers: ['提示词', 'prompt', '正向', '负向', '正反向', '改词', '润色', '画风', '运镜', 'clip', 'txt', '翻译'],
    toolNames: ['inspect_prompt_nodes', 'read_workflow_text_assets', 'inspect_workflow_graph', 'read_workflow_note'],
    defaultInstructions: [
      '1. 先调用 inspect_prompt_nodes 读取当前工作流中所有正反向提示词节点的真实 nodeId、widgetIndex 与原文；若用户提到素材池中的 .txt/.md 提示词文件，一并调用 read_workflow_text_assets 获取原文。',
      '2. 遵循不同底模的提示词语法差异：',
      '   - SDXL / Pony：高信息密度英文质量词与逗号分隔 Tag（可配合权重语法），需配套精炼负向提示词；',
      '   - Flux：自然语言英文完整描述句（主体 + 构图 + 光影 + 材质 + 镜头），Flux 通常不需要堆砌负向词或 quality tag；',
      '   - Qwen-Image / 编辑类模型：直接清晰的中文或中英指令，明确指出“保留什么”与“修改什么”；',
      '   - Wan 视频流：重点补足主体动作时序、镜头运动（推拉摇移）与光影连贯性。',
      '3. 若用户希望直接应用新提示词，通过 paramPatches 输出对应 nodeId 与 widgetIndex 的新文本，供用户一键确认写入并可随时撤销。'
    ].join('\n')
  }
];

export function listSkills(): AgentSkillRecord[] {
  const overrides = loadRegistryOverrides();
  return SKILL_BLUEPRINTS.map(bp => {
    const ov = overrides.skills[bp.id];
    const hasCustomInstructions = Boolean(
      ov && typeof ov.instructions === 'string' && ov.instructions.trim().length > 0
    );
    const hasCustomTriggers = Boolean(ov && Array.isArray(ov.triggers) && ov.triggers.length > 0);
    const enabled = ov && typeof ov.enabled === 'boolean' ? ov.enabled : true;
    const isCustomized = Boolean(
      ov &&
        (hasCustomInstructions ||
          hasCustomTriggers ||
          (typeof ov.enabled === 'boolean' && ov.enabled !== true))
    );

    return {
      id: bp.id,
      name: bp.name,
      category: bp.category,
      description: bp.description,
      defaultTriggers: bp.defaultTriggers,
      triggers: hasCustomTriggers ? ov!.triggers! : bp.defaultTriggers,
      toolNames: bp.toolNames,
      defaultInstructions: bp.defaultInstructions,
      instructions: hasCustomInstructions ? ov!.instructions! : bp.defaultInstructions,
      enabled,
      isCustomized,
      updatedAt: ov?.updatedAt
    };
  });
}

export function getSkillById(id: string): AgentSkillRecord | undefined {
  return listSkills().find(s => s.id === id);
}

export function updateSkill(
  id: string,
  patch: { enabled?: boolean; instructions?: string; triggers?: string[] }
): AgentSkillRecord {
  const blueprint = SKILL_BLUEPRINTS.find(b => b.id === id);
  if (!blueprint) {
    throw new Error(`未找到 Skill 技能包: ${id}`);
  }

  const overrides = loadRegistryOverrides();
  const prev = overrides.skills[id] || { updatedAt: Date.now() };
  const nextEntry = {
    ...prev,
    updatedAt: Date.now()
  };

  if (typeof patch.enabled === 'boolean') {
    nextEntry.enabled = patch.enabled;
  }
  if (typeof patch.instructions === 'string') {
    const trimmed = patch.instructions.trim();
    if (!trimmed) throw new Error('Skill SOP 指令不能为空。');
    if (trimmed.length > 12000) throw new Error('Skill 指令长度不能超过 12000 字符。');
    nextEntry.instructions = trimmed;
  }
  if (Array.isArray(patch.triggers)) {
    const clean = patch.triggers.map(t => t.trim()).filter(Boolean).slice(0, 24);
    nextEntry.triggers = clean.length > 0 ? clean : blueprint.defaultTriggers;
  }

  saveRegistryOverrides({
    ...overrides,
    skills: {
      ...overrides.skills,
      [id]: nextEntry
    }
  });

  return getSkillById(id)!;
}

export function resetSkill(id: string): AgentSkillRecord {
  const blueprint = SKILL_BLUEPRINTS.find(b => b.id === id);
  if (!blueprint) {
    throw new Error(`未找到 Skill 技能包: ${id}`);
  }
  const overrides = loadRegistryOverrides();
  const nextSkills = { ...overrides.skills };
  delete nextSkills[id];
  saveRegistryOverrides({
    ...overrides,
    skills: nextSkills
  });
  return getSkillById(id)!;
}

/**
 * Progressive Disclosure Matcher:
 * Automatically preloads up to 2 highly relevant enabled skills based on intent & task context,
 * while exposing the lightweight catalog index of all enabled skills so the LLM can dynamically
 * invoke `load_skill` for any additional skill during its ReAct loop.
 */
export function selectRelevantSkills(params: {
  userIntent: string;
  taskType: string;
  hasSnapshot: boolean;
  hasImages?: boolean;
}): {
  matched: AgentSkillRecord[];
  catalogIndexText: string;
  renderedSkillsBlock: string;
} {
  const enabledSkills = listSkills().filter(s => s.enabled);
  const recordById = new Map(enabledSkills.map(skill => [skill.id, skill]));
  const registry = new KeywordSkillRegistry({
    maxSelected: 2,
    scoreSkill: (skill, input) => {
      const record = recordById.get(skill.id);
      if (!record) return 0;
      const lowerIntent = (input.userIntent || '').toLowerCase();
      let score = 0;
      for (const kw of record.triggers) {
        if (kw && lowerIntent.includes(kw.toLowerCase())) {
          score += 3;
        }
      }
      if (input.hasImages && record.id === 'comfy-preflight-diagnostics') score += 6;
      if (input.taskType === 'explain_workflow' && record.id === 'comfy-graph-reading') {
        score += 5;
      }
      if (input.taskType === 'diagnose_graph' && record.id === 'comfy-preflight-diagnostics') {
        score += 5;
      }
      if (input.taskType === 'suggest_metadata' && record.id === 'comfy-library-curation') {
        score += 4;
      }
      return score;
    }
  });

  for (const skill of enabledSkills) {
    registry.register({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      content: skill.instructions,
      triggers: skill.triggers
    });
  }

  const matched = registry
    .select({
      userIntent: params.userIntent,
      taskType: params.taskType,
      hasSnapshot: params.hasSnapshot,
      hasImages: params.hasImages
    })
    .map(skill => recordById.get(skill.id))
    .filter((skill): skill is AgentSkillRecord => Boolean(skill));

  const catalogLines = enabledSkills.map(
    s => `- ${s.id} (${s.name}): ${s.description} [关联工具: ${s.toolNames.join(', ')}]`
  );
  const catalogIndexText =
    catalogLines.length > 0 ? catalogLines.join('\n') : '（当前未启用任何领域 Skill）';

  const loadedBlocks = matched.map(
    s =>
      `### 已自动加载 Skill: ${s.name} (${s.id})\n适用工具: ${s.toolNames.join(', ')}\n${s.instructions}`
  );

  const renderedSkillsBlock = [
    '可用 Skill 索引（如需其他领域 SOP，可调用 load_skill(skillId) 动态加载）：',
    catalogIndexText,
    ...(loadedBlocks.length > 0
      ? ['', '本次已按意图预加载的完整 Skill 经验：', ...loadedBlocks]
      : ['\n（本次未预加载特定 Skill，若为简单问候可直接作答，或按需调用 load_skill）'])
  ].join('\n');

  return {
    matched,
    catalogIndexText,
    renderedSkillsBlock
  };
}
