/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { createConcurrencyGuard } from '../config/urlSafety.ts';
import { listLlmProvidersPublicInfo } from '../llm/providerRegistry.ts';
import { LlmApiError } from '../llm/types.ts';
import {
  organizeWorkflowWithLlm,
  type OrganizeWorkflowLlmInput
} from '../services/workflowSemanticOrganizer.ts';

export function createLlmRouter(): express.Router {
  const router = express.Router();
  const organizeConcurrencyGuard = createConcurrencyGuard({
    maxConcurrent: 4,
    label: '工作流语义整理'
  });

  router.get('/providers', (_req, res) => {
    res.json(listLlmProvidersPublicInfo());
  });

  router.post('/organize-workflow', organizeConcurrencyGuard, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      const body = req.body as {
        workflow?: OrganizeWorkflowLlmInput;
        providerId?: string;
        model?: string;
      };

      if (!body || !body.workflow || !Array.isArray(body.workflow.nodes)) {
        res.status(400).json({
          error: '请求缺少合法的 workflow 节点摘要数据。',
          code: 'INVALID_REQUEST'
        });
        return;
      }

      const result = await organizeWorkflowWithLlm(body.workflow, {
        providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        signal: controller.signal
      });

      if (!controller.signal.aborted && !res.writableEnded) {
        res.json(result);
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || res.writableEnded) return;
      if (err instanceof LlmApiError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          providerId: err.providerId
        });
        return;
      }

      const message = err instanceof Error ? err.message : '服务器内部错误';
      res.status(500).json({
        error: message,
        code: 'INTERNAL_ERROR'
      });
    }
  });

  return router;
}
