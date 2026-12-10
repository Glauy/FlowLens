/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { getConfiguredPythonBackendUrl, isPythonProxyActive } from '../agent/pythonProxyGateway.ts';
import {
  getActiveAgentRuntimeId,
  listAllAgentRuntimeIds,
  resolveAgentRuntime
} from '../agent/runtimeRegistry.ts';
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

    res.json({
      backendKind: pythonProxyActive ? 'python-fastapi' : 'node-transition',
      pythonBackendConfigured: hasValidPythonUrl,
      security: {
        authRequired: isAccessTokenRequired(),
        allowCustomComfyUrl: isCustomComfyUrlAllowed()
      },
      storage: {
        mode: workspaceCfg.configured ? 'sqlite-workspace' : 'indexeddb',
        configured: workspaceCfg.configured,
        workspaceDir: workspaceCfg.workspaceDir || undefined,
        sqlitePath: workspaceCfg.sqlitePath || undefined
      },
      agent: {
        activeRuntime: activeRuntimeId,
        availableRuntimes: listAllAgentRuntimeIds(),
        llmReady: await runtime.isAvailable(),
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
