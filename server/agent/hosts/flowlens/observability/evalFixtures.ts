/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentEvalCase } from '../../../../../src/lib/backend/evalProtocol.ts';
import type { ComfyWorkflowRaw } from '../../../../../src/types/workflow.ts';
import type { ExtendedWorkflowAssistRequest } from '../types.ts';

export interface StoredEvalCaseRecord extends AgentEvalCase {
  requestPayload: ExtendedWorkflowAssistRequest;
}

function buildSampleFluxConflictRaw(): ComfyWorkflowRaw {
  return {
    nodes: [
      {
        id: 1,
        type: 'CheckpointLoaderSimple',
        title: '底模加载',
        pos: [0, 0],
        size: [300, 100],
        widgets_values: ['flux1-dev-fp8.safetensors']
      },
      {
        id: 2,
        type: 'LoraLoader',
        title: '加速 LoRA',
        pos: [340, 0],
        size: [300, 120],
        inputs: [
          { name: 'model', type: 'MODEL', link: 1 },
          { name: 'clip', type: 'CLIP', link: 2 }
        ],
        outputs: [
          { name: 'MODEL', type: 'MODEL', links: [3], slot_index: 0 },
          { name: 'CLIP', type: 'CLIP', links: [4, 5], slot_index: 1 }
        ],
        widgets_values: ['flux_lightning_4step_lora.safetensors', 1.0, 1.0]
      },
      {
        id: 3,
        type: 'CLIPTextEncode',
        title: '正向提示词',
        pos: [680, -80],
        size: [320, 120],
        inputs: [{ name: 'clip', type: 'CLIP', link: 4 }],
        outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [6], slot_index: 0 }],
        widgets_values: ['cinematic portrait, studio lighting, 8k']
      },
      {
        id: 4,
        type: 'CLIPTextEncode',
        title: '负向提示词',
        pos: [680, 120],
        size: [320, 120],
        inputs: [{ name: 'clip', type: 'CLIP', link: 5 }],
        outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [7], slot_index: 0 }],
        widgets_values: ['blurry, low quality']
      },
      {
        id: 5,
        type: 'EmptyLatentImage',
        title: '画布尺寸',
        pos: [680, 280],
        size: [260, 100],
        outputs: [{ name: 'LATENT', type: 'LATENT', links: [8], slot_index: 0 }],
        widgets_values: [1536, 1536, 1]
      },
      {
        id: 6,
        type: 'KSampler',
        title: '核心采样器',
        pos: [1040, 40],
        size: [300, 220],
        inputs: [
          { name: 'model', type: 'MODEL', link: 3 },
          { name: 'positive', type: 'CONDITIONING', link: 6 },
          { name: 'negative', type: 'CONDITIONING', link: 7 },
          { name: 'latent_image', type: 'LATENT', link: 8 }
        ],
        outputs: [{ name: 'LATENT', type: 'LATENT', links: [9], slot_index: 0 }],
        widgets_values: [42, 'fixed', 30, 7.5, 'euler', 'normal', 1]
      },
      {
        id: 7,
        type: 'VAEDecode',
        title: 'VAE 解码',
        pos: [1380, 40],
        size: [220, 80],
        inputs: [
          { name: 'samples', type: 'LATENT', link: 9 },
          { name: 'vae', type: 'VAE', link: 10 }
        ],
        outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [11], slot_index: 0 }]
      },
      {
        id: 8,
        type: 'SaveImage',
        title: '导出图片',
        pos: [1640, 40],
        size: [240, 100],
        inputs: [{ name: 'images', type: 'IMAGE', link: 11 }],
        widgets_values: ['ComfyUI_Golden']
      }
    ],
    links: [
      [1, 1, 0, 2, 0, 'MODEL'],
      [2, 1, 1, 2, 1, 'CLIP'],
      [3, 2, 0, 6, 0, 'MODEL'],
      [4, 2, 1, 3, 0, 'CLIP'],
      [5, 2, 1, 4, 0, 'CLIP'],
      [6, 3, 0, 6, 1, 'CONDITIONING'],
      [7, 4, 0, 6, 2, 'CONDITIONING'],
      [8, 5, 0, 6, 3, 'LATENT'],
      [9, 6, 0, 7, 0, 'LATENT'],
      [10, 1, 2, 7, 1, 'VAE'],
      [11, 7, 0, 8, 0, 'IMAGE']
    ]
  };
}

function buildSampleSnapshot(raw: ComfyWorkflowRaw) {
  return {
    schemaVersion: '1.0' as const,
    workflowId: 'eval_wf_flux_golden',
    workflowName: 'Golden Flux Lightning 回归测试流',
    modelInfo: 'Flux',
    nodeCount: raw.nodes.length,
    linkCount: raw.links.length,
    nodes: raw.nodes.map(n => ({
      id: String(n.id),
      type: n.type,
      title: n.title,
      connectedInputs: (n.inputs || []).filter(i => i.link != null).map(i => i.name),
      connectedOutputs: (n.outputs || []).filter(o => (o.links || []).length > 0).map(o => o.name),
      summaryParams: (n.widgets_values || []).slice(0, 6) as (string | number | boolean)[]
    })),
    links: raw.links.map(l => ({
      originId: String(l[1]),
      originSlot: String(l[2]),
      targetId: String(l[3]),
      targetSlot: String(l[4]),
      dataType: String(l[5] || '*')
    })),
    existingGroups: []
  };
}

export function getBuiltinEvalCases(): StoredEvalCaseRecord[] {
  const sampleRaw = buildSampleFluxConflictRaw();
  const sampleSnap = buildSampleSnapshot(sampleRaw);

  return [
    {
      id: 'builtin_guided_tour',
      name: '画布分步导览（结构化章节回归）',
      description: '验证分步导览稳定输出 guided_tour 章节卡片且耗时在 5s 内',
      source: 'builtin',
      workflowId: 'guided_tour',
      skillIds: ['comfy-graph-reading'],
      taskType: 'guided_tour',
      userIntent: '请分步导览讲解当前工作流，按阶段用画布聚光灯带我梳理核心链路',
      workflowName: sampleSnap.workflowName,
      assertions: [
        { kind: 'status_completed', label: '执行成功且无异常' },
        { kind: 'must_emit_artifact', expected: 'guided_tour', label: '产出分步导览卡片 (guided_tour)' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689600000,
      requestPayload: {
        requestId: 'eval_builtin_guided_tour',
        workflowId: sampleSnap.workflowId,
        taskType: 'guided_tour',
        userIntent: '请分步导览讲解当前工作流，按阶段用画布聚光灯带我梳理核心链路',
        snapshot: sampleSnap,
        activeRawWorkflow: sampleRaw
      }
    },
    {
      id: 'builtin_preflight_conflict',
      name: '加速 LoRA 与采样参数冲突体检',
      description: '验证 Lightning 4步 LoRA 配合 30步/CFG 7.5 时能检出参数冲突并产出体检卡片',
      source: 'builtin',
      workflowId: 'preflight_audit',
      skillIds: ['comfy-preflight-diagnostics'],
      taskType: 'preflight_audit',
      userIntent: '对当前工作流做运行前工程体检，标出风险节点和配置建议',
      workflowName: sampleSnap.workflowName,
      assertions: [
        { kind: 'status_completed', label: '执行成功且无异常' },
        { kind: 'must_emit_artifact', expected: 'preflight_audit', label: '产出工程体检卡片 (preflight_audit)' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689601000,
      requestPayload: {
        requestId: 'eval_builtin_preflight',
        workflowId: sampleSnap.workflowId,
        taskType: 'preflight_audit',
        userIntent: '对当前工作流做运行前工程体检，标出风险节点和配置建议',
        snapshot: sampleSnap,
        activeRawWorkflow: sampleRaw
      }
    },
    {
      id: 'builtin_control_surface',
      name: '核心参数控制面抽取回归',
      description: '验证提示词、分辨率、采样器步数与 CFG 可稳定抽取为可编辑控制面',
      source: 'builtin',
      workflowId: 'extract_controls',
      skillIds: ['comfy-graph-reading'],
      taskType: 'extract_controls',
      userIntent: '提取当前工作流的核心可调参数面，让我直接改参并导出可运行 JSON',
      workflowName: sampleSnap.workflowName,
      assertions: [
        { kind: 'status_completed', label: '执行成功且无异常' },
        { kind: 'must_emit_artifact', expected: 'control_surface', label: '产出参数控制面 (control_surface)' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689602000,
      requestPayload: {
        requestId: 'eval_builtin_controls',
        workflowId: sampleSnap.workflowId,
        taskType: 'extract_controls',
        userIntent: '提取当前工作流的核心可调参数面，让我直接改参并导出可运行 JSON',
        snapshot: sampleSnap,
        activeRawWorkflow: sampleRaw
      }
    },
    {
      id: 'builtin_semantic_group',
      name: '阶段语义分组与防重叠排版',
      description: '验证确定性语义分组输出 ASSIGN_GROUPS 提案并完成引擎阶段校验',
      source: 'builtin',
      workflowId: 'semantic_group',
      skillIds: ['comfy-graph-reading'],
      taskType: 'semantic_group',
      userIntent: '按阶段分组整理当前工作流画布',
      workflowName: sampleSnap.workflowName,
      assertions: [
        { kind: 'status_completed', label: '执行成功且无异常' },
        { kind: 'must_emit_proposal', expected: 'ASSIGN_GROUPS', label: '产出 ASSIGN_GROUPS 提案' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689603000,
      requestPayload: {
        requestId: 'eval_builtin_semantic_group',
        workflowId: sampleSnap.workflowId,
        taskType: 'semantic_group',
        userIntent: '按阶段分组整理当前工作流画布',
        snapshot: sampleSnap,
        activeRawWorkflow: sampleRaw
      }
    },
    {
      id: 'builtin_create_workflow',
      name: '创建标准骨架工作流（能力目录编译）',
      description: '验证 create_workflow 经知识目录解析、编译并输出 CREATE_WORKFLOW 提案',
      source: 'builtin',
      workflowId: 'create_workflow',
      skillIds: ['comfy-graph-authoring', 'comfy-deployment-bom'],
      taskType: 'create_workflow',
      userIntent: '创建一个 Z-Image 文生图工作流',
      assertions: [
        { kind: 'status_completed', label: '执行成功且无异常' },
        { kind: 'must_emit_proposal', expected: 'CREATE_WORKFLOW', label: '产出 CREATE_WORKFLOW 提案' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689604000,
      requestPayload: {
        requestId: 'eval_builtin_create_workflow',
        taskType: 'create_workflow',
        userIntent: '创建一个 Z-Image 文生图工作流'
      }
    },
    {
      id: 'builtin_create_model_required',
      name: '创建流程缺失模型（显式失败）',
      description: '验证缺少模型时显式返回 MODEL_REQUIRED，不静默回退到默认模型',
      source: 'builtin',
      workflowId: 'create_workflow',
      skillIds: ['comfy-graph-authoring'],
      taskType: 'create_workflow',
      userIntent: '创建一个文生图工作流',
      assertions: [
        { kind: 'status_error', label: '显式返回错误状态' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689605000,
      requestPayload: {
        requestId: 'eval_builtin_create_model_required',
        taskType: 'create_workflow',
        userIntent: '创建一个文生图工作流'
      }
    },
    {
      id: 'builtin_create_task_required',
      name: '创建流程缺失任务（显式失败）',
      description: '验证只有模型未指定任务时显式返回 TASK_REQUIRED，不静默选择任务',
      source: 'builtin',
      workflowId: 'create_workflow',
      skillIds: ['comfy-graph-authoring'],
      taskType: 'create_workflow',
      userIntent: '创建一个 Z-Image 工作流',
      assertions: [
        { kind: 'status_error', label: '显式返回错误状态' },
        { kind: 'max_duration_ms', expected: 5000, label: '响应耗时 ≤ 5000ms' }
      ],
      createdAt: 1735689606000,
      requestPayload: {
        requestId: 'eval_builtin_create_task_required',
        taskType: 'create_workflow',
        userIntent: '创建一个 Z-Image 工作流'
      }
    }
  ];
}
