export interface AuthCallbackParams {
  isCallbackPath: boolean;
  code: string;
  accessToken: string;
  refreshToken: string;
  type: string;
  error: string;
  errorCode: string;
  errorDescription: string;
  hasAuthPayload: boolean;
}

export function isAuthCallbackRoute(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/auth/callback';
}

export function buildGoogleRedirectUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/auth/callback`;
}

export function parseAuthCallbackUrl(href: string): AuthCallbackParams {
  let pathname = '/';
  let search = '';
  let hash = '';

  try {
    const parsed = new URL(href);
    pathname = parsed.pathname;
    search = parsed.search;
    hash = parsed.hash;
  } catch {
    const qIdx = href.indexOf('?');
    const hIdx = href.indexOf('#');
    if (qIdx >= 0) {
      search = href.slice(qIdx, hIdx >= 0 ? hIdx : undefined);
    }
    if (hIdx >= 0) {
      hash = href.slice(hIdx);
    }
    pathname = href.slice(0, qIdx >= 0 ? qIdx : hIdx >= 0 ? hIdx : undefined) || '/';
  }

  const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const pick = (key: string): string =>
    (queryParams.get(key) || hashParams.get(key) || '').trim();

  const code = pick('code');
  const accessToken = pick('access_token');
  const refreshToken = pick('refresh_token');
  const type = pick('type');
  const error = pick('error');
  const errorCode = pick('error_code');
  const errorDescription = pick('error_description');

  return {
    isCallbackPath: isAuthCallbackRoute(pathname),
    code,
    accessToken,
    refreshToken,
    type,
    error,
    errorCode,
    errorDescription,
    hasAuthPayload: Boolean(code || (accessToken && refreshToken) || error || errorCode || errorDescription),
  };
}

export function mapOAuthErrorMessage(
  input: {
    error?: string;
    errorCode?: string;
    errorDescription?: string;
    rawMessage?: string;
  },
  origin = ''
): string {
  const combined = [
    input.error || '',
    input.errorCode || '',
    input.errorDescription || '',
    input.rawMessage || '',
  ]
    .join(' ')
    .toLowerCase();

  if (
    combined.includes('access_denied') ||
    combined.includes('user_cancelled') ||
    combined.includes('canceled') ||
    combined.includes('cancelled') ||
    combined.includes('denied')
  ) {
    return 'Google sign-in was cancelled. You can try again or sign in with your email and password.';
  }

  if (
    combined.includes('redirect_uri_mismatch') ||
    combined.includes('redirect url') ||
    combined.includes('invalid_redirect') ||
    combined.includes('redirect_to') ||
    combined.includes('requested path is invalid')
  ) {
    const callbackHint = origin ? `${buildGoogleRedirectUrl(origin)}` : '/auth/callback';
    return `Google sign-in redirect URL mismatch. Ensure ${callbackHint} is added to Supabase Allowed Redirect URLs and Google Cloud Authorized Redirect URIs.`;
  }

  if (
    combined.includes('provider is not enabled') ||
    combined.includes('unsupported provider') ||
    combined.includes('invalid_client') ||
    combined.includes('unauthorized_client') ||
    combined.includes('oauth_provider_not_supported')
  ) {
    return 'Google Sign-In configuration is invalid or disabled. Verify your Google OAuth Client ID, Client Secret, and Supabase Google provider settings.';
  }

  if (
    combined.includes('identity_already_exists') ||
    combined.includes('email_exists') ||
    combined.includes('user_already_exists') ||
    combined.includes('account_exists') ||
    combined.includes('already registered') ||
    combined.includes('manual_linking_disabled')
  ) {
    return 'An account with this email already exists with another sign-in method. Sign in with your existing method first.';
  }

  if (
    combined.includes('flow_state') ||
    combined.includes('flow state') ||
    combined.includes('no valid flow state') ||
    combined.includes('code verifier') ||
    combined.includes('pkce') ||
    combined.includes('invalid_grant') ||
    combined.includes('bad_oauth_callback') ||
    combined.includes('exchange') ||
    combined.includes('code_challenge')
  ) {
    return 'Unable to complete Google session exchange because the authorization code expired or was invalid. Please click Continue with Google again.';
  }

  if (
    combined.includes('failed to fetch') ||
    combined.includes('network') ||
    combined.includes('timeout') ||
    combined.includes('econnrefused') ||
    combined.includes('offline')
  ) {
    return 'Network error while connecting to Google or Supabase Authentication. Check your connection and try again.';
  }

  const fallback = (input.errorDescription || input.rawMessage || input.error || '').trim();
  return fallback || 'Google sign-in could not be completed. Please try again.';
}
