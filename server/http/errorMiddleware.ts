/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';

export function securityHeadersMiddleware(
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
}

export function apiJsonErrorMiddleware(
  err: unknown,
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const errObj = (err && typeof err === 'object' ? err : {}) as {
    status?: number;
    statusCode?: number;
    type?: string;
    message?: string;
  };

  if (errObj.type === 'entity.too.large' || errObj.status === 413) {
    res.status(413).json({
      code: 'PAYLOAD_TOO_LARGE',
      error: '请求体超过服务端上限（16MB），请减少单次上传的数据规模。'
    });
    return;
  }

  if (
    errObj.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && errObj.status === 400)
  ) {
    res.status(400).json({
      code: 'INVALID_JSON',
      error: '请求体 JSON 格式解析失败，请检查数据格式。'
    });
    return;
  }

  const statusCode =
    typeof errObj.statusCode === 'number'
      ? errObj.statusCode
      : typeof errObj.status === 'number'
      ? errObj.status
      : 500;

  res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
    code: 'API_ERROR',
    error: errObj.message || '服务端处理请求失败'
  });
}
