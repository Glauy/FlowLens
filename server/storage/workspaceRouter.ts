/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { mountAssetRoutes } from './routes/assetRoutes.ts';
import { createStorageRouteHandler } from './routes/routeHelpers.ts';
import { mountTaxonomyAndBackupRoutes } from './routes/taxonomyAndBackupRoutes.ts';
import { mountWorkflowRoutes } from './routes/workflowRoutes.ts';

export {
  closeWorkspaceRepository,
  getConfiguredWorkspaceRepository,
  getWorkspaceRuntimeConfig
} from './workspaceRuntime.ts';

export function createWorkspaceStorageRouter(): express.Router {
  const router = express.Router();
  const handleRoute = createStorageRouteHandler();

  router.post(
    '/initialize',
    handleRoute(async (_req, res, repo) => {
      await repo.initialize();
      res.json({ ok: true, config: repo.getConfig() });
    })
  );

  mountWorkflowRoutes(router, handleRoute);
  mountAssetRoutes(router, handleRoute);
  mountTaxonomyAndBackupRoutes(router, handleRoute);

  return router;
}
