/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Standard ComfyUI LiteGraph Node Execution Modes:
 * 0 = Normal execution
 * 1 = Output only
 * 2 = Muted / Bypassed (Bypass: outputs pass through or node is skipped)
 * 3 = Reserved
 * 4 = Never execute
 */
export enum ComfyNodeMode {
  NORMAL = 0,
  OUTPUT_ONLY = 1,
  BYPASS_OR_MUTE = 2,
  NEVER = 4
}

/**
 * Node simulation states representing ComfyUI's execution lifecycle
 */
export type ComfySimNodeStatus =
  | 'idle'       // Workflow not running
  | 'pruned'     // Dead node (no path to any OutputNode, excluded from execution)
  | 'bypassed'   // Node is muted or bypassed in ComfyUI
  | 'queued'     // Dependency resolved, waiting in execution queue
  | 'running'    // Currently executing compute kernels / tensor math
  | 'completed'  // Finished successfully, cached in VRAM
  | 'cached';    // Cache hit (IS_CHANGED false, skipped compute)

/**
 * ComfyUI Stage Semantics
 */
export type ComfyStageCategory =
  | 'loader'          // CheckpointLoader, UnetLoader, DualCLIPLoader, LoRALoader
  | 'input'           // LoadImage, LoadAudio, EmptyLatentImage
  | 'prompt'          // CLIPTextEncode, PromptStylers
  | 'guidance'        // ControlNetApply, IPAdapterApply, PuLID, InstantID
  | 'sampler_pass_1'  // Base KSampler (Txt2Img / Stage 1)
  | 'sampler_pass_2'  // Second Pass KSampler (Refiner, Hi-Res Fix, FaceDetailer)
  | 'upscale'         // LatentUpscale, NNLatentUpscale, ImageScaleModel
  | 'decode'          // VAEDecode, VAEDecodeTiled, VAEEncode
  | 'output'          // SaveImage, PreviewImage, SaveAudio, VHS_VideoCombine
  | 'transform';      // Generic math / tensor transform

export interface ComfySimulationStage {
  stageIndex: number;
  totalStages: number;
  category: ComfyStageCategory;
  stageTitle: string;
  stageDescription: string;
  nodeIds: string[];
  activeLinkIds: number[];
  dataTypes: string[];
  durationMs: number;
  isSampler: boolean;
  samplerSteps?: number;
  samplerPassIndex?: number;
}

export interface ComfySimulationPlan {
  workflowName?: string;
  totalActiveNodes: number;
  totalPrunedNodes: number;
  outputNodeIds: string[];
  prunedNodeIds: Set<string>;
  stages: ComfySimulationStage[];
  nodeToStageMap: Map<string, number>;
}

export type SimulationPlaybackState = 'idle' | 'running' | 'paused' | 'completed';
export type SimulationSpeed = 0.5 | 1 | 1.5 | 2;
