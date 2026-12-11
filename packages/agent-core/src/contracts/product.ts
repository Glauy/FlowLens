/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentStreamEvent } from './events.ts';
import type { AgentTool } from './tools.ts';
import type { PromptProfile } from './prompt.ts';

export interface ProductStreamEvent {
  type: string;
  payload?: unknown;
}

export interface ProductPack {
  readonly id: string;
  readonly prompts?: PromptProfile[];
  readonly tools?: AgentTool[];
  /** Optional product-specific projection of neutral runtime events. */
  mapEvent?(event: AgentStreamEvent): ProductStreamEvent[];
}
