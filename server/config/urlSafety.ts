/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type express from 'express';

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // Carrier-grade NAT 100.64.0.0/10
    (a === 169 && b === 254) || // Link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/**
 * Checks whether a parsed URL hostname refers to loopback, link-local,
 * cloud metadata, or private IPv4/IPv6 ranges.
 */
export function isBlockedPrivateHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0:0:0:0:0:0:0:0' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // Standard IPv4 literal
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return isBlockedIpv4(host);
  }

  // IPv4-mapped IPv6 literal (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith('::ffff:')) {
    const tail = host.slice('::ffff:'.length);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(tail)) {
      return isBlockedIpv4(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIpv4(ipv4);
    }
    return true;
  }

  // IPv6 Unique Local (fc00::/7) and Link-Local (fe80::/10)
  if (host.includes(':')) {
    const firstHextet = host.split(':')[0] || '';
    if (/^f[cd][0-9a-f]{2}$/.test(firstHextet)) return true;
    if (/^fe[89ab][0-9a-f]$/.test(firstHextet)) return true;
  }

  return false;
}

export interface SafeUrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  reason?: string;
}

export function validateSafeRemoteHttpUrl(
  rawUrl: string,
  options?: { allowPrivateHost?: boolean }
): SafeUrlValidationResult {
  const cleaned = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    return { ok: false, reason: '地址为空' };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, reason: 'URL 格式无效' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: '仅支持 http/https 协议' };
  }

  if (!options?.allowPrivateHost && isBlockedPrivateHost(parsed.hostname)) {
    return { ok: false, reason: '禁止指向内网、保留网段或回环地址' };
  }

  return { ok: true, normalizedUrl: cleaned };
}

/**
 * Lightweight Express concurrency guard to protect LLM & Agent endpoints
 * from accidental burst traffic or runaway retry storms.
 */
export function createConcurrencyGuard(options: {
  maxConcurrent: number;
  label: string;
}): express.RequestHandler {
  let activeCount = 0;

  return (_req, res, next) => {
    if (activeCount >= options.maxConcurrent) {
      res.status(429).json({
        code: 'TOO_MANY_CONCURRENT_REQUESTS',
        error: `${options.label}当前并发已达上限（${options.maxConcurrent}），请稍候重试。`
      });
      return;
    }

    activeCount += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeCount = Math.max(0, activeCount - 1);
    };

    res.on('finish', release);
    res.on('close', release);
    next();
  };
}
