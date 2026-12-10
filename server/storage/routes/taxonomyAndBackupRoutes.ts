/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';
import { assertNonEmptyString, type StorageRouteHandler } from './routeHelpers.ts';

export function mountTaxonomyAndBackupRoutes(
  router: express.Router,
  handleRoute: StorageRouteHandler
): void {
  router.get(
    '/categories',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllCategories());
    })
  );

  router.put(
    '/categories',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      assertNonEmptyString(body.id, 'id');
      assertNonEmptyString(body.key, 'key');
      assertNonEmptyString(body.name, 'name');
      await repo.saveCategory(body as never);
      res.json({ ok: true });
    })
  );

  router.get(
    '/tags',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.getAllTags());
    })
  );

  router.put(
    '/tags',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      assertNonEmptyString(body.id, 'id');
      assertNonEmptyString(body.categoryId, 'categoryId');
      assertNonEmptyString(body.name, 'name');
      await repo.saveTag(body as never);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/tags/:id',
    handleRoute(async (req, res, repo) => {
      await repo.deleteTag(req.params.id);
      res.json({ ok: true });
    })
  );

  router.get(
    '/workflows/:id/tags',
    handleRoute(async (req, res, repo) => {
      res.json(await repo.getWorkflowTags(req.params.id));
    })
  );

  router.put(
    '/workflows/:id/tags',
    handleRoute(async (req, res, repo) => {
      const tags = Array.isArray(req.body?.tags) ? req.body.tags : [];
      await repo.setWorkflowTags(req.params.id, tags);
      res.json({ ok: true });
    })
  );

  router.get(
    '/agent-sessions/:scopeKey',
    handleRoute(async (req, res, repo) => {
      const scopeKey = assertNonEmptyString(req.params.scopeKey, 'scopeKey').slice(0, 128);
      res.json((await repo.getAgentSession(scopeKey)) || { updatedAt: 0, messages: [] });
    })
  );

  router.put(
    '/agent-sessions/:scopeKey',
    handleRoute(async (req, res, repo) => {
      const scopeKey = assertNonEmptyString(req.params.scopeKey, 'scopeKey').slice(0, 128);
      const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      await repo.saveAgentSession(scopeKey, messages);
      res.json({ ok: true });
    })
  );

  router.get(
    '/backup',
    handleRoute(async (_req, res, repo) => {
      res.json(await repo.exportFullBackup());
    })
  );

  router.post(
    '/backup',
    handleRoute(async (req, res, repo) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('备份文件格式无效，应为 JSON 对象');
      }
      res.json(await repo.importFullBackup(body));
    })
  );
}
