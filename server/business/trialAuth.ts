import crypto from 'crypto';
import type { Request } from 'express';

export const TRIAL_SESSION_COOKIE_NAME = 'ledgerlikho_trial_session';
export const TRIAL_DEV_PREVIEW_HEADER = 'x-ledgerly-trial-session';
export const TRIAL_SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;

export interface TrialAuthOptions {
  username?: string;
  passwordHash?: string;
  sessionTtlSeconds?: number;
  rateLimitMaxFailures?: number;
  rateLimitWindowMs?: number;
}

export interface ResolvedTrialCredentials {
  username: string;
  passwordHash: string;
}

/**
 * Produces a salted scrypt password hash suitable for TRIAL_PASSWORD_HASH.
 * Format: scrypt$<N>$<r>$<p>$<saltHex>$<derivedKeyHex>
 */
export function hashTrialPassword(password: string): string {
  if (!password || password.length < 1) {
    throw new Error('Password must not be empty.');
  }
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function isValidScryptHashFormat(storedHash: string): boolean {
  const parts = storedHash.trim().split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || N < 1024 || !Number.isInteger(r) || r < 1 || !Number.isInteger(p) || p < 1) {
    return false;
  }
  return /^[0-9a-f]{16,}$/i.test(parts[4]) && /^[0-9a-f]{32,}$/i.test(parts[5]);
}

/**
 * Constant-time scrypt verification against a stored hash string.
 * Returns false on malformed hashes without throwing.
 */
export function verifyTrialPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.trim().split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || N < 1024 || !Number.isInteger(r) || r < 1 || !Number.isInteger(p) || p < 1) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[4], 'hex');
    const expected = Buffer.from(parts[5], 'hex');
    if (salt.length < 8 || expected.length < 16) return false;
    const derived = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Constant-time username equality check (case-insensitive on trimmed input).
 */
export function verifyTrialUsername(provided: string, expected: string): boolean {
  const a = crypto
    .createHash('sha256')
    .update(provided.trim().toLowerCase(), 'utf8')
    .digest();
  const b = crypto
    .createHash('sha256')
    .update(expected.trim().toLowerCase(), 'utf8')
    .digest();
  return crypto.timingSafeEqual(a, b);
}

function normalizeEnvValue(raw: string | undefined, optionalPrefix?: string): string {
  let val = (raw ?? '').trim();
  if (optionalPrefix && val.startsWith(optionalPrefix)) {
    val = val.slice(optionalPrefix.length).trim();
  }
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

export function getConfiguredTrialCredentials(
  options?: TrialAuthOptions
): ResolvedTrialCredentials | null {
  const username = normalizeEnvValue(options?.username ?? process.env.TRIAL_USERNAME, 'TRIAL_USERNAME=');
  const passwordHash = normalizeEnvValue(
    options?.passwordHash ?? process.env.TRIAL_PASSWORD_HASH,
    'TRIAL_PASSWORD_HASH='
  );
  if (!username || !passwordHash || !isValidScryptHashFormat(passwordHash)) {
    return null;
  }
  return { username, passwordHash };
}

export function isTrialSignInConfigured(options?: TrialAuthOptions): boolean {
  return getConfiguredTrialCredentials(options) !== null;
}

export function getTrialConfigIssue(
  options?: TrialAuthOptions
): 'missing' | 'invalid_hash_format' | null {
  const username = normalizeEnvValue(options?.username ?? process.env.TRIAL_USERNAME, 'TRIAL_USERNAME=');
  const passwordHash = normalizeEnvValue(
    options?.passwordHash ?? process.env.TRIAL_PASSWORD_HASH,
    'TRIAL_PASSWORD_HASH='
  );
  if (!username || !passwordHash) {
    return 'missing';
  }
  if (!isValidScryptHashFormat(passwordHash)) {
    return 'invalid_hash_format';
  }
  return null;
}

export function generateTrialSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashTrialSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const segment of cookieHeader.split(';')) {
    const eqIndex = segment.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = segment.slice(0, eqIndex).trim();
    const val = segment.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function isSecureCookieContext(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    if (forwardedProto.split(',')[0].trim().toLowerCase() === 'https') {
      return true;
    }
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.toLowerCase().startsWith('https://')) {
    return true;
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer.toLowerCase().startsWith('https://')) {
    return true;
  }
  const host = (
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '') ||
    (typeof req.headers.host === 'string' ? req.headers.host.trim() : '')
  ).toLowerCase();
  if (host.endsWith('.run.app')) {
    return true;
  }
  return false;
}

export function buildTrialSessionCookie(
  rawToken: string,
  maxAgeSeconds: number,
  secure: boolean
): string {
  const parts = [
    `${TRIAL_SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/api/business',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function buildClearTrialSessionCookie(secure: boolean): string {
  const parts = [
    `${TRIAL_SESSION_COOKIE_NAME}=`,
    'Path=/api/business',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export interface TrialLoginRateLimiter {
  check(ipKey: string): { allowed: boolean; retryAfterSeconds: number };
  recordFailure(ipKey: string): void;
  clear(ipKey: string): void;
}

export function createTrialLoginRateLimiter(params?: {
  maxFailures?: number;
  windowMs?: number;
}): TrialLoginRateLimiter {
  const maxFailures = params?.maxFailures ?? 5;
  const windowMs = params?.windowMs ?? 15 * 60 * 1000;
  const failuresByIp = new Map<string, number[]>();

  const prune = (ipKey: string, now: number): number[] => {
    const cutoff = now - windowMs;
    const recent = (failuresByIp.get(ipKey) ?? []).filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      failuresByIp.delete(ipKey);
    } else {
      failuresByIp.set(ipKey, recent);
    }
    return recent;
  };

  return {
    check(ipKey: string) {
      const now = Date.now();
      const recent = prune(ipKey, now);
      if (recent.length >= maxFailures) {
        const oldestRelevant = recent[0];
        const retryAfterMs = Math.max(1000, oldestRelevant + windowMs - now);
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
    recordFailure(ipKey: string) {
      const now = Date.now();
      const recent = prune(ipKey, now);
      recent.push(now);
      failuresByIp.set(ipKey, recent);
      // Bound map memory in case of distributed failed attempts
      if (failuresByIp.size > 2000) {
        const firstKey = failuresByIp.keys().next().value;
        if (firstKey) failuresByIp.delete(firstKey);
      }
    },
    clear(ipKey: string) {
      failuresByIp.delete(ipKey);
    },
  };
}
