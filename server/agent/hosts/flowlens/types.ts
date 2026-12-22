/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BackendAgentProfile,
  BackendStreamEvent,
  WorkflowAssistRequest
} from '../../../../src/lib/backend/protocol.ts';
import type { AgentTraceRecorder } from './observability/traceStore.ts';
import type { FlowLensTaskStageTracker } from './observability/taskStore.ts';

export type FlowLensRuntimeId = 'pi-embedded' | 'opencode' | 'python-proxy';

/** Host-level payload alias used by replay/trace/eval storage. */
export type ExtendedWorkflowAssistRequest = WorkflowAssistRequest;

export interface FlowLensAgentExecutionContext {
  request: ExtendedWorkflowAssistRequest;
  signal?: AbortSignal;
  trace?: AgentTraceRecorder;
  taskTracker?: FlowLensTaskStageTracker;
}

/**
 * Strategy / Adapter interface for pluggable Agent execution runtimes.
 * Allows switching seamlessly between Pi-style Embedded TS Agent, OpenCode Serve,
 * and future Python FastAPI Gateway without touching frontend or router code.
 */
export interface FlowLensRuntimeAvailabilityDetail {
  ready: boolean;
  /** Human readable reason when the runtime is not ready. */
  reason?: string;
}

export interface FlowLensRuntimeAdapter {
  readonly runtimeId: FlowLensRuntimeId;
  readonly displayName: string;

  isAvailable(): Promise<boolean>;
  /**
   * Optional richer availability probe used by the settings/capabilities UI.
   * Runtime adapters that can explain why they are not ready should implement it.
   */
  getAvailabilityDetail?(): Promise<FlowLensRuntimeAvailabilityDetail>;
  listProfiles(signal?: AbortSignal): Promise<BackendAgentProfile[]>;
  executeTask(ctx: FlowLensAgentExecutionContext): AsyncIterable<BackendStreamEvent>;
}
