// Page-error reporting (issue #488). Runs on the server only: a Cloudflare Pages Function
// (functions/api/page-error.ts), beside the Claude proxy. The page sends its own errors here so the
// Monitor workflow can count them; before this, an error inside the page was reported nowhere.
//
//   POST /api/page-error          { kind, message, path } -> 204, or 429 when rate-limited
//   GET  /api/page-error?health=1 -> { enabled, errorsLastHour, errorsLast24h, durable }
//
// No personal data: the client sends only the kind, a cleaned message (no addresses, tokens or query
// strings; cleaned again here) and the page path without its query or fragment. No sign-in, no team,
// no user agent is read or kept. The caller's address is used only to rate-limit, in memory, and is
// never stored or logged.
//
// The store is a seam. The default keeps counts in this function's memory, which Cloudflare may reset
// or split across instances, so the count is a floor, not an exact figure. A durable store (a KV
// binding or a database table) needs an owner/code-session deployment step; swapping it in means
// implementing PageErrorStore, nothing else changes. `durable: false` in the health answer says so.

export type PageErrorKind = 'error' | 'rejection' | 'screen';
export interface PageErrorReport {
  kind: PageErrorKind;
  message: string;
  path: string;
}

/** Where counts are kept. `add` records one accepted report; `counts` answers the monitor. */
export interface PageErrorStore {
  durable: boolean;
  add(at: number): void;
  counts(now: number): { errorsLastHour: number; errorsLast24h: number };
}

const HOUR = 3600_000;
/** In-memory store: report times for the last day. Best effort, as the header says. */
export function memoryStore(): PageErrorStore {
  let times: number[] = [];
  const prune = (now: number) => {
    times = times.filter((t) => t > now - 24 * HOUR);
  };
  return {
    durable: false,
    add(at) {
      prune(at);
      if (times.length < 10_000) times.push(at);
    },
    counts(now) {
      prune(now);
      return { errorsLastHour: times.filter((t) => t > now - HOUR).length, errorsLast24h: times.length };
    },
  };
}

/** A message safe to keep: no email addresses, tokens, or URL query strings, and short. */
export function cleanMessage(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[address]')
    .replace(/\b(?:sk-(?:ant-|or-)?|sb_[a-z]+_|eyJ)[A-Za-z0-9._-]{8,}/g, '[key]')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/** A report from the request body, or null when it is not one. Unknown fields are dropped. */
export function cleanReport(body: unknown): PageErrorReport | null {
  const b = body as Partial<PageErrorReport> | null;
  if (!b || (b.kind !== 'error' && b.kind !== 'rejection' && b.kind !== 'screen')) return null;
  const message = cleanMessage(b.message);
  if (!message) return null;
  // the path only: no query, no fragment (either can carry a link token or a shipment reference)
  const path = String(b.path ?? '/').split(/[?#]/)[0].slice(0, 200) || '/';
  return { kind: b.kind, message, path: path.startsWith('/') ? path : `/${path}` };
}

export interface PageErrorOptions {
  store?: PageErrorStore;
  now?: () => number;
  /** accepted reports per caller per hour, and in total per hour */
  perCallerPerHour?: number;
  totalPerHour?: number;
  log?: (line: string) => void;
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });

/** One handler with its own store and rate limits; the Pages Function uses a module-level one. */
export function pageErrorHandler(opts: PageErrorOptions = {}) {
  const store = opts.store ?? memoryStore();
  const now = opts.now ?? Date.now;
  const perCaller = opts.perCallerPerHour ?? 30;
  const total = opts.totalPerHour ?? 300;
  const log = opts.log ?? ((line: string) => console.log(line));
  const callers = new Map<string, number[]>();

  const limited = (caller: string, at: number): boolean => {
    for (const [k, v] of callers) {
      const kept = v.filter((t) => t > at - HOUR);
      if (kept.length) callers.set(k, kept);
      else callers.delete(k);
    }
    if (store.counts(at).errorsLastHour >= total) return true;
    const mine = callers.get(caller) ?? [];
    if (mine.length >= perCaller) return true;
    mine.push(at);
    callers.set(caller, mine);
    return false;
  };

  return async function handle(request: Request): Promise<Response> {
    if (request.method === 'GET') {
      return reply(200, { enabled: true, durable: store.durable, ...store.counts(now()) });
    }
    if (request.method !== 'POST') return reply(405, { code: 'method_not_allowed' });
    const text = await request.text().catch(() => '');
    if (text.length > 4096) return reply(413, { code: 'too_large' });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return reply(400, { code: 'bad_request' });
    }
    const report = cleanReport(body);
    if (!report) return reply(400, { code: 'bad_request' });
    const at = now();
    // the address rate-limits only; it is not stored in the report or the log
    const caller = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    if (limited(caller, at)) return reply(429, { code: 'rate_limited' });
    store.add(at);
    log(JSON.stringify({ pageError: report }));
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  };
}
