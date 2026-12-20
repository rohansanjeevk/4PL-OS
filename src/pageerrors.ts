// Page-error reporting from the browser (issue #488): an error inside the page is sent to
// /api/page-error on the same host, where the Monitor workflow counts it. Only the kind, a cleaned
// message and the page path go: no sign-in, no team data, no query or fragment (either can carry a
// link token or a shipment reference), and the server cleans the message again.
//
// Hosted build only. The Claude artifact must make no network calls of its own, so reporting is on
// only on the hosted site (*.pages.dev, which also covers pull-request previews; the monitor counts
// the production host). A custom domain means adding it to `reportingHost` below.

export type PageErrorKind = 'error' | 'rejection' | 'screen';

/** Whether this host is the hosted build, where /api/page-error exists. */
export const reportingHost = (hostname: string): boolean => hostname === '4pl-os.pages.dev' || hostname.endsWith('.4pl-os.pages.dev');

/** A message safe to send: no email addresses, tokens, or URL query strings, and short. */
export function cleanPageMessage(raw: unknown): string {
  const text =
    raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : String((raw as { message?: unknown } | null)?.message ?? raw ?? '');
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[address]')
    .replace(/\b(?:sk-(?:ant-|or-)?|sb_[a-z]+_|eyJ)[A-Za-z0-9._-]{8,}/g, '[key]')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

const MAX_PER_LOAD = 5;
const sent = new Set<string>();
let count = 0;

/** Send one error, at most a few per page load and never the same one twice. Never throws. */
export function reportPageError(kind: PageErrorKind, error: unknown): void {
  try {
    if (typeof location === 'undefined' || !reportingHost(location.hostname)) return;
    const message = cleanPageMessage(error);
    if (!message || count >= MAX_PER_LOAD || sent.has(`${kind}:${message}`)) return;
    sent.add(`${kind}:${message}`);
    count++;
    const body = JSON.stringify({ kind, message, path: location.pathname });
    if (navigator.sendBeacon?.('/api/page-error', new Blob([body], { type: 'application/json' }))) return;
    void fetch('/api/page-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    /* reporting must never break the page it reports on */
  }
}

/** Catch errors the page does not handle itself. Call once, before the app renders. */
export function installPageErrorReporting(): void {
  if (typeof window === 'undefined' || !reportingHost(window.location.hostname)) return;
  window.addEventListener('error', (e) => reportPageError('error', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportPageError('rejection', e.reason));
}
