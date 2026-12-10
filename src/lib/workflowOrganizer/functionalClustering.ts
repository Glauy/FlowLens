/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../types/workflow';
import { SemanticGroupAssignment, SemanticStageId } from './organizerTypes';
import { classifyAndGroupWorkflow } from './nodeTaxonomyRules';
import { CAPABILITY_META } from './clustering/capabilityDetector';
import {
  buildFunctionalGraphTopology,
  discoverPassHubs,
  propagateHubOwnership
} from './clustering/hubReachability';

interface RawFunctionalBucket {
  idSuffix: string;
  baseLabel: string;
  stage: SemanticStageId;
  color: string;
  nodeIds: string[];
  sortRank: number;
}

/**
 * Classifies and partitions a ComfyUI workflow into Subgraph-like Functional Sub-Pipelines.
 */
export function classifyAndGroupFunctionalModules(raw: ComfyWorkflowRaw): {
  assignments: SemanticGroupAssignment[];
} {
  const ctx = buildFunctionalGraphTopology(raw);
  if (ctx.nodes.length === 0) return { assignments: [] };

  const { hubs, nodeToHub } = discoverPassHubs(ctx);
  if (hubs.length === 0) {
    return { assignments: classifyAndGroupWorkflow(raw).assignments };
  }

  const {
    sharedBaseIds,
    sharedConditionIds,
    finalOutputIds,
    utilityIds,
    multiHubOutputsExist
  } = propagateHubOwnership(ctx, hubs, nodeToHub);

  const activeHubs = hubs.filter(h => h.memberIds.size > 0);
  if (sharedConditionIds.length > 0 && (sharedBaseIds.length > 0 || sharedConditionIds.length === 1)) {
    sharedBaseIds.push(...sharedConditionIds);
    sharedConditionIds.length = 0;
  }

  const avgRank = (ids: string[]): number =>
    ids.length === 0 ? 0 : ids.reduce((s, id) => s + (ctx.rank.get(id) || 0), 0) / ids.length;

  const maxRank = (ids: string[]): number =>
    ids.length === 0 ? 0 : ids.reduce((m, id) => Math.max(m, ctx.rank.get(id) || 0), 0);

  const buckets: RawFunctionalBucket[] = [];

  if (sharedBaseIds.length > 0) {
    buckets.push({
      idSuffix: 'shared_base',
      baseLabel: activeHubs.length > 1 ? '模型加载与素材准备' : '基础模型与素材准备',
      stage: 'loaders',
      color: 'var(--color-primary-text)',
      nodeIds: sharedBaseIds,
      sortRank: -100 + avgRank(sharedBaseIds)
    });
  }

  if (sharedConditionIds.length > 0) {
    buckets.push({
      idSuffix: 'shared_cond',
      baseLabel: '共享提示词与条件',
      stage: 'conditioning',
      color: 'var(--color-status-warning-text)',
      nodeIds: sharedConditionIds,
      sortRank: avgRank(sharedConditionIds)
    });
  }

  activeHubs.forEach(hub => {
    const members = Array.from(hub.memberIds);
    if (members.length === 0) return;
    const meta = CAPABILITY_META[hub.capability];
    const seeds = Array.from(hub.seedIds);

    buckets.push({
      idSuffix: `module_${hub.id}_${hub.capability}`,
      baseLabel: meta.label,
      stage: meta.stage,
      color: meta.color,
      nodeIds: members,
      sortRank: maxRank(seeds) + avgRank(seeds) * 0.01
    });
  });

  if (finalOutputIds.length > 0) {
    buckets.push({
      idSuffix: 'outputs',
      baseLabel: multiHubOutputsExist ? '成果对比与最终输出' : '成果预览与导出',
      stage: 'output',
      color: 'var(--color-status-success-text)',
      nodeIds: finalOutputIds,
      sortRank: 100000 + avgRank(finalOutputIds)
    });
  }

  if (buckets.length > 2) {
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (buckets[i].nodeIds.length === 1 && buckets[i].idSuffix !== 'outputs') {
        const loneId = buckets[i].nodeIds[0];
        let targetBucketIdx = -1;
        for (const nbr of [...(ctx.adjOut.get(loneId) || []), ...(ctx.adjIn.get(loneId) || [])]) {
          const foundIdx = buckets.findIndex((b, bIdx) => bIdx !== i && b.nodeIds.includes(nbr));
          if (foundIdx !== -1) {
            targetBucketIdx = foundIdx;
            break;
          }
        }
        if (targetBucketIdx !== -1) {
          buckets[targetBucketIdx].nodeIds.push(loneId);
          buckets.splice(i, 1);
        }
      }
    }
  }

  buckets.sort((a, b) => a.sortRank - b.sortRank);

  const finalLabelCount = new Map<string, number>();
  buckets.forEach(b => finalLabelCount.set(b.baseLabel, (finalLabelCount.get(b.baseLabel) || 0) + 1));
  const finalLabelCursor = new Map<string, number>();

  const assignments: SemanticGroupAssignment[] = buckets.map((b, idx) => {
    const order = idx + 1;
    const prefix = String(order).padStart(2, '0');
    const totalSame = finalLabelCount.get(b.baseLabel) || 1;
    const cur = (finalLabelCursor.get(b.baseLabel) || 0) + 1;
    finalLabelCursor.set(b.baseLabel, cur);
    const displayLabel = totalSame > 1 ? `${b.baseLabel} #${cur}` : b.baseLabel;
    return {
      groupId: `func_${b.idSuffix}`,
      title: `${prefix} · ${displayLabel}`,
      stage: b.stage,
      order,
      color: b.color,
      nodeIds: b.nodeIds
    };
  });

  if (utilityIds.length > 0) {
    assignments.push({
      groupId: 'func_utility',
      title: '独立注释与孤立节点',
      stage: 'utility',
      order: 0,
      color: 'var(--color-text-muted)',
      nodeIds: utilityIds
    });
  }

  return { assignments };
}
