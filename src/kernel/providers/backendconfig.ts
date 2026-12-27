// Whether this build carries a Supabase config. Kept apart from `supabase.ts` so the first screen can ask without
// downloading the Supabase client (about 250 KB), which the Claude artifact never uses (#1165).
export interface SupabaseConfig {
  url: string;
  key: string;
}

declare global {
  interface Window {
    __BACKEND?: { supabaseUrl?: string; supabaseKey?: string };
  }
}

/** The Supabase config this build carries, if any. */
export function supabaseConfig(): SupabaseConfig | null {
  const b = typeof window === 'undefined' ? undefined : window.__BACKEND;
  return b?.supabaseUrl && b.supabaseKey ? { url: b.supabaseUrl, key: b.supabaseKey } : null;
}
