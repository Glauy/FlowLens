/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createAgentRouter } from './server/agent/agentRouter.ts';
import { createPythonProxyMiddleware } from './server/agent/pythonProxyGateway.ts';
import { getActiveAgentRuntimeId } from './server/agent/runtimeRegistry.ts';
import { createAccessTokenGuard } from './server/config/accessAuth.ts';
import { getRuntimeMode, isProductionEnv } from './server/config/runtimeEnv.ts';
import {
  apiJsonErrorMiddleware,
  securityHeadersMiddleware
} from './server/http/errorMiddleware.ts';
import { createLlmRouter } from './server/http/llmRouter.ts';
import { createSystemRouter } from './server/http/systemRouter.ts';
import { attachComfyWsServer, createComfyUiRouter } from './server/services/comfyUiConnector.ts';
import { createWorkspaceStorageRouter } from './server/storage/workspaceRouter.ts';
import {
  closeWorkspaceRepository,
  getWorkspaceRuntimeConfig
} from './server/storage/workspaceRuntime.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = isProductionEnv();

async function bootstrapServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '16mb' }));

  const requireStorageAuth = createAccessTokenGuard({
    allowPublicReads: true,
    protectedReadPrefixes: ['/backup', '/agent-sessions']
  });
  const requireProtectedApiAuth = createAccessTokenGuard();

  // System health, capabilities & token probe
  app.use('/api', createSystemRouter());

  // Canonical Storage Repository Endpoints (SQLite + Local Workspace Directory)
  app.use('/api/v1/storage', requireStorageAuth, createWorkspaceStorageRouter());

  // Canonical Agent Runtime SSE & Governance Endpoints (Pi Embedded / OpenCode / Python Proxy)
  app.use('/api/v1/assistant', requireProtectedApiAuth, createAgentRouter());

  // Controlled Local ComfyUI Live Environment Verification & Execution Connector
  app.use('/api/v1/comfyui', requireProtectedApiAuth, createComfyUiRouter());

  // Forward /api/llm/* to Python FastAPI when AGENT_RUNTIME=python-proxy is active, otherwise local LLM handlers
  app.use('/api/llm', requireProtectedApiAuth, createPythonProxyMiddleware('/api/llm'));
  app.use('/api/llm', requireProtectedApiAuth, createLlmRouter());

  // Structured JSON error handler for all /api/* routes (prevents raw HTML error leaks)
  app.use('/api', apiJsonErrorMiddleware);

  if (IS_PRODUCTION) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    const wsCfg = getWorkspaceRuntimeConfig();
    console.log(
      `[FlowLens Server] http://0.0.0.0:${PORT} (${getRuntimeMode()}) | Storage=${
        wsCfg.configured ? `SQLite(${wsCfg.workspaceDir})` : 'IndexedDB(default)'
      } | AgentRuntime=${getActiveAgentRuntimeId()}`
    );
  });

  const closeComfyWs = attachComfyWsServer(server);

  let shuttingDown = false;
  const gracefulShutdown = (signalName: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[FlowLens Server] Received ${signalName}, shutting down cleanly...`);
    closeComfyWs();
    closeWorkspaceRepository();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
}

bootstrapServer().catch(err => {
  console.error('[FlowLens Server] Failed to start:', err);
  process.exit(1);
});
