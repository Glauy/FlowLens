/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Recursive payload sanitizer for governance trace/audit storage.
 *
 * Business-agnostic: redacts credential-like keys, omits large inline data URLs,
 * bounds strings/arrays/depth and tolerates circular object graphs.
 */

export interface PayloadSanitizePolicy {
  maxStringLength?: number;
  maxArrayLength?: number;
  maxDepth?: number;
  /** Extra exact key names (case/separator-insensitive) to redact. */
  redactedKeys?: string[];
  /** Replace sensitive keys with `[REDACTED]`. Defaults to true. */
  redactSensitiveKeys?: boolean;
  /** Replace inline data: URLs with a short marker. Defaults to true. */
  omitDataUrls?: boolean;
}

export interface ResolvedPayloadSanitizePolicy {
  maxStringLength: number;
  maxArrayLength: number;
  maxDepth: number;
  redactedKeys: Set<string>;
  redactSensitiveKeys: boolean;
  omitDataUrls: boolean;
}

const DEFAULT_POLICY = {
  maxStringLength: 4000,
  maxArrayLength: 100,
  maxDepth: 6
} as const;

const REDACTED = '[REDACTED]';

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function resolvePayloadSanitizePolicy(
  policy?: PayloadSanitizePolicy
): ResolvedPayloadSanitizePolicy {
  return {
    maxStringLength: Math.max(0, policy?.maxStringLength ?? DEFAULT_POLICY.maxStringLength),
    maxArrayLength: Math.max(0, policy?.maxArrayLength ?? DEFAULT_POLICY.maxArrayLength),
    maxDepth: Math.max(0, policy?.maxDepth ?? DEFAULT_POLICY.maxDepth),
    redactedKeys: new Set((policy?.redactedKeys ?? []).map(normalizeKey)),
    redactSensitiveKeys: policy?.redactSensitiveKeys ?? true,
    omitDataUrls: policy?.omitDataUrls ?? true
  };
}

function isSensitiveKey(
  key: string,
  policy: ResolvedPayloadSanitizePolicy
): boolean {
  const normalized = normalizeKey(key);
  if (!normalized) return false;
  if (policy.redactedKeys.has(normalized)) return true;
  if (!policy.redactSensitiveKeys) return false;

  return (
    normalized === 'token' ||
    normalized === 'authorization' ||
    normalized.endsWith('authorization') ||
    normalized === 'cookie' ||
    normalized === 'setcookie' ||
    normalized === 'credential' ||
    normalized.endsWith('credential') ||
    normalized.includes('credentials') ||
    normalized.includes('apikey') ||
    normalized.includes('accesskey') ||
    normalized.includes('privatekey') ||
    normalized.includes('secret') ||
    normalized.includes('password') ||
    normalized.includes('passwd') ||
    normalized === 'accesstoken' ||
    normalized === 'refreshtoken' ||
    normalized === 'idtoken' ||
    normalized === 'authtoken' ||
    normalized === 'sessiontoken' ||
    normalized === 'bearertoken'
  );
}

function truncateString(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}... [truncated ${value.length - maxLength} chars]`;
}

function sanitizeInternal(
  value: unknown,
  policy: ResolvedPayloadSanitizePolicy,
  depth: number,
  path: Set<object>
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (/^data:[^,]*;base64,/i.test(value) && policy.omitDataUrls) {
      return `[omitted data URL (${value.length} chars)]`;
    }
    return truncateString(value, policy.maxStringLength);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function') return '[Function]';
  if (typeof value === 'symbol') return String(value);
  if (value instanceof Date) return value.toISOString();

  if (depth > policy.maxDepth) return '[Max depth exceeded]';
  if (typeof value === 'object') {
    if (path.has(value)) return '[Circular]';
    path.add(value);
    try {
      if (Array.isArray(value)) {
        const limit = Math.min(value.length, policy.maxArrayLength);
        const sanitized = value
          .slice(0, limit)
          .map(item => sanitizeInternal(item, policy, depth + 1, path));
        if (value.length > limit) {
          sanitized.push(`[+${value.length - limit} more items truncated]`);
        }
        return sanitized;
      }

      const output: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (isSensitiveKey(key, policy)) {
          output[key] = REDACTED;
          continue;
        }
        output[key] = sanitizeInternal(entry, policy, depth + 1, path);
      }
      return output;
    } finally {
      path.delete(value);
    }
  }
  return String(value);
}

export function sanitizePayload(
  value: unknown,
  policy?: PayloadSanitizePolicy | ResolvedPayloadSanitizePolicy
): unknown {
  const resolved =
    policy && 'redactedKeys' in policy && policy.redactedKeys instanceof Set
      ? (policy as ResolvedPayloadSanitizePolicy)
      : resolvePayloadSanitizePolicy(policy as PayloadSanitizePolicy | undefined);
  return sanitizeInternal(value, resolved, 0, new Set<object>());
}
