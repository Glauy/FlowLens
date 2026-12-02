/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export * from '../lib/comfyEngine/comfyTypes';
export * from '../lib/comfyEngine/comfyGraphAnalyzer';
export * from '../hooks/useComfySimulation';

import {
  ComfySimulationPlan,
  ComfySimulationStage,
  ComfySimNodeStatus
} from '../lib/comfyEngine/comfyTypes';
import { buildComfySimulationPlan } from '../lib/comfyEngine/comfyGraphAnalyzer';
import { ComfyWorkflowRaw } from '../types/workflow';

export type NodeSimStatus = ComfySimNodeStatus;
export type SimulationStage = ComfySimulationStage;
export type SimulationPlan = ComfySimulationPlan;

export function buildSimulationPlan(raw: ComfyWorkflowRaw): ComfySimulationPlan {
  return buildComfySimulationPlan(raw);
}
