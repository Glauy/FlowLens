/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { getConfiguredPythonBackendUrl, isPythonProxyActive } from '../agent/hosts/flowlens/pythonProxyGateway.ts';
import {
  getActiveAgentRuntimeId,
  listAllAgentRuntimeIds,
  resolveAgentRuntime
} from '../agent/hosts/flowlens/runtimeRegistry.ts';
import {
  extractAccessToken,
  isAccessTokenRequired,
  isCustomComfyUrlAllowed,
  verifyAccessToken
} from '../config/accessAuth.ts';
import { listLlmProvidersPublicInfo } from '../llm/providerRegistry.ts';
import { getWorkspaceRuntimeConfig } from '../storage/workspaceRuntime.ts';

export function createSystemRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/v1/system/capabilities', async (_req, res) => {
    const workspaceCfg = getWorkspaceRuntimeConfig();
    const activeRuntimeId = getActiveAgentRuntimeId();
    const runtime = resolveAgentRuntime(activeRuntimeId);
    const llmInfo = listLlmProvidersPublicInfo();
    const hasValidPythonUrl = Boolean(getConfiguredPythonBackendUrl());
    const pythonProxyActive = isPythonProxyActive();
    const runtimeAvailability = runtime.getAvailabilityDetail
      ? await runtime.getAvailabilityDetail()
      : { ready: await runtime.isAvailable() };

    res.json({
      backendKind: pythonProxyActive ? 'python-fastapi' : 'node-transition',
      pythonBackendConfigured: hasValidPythonUrl,
      security: {
        authRequired: isAccessTokenRequired(),
        allowCustomComfyUrl: isCustomComfyUrlAllowed()
      },
      storage: {
        mode: 'sqlite-workspace',
        configured: workspaceCfg.configured,
        workspaceDir: workspaceCfg.workspaceDir || undefined,
        sqlitePath: workspaceCfg.sqlitePath || undefined,
        workspaceSource: workspaceCfg.usingDefaultDir ? 'default' : 'env'
      },
      agent: {
        activeRuntime: activeRuntimeId,
        availableRuntimes: listAllAgentRuntimeIds(),
        llmReady: runtimeAvailability.ready,
        llmReadyReason: runtimeAvailability.reason,
        defaultLlmProvider: llmInfo.defaultProviderId
      }
    });
  });

  router.post('/v1/system/verify-token', (req, res) => {
    if (!isAccessTokenRequired()) {
      res.json({ ok: true, authRequired: false });
      return;
    }
    const candidate = extractAccessToken(req);
    if (verifyAccessToken(candidate)) {
      res.json({ ok: true, authRequired: true });
      return;
    }
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: '访问口令不正确，请重新核对。'
    });
  });

  return router;
}
