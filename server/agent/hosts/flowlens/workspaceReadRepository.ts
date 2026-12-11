/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host-side implementation of the FlowLens workspace read port.
 *
 * All SQLite and filesystem access stays here; the product pack only sees the
 * neutral `WorkspaceReadPort` contract.
 */

import fs from 'node:fs';
import { getConfiguredWorkspaceRepository } from '../../../storage/workspaceRuntime.ts';
import type {
  WorkspaceReadPort,
  WorkspaceTextAsset,
  WorkspaceWorkflowSnapshot
} from '../../packs/flowlens/workspace/workspaceReadPort.ts';

const TEXT_EXTENSIONS = ['.txt', '.md', '.csv', '.yaml', '.yml'];
const MAX_TEXT_CHARS = 4000;

function isTextAsset(name: string, mimeType: string): boolean {
  const lowerName = name.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  return (
    lowerMime.startsWith('text/') ||
    TEXT_EXTENSIONS.some(ext => lowerName.endsWith(ext))
  );
}

export function createFlowLensWorkspaceReadPort(): WorkspaceReadPort {
  return {
    async getWorkflowById(id: string): Promise<WorkspaceWorkflowSnapshot | null> {
      const repo = getConfiguredWorkspaceRepository();
      if (!repo) return null;
      const workflow = await repo.getWorkflowById(id);
      if (!workflow) return null;
      return {
        id: workflow.id,
        name: workflow.name,
        modelInfo: workflow.modelInfo,
        nodeCount: workflow.nodeCount,
        linkCount: workflow.linkCount,
        rawJson: workflow.rawJson
      };
    },

    async getWorkflowNote(workflowId: string): Promise<string> {
      const repo = getConfiguredWorkspaceRepository();
      if (!repo) return '';
      return repo.getWorkflowNote(workflowId);
    },

    async listWorkflowTextAssets(
      workflowId: string,
      limit = 8
    ): Promise<WorkspaceTextAsset[]> {
      const repo = getConfiguredWorkspaceRepository();
      if (!repo) return [];
      const rows = await repo.getWorkflowAssets(workflowId);
      const assets: WorkspaceTextAsset[] = [];

      for (const row of rows) {
        if (assets.length >= limit) break;
        if (!isTextAsset(row.asset.name, row.asset.mimeType)) continue;
        const disk = await repo.getAssetDiskPath(row.asset.id);
        if (!disk || !fs.existsSync(disk.filePath)) continue;
        const content = fs.readFileSync(disk.filePath, 'utf-8').slice(0, MAX_TEXT_CHARS);
        assets.push({
          id: row.asset.id,
          name: row.asset.name,
          assetType: row.link.assetType,
          content
        });
      }

      return assets;
    }
  };
}
