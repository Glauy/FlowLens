/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import { compareTwoWorkflows } from '../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
import type { ComfyWorkflowRaw } from '../../../../src/types/workflow.ts';
import { getConfiguredWorkspaceRepository } from '../../../storage/workspaceRuntime.ts';
import { getSkillById, listSkills } from '../../registry/skillRegistry.ts';
import type { AgentToolContext } from '../../types.ts';
import type { RegisteredAgentTool } from './toolTypes.ts';

export const searchWorkspaceWorkflowsTool: RegisteredAgentTool = {
  name: 'search_workspace_workflows',
  label: '按条件检索工作流知识库',
  description: '按关键词、模型家族（如 Flux / SDXL / Qwen / Wan）、标签或收藏状态检索当前工作区的工作流列表。',
  inputHint: '{"query"?: string, "modelFamily"?: string, "onlyFavorite"?: boolean}',
  readonlyTool: true,
  async execute(input, ctx: AgentToolContext) {
    const workflows = ctx.request.workspaceCatalog?.workflows || [];
    const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
    const modelFamily =
      typeof input.modelFamily === 'string' ? input.modelFamily.trim().toLowerCase() : '';
    const onlyFavorite = Boolean(input.onlyFavorite);

    const matched = workflows.filter(w => {
      if (onlyFavorite && !w.isFavorite) return false;
      if (modelFamily && !(w.modelInfo || '').toLowerCase().includes(modelFamily)) return false;
      if (query) {
        const hay = `${w.name} ${w.modelInfo} ${w.description || ''} ${(w.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      totalInLibrary: workflows.length,
      matchedCount: matched.length,
      workflows: matched.slice(0, 20).map(w => ({
        id: w.id,
        name: w.name,
        modelInfo: w.modelInfo,
        nodeCount: w.nodeCount,
        linkCount: w.linkCount,
        isFavorite: w.isFavorite,
        tags: w.tags,
        hasCustomNote: Boolean(w.hasCustomNote),
        linkedAssetCount: w.linkedAssetIds.length
      }))
    };
  }
};

export const readWorkflowNoteTool: RegisteredAgentTool = {
  name: 'read_workflow_note',
  label: '读取工作流备忘录与关联素材',
  description:
    '读取当前工作流中用户沉淀的「资料与备忘」Markdown 笔记原文及关联素材列表，复用团队历史避坑经验与参数心得。',
  inputHint: '{}（需处于工作流画布上下文）',
  readonlyTool: true,
  async execute(_input, ctx: AgentToolContext) {
    const workflowId = ctx.request.workflowId || ctx.request.snapshot?.workflowId;
    if (!workflowId) {
      return {
        available: false,
        message: '当前处于全局知识库视图，未打开具体工作流。'
      };
    }

    const wfRef = ctx.request.workspaceCatalog?.workflows.find(w => w.id === workflowId);
    const linkedAssetIds = new Set(wfRef?.linkedAssetIds || []);
    const linkedAssets = (ctx.request.workspaceCatalog?.assets || [])
      .filter(a => linkedAssetIds.has(a.id))
      .map(a => ({ id: a.id, name: a.name, type: a.type, mimeType: a.mimeType }));

    let note = (ctx.request.workflowNote || '').trim();
    if (!note) {
      const serverRepo = getConfiguredWorkspaceRepository();
      if (serverRepo) {
        try {
          note = (await serverRepo.getWorkflowNote(workflowId)).trim();
        } catch {
          // Fallback silently to empty note
        }
      }
    }
    return {
      available: true,
      workflowId,
      workflowName: ctx.request.snapshot?.workflowName || wfRef?.name || '当前工作流',
      hasNote: note.length > 0,
      noteMarkdown: note || '（当前工作流暂未编写资料与备忘笔记）',
      tags: wfRef?.tags || [],
      linkedAssets
    };
  }
};

export const compareWorkflowsTool: RegisteredAgentTool = {
  name: 'compare_workflows',
  label: '对比两个工作流拓扑与参数差异',
  description:
    '对两个工作流执行确定性结构化差异比对，输出底模/量化/采样器/节点规模变化与增删节点类型，用于深度选型解读。',
  inputHint: '{"leftWorkflowId"?: string, "rightWorkflowId"?: string}',
  readonlyTool: true,
  async execute(input, ctx: AgentToolContext) {
    const peers = ctx.request.peerWorkflows || [];
    const catalogWfs = ctx.request.workspaceCatalog?.workflows || [];
    const reqTargets = ctx.request.targetWorkflowIds || [];

    const leftId =
      (typeof input.leftWorkflowId === 'string' && input.leftWorkflowId.trim()) ||
      reqTargets[0] ||
      ctx.request.workflowId ||
      peers[0]?.id;
    const rightId =
      (typeof input.rightWorkflowId === 'string' && input.rightWorkflowId.trim()) ||
      reqTargets[1] ||
      peers.find(p => p.id !== leftId)?.id;

    const serverRepo = getConfiguredWorkspaceRepository();

    const resolvePeer = async (id?: string) => {
      if (!id) return undefined;
      if (id === ctx.request.workflowId && ctx.request.activeRawWorkflow) {
        const ref = catalogWfs.find(w => w.id === id);
        return {
          id,
          name: ctx.request.snapshot?.workflowName || ref?.name || '当前工作流',
          modelInfo: ctx.request.snapshot?.modelInfo || ref?.modelInfo || 'Universal',
          raw: ctx.request.activeRawWorkflow
        };
      }
      const p = peers.find(item => item.id === id);
      if (p) {
        return { id: p.id, name: p.name, modelInfo: p.modelInfo, raw: p.raw };
      }
      if (serverRepo) {
        try {
          const wf = await serverRepo.getWorkflowById(id);
          if (wf && wf.rawJson) {
            const parsed = JSON.parse(wf.rawJson) as ComfyWorkflowRaw;
            return { id: wf.id, name: wf.name, modelInfo: wf.modelInfo, raw: parsed };
          }
        } catch {
          // Ignore parse failure and fall through to metadata diff
        }
      }
      return undefined;
    };

    const [left, right] = await Promise.all([resolvePeer(leftId), resolvePeer(rightId)]);

    if (left && right && left.id !== right.id) {
      const leftMeta = {
        id: left.id,
        name: left.name,
        modelInfo: left.modelInfo,
        nodeCount: left.raw.nodes?.length || 0,
        linkCount: left.raw.links?.length || 0
      };
      const rightMeta = {
        id: right.id,
        name: right.name,
        modelInfo: right.modelInfo,
        nodeCount: right.raw.nodes?.length || 0,
        linkCount: right.raw.links?.length || 0
      };
      const diffCore = compareTwoWorkflows(leftMeta, left.raw, rightMeta, right.raw);
      return {
        available: true,
        mode: 'deep_graph_diff',
        diff: {
          kind: 'workflow_diff' as const,
          leftWorkflow: leftMeta,
          rightWorkflow: rightMeta,
          rows: diffCore.rows,
          addedNodeTypes: diffCore.addedNodeTypes,
          removedNodeTypes: diffCore.removedNodeTypes,
          verdict: diffCore.verdict
        }
      };
    }

    const metaLeft = catalogWfs.find(w => w.id === leftId);
    const metaRight = catalogWfs.find(w => w.id === rightId);
    if (metaLeft && metaRight && metaLeft.id !== metaRight.id) {
      return {
        available: true,
        mode: 'catalog_metadata_diff',
        left: metaLeft,
        right: metaRight
      };
    }

    return {
      available: false,
      message: '未找到两个可供对比的不同工作流，请指定具体工作流 ID 或在知识库勾选两个工作流。',
      availableWorkflowIds: catalogWfs.slice(0, 15).map(w => ({ id: w.id, name: w.name }))
    };
  }
};

export const loadSkillTool: RegisteredAgentTool = {
  name: 'load_skill',
  label: '按需加载领域 Skill SOP',
  description: '渐进式披露工具：根据 skillId 动态加载对应领域技能包的完整工程 SOP 与排查经验。',
  inputHint: '{"skillId": string}',
  readonlyTool: true,
  async execute(input) {
    const skillId = typeof input.skillId === 'string' ? input.skillId.trim() : '';
    const skill = getSkillById(skillId);
    if (!skill || !skill.enabled) {
      return {
        found: false,
        availableSkillIds: listSkills()
          .filter(s => s.enabled)
          .map(s => s.id)
      };
    }
    return {
      found: true,
      id: skill.id,
      name: skill.name,
      toolNames: skill.toolNames,
      instructions: skill.instructions
    };
  }
};

export const readWorkflowTextAssetsTool: RegisteredAgentTool = {
  name: 'read_workflow_text_assets',
  label: '读取关联文本与提示词素材',
  description:
    '读取当前工作流在素材池中关联的 .txt / .md 提示词预设、参数说明或报错日志文本内容，用于提示词优化、中英互译或参数注入。',
  inputHint: '{"query"?: string}',
  readonlyTool: true,
  async execute(input, { request }) {
    const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
    let items = Array.isArray(request.workflowTextAssets)
      ? request.workflowTextAssets.map(a => ({
          id: a.id,
          name: a.name,
          assetType: a.assetType,
          content: String(a.content || '').slice(0, 4000)
        }))
      : [];

    if (items.length === 0 && request.workflowId) {
      const repo = getConfiguredWorkspaceRepository();
      if (repo) {
        try {
          const rows = await repo.getWorkflowAssets(request.workflowId);
          for (const row of rows.slice(0, 8)) {
            const nameLower = row.asset.name.toLowerCase();
            const mimeLower = (row.asset.mimeType || '').toLowerCase();
            const isText =
              mimeLower.startsWith('text/') ||
              nameLower.endsWith('.txt') ||
              nameLower.endsWith('.md') ||
              nameLower.endsWith('.csv') ||
              nameLower.endsWith('.yaml') ||
              nameLower.endsWith('.yml');
            if (!isText) continue;
            const disk = await repo.getAssetDiskPath(row.asset.id);
            if (disk && fs.existsSync(disk.filePath)) {
              const text = fs.readFileSync(disk.filePath, 'utf-8').slice(0, 4000);
              items.push({
                id: row.asset.id,
                name: row.asset.name,
                assetType: row.link.assetType,
                content: text
              });
            }
          }
        } catch {
          // Non-fatal fallback
        }
      }
    }

    if (query) {
      const filtered = items.filter(
        a => a.name.toLowerCase().includes(query) || a.content.toLowerCase().includes(query)
      );
      if (filtered.length > 0) items = filtered;
    }

    if (items.length === 0) {
      return {
        available: false,
        count: 0,
        message: '当前工作流未关联 .txt / .md 文本提示词素材。'
      };
    }

    return {
      available: true,
      count: items.length,
      assets: items.slice(0, 6)
    };
  }
};
