/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Product-owned tool contracts. The FlowLens pack owns tool execution context;
 * the host only injects the request and runtime services.
 */

import type { WorkflowAssistRequest } from '../../../../../../src/lib/backend/protocol.ts';
import type { FlowLensPackServices } from '../../packServices.ts';

export interface FlowLensToolContext {
  request: WorkflowAssistRequest;
  services?: FlowLensPackServices;
}

export interface FlowLensToolDefinition<
  TInput = Record<string, unknown>,
  TOutput = unknown
> {
  readonly name: string;
  readonly description: string;
  execute(input: TInput, ctx: FlowLensToolContext): Promise<TOutput>;
}

export interface RegisteredAgentTool extends FlowLensToolDefinition {
  readonly label: string;
  readonly inputHint: string;
  readonly readonlyTool: boolean;
}
