/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';
import { assertNonEmptyString, type StorageRouteHandler } from './routeHelpers.ts';

export function mountAssetRoutes(router: express.Router, handleRoute: StorageRouteHandler): void {
  router.get(
    '/workflows/:id/assets',
    handleRoute(async (req, res, repo) => {
      res.json(await repo.getWorkflowAssets(req.params.id));
    })
  );

  router.get(
    '/assets',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllAssets());
    })
  );

  router.get(
    '/assets/summaries',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllAssetSummaries());
    })
  );

  router.get(
    '/assets/:id',
    handleRoute(async (req, res, repo) => {
      res.json(await repo.getAssetById(req.params.id));
    })
  );

  router.get(
    '/assets/:id/content',
    handleRoute(async (req, res, repo) => {
      const disk = await repo.getAssetDiskPath(req.params.id);
      if (!disk) {
        res.status(404).end();
        return;
      }
      const mimeLower = (disk.mimeType || 'application/octet-stream').toLowerCase();
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      if (
        mimeLower.includes('svg') ||
        mimeLower.includes('html') ||
        mimeLower.includes('xml') ||
        mimeLower.includes('javascript')
      ) {
        res.setHeader('Content-Disposition', 'attachment');
      }
      res.type(disk.mimeType).sendFile(disk.filePath);
    })
  );

  router.put(
    '/assets',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      assertNonEmptyString(body.id, 'id');
      assertNonEmptyString(body.name, 'name');
      assertNonEmptyString(body.mimeType, 'mimeType');
      await repo.saveAsset(body as never);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/assets/:id',
    handleRoute(async (req, res, repo) => {
      await repo.deleteAsset(req.params.id);
      res.json({ ok: true });
    })
  );

  router.post(
    '/assets/batch-delete',
    handleRoute(async (req, res, repo) => {
      const ids = Array.isArray(req.body?.assetIds)
        ? req.body.assetIds.filter((x: unknown): x is string => typeof x === 'string')
        : [];
      await repo.batchDeleteAssets(ids);
      res.json({ ok: true });
    })
  );

  router.post(
    '/workflow-assets/link',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      assertNonEmptyString(body.workflowId, 'workflowId');
      assertNonEmptyString(body.assetId, 'assetId');
      await repo.linkAssetToWorkflow(body as never);
      res.json({ ok: true });
    })
  );

  router.post(
    '/workflow-assets/bind-node',
    handleRoute(async (req, res, repo) => {
      const { workflowId, assetId, nodeId, paramName, slotIndex } = req.body || {};
      assertNonEmptyString(workflowId, 'workflowId');
      assertNonEmptyString(assetId, 'assetId');
      await repo.bindAssetToNode(workflowId, assetId, nodeId, paramName, slotIndex);
      res.json({ ok: true });
    })
  );

  router.post(
    '/workflow-assets/unbind-node',
    handleRoute(async (req, res, repo) => {
      const { workflowId, nodeId } = req.body || {};
      assertNonEmptyString(workflowId, 'workflowId');
      if (nodeId === undefined || nodeId === null || String(nodeId).trim() === '') {
        throw new Error('缺少必填字段: nodeId');
      }
      await repo.unbindNodeAsset(workflowId, nodeId);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/workflows/:id/assets/:assetId',
    handleRoute(async (req, res, repo) => {
      await repo.unlinkAssetFromWorkflow(req.params.id, req.params.assetId);
      res.json({ ok: true });
    })
  );

  router.get(
    '/workflow-assets/links',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllWorkflowAssetLinks());
    })
  );

  router.get(
    '/assets-usages',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAssetUsagesRecord());
    })
  );
}
