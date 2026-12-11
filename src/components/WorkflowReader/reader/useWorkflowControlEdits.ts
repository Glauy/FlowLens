/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type {
  ComfyNode,
  ComfyWorkflowRaw,
  WorkflowRecord,
  WorkflowVersionRecord
} from '../../../types/workflow';
import { StorageService } from '../../../lib/storage';
import { computeFingerprint, convertComfyWorkflowToApiPrompt } from '../../../lib/parser';
import { createWorkflowVersionSnapshot } from '../../../lib/workflowVersioning';
import { exportWorkflowPortableBundle } from '../../../lib/workflowBundle';
import type { FocusNodesOptions } from '../../../hooks/useProductAgent';

export interface CanvasControlParamEdit {
  nodeId: string;
  widgetIndex: number;
  value: string | number;
}

export function buildRawWithControlEdits(
  baseRaw: ComfyWorkflowRaw,
  edits: CanvasControlParamEdit[]
): ComfyWorkflowRaw {
  const cloned = JSON.parse(JSON.stringify(baseRaw)) as ComfyWorkflowRaw;
  if (edits.length === 0) return cloned;

  const nodeMap = new Map<string, ComfyNode>();
  for (const node of cloned.nodes || []) {
    nodeMap.set(String(node.id), node);
  }

  for (const edit of edits) {
    const targetNode = nodeMap.get(String(edit.nodeId));
    if (!targetNode) continue;
    if (Array.isArray(targetNode.widgets_values)) {
      targetNode.widgets_values[edit.widgetIndex] = edit.value;
    }
  }
  return cloned;
}

interface UseWorkflowControlEditsParams {
  workflow: WorkflowRecord | null;
  raw: ComfyWorkflowRaw | null;
  effectiveCanvasRaw: ComfyWorkflowRaw | null;
  setRaw: Dispatch<SetStateAction<ComfyWorkflowRaw | null>>;
  mergePositionsForPatchedRaw: (patchedRaw: ComfyWorkflowRaw) => void;
  handleRefreshActiveWorkflow: () => Promise<void>;
  handleFocusCanvasNodes: (nodeIds: string[], options?: FocusNodesOptions) => void;
}

export function useWorkflowControlEdits({
  workflow,
  raw,
  effectiveCanvasRaw,
  setRaw,
  mergePositionsForPatchedRaw,
  handleRefreshActiveWorkflow,
  handleFocusCanvasNodes
}: UseWorkflowControlEditsParams) {
  const [lastControlEditUndoRaw, setLastControlEditUndoRaw] = useState<ComfyWorkflowRaw | null>(null);
  const [versionsRefreshKey, setVersionsRefreshKey] = useState(0);
  const [isExportingBundle, setIsExportingBundle] = useState(false);

  const handlePatchWorkflowRaw = useCallback(
    (patchedRaw: ComfyWorkflowRaw, highlightNodeIds?: string[], options?: { skipAutoSnapshot?: boolean }) => {
      if (!options?.skipAutoSnapshot && raw && workflow) {
        const prevJson = JSON.stringify(raw, null, 2);
        const nextJson = JSON.stringify(patchedRaw, null, 2);
        if (prevJson !== nextJson) {
          void createWorkflowVersionSnapshot(
            workflow.id,
            prevJson,
            `AI 改图前备份 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`,
            'ai_patch'
          ).then(() => setVersionsRefreshKey(k => k + 1));
        }
      }
      setRaw(patchedRaw);
      mergePositionsForPatchedRaw(patchedRaw);
      void handleRefreshActiveWorkflow();
      if (highlightNodeIds && highlightNodeIds.length > 0) {
        window.setTimeout(() => {
          handleFocusCanvasNodes(highlightNodeIds, {
            fitGroup: highlightNodeIds.length > 1,
            spotlight: true
          });
        }, 80);
      }
    },
    [handleFocusCanvasNodes, handleRefreshActiveWorkflow, mergePositionsForPatchedRaw, raw, setRaw, workflow]
  );

  const handleApplyControlEdits = useCallback(
    async (edits: CanvasControlParamEdit[]) => {
      if (!raw || !workflow || edits.length === 0) return;
      const previousRaw = JSON.parse(JSON.stringify(raw)) as ComfyWorkflowRaw;
      await createWorkflowVersionSnapshot(
        workflow.id,
        JSON.stringify(previousRaw, null, 2),
        `调参前备份（${edits.length} 处参数）`,
        'control_edit'
      );
      setVersionsRefreshKey(k => k + 1);

      const patchedRaw = buildRawWithControlEdits(raw, edits);
      const { extractMetadata } = await import('../../../lib/parser');
      const { meta, modelInfo } = extractMetadata(patchedRaw);
      await StorageService.saveWorkflow({
        ...workflow,
        rawJson: JSON.stringify(patchedRaw, null, 2),
        fingerprint: computeFingerprint(patchedRaw),
        nodeCount: patchedRaw.nodes.length,
        linkCount: patchedRaw.links.length,
        modelInfo: modelInfo !== 'Universal' ? modelInfo : workflow.modelInfo,
        extractedMeta: meta,
        updatedAt: Date.now()
      });

      setLastControlEditUndoRaw(previousRaw);
      const touchedIds = Array.from(new Set(edits.map(e => String(e.nodeId))));
      handlePatchWorkflowRaw(patchedRaw, touchedIds, { skipAutoSnapshot: true });
    },
    [handlePatchWorkflowRaw, raw, workflow]
  );

  const handleRollbackToVersion = useCallback(
    async (version: WorkflowVersionRecord) => {
      if (!workflow) return;
      if (raw) {
        await createWorkflowVersionSnapshot(
          workflow.id,
          JSON.stringify(raw, null, 2),
          `回滚前备份（切回「${version.label}」）`,
          'rollback'
        );
      }
      const restoredRaw = JSON.parse(version.rawJson) as ComfyWorkflowRaw;
      const { extractMetadata } = await import('../../../lib/parser');
      const { meta, modelInfo } = extractMetadata(restoredRaw);
      await StorageService.saveWorkflow({
        ...workflow,
        rawJson: JSON.stringify(restoredRaw, null, 2),
        fingerprint: computeFingerprint(restoredRaw),
        nodeCount: Array.isArray(restoredRaw.nodes) ? restoredRaw.nodes.length : 0,
        linkCount: Array.isArray(restoredRaw.links) ? restoredRaw.links.length : 0,
        modelInfo: modelInfo !== 'Universal' ? modelInfo : workflow.modelInfo,
        extractedMeta: meta,
        updatedAt: Date.now()
      });

      setVersionsRefreshKey(k => k + 1);
      handlePatchWorkflowRaw(restoredRaw, undefined, { skipAutoSnapshot: true });
    },
    [handlePatchWorkflowRaw, raw, workflow]
  );

  const handleUndoControlEdits = useCallback(async () => {
    if (!lastControlEditUndoRaw || !workflow) return;
    const { extractMetadata } = await import('../../../lib/parser');
    const { meta, modelInfo } = extractMetadata(lastControlEditUndoRaw);
    await StorageService.saveWorkflow({
      ...workflow,
      rawJson: JSON.stringify(lastControlEditUndoRaw, null, 2),
      fingerprint: computeFingerprint(lastControlEditUndoRaw),
      nodeCount: lastControlEditUndoRaw.nodes.length,
      linkCount: lastControlEditUndoRaw.links.length,
      modelInfo: modelInfo !== 'Universal' ? modelInfo : workflow.modelInfo,
      extractedMeta: meta,
      updatedAt: Date.now()
    });

    handlePatchWorkflowRaw(lastControlEditUndoRaw, undefined, { skipAutoSnapshot: true });
    setLastControlEditUndoRaw(null);
  }, [handlePatchWorkflowRaw, lastControlEditUndoRaw, workflow]);

  const handleUpdateNodeColor = useCallback(
    async (nodeId: string, color: string | null) => {
      if (!raw || !workflow) return;
      const cloned = JSON.parse(JSON.stringify(raw)) as ComfyWorkflowRaw;
      const target = (cloned.nodes || []).find(n => String(n.id) === String(nodeId));
      if (!target) return;

      const nextColor = color ? color.trim() : '';
      if (nextColor) {
        target.color = nextColor;
      } else {
        delete target.color;
        delete target.bgcolor;
      }

      const { extractMetadata } = await import('../../../lib/parser');
      const { meta, modelInfo } = extractMetadata(cloned);
      await StorageService.saveWorkflow({
        ...workflow,
        rawJson: JSON.stringify(cloned, null, 2),
        fingerprint: computeFingerprint(cloned),
        nodeCount: cloned.nodes.length,
        linkCount: cloned.links.length,
        modelInfo: modelInfo !== 'Universal' ? modelInfo : workflow.modelInfo,
        extractedMeta: meta,
        updatedAt: Date.now()
      });

      handlePatchWorkflowRaw(cloned, undefined, { skipAutoSnapshot: true });
    },
    [handlePatchWorkflowRaw, raw, workflow]
  );

  const handleExportControlJson = useCallback(
    async (edits: CanvasControlParamEdit[], mode: 'copy' | 'download') => {
      if (!raw || !workflow) return;
      const patchedRaw = buildRawWithControlEdits(raw, edits);
      const jsonStr = JSON.stringify(patchedRaw, null, 2);
      if (mode === 'copy') {
        await navigator.clipboard.writeText(jsonStr);
        return;
      }
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workflow.name.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')}_tuned_comfy.json`;
      a.click();
      URL.revokeObjectURL(url);
    },
    [raw, workflow]
  );

  const handleExportWorkflow = () => {
    if (!workflow) return;
    const blob = new Blob([workflow.rawJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflow.name.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')}_comfy.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportApiPrompt = () => {
    if (!workflow || !raw) return;
    // Always export the source graph; the projected canvas can contain synthetic
    // Subgraph nodes that would silently drop collapsed stages from the prompt.
    const { prompt } = convertComfyWorkflowToApiPrompt(raw);
    const blob = new Blob([JSON.stringify(prompt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflow.name.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')}_api_prompt.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportBundle = async () => {
    if (!workflow || isExportingBundle) return;
    setIsExportingBundle(true);
    try {
      const { filename, jsonText } = await exportWorkflowPortableBundle(workflow.id);
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExportingBundle(false);
    }
  };

  return {
    lastControlEditUndoRaw,
    setLastControlEditUndoRaw,
    versionsRefreshKey,
    isExportingBundle,
    handlePatchWorkflowRaw,
    handleApplyControlEdits,
    handleRollbackToVersion,
    handleUndoControlEdits,
    handleUpdateNodeColor,
    handleExportControlJson,
    handleExportWorkflow,
    handleExportApiPrompt,
    handleExportBundle
  };
}
