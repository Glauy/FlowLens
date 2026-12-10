/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import type {
  ComfyGroup,
  ComfyWorkflowRaw,
  SubgraphDefinition
} from '../../types/workflow';
import { loadCanvasSettings } from '../../types/canvasSettings';
import { buildConnectedPortsMap, getEffectiveNodeDimensions } from '../../utils/graphGeometry';

export const GROUP_ACCENT_PALETTE = [
  '#3b82f6', // Cobalt Blue
  '#10b981', // Sage Emerald
  '#8b5cf6', // Amethyst Violet
  '#d97706', // Warm Amber
  '#ec4899', // Rose Coral
  '#0d9488'  // Deep Teal
] as const;

export const MIN_GROUP_WIDTH = 180;
export const MIN_GROUP_HEIGHT = 110;

interface CommitGroupMutationParams {
  nextPositions?: Record<string, { x: number; y: number }>;
  nextNodeSizes?: Record<string, [number, number]>;
  nextCollapsedNodeIds?: string[];
  nextGroupPositions: Record<string, [number, number, number, number]>;
  nextOrganizedGroups: ComfyGroup[] | undefined;
  nextSubgraphs?: SubgraphDefinition[];
  isModified: boolean;
}

interface UseGroupActionsParams {
  raw: ComfyWorkflowRaw | null;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes: Record<string, [number, number]>;
  collapsedNodeIds: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups: ComfyGroup[] | undefined;
  subgraphs: SubgraphDefinition[];
  activeSubgraphId: string | null;
  commitActiveSlotMutation: (params: CommitGroupMutationParams) => void;
  updateGroupLiveState: (params: {
    nextGroupPositions: Record<string, [number, number, number, number]>;
    nextPositions?: Record<string, { x: number; y: number }>;
    nextOrganizedGroups?: ComfyGroup[];
  }) => void;
}

export function materializeEffectiveGroups(
  raw: ComfyWorkflowRaw | null,
  organizedGroups: ComfyGroup[] | undefined,
  groupPositions: Record<string, [number, number, number, number]>
): ComfyGroup[] {
  const source = organizedGroups ?? raw?.groups ?? [];
  return source.map((grp, idx) => {
    const gId = String(grp.id || `group_${idx}`);
    const bounds = groupPositions[gId] || grp.bounding || [0, 0, 400, 300];
    return {
      ...grp,
      id: gId,
      bounding: [
        Math.round(Number(bounds[0]) || 0),
        Math.round(Number(bounds[1]) || 0),
        Math.max(MIN_GROUP_WIDTH, Math.round(Number(bounds[2]) || 400)),
        Math.max(MIN_GROUP_HEIGHT, Math.round(Number(bounds[3]) || 300))
      ]
    };
  });
}

export function getMemberNodeIdsInsideGroup(
  raw: ComfyWorkflowRaw,
  bounds: [number, number, number, number],
  nodePositions: Record<string, { x: number; y: number }>,
  nodeSizes: Record<string, [number, number]>,
  collapsedNodeIds: string[]
): string[] {
  const [gx, gy, gw, gh] = bounds;
  const connectedPorts = buildConnectedPortsMap(raw);
  const hideUnconnected = loadCanvasSettings().hideUnconnectedPorts;
  const collapsedSet = new Set(collapsedNodeIds);
  const memberIds: string[] = [];

  for (const node of raw.nodes || []) {
    const id = String(node.id);
    const pos = nodePositions[id] || {
      x: Array.isArray(node.pos) ? Number(node.pos[0]) || 0 : 0,
      y: Array.isArray(node.pos) ? Number(node.pos[1]) || 0 : 0
    };
    const [nw, nh] = getEffectiveNodeDimensions(node, {
      hideUnconnectedPorts: hideUnconnected,
      connectedPorts: connectedPorts.get(id),
      overrideSize: nodeSizes[id],
      collapsed: collapsedSet.has(id)
    });
    const cx = pos.x + nw / 2;
    const cy = pos.y + nh / 2;
    if (cx >= gx && cx <= gx + gw && cy >= gy && cy <= gy + gh) {
      memberIds.push(id);
    }
  }
  return memberIds;
}

export function useGroupActions({
  raw,
  nodePositions,
  nodeSizes,
  collapsedNodeIds,
  groupPositions,
  organizedGroups,
  subgraphs,
  activeSubgraphId,
  commitActiveSlotMutation,
  updateGroupLiveState
}: UseGroupActionsParams) {
  const createGroupFromNodes = useCallback(
    (selectedIds: string[], title?: string, color?: string): string | null => {
      if (!raw || activeSubgraphId || selectedIds.length === 0) return null;
      const connectedPorts = buildConnectedPortsMap(raw);
      const hideUnconnected = loadCanvasSettings().hideUnconnectedPorts;
      const collapsedSet = new Set(collapsedNodeIds);

      const nodeMap = new Map((raw.nodes || []).map(n => [String(n.id), n]));
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let validCount = 0;

      for (const id of selectedIds) {
        const node = nodeMap.get(String(id));
        if (!node) continue;
        const pos = nodePositions[String(id)] || {
          x: Array.isArray(node.pos) ? Number(node.pos[0]) || 0 : 0,
          y: Array.isArray(node.pos) ? Number(node.pos[1]) || 0 : 0
        };
        const [nw, nh] = getEffectiveNodeDimensions(node, {
          hideUnconnectedPorts: hideUnconnected,
          connectedPorts: connectedPorts.get(String(id)),
          overrideSize: nodeSizes[String(id)],
          collapsed: collapsedSet.has(String(id))
        });
        minX = Math.min(minX, pos.x);
        minY = Math.min(minY, pos.y);
        maxX = Math.max(maxX, pos.x + nw);
        maxY = Math.max(maxY, pos.y + nh);
        validCount++;
      }

      if (validCount === 0 || !Number.isFinite(minX)) return null;

      const padX = 28;
      const padTop = 52;
      const padBottom = 28;
      const gx = Math.round(minX - padX);
      const gy = Math.round(minY - padTop);
      const gw = Math.max(MIN_GROUP_WIDTH, Math.round(maxX - minX + padX * 2));
      const gh = Math.max(MIN_GROUP_HEIGHT, Math.round(maxY - minY + padTop + padBottom));

      const existing = materializeEffectiveGroups(raw, organizedGroups, groupPositions);
      const groupId = `custom_grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const chosenColor = color || GROUP_ACCENT_PALETTE[existing.length % GROUP_ACCENT_PALETTE.length];
      const chosenTitle = (title || '').trim() || `功能分组 ${existing.length + 1}`;

      const newGroup: ComfyGroup = {
        id: groupId,
        title: chosenTitle,
        color: chosenColor,
        font_size: 14,
        bounding: [gx, gy, gw, gh]
      };

      const nextGroupPositions: Record<string, [number, number, number, number]> = {
        ...groupPositions
      };
      existing.forEach((g, idx) => {
        const key = String(g.id || `group_${idx}`);
        nextGroupPositions[key] = g.bounding;
      });
      nextGroupPositions[groupId] = [gx, gy, gw, gh];

      commitActiveSlotMutation({
        nextGroupPositions,
        nextOrganizedGroups: [...existing, newGroup],
        nextSubgraphs: subgraphs,
        isModified: true
      });

      return groupId;
    },
    [
      raw,
      activeSubgraphId,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      organizedGroups,
      groupPositions,
      subgraphs,
      commitActiveSlotMutation
    ]
  );

  const updateGroupTransforms = useCallback(
    (
      nextGroupPositions: Record<string, [number, number, number, number]>,
      nextNodePositions?: Record<string, { x: number; y: number }>,
      addToHistory: boolean = false
    ) => {
      if (activeSubgraphId) return;

      if (!addToHistory) {
        updateGroupLiveState({
          nextGroupPositions,
          nextPositions: nextNodePositions
        });
        return;
      }

      const existing = materializeEffectiveGroups(raw, organizedGroups, nextGroupPositions);
      const syncedGroups = existing.map((grp, idx) => {
        const gId = String(grp.id || `group_${idx}`);
        const bounds = nextGroupPositions[gId] || grp.bounding;
        return {
          ...grp,
          id: gId,
          bounding: bounds
        };
      });

      commitActiveSlotMutation({
        nextPositions: nextNodePositions ?? nodePositions,
        nextGroupPositions,
        nextOrganizedGroups: syncedGroups,
        isModified: true
      });
    },
    [
      raw,
      activeSubgraphId,
      organizedGroups,
      nodePositions,
      commitActiveSlotMutation,
      updateGroupLiveState
    ]
  );

  const updateGroupMeta = useCallback(
    (groupId: string, patch: { title?: string; color?: string }) => {
      if (!raw || activeSubgraphId) return;
      const existing = materializeEffectiveGroups(raw, organizedGroups, groupPositions);
      let changed = false;
      const nextGroups = existing.map(grp => {
        if (String(grp.id) !== groupId) return grp;
        changed = true;
        return {
          ...grp,
          title: patch.title !== undefined ? patch.title.trim() || grp.title : grp.title,
          color: patch.color !== undefined ? patch.color : grp.color
        };
      });
      if (!changed) return;

      const nextGroupPositions: Record<string, [number, number, number, number]> = {
        ...groupPositions
      };
      nextGroups.forEach(g => {
        if (g.id) nextGroupPositions[String(g.id)] = g.bounding;
      });

      commitActiveSlotMutation({
        nextGroupPositions,
        nextOrganizedGroups: nextGroups,
        isModified: true
      });
    },
    [raw, activeSubgraphId, organizedGroups, groupPositions, commitActiveSlotMutation]
  );

  const fitGroupToMembers = useCallback(
    (groupId: string) => {
      if (!raw || activeSubgraphId) return;
      const existing = materializeEffectiveGroups(raw, organizedGroups, groupPositions);
      const target = existing.find(g => String(g.id) === groupId);
      if (!target) return;

      const memberIds = getMemberNodeIdsInsideGroup(
        raw,
        target.bounding,
        nodePositions,
        nodeSizes,
        collapsedNodeIds
      );
      if (memberIds.length === 0) return;

      const connectedPorts = buildConnectedPortsMap(raw);
      const hideUnconnected = loadCanvasSettings().hideUnconnectedPorts;
      const collapsedSet = new Set(collapsedNodeIds);
      const nodeMap = new Map((raw.nodes || []).map(n => [String(n.id), n]));

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const id of memberIds) {
        const node = nodeMap.get(id);
        if (!node) continue;
        const pos = nodePositions[id] || { x: 0, y: 0 };
        const [nw, nh] = getEffectiveNodeDimensions(node, {
          hideUnconnectedPorts: hideUnconnected,
          connectedPorts: connectedPorts.get(id),
          overrideSize: nodeSizes[id],
          collapsed: collapsedSet.has(id)
        });
        minX = Math.min(minX, pos.x);
        minY = Math.min(minY, pos.y);
        maxX = Math.max(maxX, pos.x + nw);
        maxY = Math.max(maxY, pos.y + nh);
      }
      if (!Number.isFinite(minX)) return;

      const nextBounds: [number, number, number, number] = [
        Math.round(minX - 28),
        Math.round(minY - 52),
        Math.max(MIN_GROUP_WIDTH, Math.round(maxX - minX + 56)),
        Math.max(MIN_GROUP_HEIGHT, Math.round(maxY - minY + 80))
      ];

      const nextGroupPositions: Record<string, [number, number, number, number]> = {
        ...groupPositions,
        [groupId]: nextBounds
      };
      const nextGroups = existing.map(g =>
        String(g.id) === groupId ? { ...g, bounding: nextBounds } : g
      );

      commitActiveSlotMutation({
        nextGroupPositions,
        nextOrganizedGroups: nextGroups,
        isModified: true
      });
    },
    [
      raw,
      activeSubgraphId,
      organizedGroups,
      groupPositions,
      nodePositions,
      nodeSizes,
      collapsedNodeIds,
      commitActiveSlotMutation
    ]
  );

  const dissolveGroup = useCallback(
    (groupId: string) => {
      if (!raw || activeSubgraphId) return;
      const existing = materializeEffectiveGroups(raw, organizedGroups, groupPositions);
      const nextGroups = existing.filter(g => String(g.id) !== groupId);
      if (nextGroups.length === existing.length) return;

      const nextGroupPositions: Record<string, [number, number, number, number]> = {
        ...groupPositions
      };
      delete nextGroupPositions[groupId];

      commitActiveSlotMutation({
        nextGroupPositions,
        nextOrganizedGroups: nextGroups,
        isModified: true
      });
    },
    [raw, activeSubgraphId, organizedGroups, groupPositions, commitActiveSlotMutation]
  );

  return {
    createGroupFromNodes,
    updateGroupTransforms,
    updateGroupMeta,
    fitGroupToMembers,
    dissolveGroup
  };
}
