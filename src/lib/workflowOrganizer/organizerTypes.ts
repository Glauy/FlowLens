/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyGroup, LayoutAlgorithm, LayoutDirection } from '../../types/workflow';

export type SemanticStageId =
  | 'loaders'
  | 'inputs'
  | 'conditioning'
  | 'sampling'
  | 'decode_upscale'
  | 'output'
  | 'utility';

export interface SemanticStageMeta {
  id: SemanticStageId;
  order: number;
  title: string;
  /** CSS theme variable color for Light/Dark mode harmony */
  color: string;
  description: string;
}

export interface NodeClassification {
  nodeId: string;
  stage: SemanticStageId;
  confidence: number;
  reason: string;
}

export interface SemanticGroupAssignment {
  groupId: string;
  title: string;
  stage: SemanticStageId;
  order: number;
  color: string;
  nodeIds: string[];
}

export interface OrganizeLayoutResult {
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  classifications?: NodeClassification[];
}

/**
 * Tool-ready command protocol so both deterministic Rule Engine
 * and future Lightweight AI Agent operate through the same action layer.
 */
export type WorkflowOrganizeCommand =
  | {
      type: 'APPLY_LAYOUT';
      algorithm: LayoutAlgorithm;
      direction?: LayoutDirection;
    }
  | {
      type: 'AUTO_GROUP_BY_RULES';
      direction?: LayoutDirection;
    }
  | {
      type: 'ASSIGN_GROUPS';
      assignments: SemanticGroupAssignment[];
      direction?: LayoutDirection;
    }
  | {
      type: 'RESET_ORIGINAL';
    };
