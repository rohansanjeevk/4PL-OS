// Errors inside the page (issue #488). The page posts a caught error; this keeps only what the uptime record needs
// (kind, a short scrubbed message, the build and the screen) and answers the monitor with counts. No person, team,
// address, number or link is kept: `scrub` removes them, and a sender's address is kept only as a hash for the rate
// limit, blanked after an hour.
export type ErrorKind = 'error' | 'rejection' | 'render';
export interface ErrorRow {
  kind: ErrorKind;
  message: string;
  build?: string;
  screen?: string;
  sender?: string;
}
export interface ErrorStore {
  insert(row: ErrorRow): Promise<void>;
  /** rows since a time, optionally from one sender */
  count(sinceIso: string, sender?: string): Promise<number>;
  /** blank sender hashes older than an hour, and drop rows older than 90 days */
  tidy(nowMs: number): Promise<void>;
}

export const PER_SENDER_PER_MINUTE = 5;
export const ALL_PER_HOUR = 500;
const KINDS = new Set(['error', 'rejection', 'render']);

/** A message with nothing that could identify a person, a team or a shipment: no addresses, links, ids or digits. */
export function scrub(s: unknown): string {
  return String(s ?? '')
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/(sb_[a-z]+_|eyJ|sk-ant-)[A-Za-z0-9._-]+/g, '[key]')
    .replace(/\b[A-Z0-9]*\d[A-Z0-9-]*\b/gi, '#')
    .replace(/["'`][^"'`]{25,}["'`]/g, '"…"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}
const short = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/[^\w .:/-]/g, '').slice(0, n) || undefined : undefined);

async function sha(s: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Record one error, within the limits; true when it was kept. */
export async function report(store: ErrorStore, body: unknown, senderAddr: string, nowMs: number): Promise<{ status: number; kept: boolean }> {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!KINDS.has(String(b.kind))) return { status: 400, kept: false };
  const message = scrub(b.message);
  if (!message) return { status: 400, kept: false };
  const sender = senderAddr ? (await sha(`page-errors:${senderAddr}`)).slice(0, 32) : undefined;
  const minute = new Date(nowMs - 60_000).toISOString();
  const hour = new Date(nowMs - 3_600_000).toISOString();
  if (sender && (await store.count(minute, sender)) >= PER_SENDER_PER_MINUTE) return { status: 202, kept: false };
  if ((await store.count(hour)) >= ALL_PER_HOUR) return { status: 202, kept: false };
  await store.insert({ kind: b.kind as ErrorKind, message, build: short(b.build, 40), screen: short(b.screen, 40), sender });
  return { status: 202, kept: true };
}

/** What the monitor reads: counts only. */
export async function counts(store: ErrorStore, nowMs: number): Promise<{ lastHour: number; last24h: number }> {
  await store.tidy(nowMs).catch(() => undefined);
  const [lastHour, last24h] = await Promise.all([store.count(new Date(nowMs - 3_600_000).toISOString()), store.count(new Date(nowMs - 86_400_000).toISOString())]);
  return { lastHour, last24h };
}
