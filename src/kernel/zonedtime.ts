// Wall-clock time in a zone to epoch ms (#2123): the e-way bill reader needs it on the first screen,
// while the rest of intake.ts only arrives with the intake screens, so it lives here. intake.ts
// re-exports zonedToUtc for its existing callers.
import { dateFormat } from './intl';

function tzOffsetMs(tz: string, utc: number): number {
  try {
    const f = dateFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const p = Object.fromEntries(f.formatToParts(utc).map((x) => [x.type, x.value]));
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return asUtc - Math.floor(utc / 1000) * 1000;
  } catch {
    return 0;
  }
}
/** Wall-clock time in a zone -> epoch ms */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (mo < 1 || mo > 12 || probe.getUTCDate() !== d || h > 23 || mi > 59 || y < 2000 || y > 2100) return NaN;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = tzOffsetMs(tz, guess);
  const t = guess - off;
  const off2 = tzOffsetMs(tz, t);
  return guess - off2;
}
