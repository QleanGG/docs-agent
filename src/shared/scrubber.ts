/**
 * Redacts common secret patterns from objects before logging.
 * Prevents API tokens, keys, and tokens from appearing in logs.
 */

const SECRET_PATTERNS = [
  /xapp-/i,
  /xox[baprs]/i,
  /sk-/i,
  /api[_-]?key/i,
  /bearer/i,
  /token/i,
  /password/i,
  /secret/i,
];

function isSecretKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    SECRET_PATTERNS.some((p) => p.test(lower)) ||
    lower.includes('token') ||
    lower.includes('key') ||
    lower.includes('secret') ||
    lower.includes('password') ||
    lower.includes('bearer') ||
    lower.includes('authorization')
  );
}

function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(value)) return '[REDACTED]';
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = isSecretKey(k) ? '[REDACTED]' : redact(v);
    }
    return result;
  }
  return '[REDACTED]';
}

export function scrubSecrets(obj: unknown): unknown {
  if (!obj) return obj;
  if (typeof obj === 'string') {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(obj)) return '[REDACTED]';
    }
    return obj;
  }
  return redact(obj);
}