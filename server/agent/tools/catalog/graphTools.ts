/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentToolContext } from '../../types.ts';
import type { RegisteredAgentTool } from './toolTypes.ts';

export const inspectWorkflowSummaryTool: RegisteredAgentTool = {
  name: 'inspect_workflow_graph',
  label: '扫描工作流/工作区摘要',
  description: '读取当前画布拓扑快照或全局工作区统计，返回节点规模、输入槽位、采样器与输出节点概览。',
  inputHint: '{}（无需参数）',
  readonlyTool: true,
  async execute(_input, ctx: AgentToolContext) {
    const snap = ctx.request.snapshot;
    if (!snap) {
      return {
        hasWorkflow: false,
        workflowCount: ctx.request.workspaceCatalog?.workflows.length || 0,
        assetCount: ctx.request.workspaceCatalog?.assets.length || 0,
        workflowNames: (ctx.request.workspaceCatalog?.workflows || []).slice(0, 15).map(w => ({
          id: w.id,
          name: w.name,
          modelInfo: w.modelInfo,
          nodeCount: w.nodeCount
        }))
      };
    }

    const inputNodes = snap.nodes.filter(n =>
      /loadimage|loadaudio|loadvideo|vhs_load/i.test(n.type)
    );
    const samplerNodes = snap.nodes.filter(n => /sampler/i.test(n.type));
    const outputNodes = snap.nodes.filter(n =>
      /saveimage|previewimage|vhs_videocombine|saveaudio/i.test(n.type)
    );

    return {
      hasWorkflow: true,
      workflowName: snap.workflowName,
      modelInfo: snap.modelInfo,
      nodeCount: snap.nodeCount,
      linkCount: snap.linkCount,
      inputNodes: inputNodes.map(n => ({ id: n.id, type: n.type, title: n.title })),
      samplerNodes: samplerNodes.map(n => ({
        id: n.id,
        type: n.type,
        params: n.summaryParams
      })),
      outputNodes: outputNodes.map(n => ({ id: n.id, type: n.type, title: n.title }))
    };
  }
};

export const inspectNodeNeighborhoodTool: RegisteredAgentTool = {
  name: 'inspect_node_neighborhood',
  label: '溯源节点上下游与参数',
  description: '按节点 ID 或类型关键词查询当前画布节点的具体参数、上游输入来源与下游输出目标。',
  inputHint: '{"nodeId"?: string, "typeKeyword"?: string}',
  readonlyTool: true,
  async execute(input, ctx: AgentToolContext) {
    const snap = ctx.request.snapshot;
    if (!snap) {
      return { available: false, message: '当前未打开工作流画布。' };
    }

    const nodeId = typeof input.nodeId === 'string' ? input.nodeId.trim() : '';
    const typeKeyword =
      typeof input.typeKeyword === 'string' ? input.typeKeyword.trim().toLowerCase() : '';

    const targets = snap.nodes
      .filter(n => {
        if (nodeId && String(n.id) === nodeId) return true;
        if (
          typeKeyword &&
          ((n.type || '').toLowerCase().includes(typeKeyword) ||
            (n.title || '').toLowerCase().includes(typeKeyword))
        ) {
          return true;
        }
        return false;
      })
      .slice(0, 8);

    const nodeMap = new Map(snap.nodes.map(n => [String(n.id), n]));
    const rawNodeMap = new Map(
      (ctx.request.activeRawWorkflow?.nodes || []).map(n => [String(n.id), n])
    );

    return {
      matchedCount: targets.length,
      nodes: targets.map(n => {
        const id = String(n.id);
        const rawNode = rawNodeMap.get(id);
        const indexedWidgets = Array.isArray(rawNode?.widgets_values)
          ? rawNode!.widgets_values.slice(0, 16).map((val, idx) => ({
              widgetIndex: idx,
              value:
                typeof val === 'string' && val.length > 320
                  ? `${val.slice(0, 320)}...`
                  : val
            }))
          : undefined;
        const upstream = snap.links
          .filter(l => l.targetId === id)
          .map(l => ({
            fromId: l.originId,
            fromType: nodeMap.get(l.originId)?.type || 'unknown',
            dataType: l.dataType,
            targetSlot: l.targetSlot
          }));
        const downstream = snap.links
          .filter(l => l.originId === id)
          .map(l => ({
            toId: l.targetId,
            toType: nodeMap.get(l.targetId)?.type || 'unknown',
            dataType: l.dataType,
            originSlot: l.originSlot
          }));
        return {
          id,
          type: n.type,
          title: n.title,
          summaryParams: n.summaryParams,
          ...(indexedWidgets ? { indexedWidgets } : {}),
          unconnectedInputs: n.unconnectedInputs || [],
          upstream,
          downstream
        };
      })
    };
  }
};

export const inspectPromptNodesTool: RegisteredAgentTool = {
  name: 'inspect_prompt_nodes',
  label: '读取正反向提示词节点与槽位坐标',
  description:
    '扫描当前画布所有正/反向提示词编码节点（CLIPTextEncode / Flux / Qwen 等），返回精确 nodeId、widgetIndex 与当前提示词文本，便于精准优化或发起参数改写提案。',
  inputHint: '{}（需处于工作流画布上下文）',
  readonlyTool: true,
  async execute(_input, ctx: AgentToolContext) {
    const raw = ctx.request.activeRawWorkflow;
    const snap = ctx.request.snapshot;
    if (!raw && !snap) {
      return { available: false, message: '当前未打开工作流画布。' };
    }

    const linkList = snap?.links || [];
    const promptNodes: {
      nodeId: string;
      type: string;
      title: string;
      roleGuess: 'positive' | 'negative' | 'text';
      widgetIndex: number;
      currentText: string;
    }[] = [];

    if (raw?.nodes) {
      for (const node of raw.nodes) {
        const typeStr = String(node.type || '');
        const titleStr = String(node.title || node.type || '');
        const isPromptType =
          /cliptextencode|textencode|prompt|stringliteral|showtext|textmultiline|conditioning.*text/i.test(
            typeStr
          ) || /prompt|提示词|positive|negative|正向|负向/i.test(titleStr);
        if (!isPromptType) continue;
        if (!Array.isArray(node.widgets_values)) continue;

        const strIdx = node.widgets_values.findIndex(v => typeof v === 'string');
        if (strIdx < 0) continue;

        const id = String(node.id);
        const outgoingSlots = linkList
          .filter(l => l.originId === id)
          .map(l => `${l.targetSlot}`.toLowerCase());
        const lowerTitle = titleStr.toLowerCase();
        const roleGuess: 'positive' | 'negative' | 'text' =
          lowerTitle.includes('neg') ||
          lowerTitle.includes('负') ||
          outgoingSlots.some(s => s.includes('neg'))
            ? 'negative'
            : lowerTitle.includes('pos') ||
                lowerTitle.includes('正') ||
                outgoingSlots.some(s => s.includes('pos'))
              ? 'positive'
              : 'text';

        promptNodes.push({
          nodeId: id,
          type: typeStr,
          title: titleStr,
          roleGuess,
          widgetIndex: strIdx,
          currentText: String(node.widgets_values[strIdx] || '').slice(0, 1200)
        });
      }
    }

    return {
      available: true,
      modelInfo: snap?.modelInfo || 'Universal',
      promptNodeCount: promptNodes.length,
      promptNodes
    };
  }
};
