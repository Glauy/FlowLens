/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';
import { assertNonEmptyString, type StorageRouteHandler } from './routeHelpers.ts';

export function mountWorkflowRoutes(router: express.Router, handleRoute: StorageRouteHandler): void {
  router.get(
    '/workflows',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllWorkflows());
    })
  );

  router.get(
    '/workflows/summaries',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllWorkflowSummaries());
    })
  );

  router.get(
    '/workflows/:id',
    handleRoute(async (req, res, repo) => {
      res.json(await repo.getWorkflowById(req.params.id));
    })
  );

  router.put(
    '/workflows',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        throw new Error('请求体格式无效');
      }
      assertNonEmptyString(body.id, 'id');
      assertNonEmptyString(body.name, 'name');
      await repo.saveWorkflow(body as never);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/workflows/:id',
    handleRoute(async (req, res, repo) => {
      await repo.deleteWorkflow(req.params.id);
      res.json({ ok: true });
    })
  );

  router.post(
    '/workflows/:id/favorite',
    handleRoute(async (req, res, repo) => {
      res.json({ isFavorite: await repo.toggleFavorite(req.params.id) });
    })
  );

  router.put(
    '/workflows/:id/cover',
    handleRoute(async (req, res, repo) => {
      await repo.setWorkflowCover(req.params.id, req.body?.assetId ?? null, req.body?.previewMode);
      res.json({ ok: true });
    })
  );

  router.put(
    '/workflows/:id/preview-mode',
    handleRoute(async (req, res, repo) => {
      assertNonEmptyString(req.body?.previewMode, 'previewMode');
      await repo.setWorkflowPreviewMode(req.params.id, req.body.previewMode);
      res.json({ ok: true });
    })
  );

  router.get(
    '/workflows/:id/notes',
    handleRoute(async (req, res, repo) => {
      res.json({ markdown: await repo.getWorkflowNote(req.params.id) });
    })
  );

  router.put(
    '/workflows/:id/notes',
    handleRoute(async (req, res, repo) => {
      await repo.saveWorkflowNote(req.params.id, String(req.body?.markdown || ''));
      res.json({ ok: true });
    })
  );

  router.get(
    '/workflows/:id/layouts',
    handleRoute(async (req, res, repo) => {
      res.json(await repo.getWorkflowLayout(req.params.id));
    })
  );

  router.put(
    '/workflows/:id/layouts',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      assertNonEmptyString(body.workflowId, 'workflowId');
      await repo.saveWorkflowLayout(body as never);
      res.json({ ok: true });
    })
  );

  router.get(
    '/workflows/:id/versions',
    handleRoute(async (req, res, repo) => {
      res.json(await repo.getWorkflowVersions(req.params.id));
    })
  );

  router.post(
    '/workflows/:id/versions',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      assertNonEmptyString(body.id, 'id');
      assertNonEmptyString(body.rawJson, 'rawJson');
      await repo.saveWorkflowVersion({
        id: String(body.id).trim(),
        workflowId: req.params.id,
        label: typeof body.label === 'string' && body.label.trim() ? body.label.trim() : '版本快照',
        source: (typeof body.source === 'string' ? body.source : 'manual') as never,
        nodeCount: Number(body.nodeCount || 0),
        linkCount: Number(body.linkCount || 0),
        rawJson: String(body.rawJson),
        createdAt: Number(body.createdAt || Date.now())
      });
      res.json({ ok: true });
    })
  );

  router.delete(
    '/workflows/:id/versions/:versionId',
    handleRoute(async (req, res, repo) => {
      await repo.deleteWorkflowVersion(req.params.id, req.params.versionId);
      res.json({ ok: true });
    })
  );
}
