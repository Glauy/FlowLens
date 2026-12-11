/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyWorkflowRaw, WorkflowRecord } from '../../../../../../src/types/workflow.ts';
import { extractMetadata } from '../../../../../../src/lib/parser.ts';
import { extractControlSurfaceAndDependencies } from '../../../../../../src/lib/backend/comfyWorkflowAnalyzer.ts';
import type {
  ServerPeerWorkflowPayload,
  WorkflowAssistRequest,
  WorkflowGraphSnapshot
} from '../../../../../../src/lib/backend/protocol.ts';

export function buildWorkflowAnalysisReport(
  raw: ComfyWorkflowRaw,
  snapshot: WorkflowGraphSnapshot,
  workflowName: string,
  modelInfo: string
): {
  markdownNote: string;
  suggestedTags: { category: string; name: string }[];
} {
  const { suggestedTags } = extractMetadata(raw);
  const surface = extractControlSurfaceAndDependencies(raw, modelInfo);

  const connectedIds = new Set<string>();
  for (const link of snapshot.links) {
    connectedIds.add(link.originId);
    connectedIds.add(link.targetId);
  }
  const orphanNodes = snapshot.nodes.filter(n => !connectedIds.has(n.id));
  const samplerLine = surface.samplerMetrics.steps
    ? `${surface.samplerMetrics.steps} 步 · CFG ${surface.samplerMetrics.cfg ?? '-'} · ${surface.samplerMetrics.samplerName || '-'} / ${surface.samplerMetrics.scheduler || '-'}`
    : '自定义采样调度';

  const markdownNote = [
    `## 工作流工程档案：${workflowName}`,
    '',
    `- **模型架构**：${surface.modelFamily}${surface.quantization ? ` · ${surface.quantization}` : ''}`,
    `- **预估显存需求**：${surface.estimatedVramTier}`,
    `- **拓扑规模**：${snapshot.nodeCount} 节点 / ${snapshot.linkCount} 连线`,
    surface.dependencies.length > 0
      ? `- **依赖权重清单**：${surface.dependencies.map(d => `\`${d.fileName}\` (${d.role})`).join('、')}`
      : null,
    `- **默认采样策略**：${samplerLine}`,
    orphanNodes.length > 0
      ? `- **孤立节点提醒**：${orphanNodes.map(n => `\`#${n.id} ${n.title || n.type}\``).join('、')}`
      : '- **拓扑健康度**：全链路连线完整'
  ]
    .filter(Boolean)
    .join('\n');

  const tagProposals = suggestedTags.map(t => ({
    category: t.categoryKey,
    name: t.tagName
  }));

  return { markdownNote, suggestedTags: tagProposals };
}

export function buildPeerRecord(peer: ServerPeerWorkflowPayload): WorkflowRecord {
  const { meta } = extractMetadata(peer.raw);
  return {
    id: peer.id,
    name: peer.name,
    description: '',
    modelInfo: peer.modelInfo,
    fingerprint: peer.id,
    extractedMeta: meta,
    rawJson: JSON.stringify(peer.raw),
    nodeCount: peer.nodeCount,
    linkCount: peer.linkCount,
    isFavorite: false,
    createdAt: 0,
    updatedAt: 0
  };
}

export function findPeerPayload(
  request: WorkflowAssistRequest,
  wfId?: string
): ServerPeerWorkflowPayload | null {
  if (!wfId) return null;
  const fromPeers = request.peerWorkflows?.find(p => p.id === wfId);
  if (fromPeers) return fromPeers;
  if (wfId === request.workflowId && request.activeRawWorkflow) {
    const wfRef = request.workspaceCatalog?.workflows.find(w => w.id === wfId);
    return {
      id: wfId,
      name: wfRef?.name || request.snapshot?.workflowName || '当前工作流',
      modelInfo: wfRef?.modelInfo || request.snapshot?.modelInfo || 'Universal',
      nodeCount: request.snapshot?.nodeCount ?? request.activeRawWorkflow.nodes?.length ?? 0,
      linkCount: request.snapshot?.linkCount ?? request.activeRawWorkflow.links?.length ?? 0,
      raw: request.activeRawWorkflow,
      hasNote: wfRef?.hasCustomNote,
      linkedAssetCount: wfRef?.linkedAssetIds.length ?? 0
    };
  }
  return null;
}
