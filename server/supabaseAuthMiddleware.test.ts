import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiRateLimiter,
  clearAuthTokenCache,
  extractJwtExpiryMs,
  getCachedAuthUser,
  getRateLimiterBucketCount,
  getSupabaseConfigSummary,
  getSupabaseEnv,
  isSupabaseServerConfigured,
  isValidSupabaseUrl,
  pruneRateLimiterBuckets,
  setCachedAuthUser,
} from './supabaseAuthMiddleware';

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  }
}

test('isValidSupabaseUrl validates http/https URLs strictly', () => {
  assert.equal(isValidSupabaseUrl('https://abcxyz.supabase.co'), true);
  assert.equal(isValidSupabaseUrl('http://127.0.0.1:54321'), true);
  assert.equal(isValidSupabaseUrl('not-a-url'), false);
  assert.equal(isValidSupabaseUrl('ftp://example.com'), false);
  assert.equal(isValidSupabaseUrl(''), false);
});

test('getSupabaseEnv maps both legacy and publishable/secret key aliases', () => {
  withEnv(
    {
      SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_ANON_KEY: undefined,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo123',
      SUPABASE_SERVICE_ROLE_KEY: undefined,
      SUPABASE_SECRET_KEY: 'sb_secret_demo456',
    },
    () => {
      const env = getSupabaseEnv();
      assert.equal(env.url, 'https://demo.supabase.co');
      assert.equal(env.anonKey, 'sb_publishable_demo123');
      assert.equal(env.serviceRoleKey, 'sb_secret_demo456');
      assert.equal(isSupabaseServerConfigured(), true);

      const summary = getSupabaseConfigSummary();
      assert.equal(summary.urlValid, true);
      assert.equal(summary.urlHost, 'demo.supabase.co');
      assert.equal(summary.anonKeyKind, 'publishable');
      assert.equal(summary.serviceKeyKind, 'secret');
    }
  );
});

test('auth token cache respects valid JWT exp claims and rejects near-expired tokens', () => {
  clearAuthTokenCache();
  const makeJwt = (expSeconds: number) => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'u1', exp: expSeconds })).toString('base64url');
    return `${header}.${payload}.sig`;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const validToken = makeJwt(nowSec + 120);
  const expiringSoonToken = makeJwt(nowSec + 1);

  assert.equal(extractJwtExpiryMs(validToken), (nowSec + 120) * 1000);
  assert.equal(extractJwtExpiryMs('malformed-token'), null);

  setCachedAuthUser(validToken, {
    uid: 'u1',
    email: 'aakash@example.com',
    name: 'Aakash',
    emailVerified: true,
  });
  assert.equal(getCachedAuthUser(validToken)?.uid, 'u1');

  setCachedAuthUser(expiringSoonToken, {
    uid: 'u1',
    email: 'aakash@example.com',
    name: 'Aakash',
    emailVerified: true,
  });
  assert.equal(getCachedAuthUser(expiringSoonToken), undefined);
  clearAuthTokenCache();
});

test('pruneRateLimiterBuckets removes expired buckets and enforces max bucket cap', () => {
  pruneRateLimiterBuckets(Date.now() + 120_000);
  assert.equal(getRateLimiterBucketCount(), 0);

  for (let i = 0; i < 6; i += 1) {
    let nextCalled = false;
    aiRateLimiter(
      { authUser: { uid: `uid-${i}`, email: '', name: '', emailVerified: true, provider: 'supabase' } } as never,
      { status: () => ({ json: () => undefined }) } as never,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, true);
  }

  assert.equal(getRateLimiterBucketCount(), 6);
  pruneRateLimiterBuckets(Date.now(), 3);
  assert.equal(getRateLimiterBucketCount(), 3);
  pruneRateLimiterBuckets(Date.now() + 120_000);
  assert.equal(getRateLimiterBucketCount(), 0);
});
