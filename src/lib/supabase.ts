import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabaseClient: SupabaseClient | null = null;
let cachedConfig: { supabaseUrl: string; supabaseAnonKey: string } = {
  supabaseUrl: '',
  supabaseAnonKey: '',
};
let initPromise: Promise<SupabaseClient | null> | null = null;

function readBuildEnvConfig(): { supabaseUrl: string; supabaseAnonKey: string } {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return {
    supabaseUrl: (env.VITE_SUPABASE_URL || '').trim(),
    supabaseAnonKey: (env.VITE_SUPABASE_ANON_KEY || '').trim(),
  };
}

export async function initSupabase(): Promise<SupabaseClient | null> {
  if (supabaseClient) return supabaseClient;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const buildEnv = readBuildEnvConfig();
    let url = buildEnv.supabaseUrl;
    let anonKey = buildEnv.supabaseAnonKey;

    if (!url || !anonKey) {
      try {
        const res = await fetch('/api/config/public');
        if (res.ok) {
          const data = (await res.json()) as {
            supabaseUrl?: string;
            supabaseAnonKey?: string;
          };
          url = (data.supabaseUrl || '').trim();
          anonKey = (data.supabaseAnonKey || '').trim();
        }
      } catch {
        // Public config endpoint unavailable; remain unconfigured cleanly
      }
    }

    cachedConfig = { supabaseUrl: url, supabaseAnonKey: anonKey };

    if (!url || !anonKey) {
      return null;
    }

    supabaseClient = createClient(url, anonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });

    return supabaseClient;
  })();

  return initPromise;
}

export function getSupabaseClient(): SupabaseClient | null {
  return supabaseClient;
}

export function requireSupabaseClient(): SupabaseClient {
  if (!supabaseClient) {
    throw new Error(
      'Supabase is not yet configured. Add your Supabase project credentials in Settings → Secrets and reload.'
    );
  }
  return supabaseClient;
}

export function getSupabaseConfig(): { supabaseUrl: string; supabaseAnonKey: string } {
  return cachedConfig;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseClient && cachedConfig.supabaseUrl && cachedConfig.supabaseAnonKey);
}
