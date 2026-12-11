/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SessionStore } from './session.ts';
import type { ToolRegistry } from './tools.ts';
import type { TraceSink } from './trace.ts';

/**
 * Host-supplied capabilities. The core never imports a database driver,
 * web framework or product-specific auth implementation.
 */
export interface AgentHost {
  readonly sessions?: SessionStore;
  readonly tools?: ToolRegistry;
  readonly trace?: TraceSink;
  now?(): number;
}
