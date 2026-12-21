// Errors inside the page, counted for the uptime record (#488). Only the standalone build with a backend reports
// (the Claude artifact makes no network calls of its own), only the error's kind and message (the function scrubs
// it again and keeps nothing that identifies a person), at most five a page load, each message once.
const MAX = 5;
let sent = 0;
const seen = new Set<string>();
let endpoint: string | null = null;
let build = '';

export function reportError(kind: 'error' | 'rejection' | 'render', message: unknown, screen?: string) {
  if (!endpoint || sent >= MAX) return;
  const m = String((message as Error)?.message ?? message ?? '').slice(0, 300);
  if (!m || seen.has(m)) return;
  seen.add(m);
  sent++;
  try {
    void fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, message: m, build, screen: screen ?? location.hash.replace(/[^\w/-]/g, '').slice(0, 40) }), keepalive: true }).catch(() => undefined);
  } catch {
    /* never let reporting fail the page */
  }
}

/** Turn reporting on when this build carries a backend; does nothing in the artifact. */
export function installErrorReport() {
  const b = typeof window === 'undefined' ? undefined : (window as { __BACKEND?: { supabaseUrl?: string } }).__BACKEND;
  if (!b?.supabaseUrl || endpoint) return;
  endpoint = `${b.supabaseUrl.replace(/\/$/, '')}/functions/v1/errors`;
  build = (document.querySelector('meta[name="build"]') as HTMLMetaElement | null)?.content?.slice(0, 40) ?? '';
  window.addEventListener('error', (e) => reportError('error', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportError('rejection', e.reason));
}
