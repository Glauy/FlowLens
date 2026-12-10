/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type RuntimeMode = 'development' | 'production';

/**
 * Canonical server runtime environment aligned with Node (`NODE_ENV`)
 * and Vite frontend conventions (`import.meta.env.MODE`: 'development' | 'production').
 *
 * - `npm run dev` (`tsx server.ts`) defaults to `'development'`.
 * - `npm start` (`NODE_ENV=production node server.ts`) runs in `'production'`.
 */
export function getRuntimeMode(): RuntimeMode {
  const raw = (process.env.NODE_ENV || '').trim().toLowerCase();
  return raw === 'production' ? 'production' : 'development';
}

export function isDevelopmentEnv(): boolean {
  return getRuntimeMode() === 'development';
}

export function isProductionEnv(): boolean {
  return getRuntimeMode() === 'production';
}
