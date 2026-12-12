/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Language-agnostic HTTP + SSE protocol contracts between FlowLens Web UI and the
 * Backend ComfyUI Gateway (currently Node Transition server.ts; 1:1 portable to
 * Python FastAPI + Pydantic schemas).
 */

export type ComfyExecutionMode = 'live' | 'sim';

export interface ComfyUiStatusPayload {
  connected: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  allowCustomComfyUrl?: boolean;
  installedNodeCount: number;
  installedModelCounts: Record<string, number>;
  deviceSummary?: string;
  comfyVersion?: string;
  error?: string;
}

export interface ComfyUiVerificationPayload {
  connected: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  deviceSummary?: string;
  comfyVersion?: string;
  totalUniqueNodeTypes: number;
  installedNodes: string[];
  missingNodes: Array<{ nodeType: string; nodeIds: string[] }>;
  installedModels: string[];
  missingModels: Array<{ modelName: string; nodeId: string; nodeType: string }>;
  summary: string;
  error?: string;
}

export type ComfyArtifactKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'latent'
  | 'file';

export interface ComfyUiQueuedOutputDescriptor {
  filename: string;
  subfolder: string;
  type: 'output' | 'temp' | 'input';
  /** Source node id when known (SaveImage / PreviewImage / SaveAudio...). */
  nodeId?: string;
  /** Artifact category; images are only one kind. */
  kind?: ComfyArtifactKind;
  mimeType?: string;
  /** Inline text for text outputs (ShowText / SaveText). */
  text?: string;
}

export interface ComfyUiQueuePromptPayload {
  ok: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  promptId?: string;
  clientId?: string;
  number?: number;
  nodeErrors?: Record<string, unknown>;
  error?: string;
}

export interface ComfyUiPromptStatusPayload {
  ok: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  promptId: string;
  status: 'queued' | 'running' | 'completed' | 'error' | 'unknown';
  queuePosition?: number;
  outputs: ComfyUiQueuedOutputDescriptor[];
  error?: string;
}

export interface ComfyUploadImageResult {
  ok: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  name?: string;
  subfolder?: string;
  type?: 'input' | 'output' | 'temp';
  /** Normalized reference string expected by ComfyUI LoadImage inputs.image */
  comfyRef?: string;
  error?: string;
}

export interface ComfyInterruptResult {
  ok: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  error?: string;
}

export interface ComfyObjectInfoCatalogNode {
  name: string;
  displayName?: string;
  category?: string;
  description?: string;
  modelOptions?: Record<string, string[]>;
}

export interface ComfyObjectInfoSummaryPayload {
  connected: boolean;
  mode?: ComfyExecutionMode;
  baseUrl?: string;
  totalNodeCount: number;
  categories: string[];
  nodes: ComfyObjectInfoCatalogNode[];
  error?: string;
}

export type ComfyExecutionSseEvent =
  | {
      event: 'status';
      queueRemaining: number;
      promptId?: string;
    }
  | {
      event: 'execution_start';
      promptId?: string;
    }
  | {
      event: 'executing';
      promptId?: string;
      nodeId: string | null;
    }
  | {
      event: 'progress';
      promptId?: string;
      nodeId?: string;
      value: number;
      max: number;
    }
  | {
      event: 'execution_cached';
      promptId?: string;
      nodes: string[];
    }
  | {
      event: 'executed';
      promptId?: string;
      nodeId: string;
      outputs: ComfyUiQueuedOutputDescriptor[];
    }
  | {
      event: 'completed';
      promptId?: string;
    }
  | {
      event: 'error';
      promptId?: string;
      nodeId?: string;
      nodeType?: string;
      message: string;
    }
  | {
      event: 'heartbeat';
      ts: number;
    };

export interface LiveComfyExecutionState {
  mode: ComfyExecutionMode;
  promptId?: string;
  phase: 'uploading' | 'submitting' | 'queued' | 'running' | 'capturing' | 'done' | 'error';
  activeNodeId: string | null;
  completedNodeIds: string[];
  cachedNodeIds?: string[];
  prunedNodeIds?: string[];
  samplerProgress: number;
  statusText?: string;
  errorMessage?: string;
}
