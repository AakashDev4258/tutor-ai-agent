import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleRedirectUrl,
  isAuthCallbackRoute,
  mapOAuthErrorMessage,
  parseAuthCallbackUrl,
} from './authCallback';

test('isAuthCallbackRoute and buildGoogleRedirectUrl normalize paths cleanly', () => {
  assert.equal(isAuthCallbackRoute('/auth/callback'), true);
  assert.equal(isAuthCallbackRoute('/auth/callback/'), true);
  assert.equal(isAuthCallbackRoute('/'), false);
  assert.equal(
    buildGoogleRedirectUrl('https://tutor.example.com/'),
    'https://tutor.example.com/auth/callback'
  );
});

test('parseAuthCallbackUrl extracts PKCE code, hash tokens, and OAuth errors', () => {
  const pkce = parseAuthCallbackUrl('https://app.example.com/auth/callback?code=abc-123');
  assert.equal(pkce.isCallbackPath, true);
  assert.equal(pkce.code, 'abc-123');
  assert.equal(pkce.hasAuthPayload, true);

  const errCb = parseAuthCallbackUrl(
    'https://app.example.com/auth/callback?error=access_denied&error_description=User+cancelled'
  );
  assert.equal(errCb.isCallbackPath, true);
  assert.equal(errCb.error, 'access_denied');
  assert.equal(errCb.errorDescription, 'User cancelled');
  assert.equal(errCb.hasAuthPayload, true);

  const hashCb = parseAuthCallbackUrl(
    'https://app.example.com/auth/callback#access_token=tok1&refresh_token=ref1&type=recovery'
  );
  assert.equal(hashCb.accessToken, 'tok1');
  assert.equal(hashCb.refreshToken, 'ref1');
  assert.equal(hashCb.type, 'recovery');
});

test('mapOAuthErrorMessage maps cancellation, redirect mismatch, OAuth config, conflicts, PKCE, and network errors', () => {
  assert.match(
    mapOAuthErrorMessage({ error: 'access_denied', errorDescription: 'The user denied access' }),
    /cancelled/i
  );
  assert.match(
    mapOAuthErrorMessage({ errorDescription: 'redirect_uri_mismatch' }, 'https://tutor.example.com'),
    /https:\/\/tutor\.example\.com\/auth\/callback/
  );
  assert.match(
    mapOAuthErrorMessage({ error: 'invalid_client', rawMessage: 'Unsupported provider' }),
    /configuration/i
  );
  assert.match(
    mapOAuthErrorMessage({ errorCode: 'identity_already_exists' }),
    /already exists/i
  );
  assert.match(
    mapOAuthErrorMessage({ rawMessage: 'invalid flow_state_not_found during code verifier exchange' }),
    /session exchange/i
  );
  assert.match(
    mapOAuthErrorMessage({ rawMessage: 'invalid flow state, no valid flow state found' }),
    /session exchange/i
  );
  assert.match(
    mapOAuthErrorMessage({ rawMessage: 'TypeError: Failed to fetch' }),
    /Network error/i
  );
});
