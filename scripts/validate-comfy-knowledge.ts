/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Build-time validation for the ComfyUI knowledge catalog.
 */

import {
  loadComfyKnowledge
} from '../server/agent/hosts/flowlens/knowledgeLoader.ts';

try {
  const catalog = loadComfyKnowledge();
  console.log(
    `[comfy-knowledge] OK version=${catalog.knowledgeVersion} models=${catalog.models.length} tasks=${catalog.tasks.length}`
  );
} catch (error) {
  console.error('[comfy-knowledge] validation failed');
  console.error(error instanceof Error ? error.stack || error.message : error);
  process.exit(1);
}
