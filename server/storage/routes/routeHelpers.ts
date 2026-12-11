/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';
import type { IWorkspaceRepository } from '../types.ts';
import { getConfiguredWorkspaceRepository } from '../workspaceRuntime.ts';

export type StorageRouteHandler = (
  fn: (
    req: express.Request,
    res: express.Response,
    repo: IWorkspaceRepository
  ) => Promise<void>
) => express.RequestHandler;

export function createStorageRouteHandler(): StorageRouteHandler {
  return fn => async (req, res) => {
    const repo = getConfiguredWorkspaceRepository();
    if (!repo) {
      res.status(503).json({
        code: 'WORKSPACE_NOT_CONFIGURED',
        error: '服务端尚未配置 FLOWLENS_WORKSPACE_DIR，当前处于浏览器 IndexedDB 默认模式。'
      });
      return;
    }
    try {
      // Guarantee schema + default taxonomy exist even when a client bypasses
      // the explicit /initialize call (CLI, curl, future automation).
      await repo.initialize();
      await fn(req, res, repo);
    } catch (err: unknown) {
      if (res.headersSent) return;
      const msg = err instanceof Error ? err.message : '存储服务操作失败';
      const isClientErr = /必填|缺少|无效|格式|边界/.test(msg);
      res.status(isClientErr ? 400 : 500).json({
        code: isClientErr ? 'INVALID_REQUEST' : 'STORAGE_ERROR',
        error: msg
      });
    }
  };
}

export function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`缺少必填字符串字段: ${fieldName}`);
  }
  return value.trim();
}
