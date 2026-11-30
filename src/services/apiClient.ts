import { getSupabaseClient } from '../lib/supabase';

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
    }
  }

  throw new Error('You must be signed in to perform this action.');
}

export async function authorizedPost<TResponse>(
  url: string,
  payload: unknown,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<TResponse> {
  const headers = await getAuthHeaders();
  const timeoutMs = options?.timeoutMs ?? 35_000;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as TResponse & {
      error?: string;
      code?: string;
    };
    if (!res.ok) {
      const apiErr = new Error(data.error || `Request failed (${res.status})`) as Error & {
        status?: number;
        code?: string;
      };
      apiErr.status = res.status;
      apiErr.code = data.code;
      throw apiErr;
    }
    return data;
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error('The AI tutor took too long to respond. Please try again.') as Error & {
        status?: number;
        code?: string;
      };
      timeoutErr.status = 504;
      timeoutErr.code = 'PROVIDER_TIMEOUT';
      throw timeoutErr;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      const cancelErr = new Error('Request cancelled. Please try again.') as Error & {
        code?: string;
      };
      cancelErr.code = 'USER_CANCELLED';
      throw cancelErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }
}
