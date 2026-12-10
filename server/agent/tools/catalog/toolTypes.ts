/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentToolDefinition } from '../../types.ts';

export interface RegisteredAgentTool extends AgentToolDefinition {
  readonly label: string;
  readonly inputHint: string;
  readonly readonlyTool: boolean;
}
