/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type express from 'express';
import { isProductionEnv } from './runtimeEnv.ts';

export function getConfiguredAccessToken(): string {
  return (process.env.FLOWLENS_ACCESS_TOKEN || '').trim();
}

export function isAccessTokenRequired(): boolean {
  return getConfiguredAccessToken().length > 0;
}

export function isCustomComfyUrlAllowed(): boolean {
  const raw = (process.env.FLOWLENS_ALLOW_CUSTOM_COMFY_URL || '').trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  // Default: allow localhost/LAN overrides in development; lock to server COMFYUI_API_URL in production.
  return !isProductionEnv();
}

export function extractAccessToken(req: express.Request): string {
  const authHeader = req.get('authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (bearerMatch && bearerMatch[1]) {
    return bearerMatch[1].trim();
  }
  const tokenHeader = req.get('x-flowlens-token') || '';
  return tokenHeader.trim();
}

export function verifyAccessToken(candidate: string): boolean {
  const expected = getConfiguredAccessToken();
  if (!expected) return true;
  const cleanCandidate = (candidate || '').trim();
  if (!cleanCandidate) return false;
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const candidateDigest = crypto.createHash('sha256').update(cleanCandidate, 'utf8').digest();
  return crypto.timingSafeEqual(expectedDigest, candidateDigest);
}

export interface AccessTokenGuardOptions {
  /**
   * When true, non-sensitive GET/HEAD/OPTIONS reads remain accessible while
   * write mutations (and optional extra sensitive paths) require the token.
   */
  allowPublicReads?: boolean;
  protectedReadPrefixes?: string[];
}

export function createAccessTokenGuard(
  options?: AccessTokenGuardOptions
): express.RequestHandler {
  return (req, res, next) => {
    if (!isAccessTokenRequired()) {
      next();
      return;
    }

    const method = req.method.toUpperCase();
    const isReadMethod = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
    const pathLower = (req.path || '/').toLowerCase();
    const isProtectedRead = (options?.protectedReadPrefixes || []).some(prefix =>
      pathLower === prefix.toLowerCase() || pathLower.startsWith(`${prefix.toLowerCase()}/`)
    );

    if (options?.allowPublicReads && isReadMethod && !isProtectedRead) {
      next();
      return;
    }

    const candidate = extractAccessToken(req);
    if (verifyAccessToken(candidate)) {
      next();
      return;
    }

    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: '当前服务已开启访问口令保护，请输入有效的访问口令后再继续。'
    });
  };
}
