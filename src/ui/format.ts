import { LOC } from '@/kernel/ref';

const H = 3600_000;

export function rel(t: number, now: number): string {
  const d = t - now;
  const a = Math.abs(d);
  const s = d < 0 ? ' ago' : '';
  const p = d > 0 ? 'in ' : '';
  if (a < 60_000) return 'now';
  if (a < H) return `${p}${Math.round(a / 60_000)}m${s}`;
  if (a < 48 * H) return `${p}${Math.round(a / H)}h${s}`;
  return `${p}${Math.round(a / (24 * H))}d${s}`;
}

export function dur(ms: number): string {
  const a = Math.abs(ms);
  const sign = ms < 0 ? '−' : '';
  if (a < H) return `${sign}${Math.round(a / 60_000)}m`;
  if (a < 48 * H) {
    const h = Math.floor(a / H);
    const m = Math.round((a % H) / 60_000);
    return `${sign}${h}h${m ? ` ${m}m` : ''}`;
  }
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
  const v = Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)}d` : `${Math.round(Math.abs(h))}h`;
  return h > 0 ? `+${v}` : `−${v}`;
};
