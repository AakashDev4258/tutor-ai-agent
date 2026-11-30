import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NextFunction, Request, Response } from 'express';
import { TtlCache } from './utils/responseCache.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  provider?: 'supabase';
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
  accessToken?: string;
  authMs?: number;
  authCacheHit?: boolean;
}

const AUTH_CACHE_TTL_MS = 45_000;
const verifiedTokenCache = new TtlCache<AuthenticatedUser>({
  maxEntries: 500,
  defaultTtlMs: AUTH_CACHE_TTL_MS,
});

export function extractJwtExpiryMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson) as { exp?: unknown };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
}

export function hashAuthToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function getCachedAuthUser(token: string): AuthenticatedUser | undefined {
  return verifiedTokenCache.get(hashAuthToken(token));
}

export function setCachedAuthUser(token: string, user: AuthenticatedUser, nowMs = Date.now()): void {
  const jwtExpiryMs = extractJwtExpiryMs(token);
  const remainingJwtMs = jwtExpiryMs ? jwtExpiryMs - nowMs - 2_000 : AUTH_CACHE_TTL_MS;
  if (remainingJwtMs <= 500) return;
  const ttl = Math.min(AUTH_CACHE_TTL_MS, remainingJwtMs);
  verifiedTokenCache.set(hashAuthToken(token), user, ttl);
}

export function clearAuthTokenCache(): void {
  verifiedTokenCache.clear();
}

export function isValidSupabaseUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function classifySupabaseKey(key: string): 'publishable' | 'secret' | 'jwt' | 'other' | 'missing' {
  if (!key) return 'missing';
  if (key.startsWith('sb_publishable_')) return 'publishable';
  if (key.startsWith('sb_secret_')) return 'secret';
  if (key.startsWith('eyJ')) return 'jwt';
  return 'other';
}

export function getSupabaseEnv(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
} {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  return { url, anonKey, serviceRoleKey };
}

export function getSupabaseConfigSummary(): {
  urlValid: boolean;
  urlHost: string;
  hasAnonKey: boolean;
  anonKeyKind: ReturnType<typeof classifySupabaseKey>;
  hasServiceRoleKey: boolean;
  serviceKeyKind: ReturnType<typeof classifySupabaseKey>;
} {
  const { url, anonKey, serviceRoleKey } = getSupabaseEnv();
  const urlValid = isValidSupabaseUrl(url);
  let urlHost = '';
  if (urlValid) {
    try {
      urlHost = new URL(url).host;
    } catch {
      urlHost = '';
    }
  }
  return {
    urlValid,
    urlHost,
    hasAnonKey: Boolean(anonKey),
    anonKeyKind: classifySupabaseKey(anonKey),
    hasServiceRoleKey: Boolean(serviceRoleKey),
    serviceKeyKind: classifySupabaseKey(serviceRoleKey),
  };
}

export function isSupabaseServerConfigured(): boolean {
  const { url, anonKey, serviceRoleKey } = getSupabaseEnv();
  return isValidSupabaseUrl(url) && Boolean(serviceRoleKey || anonKey);
}

export function getSupabaseAdminClient(): SupabaseClient {
  const { url, serviceRoleKey, anonKey } = getSupabaseEnv();
  const key = serviceRoleKey || anonKey;
  if (!isValidSupabaseUrl(url) || !key) {
    throw new Error('Supabase credentials (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY) are not configured.');
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function getSupabaseUserClient(accessToken: string): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    throw new Error('Supabase credentials (SUPABASE_URL and SUPABASE_ANON_KEY) are not configured.');
  }
  return createClient(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function requireSupabaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const startedAt = performance.now();
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Empty token.' });
    return;
  }

  if (!isSupabaseServerConfigured()) {
    res.status(503).json({
      error: 'Authentication backend is not configured yet.',
    });
    return;
  }

  const cachedUser = getCachedAuthUser(token);
  if (cachedUser) {
    req.authUser = cachedUser;
    req.accessToken = token;
    req.authCacheHit = true;
    req.authMs = Math.round(performance.now() - startedAt);
    next();
    return;
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user) {
      const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
      const fullName =
        typeof meta.full_name === 'string'
          ? meta.full_name
          : typeof meta.name === 'string'
            ? meta.name
            : '';

      const authUser: AuthenticatedUser = {
        uid: data.user.id,
        email: data.user.email ?? '',
        name: fullName,
        emailVerified: Boolean(data.user.email_confirmed_at),
        provider: 'supabase',
      };
      setCachedAuthUser(token, authUser);

      req.authUser = authUser;
      req.accessToken = token;
      req.authCacheHit = false;
      req.authMs = Math.round(performance.now() - startedAt);
      next();
      return;
    }

    res.status(401).json({
      error: 'Invalid or expired authentication session. Please sign in again.',
    });
  } catch {
    res.status(401).json({
      error: 'Unable to verify authentication session. Please sign in again.',
    });
  }
}

export const requireAuth = requireSupabaseAuth;

// Sliding-window rate limiter per authenticated student UID
const requestBuckets = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;
const MAX_RATE_LIMIT_BUCKETS = 2000;

export function pruneRateLimiterBuckets(now = Date.now(), maxBuckets = MAX_RATE_LIMIT_BUCKETS): void {
  for (const [key, ts] of requestBuckets.entries()) {
    const active = ts.filter((t) => now - t < WINDOW_MS);
    if (active.length === 0) {
      requestBuckets.delete(key);
    } else if (active.length !== ts.length) {
      requestBuckets.set(key, active);
    }
  }
  while (requestBuckets.size > maxBuckets) {
    const oldestKey = requestBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    requestBuckets.delete(oldestKey);
  }
}

export function getRateLimiterBucketCount(): number {
  return requestBuckets.size;
}

export function aiRateLimiter(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const uid = req.authUser?.uid ?? req.ip ?? 'anonymous';
  const now = Date.now();

  if (requestBuckets.size > 250) {
    pruneRateLimiterBuckets(now);
  }

  const timestamps = (requestBuckets.get(uid) ?? []).filter((t) => now - t < WINDOW_MS);

  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    requestBuckets.set(uid, timestamps);
    res.status(429).json({
      error: 'Too many AI requests in a short period. Please wait a few seconds before trying again.',
    });
    return;
  }

  timestamps.push(now);
  requestBuckets.set(uid, timestamps);
  next();
}
