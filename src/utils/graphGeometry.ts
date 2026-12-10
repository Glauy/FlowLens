/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComfyNode,
  ComfyNodeInput,
  ComfyNodeOutput,
  ComfyWorkflowRaw,
  getNodeDimensions
} from '../types/workflow';
import { WireStyle } from '../types/canvasSettings';
import { isNodeBindable } from './nodeCandidateUtils';

export interface NodeConnectedPorts {
  inputs: Set<number>;
  outputs: Set<number>;
}

export type ConnectedPortsMap = Map<string, NodeConnectedPorts>;

/**
 * Exact deterministic dimensions for node DOM structure and SVG port anchoring.
 * Matches NodeView.tsx 1:1 down to the pixel.
 */
export const GRAPH_GEOMETRY = {
  HEADER_HEIGHT: 32, // h-8
  PORTS_TOP_PADDING: 8, // pt-2
  SLOT_ROW_HEIGHT: 24, // h-6
  SLOT_CIRCLE_DIAMETER: 12, // w-3 h-3
  REROUTE_WIDTH: 80,
  REROUTE_HEIGHT: 36,
  COLLAPSED_HEIGHT: 34
} as const;

export const NODE_SIZE_CONSTRAINTS = {
  MIN_WIDTH: 200,
  MAX_WIDTH: 760,
  MIN_HEIGHT: 68,
  MAX_HEIGHT: 960,
  SUBGRAPH_MIN_WIDTH: 276,
  SUBGRAPH_MIN_HEIGHT: 132
} as const;

export interface NodeSizeBounds {
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
}

export interface NodeDimensionOptions {
  hideUnconnectedPorts?: boolean;
  connectedPorts?: NodeConnectedPorts;
  hasMatchedAsset?: boolean;
  overrideSize?: [number, number];
  collapsed?: boolean;
}

/**
 * Builds a deterministic lookup map of actually wired input/output slot indices per node ID from raw.links.
 */
export function buildConnectedPortsMap(
  raw?: Pick<ComfyWorkflowRaw, 'links'> | null
): ConnectedPortsMap {
  const map: ConnectedPortsMap = new Map();
  if (!raw?.links) return map;

  const ensure = (nodeId: string): NodeConnectedPorts => {
    let entry = map.get(nodeId);
    if (!entry) {
      entry = { inputs: new Set<number>(), outputs: new Set<number>() };
      map.set(nodeId, entry);
    }
    return entry;
  };

  for (const link of raw.links) {
    const [, originId, originSlot, targetId, targetSlot] = link;
    ensure(String(originId)).outputs.add(Number(originSlot));
    ensure(String(targetId)).inputs.add(Number(targetSlot));
  }

  return map;
}

export function isInputSlotConnected(
  slotIndex: number,
  input: ComfyNodeInput,
  connectedInputs?: Set<number>
): boolean {
  if (connectedInputs) return connectedInputs.has(slotIndex);
  return input.link !== null && input.link !== undefined;
}

export function isOutputSlotConnected(
  slotIndex: number,
  output: ComfyNodeOutput,
  connectedOutputs?: Set<number>
): boolean {
  if (connectedOutputs) return connectedOutputs.has(slotIndex);
  return Array.isArray(output.links) && output.links.length > 0;
}

export interface VisibleNodePorts {
  visibleInputs: { port: ComfyNodeInput; rawIndex: number }[];
  visibleOutputs: { port: ComfyNodeOutput; rawIndex: number }[];
  hiddenInputCount: number;
  hiddenOutputCount: number;
}

/**
 * Returns visible inputs/outputs preserving original raw slot indices for wire tracing.
 */
export function getVisibleNodePorts(
  node: ComfyNode,
  hideUnconnectedPorts: boolean,
  connectedPorts?: NodeConnectedPorts
): VisibleNodePorts {
  const inputs = node.inputs || [];
  const outputs = node.outputs || [];

  if (!hideUnconnectedPorts || node.type === 'Reroute') {
    return {
      visibleInputs: inputs.map((port, rawIndex) => ({ port, rawIndex })),
      visibleOutputs: outputs.map((port, rawIndex) => ({ port, rawIndex })),
      hiddenInputCount: 0,
      hiddenOutputCount: 0
    };
  }

  const visibleInputs: { port: ComfyNodeInput; rawIndex: number }[] = [];
  inputs.forEach((port, rawIndex) => {
    if (isInputSlotConnected(rawIndex, port, connectedPorts?.inputs)) {
      visibleInputs.push({ port, rawIndex });
    }
  });

  const visibleOutputs: { port: ComfyNodeOutput; rawIndex: number }[] = [];
  outputs.forEach((port, rawIndex) => {
    if (isOutputSlotConnected(rawIndex, port, connectedPorts?.outputs)) {
      visibleOutputs.push({ port, rawIndex });
    }
  });

  return {
    visibleInputs,
    visibleOutputs,
    hiddenInputCount: inputs.length - visibleInputs.length,
    hiddenOutputCount: outputs.length - visibleOutputs.length
  };
}

/**
 * Maps a raw ComfyUI slot index to its 0-based visual row index when unconnected ports are hidden.
 */
export function getVisibleSlotIndex(
  node: ComfyNode,
  rawSlotIndex: number,
  isInput: boolean,
  hideUnconnectedPorts: boolean,
  connectedPorts?: NodeConnectedPorts
): number {
  const idx = Number(rawSlotIndex) || 0;
  if (!hideUnconnectedPorts || node.type === 'Reroute') {
    return idx;
  }

  if (isInput) {
    const inputs = node.inputs || [];
    let visualIdx = 0;
    const limit = Math.min(idx, inputs.length);
    for (let i = 0; i < limit; i++) {
      if (isInputSlotConnected(i, inputs[i], connectedPorts?.inputs)) {
        visualIdx++;
      }
    }
    return visualIdx;
  } else {
    const outputs = node.outputs || [];
    let visualIdx = 0;
    const limit = Math.min(idx, outputs.length);
    for (let i = 0; i < limit; i++) {
      if (isOutputSlotConnected(i, outputs[i], connectedPorts?.outputs)) {
        visualIdx++;
      }
    }
    return visualIdx;
  }
}

/**
 * Computes content-aware safe min/max resize bounds for a node so ports and core widgets
 * never get clipped or overlapped during manual resizing.
 */
export function computeNodeSizeBounds(
  node: ComfyNode,
  options?: Pick<NodeDimensionOptions, 'hideUnconnectedPorts' | 'connectedPorts'>
): NodeSizeBounds {
  if (node.type === 'Reroute') {
    return {
      minWidth: GRAPH_GEOMETRY.REROUTE_WIDTH,
      maxWidth: GRAPH_GEOMETRY.REROUTE_WIDTH,
      minHeight: GRAPH_GEOMETRY.REROUTE_HEIGHT,
      maxHeight: GRAPH_GEOMETRY.REROUTE_HEIGHT
    };
  }

  const hideUnconnected = options?.hideUnconnectedPorts ?? false;
  const { visibleInputs, visibleOutputs } = getVisibleNodePorts(
    node,
    hideUnconnected,
    options?.connectedPorts
  );

  const longestIn = visibleInputs.reduce(
    (max, item) => Math.max(max, (item.port.name || '').length),
    0
  );
  const longestOut = visibleOutputs.reduce(
    (max, item) => Math.max(max, (item.port.name || '').length),
    0
  );
  const portPairCharBudget = longestIn + longestOut;
  const estimatedPortMinWidth =
    portPairCharBudget > 0 ? Math.min(340, Math.round(portPairCharBudget * 6.2 + 56)) : 0;

  const isSubgraphNode = node.type === 'Subgraph';
  const minWidth = Math.max(
    isSubgraphNode ? NODE_SIZE_CONSTRAINTS.SUBGRAPH_MIN_WIDTH : NODE_SIZE_CONSTRAINTS.MIN_WIDTH,
    estimatedPortMinWidth
  );

  const portRows = Math.max(visibleInputs.length, visibleOutputs.length);
  const portsHeight = portRows > 0 ? portRows * GRAPH_GEOMETRY.SLOT_ROW_HEIGHT : 0;
  const widgets = (node.widgets_values || []).filter(w => w !== null && w !== undefined);
  const bindable = isNodeBindable(node);

  // Protect ports completely, plus a minimal readable band when widgets/media exist
  const minimalWidgetFloor = widgets.length > 0 ? (portsHeight > 0 ? 44 : 34) : 0;
  const minimalMediaFloor = bindable ? 56 : 0;

  const minHeight = Math.max(
    isSubgraphNode ? NODE_SIZE_CONSTRAINTS.SUBGRAPH_MIN_HEIGHT : NODE_SIZE_CONSTRAINTS.MIN_HEIGHT,
    Math.ceil(
      GRAPH_GEOMETRY.HEADER_HEIGHT +
        GRAPH_GEOMETRY.PORTS_TOP_PADDING +
        8 +
        portsHeight +
        minimalWidgetFloor +
        minimalMediaFloor
    )
  );

  return {
    minWidth,
    maxWidth: NODE_SIZE_CONSTRAINTS.MAX_WIDTH,
    minHeight,
    maxHeight: NODE_SIZE_CONSTRAINTS.MAX_HEIGHT
  };
}

export function clampNodeSize(
  node: ComfyNode,
  desiredSize: [number, number],
  options?: Pick<NodeDimensionOptions, 'hideUnconnectedPorts' | 'connectedPorts'>
): [number, number] {
  const bounds = computeNodeSizeBounds(node, options);
  const w = Math.round(Math.min(bounds.maxWidth, Math.max(bounds.minWidth, desiredSize[0])));
  const h = Math.round(Math.min(bounds.maxHeight, Math.max(bounds.minHeight, desiredSize[1])));
  return [w, h];
}

/**
 * Estimates actual rendered card [width, height] matching NodeView DOM structure,
 * honoring optional user resize overrides and collapsed header-only mode.
 */
export function getEffectiveNodeDimensions(
  node: ComfyNode,
  options?: NodeDimensionOptions
): [number, number] {
  if (node.type === 'Reroute') {
    return [GRAPH_GEOMETRY.REROUTE_WIDTH, GRAPH_GEOMETRY.REROUTE_HEIGHT];
  }

  const bounds = computeNodeSizeBounds(node, options);
  const [rawWidth] = getNodeDimensions(node);
  const width = options?.overrideSize
    ? Math.round(Math.min(bounds.maxWidth, Math.max(bounds.minWidth, options.overrideSize[0])))
    : Math.min(bounds.maxWidth, Math.max(bounds.minWidth, rawWidth));

  if (options?.collapsed) {
    return [width, GRAPH_GEOMETRY.COLLAPSED_HEIGHT];
  }

  const hideUnconnected = options?.hideUnconnectedPorts ?? false;
  const { visibleInputs, visibleOutputs } = getVisibleNodePorts(
    node,
    hideUnconnected,
    options?.connectedPorts
  );

  const portRows = Math.max(visibleInputs.length, visibleOutputs.length);
  const portsHeight = portRows > 0 ? portRows * GRAPH_GEOMETRY.SLOT_ROW_HEIGHT : 0;

  const widgets = (node.widgets_values || []).filter(w => w !== null && w !== undefined);
  let widgetsHeight = 0;
  if (widgets.length > 0) {
    let promptBoxes = 0;
    let filePills = 0;
    let shortChips = 0;

    for (const val of widgets) {
      if (typeof val === 'string' && val.length > 25) {
        promptBoxes++;
      } else if (
        typeof val === 'string' &&
        (val.endsWith('.safetensors') || val.endsWith('.ckpt') || val.endsWith('.png'))
      ) {
        filePills++;
      } else {
        shortChips++;
      }
    }

    const chipsPerRow = Math.max(1, Math.floor((width - 20) / 92));
    const chipRows = shortChips > 0 ? Math.ceil(shortChips / chipsPerRow) : 0;

    widgetsHeight =
      (portsHeight > 0 ? 17 : 0) +
      promptBoxes * 64 +
      filePills * 26 +
      chipRows * 26;
  }

  const bindable = isNodeBindable(node);
  let mediaHeight = 0;
  if (bindable) {
    const hasAbove = portsHeight > 0 || widgets.length > 0;
    const previewBody = options?.hasMatchedAsset === false ? 60 : 152;
    mediaHeight = (hasAbove ? 17 : 0) + previewBody;
  }

  const isSubgraphNode = node.type === 'Subgraph';
  const subgraphItemsCount = isSubgraphNode && Array.isArray(node.properties?.summaryItems)
    ? (node.properties?.summaryItems as unknown[]).length
    : 0;
  const subgraphBodyHeight = isSubgraphNode
    ? (portsHeight > 0 ? 16 : 0) + (subgraphItemsCount > 2 ? 78 : 58) + 36
    : 0;

  const emptyPlaceholder =
    portsHeight === 0 && widgets.length === 0 && !bindable && !isSubgraphNode ? 28 : 0;

  const naturalHeight = Math.max(
    bounds.minHeight,
    Math.ceil(
      GRAPH_GEOMETRY.HEADER_HEIGHT +
        GRAPH_GEOMETRY.PORTS_TOP_PADDING +
        8 + // pb-2
        portsHeight +
        widgetsHeight +
        mediaHeight +
        subgraphBodyHeight +
        emptyPlaceholder
    )
  );

  if (options?.overrideSize) {
    const overriddenH = Math.round(
      Math.min(bounds.maxHeight, Math.max(bounds.minHeight, options.overrideSize[1]))
    );
    return [width, overriddenH];
  }

  return [width, Math.min(bounds.maxHeight, naturalHeight)];
}

/**
 * Computes exact center (x, y) coordinates for an input or output port of a node in canvas world space.
 */
export function getSlotCoordinates(
  node: ComfyNode,
  slotIndex: number,
  isInput: boolean,
  nodePos: { x: number; y: number },
  options?: Pick<
    NodeDimensionOptions,
    'hideUnconnectedPorts' | 'connectedPorts' | 'overrideSize' | 'collapsed'
  >
): { x: number; y: number } {
  const isReroute = node.type === 'Reroute';

  if (isReroute) {
    return {
      x: isInput ? nodePos.x : nodePos.x + GRAPH_GEOMETRY.REROUTE_WIDTH,
      y: nodePos.y + GRAPH_GEOMETRY.REROUTE_HEIGHT / 2
    };
  }

  const [width] = getEffectiveNodeDimensions(node, options);
  const slotCenterX = isInput ? nodePos.x : nodePos.x + width;

  if (options?.collapsed) {
    return {
      x: slotCenterX,
      y: nodePos.y + GRAPH_GEOMETRY.COLLAPSED_HEIGHT / 2
    };
  }

  const visualSlotIndex = options?.hideUnconnectedPorts
    ? getVisibleSlotIndex(node, slotIndex, isInput, true, options.connectedPorts)
    : slotIndex || 0;

  // Exact vertical center of slot row:
  // Node Header (32px) + Container pt-2 (8px) + row index * 24px + half row height (12px)
  const slotCenterY =
    nodePos.y +
    GRAPH_GEOMETRY.HEADER_HEIGHT +
    GRAPH_GEOMETRY.PORTS_TOP_PADDING +
    visualSlotIndex * GRAPH_GEOMETRY.SLOT_ROW_HEIGHT +
    GRAPH_GEOMETRY.SLOT_ROW_HEIGHT / 2;

  return {
    x: slotCenterX,
    y: slotCenterY
  };
}

/**
 * Generates SVG path string based on WireStyle (Adaptive Bezier / Rounded Step / Straight).
 * Fully handles backward loopback routing and rounded orthogonal corners.
 */
export function createWirePath(
  srcX: number,
  srcY: number,
  tgtX: number,
  tgtY: number,
  style: WireStyle = 'bezier'
): string {
  if (style === 'straight') {
    return `M ${srcX} ${srcY} L ${tgtX} ${tgtY}`;
  }

  const dx = tgtX - srcX;
  const dy = tgtY - srcY;

  if (style === 'step') {
    // Professional rounded orthogonal routing (filleted corners)
    const midX = (srcX + tgtX) / 2;
    const radius = Math.min(16, Math.max(0, Math.abs(midX - srcX) * 0.5), Math.abs(dy) / 2);

    if (radius <= 2) {
      return `M ${srcX} ${srcY} L ${midX} ${srcY} L ${midX} ${tgtY} L ${tgtX} ${tgtY}`;
    }

    const dirY = dy >= 0 ? 1 : -1;
    const dirX = dx >= 0 ? 1 : -1;

    return [
      `M ${srcX} ${srcY}`,
      `L ${midX - radius * dirX} ${srcY}`,
      `Q ${midX} ${srcY} ${midX} ${srcY + radius * dirY}`,
      `L ${midX} ${tgtY - radius * dirY}`,
      `Q ${midX} ${tgtY} ${midX + radius * dirX} ${tgtY}`,
      `L ${tgtX} ${tgtY}`
    ].join(' ');
  }

  // Default: Organic Adaptive Cubic Bezier (Engineered for Left-to-Right and Backward flow)
  if (dx >= 0) {
    // Normal forward flow (Left to Right)
    // Horizontal offset adapts to both horizontal span and vertical elevation
    const horizontalInfluence = Math.max(dx * 0.45, 45);
    const verticalInfluence = Math.min(Math.abs(dy) * 0.35, 90);
    const curveOffset = Math.max(horizontalInfluence, verticalInfluence);

    return `M ${srcX} ${srcY} C ${srcX + curveOffset} ${srcY}, ${tgtX - curveOffset} ${tgtY}, ${tgtX} ${tgtY}`;
  } else {
    // Backward / Loopback flow (Target is to the left of Source)
    // Naturally loops out to the right, descends/ascends, and enters smoothly from the left
    const loopOffset = Math.max(Math.abs(dx) * 0.6, Math.abs(dy) * 0.45, 75);
    return `M ${srcX} ${srcY} C ${srcX + loopOffset} ${srcY}, ${tgtX - loopOffset} ${tgtY}, ${tgtX} ${tgtY}`;
  }
}

/**
 * Computes exact midpoint (t = 0.5) of a wire path for attaching interactive probes.
 */
export function getWireMidpoint(
  srcX: number,
  srcY: number,
  tgtX: number,
  tgtY: number,
  style: WireStyle = 'bezier'
): { x: number; y: number } {
  if (style === 'straight' || style === 'step') {
    return {
      x: Math.round((srcX + tgtX) / 2),
      y: Math.round((srcY + tgtY) / 2)
    };
  }

  const dx = tgtX - srcX;
  const dy = tgtY - srcY;

  const loopOffset =
    dx >= 0
      ? Math.max(dx * 0.45, Math.min(Math.abs(dy) * 0.35, 90), 45)
      : Math.max(Math.abs(dx) * 0.6, Math.abs(dy) * 0.45, 75);

  const cp1x = srcX + loopOffset;
  const cp1y = srcY;
  const cp2x = tgtX - loopOffset;
  const cp2y = tgtY;

  // Cubic Bezier formula at t = 0.5
  const t = 0.5;
  const mt = 0.5;
  const x = mt * mt * mt * srcX + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * tgtX;
  const y = mt * mt * mt * srcY + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * tgtY;

  return { x: Math.round(x), y: Math.round(y) };
}
