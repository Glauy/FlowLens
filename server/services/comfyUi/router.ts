/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import type { ComfyWorkflowRaw } from '../../../src/types/workflow.ts';
import type { ComfyExecutionMode, ComfyExecutionSseEvent } from '../../../src/lib/backend/comfyProtocol.ts';
import { createConcurrencyGuard } from '../../config/urlSafety.ts';
import type { IComfyUiGateway } from './gatewayInterface.ts';
import { resolveComfyUiGateway } from './gatewayRegistry.ts';

function writeSseFrame(res: express.Response, payload: ComfyExecutionSseEvent): void {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export function createComfyUiRouter(
  gatewayOverrides?: Partial<Record<ComfyExecutionMode, IComfyUiGateway>> | IComfyUiGateway
): express.Router {
  const router = express.Router();
  const guard = createConcurrencyGuard({ maxConcurrent: 6, label: 'ComfyUI 运行时通信' });

  const pickGateway = (rawMode: unknown): IComfyUiGateway => {
    if (gatewayOverrides && typeof (gatewayOverrides as IComfyUiGateway).queuePrompt === 'function') {
      return gatewayOverrides as IComfyUiGateway;
    }
    // Canonical contract is ?mode=sim|live; the body fallback keeps older clients working.
    return resolveComfyUiGateway(
      rawMode,
      gatewayOverrides as Partial<Record<ComfyExecutionMode, IComfyUiGateway>> | undefined
    ).gateway;
  };

  router.post('/status', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode ?? req.body?.mode);
    const url = typeof req.body?.comfyUrl === 'string' ? req.body.comfyUrl : undefined;
    const forceRefresh = Boolean(req.body?.forceRefresh);
    const status = await gateway.probeStatus(url, { forceRefresh, signal: controller.signal });
    res.json(status);
  });

  router.get('/object-info/summary', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode);
    const comfyUrl = typeof req.query.comfyUrl === 'string' ? req.query.comfyUrl : undefined;
    const forceRefresh = req.query.forceRefresh === '1' || req.query.forceRefresh === 'true';
    const { statusCode, payload } = await gateway.getObjectInfoSummary(comfyUrl, {
      forceRefresh,
      signal: controller.signal
    });
    res.status(statusCode).json(payload);
  });

  router.post('/verify-workflow', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const rawWorkflow = req.body?.rawWorkflow as ComfyWorkflowRaw | undefined;
    if (!rawWorkflow || typeof rawWorkflow !== 'object' || !Array.isArray(rawWorkflow.nodes)) {
      res.status(400).json({ error: '缺少合法的 rawWorkflow.nodes 工作流结构。' });
      return;
    }
    const gateway = pickGateway(req.query.mode ?? req.body?.mode);
    const comfyUrl = typeof req.body?.comfyUrl === 'string' ? req.body.comfyUrl : undefined;
    const result = await gateway.verifyWorkflow(rawWorkflow, comfyUrl, controller.signal);
    res.json(result);
  });

  router.post('/upload-image', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode ?? req.body?.mode);
    const comfyUrl = typeof req.body?.comfyUrl === 'string' ? req.body.comfyUrl : undefined;
    const { statusCode, payload } = await gateway.uploadInputImage(
      {
        filename: req.body?.filename,
        dataUrl: req.body?.dataUrl,
        subfolder: req.body?.subfolder,
        overwrite: req.body?.overwrite,
        comfyUrl
      },
      controller.signal
    );
    res.status(statusCode).json(payload);
  });

  router.post('/queue-prompt', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode ?? req.body?.mode);
    const comfyUrl = typeof req.body?.comfyUrl === 'string' ? req.body.comfyUrl : undefined;
    const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId : undefined;
    const speed = typeof req.body?.speed === 'number' ? req.body.speed : undefined;
    const useCache = typeof req.body?.useCache === 'boolean' ? req.body.useCache : undefined;
    const { statusCode, payload } = await gateway.queuePrompt(req.body?.prompt, {
      overrideUrl: comfyUrl,
      clientId,
      speed,
      useCache,
      signal: controller.signal
    });
    res.status(statusCode).json(payload);
  });

  router.post('/interrupt', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode ?? req.body?.mode);
    const comfyUrl = typeof req.body?.comfyUrl === 'string' ? req.body.comfyUrl : undefined;
    const promptId = typeof req.body?.promptId === 'string' ? req.body.promptId : undefined;
    const { statusCode, payload } = await gateway.interrupt(comfyUrl, controller.signal, promptId);
    res.status(statusCode).json(payload);
  });

  router.get('/prompt-status/:promptId', guard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode);
    const comfyUrl = typeof req.query.comfyUrl === 'string' ? req.query.comfyUrl : undefined;
    const { statusCode, payload } = await gateway.getPromptStatus(
      req.params.promptId,
      comfyUrl,
      controller.signal
    );
    res.status(statusCode).json(payload);
  });

  const serveOutputArtifact = async (req: express.Request, res: express.Response) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const gateway = pickGateway(req.query.mode);
    const comfyUrl = typeof req.query.comfyUrl === 'string' ? req.query.comfyUrl : undefined;
    const result = await gateway.fetchOutputArtifact(
      {
        filename: req.query.filename,
        subfolder: req.query.subfolder,
        type: req.query.type,
        kind: req.query.kind,
        comfyUrl
      },
      controller.signal
    );
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const inline =
      result.mimeType.startsWith('image/') ||
      result.mimeType.startsWith('video/') ||
      result.mimeType.startsWith('audio/') ||
      result.mimeType === 'text/plain' ||
      result.mimeType === 'text/markdown' ||
      result.mimeType === 'application/json';
    if (!inline) {
      const filename = typeof req.query.filename === 'string' ? req.query.filename : 'artifact';
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
      );
    }
    res.send(result.buffer);
  };

  router.get('/output-artifact', guard, serveOutputArtifact);
  // Backward-compatible alias for older clients.
  router.get('/output-image', guard, serveOutputArtifact);

  /**
   * Real-time ComfyUI SSE bridge (`text/event-stream`) fallback/companion alongside WebSocket (`/ws`).
   */
  router.get('/events', (req, res) => {
    const gateway = pickGateway(req.query.mode);
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
    const promptId =
      typeof req.query.promptId === 'string' && req.query.promptId.trim()
        ? req.query.promptId.trim()
        : undefined;
    const comfyUrl = typeof req.query.comfyUrl === 'string' ? req.query.comfyUrl : undefined;

    const controller = new AbortController();
    let ended = false;

    const closeStream = () => {
      if (ended) return;
      ended = true;
      if (!res.writableEnded) {
        res.end();
      }
    };

    const bridge = gateway.subscribeEvents({
      comfyUrl,
      clientId,
      promptId,
      signal: controller.signal,
      onEvent: ev => {
        if (!ended) {
          writeSseFrame(res, ev);
          if (ev.event === 'completed' || ev.event === 'error') {
            setTimeout(() => closeStream(), 120);
          }
        }
      },
      onClose: closeStream
    });

    if (!bridge.ok) {
      res.status(400).json({ error: bridge.error });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    req.on('close', () => {
      controller.abort();
      closeStream();
    });
  });

  return router;
}
