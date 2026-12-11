/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../types/workflow';
import {
  CompactWorkflowRef,
  ServerPeerWorkflowPayload,
  WorkflowAssistTaskType,
  WorkspaceCatalogSummary
} from '../../lib/backend';
import { StorageService } from '../../lib/storage';

const MAX_PEER_JSON_BUDGET_BYTES = 4 * 1024 * 1024;

const parsedInputNodesCache = new Map<
  string,
  { updatedAt: number; inputNodes: { id: string; type: string; title?: string }[] }
>();

export async function buildWorkspaceCatalogPayload(
  activeView: 'library' | 'assets' | 'starred' | 'canvas',
  activeWorkflowId?: string
): Promise<WorkspaceCatalogSummary> {
  await StorageService.initialize();
  const [workflows, assets, categories, allLinks] = await Promise.all([
    StorageService.getAllWorkflowSummaries(),
    StorageService.getAllAssetSummaries(),
    StorageService.getAllCategories(),
    StorageService.getAllWorkflowAssetLinks()
  ]);

  const wfRefs: CompactWorkflowRef[] = await Promise.all(
    workflows.map(async wf => {
      const [wfTags, note] = await Promise.all([
        StorageService.getWorkflowTags(wf.id),
        StorageService.getWorkflowNote(wf.id)
      ]);
      let inputNodes: { id: string; type: string; title?: string }[] = [];
      const cached = parsedInputNodesCache.get(wf.id);
      if (cached && cached.updatedAt === wf.updatedAt) {
        inputNodes = cached.inputNodes;
      } else {
        if (wf.topologyDigest?.nodes) {
          inputNodes = wf.topologyDigest.nodes
            .filter(n =>
              /loadimage|loadaudio|loadvideo|vhs_load|previewimage/.test(
                (n.type || '').toLowerCase()
              )
            )
            .map(n => ({ id: String(n.id), type: n.type, title: n.title }));
        } else if (wf.rawJson) {
          try {
            const parsed = JSON.parse(wf.rawJson) as ComfyWorkflowRaw;
            inputNodes = (parsed.nodes || [])
              .filter(n =>
                /loadimage|loadaudio|loadvideo|vhs_load|previewimage/.test(
                  (n.type || '').toLowerCase()
                )
              )
              .map(n => ({ id: String(n.id), type: n.type, title: n.title }));
          } catch {
            inputNodes = [];
          }
        }
        parsedInputNodesCache.set(wf.id, { updatedAt: wf.updatedAt, inputNodes });
      }

      const hasCustomNote =
        Boolean(note) &&
        note.trim().length >= 80 &&
        !note.includes('在此记录您的第一印象');

      return {
        id: wf.id,
        name: wf.name,
        modelInfo: wf.modelInfo,
        description: wf.description,
        nodeCount: wf.nodeCount,
        linkCount: wf.linkCount,
        isFavorite: wf.isFavorite,
        tags: wfTags.map(t => t.tag.name),
        linkedAssetIds: allLinks.filter(l => l.workflowId === wf.id).map(l => l.assetId),
        hasCustomNote,
        inputNodes
      };
    })
  );

  return {
    activeView,
    activeWorkflowId,
    workflows: wfRefs,
    assets: assets.map(a => ({
      id: a.id,
      name: a.name,
      type: a.type,
      mimeType: a.mimeType
    })),
    availableCategories: categories.map(c => ({
      id: c.id,
      key: c.key,
      name: c.name
    }))
  };
}

export async function buildPeerWorkflowsPayload(
  taskType: WorkflowAssistTaskType,
  userIntent: string,
  hasActiveWorkflow: boolean,
  targetWorkflowIds?: string[]
): Promise<ServerPeerWorkflowPayload[] | undefined> {
  const hasExplicitTargets = Boolean(targetWorkflowIds && targetWorkflowIds.length > 0);
  const intentNeedsComparePeers = /对比|比较|差异|diff/i.test(userIntent);
  const intentNeedsDeepPeers =
    /对比|比较|差异|diff|巡检|体检|审计|匹配|推荐|挂载|绑定|素材|相似/i.test(userIntent);
  const needsPeers =
    hasExplicitTargets ||
    taskType === 'compare_workflows' ||
    taskType === 'audit_library' ||
    taskType === 'match_workflow' ||
    taskType === 'link_asset' ||
    (taskType === 'product_command' &&
      (hasActiveWorkflow ? intentNeedsComparePeers : intentNeedsDeepPeers));
  if (!needsPeers) return undefined;

  await StorageService.initialize();
  const [summaries, allLinks] = await Promise.all([
    StorageService.getAllWorkflowSummaries(),
    StorageService.getAllWorkflowAssetLinks()
  ]);

  const targetSet = hasExplicitTargets ? new Set(targetWorkflowIds) : null;
  const candidateSummaries = targetSet
    ? summaries.filter(wf => targetSet.has(wf.id))
    : summaries.slice(0, 12);

  const candidateRecords = (
    await Promise.all(candidateSummaries.map(s => StorageService.getWorkflowById(s.id)))
  ).filter((w): w is NonNullable<typeof w> => Boolean(w));

  const peers: ServerPeerWorkflowPayload[] = [];
  let totalBytes = 0;

  for (const wf of candidateRecords) {
    const rawBytes = (wf.rawJson || '').length;
    if (peers.length > 0 && totalBytes + rawBytes > MAX_PEER_JSON_BUDGET_BYTES) {
      break;
    }
    const note = await StorageService.getWorkflowNote(wf.id);
    const hasNote =
      Boolean(note) &&
      note.trim().length >= 80 &&
      !note.includes('在此记录您的第一印象');
    try {
      const raw = JSON.parse(wf.rawJson) as ComfyWorkflowRaw;
      peers.push({
        id: wf.id,
        name: wf.name,
        modelInfo: wf.modelInfo,
        nodeCount: wf.nodeCount,
        linkCount: wf.linkCount,
        raw,
        hasNote,
        linkedAssetCount: allLinks.filter(l => l.workflowId === wf.id).length
      });
      totalBytes += rawBytes;
    } catch {
      // Skip corrupt workflow JSON cleanly
    }
  }

  return peers.length > 0 ? peers : undefined;
}
