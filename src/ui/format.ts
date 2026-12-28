import { LOC } from '@/kernel/ref';

const H = 3600_000;

// Each of these rounds first and splits after (#1438): split first, the last half minute of an hour read "31h 60m".
const MIN = 60_000;

export function rel(t: number, now: number): string {
  const d = t - now;
  const a = Math.abs(d);
  const s = d < 0 ? ' ago' : '';
  const p = d > 0 ? 'in ' : '';
  if (a < MIN) return 'now';
  const m = Math.round(a / MIN);
  if (m < 60) return `${p}${m}m${s}`;
  const h = Math.round(a / H);
  if (h < 48) return `${p}${h}h${s}`;
  return `${p}${Math.round(a / (24 * H))}d${s}`;
}

/** How long a computation took, in whole milliseconds. */
export const took = (ms: number) => (ms < 1 ? 'under 1 ms' : `${Math.round(ms).toLocaleString('en-IN')} ms`);

export function dur(ms: number): string {
  const a = Math.abs(ms);
  const all = Math.round(a / MIN);
  const sign = ms < 0 && all ? '−' : '';
  if (all < 60) return `${sign}${all}m`;
  if (all < 48 * 60) return `${sign}${Math.floor(all / 60)}h${all % 60 ? ` ${all % 60}m` : ''}`;
  return `${sign}${(a / (24 * H)).toFixed(1)}d`;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz?: string, withYear = false) {
  const k = `${tz}|${withYear}`;
  let f = fmtCache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(withYear ? { year: 'numeric' } : {}),
    });
    fmtCache.set(k, f);
  }
  return f;
}

export const abs = (t: number) => fmt().format(t);
export const absAt = (t: number, locId?: string) => {
  const l = locId ? LOC[locId] : undefined;
  return l ? `${fmt(l.tz).format(t)} ${l.name} local` : abs(t);
};
export const day = (t: number) =>
  new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(t);

export const signedH = (h: number) => {
  if (Math.abs(h) < 1) return 'on time';
  const v = Math.round(Math.abs(h)) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)}d` : `${Math.round(Math.abs(h))}h`;
  return h > 0 ? `+${v}` : `−${v}`;
};
