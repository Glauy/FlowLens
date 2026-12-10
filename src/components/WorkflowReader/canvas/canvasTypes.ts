/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AssetRecord,
  ComfyGroup,
  ComfyNode,
  ComfyWorkflowRaw,
  WorkflowAssetRecord
} from '../../../types/workflow';
import type { ActiveSubgraphContext } from '../../../hooks/useWorkflowOrganizer';
import type { LiveComfyExecutionState } from '../../../lib/backend/comfyProtocol';
import type { ComfyRunnerController } from '../verify/useLocalComfyRunner';

export interface GraphCanvasProps {
  raw: ComfyWorkflowRaw;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  viewport: { x: number; y: number; zoom: number };
  onUpdatePositions: (positions: Record<string, { x: number; y: number }>, addToHistory?: boolean) => void;
  onUpdateNodeSizes?: (sizes: Record<string, [number, number]>, addToHistory?: boolean) => void;
  onResetNodeSize?: (nodeId: string) => void;
  onToggleNodeCollapsed?: (nodeId: string) => void;
  onCreateGroupFromSelection?: (selectedIds: string[], title?: string, color?: string) => string | null;
  onUpdateGroupTransforms?: (
    nextGroupPositions: Record<string, [number, number, number, number]>,
    nextNodePositions?: Record<string, { x: number; y: number }>,
    addToHistory?: boolean
  ) => void;
  onUpdateGroupMeta?: (groupId: string, patch: { title?: string; color?: string }) => void;
  onFitGroupToMembers?: (groupId: string) => void;
  onDissolveGroup?: (groupId: string) => void;
  onUpdateViewport: (viewport: { x: number; y: number; zoom: number }) => void;
  selectedNodeId: string | null;
  selectedNodeIds: Set<string>;
  onSelectNode: (nodeId: string | null, isMulti?: boolean) => void;
  onSelectMultipleNodes: (nodeIds: Set<string>) => void;
  onOpenNodeDetail: (node: ComfyNode) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  fitTrigger?: number;
  assets?: AssetRecord[];
  workflowAssetLinks?: { link: WorkflowAssetRecord; asset: AssetRecord }[];
  onBindNodeAsset?: (node: ComfyNode) => void;
  comfyRunner?: ComfyRunnerController;
  comfyUiUrl?: string;
  onOpenComfySettings?: () => void;
  focusNodesRequest?: {
    nodeIds: string[];
    seq: number;
    fitGroup?: boolean;
    spotlight?: boolean;
  } | null;
  spotlightNodeIds?: string[] | null;
  onClearSpotlight?: () => void;
  onOpenAgent?: () => void;
  activeSubgraph?: ActiveSubgraphContext | null;
  nativeSubgraphIds?: Set<string>;
  onEnterSubgraph?: (subgraphId: string) => void;
  onExpandSubgraph?: (subgraphId: string) => void;
  onExitSubgraph?: () => void;
  onPackSelectedSubgraph?: () => void;
  viewMode?: 'canvas' | 'guided';
  onChangeViewMode?: (mode: 'canvas' | 'guided') => void;
  isGuidedMode?: boolean;
  liveExecutionState?: LiveComfyExecutionState | null;
}

export interface WireTooltipState {
  x: number;
  y: number;
  link: [number, number | string, number, number | string, number, string];
  originNode: ComfyNode;
  targetNode: ComfyNode;
  originSlotName: string;
  targetSlotName: string;
  type: string;
}

export function computeNodeGraphNeighborhood(
  selectedNodeId: string | null,
  links: ComfyWorkflowRaw['links']
) {
  const upNodes = new Set<string>();
  const downNodes = new Set<string>();
  const activeLinks = new Set<number>();
  const relevantNodes = new Set<string>();

  if (!selectedNodeId) {
    return {
      upstreamNodeIds: upNodes,
      downstreamNodeIds: downNodes,
      activeLinkIds: activeLinks,
      relevantNodeIds: relevantNodes
    };
  }

  relevantNodes.add(selectedNodeId);

  const traverseUp = (currId: string) => {
    links.forEach(([lId, originId, , targetId]) => {
      if (String(targetId) === currId) {
        activeLinks.add(lId);
        const oId = String(originId);
        if (!upNodes.has(oId)) {
          upNodes.add(oId);
          relevantNodes.add(oId);
          traverseUp(oId);
        }
      }
    });
  };

  const traverseDown = (currId: string) => {
    links.forEach(([lId, originId, , targetId]) => {
      if (String(originId) === currId) {
        activeLinks.add(lId);
        const tId = String(targetId);
        if (!downNodes.has(tId)) {
          downNodes.add(tId);
          relevantNodes.add(tId);
          traverseDown(tId);
        }
      }
    });
  };

  traverseUp(selectedNodeId);
  traverseDown(selectedNodeId);

  return {
    upstreamNodeIds: upNodes,
    downstreamNodeIds: downNodes,
    activeLinkIds: activeLinks,
    relevantNodeIds: relevantNodes
  };
}

export function alignSelectedNodes(
  type: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY',
  selectedNodeIds: Set<string>,
  nodePositions: Record<string, { x: number; y: number }>,
  nodeMap: Map<string, ComfyNode>,
  getNodeSize: (node: ComfyNode) => [number, number]
): Record<string, { x: number; y: number }> | null {
  if (selectedNodeIds.size < 2) return null;
  const newPos = { ...nodePositions };
  const nodes = Array.from(selectedNodeIds).map(id => ({
    id,
    node: nodeMap.get(id)!,
    pos: nodePositions[id] || { x: 0, y: 0 }
  }));

  if (type === 'left') {
    const minX = Math.min(...nodes.map(n => n.pos.x));
    nodes.forEach(n => (newPos[n.id] = { ...newPos[n.id], x: minX }));
  } else if (type === 'right') {
    const maxRight = Math.max(...nodes.map(n => n.pos.x + getNodeSize(n.node)[0]));
    nodes.forEach(n => {
      const [w] = getNodeSize(n.node);
      newPos[n.id] = { ...newPos[n.id], x: maxRight - w };
    });
  } else if (type === 'top') {
    const minY = Math.min(...nodes.map(n => n.pos.y));
    nodes.forEach(n => (newPos[n.id] = { ...newPos[n.id], y: minY }));
  } else if (type === 'bottom') {
    const maxBottom = Math.max(...nodes.map(n => n.pos.y + getNodeSize(n.node)[1]));
    nodes.forEach(n => {
      const [, h] = getNodeSize(n.node);
      newPos[n.id] = { ...newPos[n.id], y: maxBottom - h };
    });
  } else if (type === 'centerX') {
    const avgCenter =
      nodes.reduce((acc, n) => acc + (n.pos.x + getNodeSize(n.node)[0] / 2), 0) / nodes.length;
    nodes.forEach(n => {
      const [w] = getNodeSize(n.node);
      newPos[n.id] = { ...newPos[n.id], x: Math.round(avgCenter - w / 2) };
    });
  } else if (type === 'centerY') {
    const avgCenter =
      nodes.reduce((acc, n) => acc + (n.pos.y + getNodeSize(n.node)[1] / 2), 0) / nodes.length;
    nodes.forEach(n => {
      const [, h] = getNodeSize(n.node);
      newPos[n.id] = { ...newPos[n.id], y: Math.round(avgCenter - h / 2) };
    });
  }

  return newPos;
}

export function distributeSelectedNodes(
  axis: 'horizontal' | 'vertical',
  selectedNodeIds: Set<string>,
  nodePositions: Record<string, { x: number; y: number }>,
  nodeMap: Map<string, ComfyNode>
): Record<string, { x: number; y: number }> | null {
  if (selectedNodeIds.size < 3) return null;
  const newPos = { ...nodePositions };
  const nodes = Array.from(selectedNodeIds).map(id => ({
    id,
    node: nodeMap.get(id)!,
    pos: nodePositions[id] || { x: 0, y: 0 }
  }));

  if (axis === 'horizontal') {
    nodes.sort((a, b) => a.pos.x - b.pos.x);
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const step = (last.pos.x - first.pos.x) / (nodes.length - 1);
    nodes.forEach((n, idx) => {
      newPos[n.id] = { ...newPos[n.id], x: Math.round(first.pos.x + step * idx) };
    });
  } else {
    nodes.sort((a, b) => a.pos.y - b.pos.y);
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const step = (last.pos.y - first.pos.y) / (nodes.length - 1);
    nodes.forEach((n, idx) => {
      newPos[n.id] = { ...newPos[n.id], y: Math.round(first.pos.y + step * idx) };
    });
  }

  return newPos;
}
