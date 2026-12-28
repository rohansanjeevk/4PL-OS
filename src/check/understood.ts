// What was read from a visitor's file, in plain words, before the check runs (#1621).
import { carrierKey, placeKey, refKey, type ProspectLine, type ProspectRate, type ProspectRead } from '@/kernel/prospect';
import type { RowError } from '@/kernel/sheets';

const n = (x: number) => x.toLocaleString('en-IN');
const many = (x: number, one: string, more = `${one}s`) => `${n(x)} ${x === 1 ? one : more}`;
const month = (t: number, year: boolean) => new Date(t).toLocaleDateString('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'Asia/Kolkata' });
/** "June to November 2026", or both years when they differ. */
export function months(ts: number[]): string {
  if (!ts.length) return '';
  const [a, b] = [Math.min(...ts), Math.max(...ts)];
  if (month(a, true) === month(b, true)) return month(a, true);
  return `${month(a, month(a, true).slice(-4) !== month(b, true).slice(-4))} to ${month(b, true)}`;
}
export function invoicesRead(r: ProspectRead<ProspectLine>): string {
  const x = r.items;
  if (!x.length) return 'No invoice lines could be read.';
  // counted as the audit counts them: one number on two dates is a bill that came twice
  const invoices = new Set(x.map((l) => `${carrierKey(l.carrier)}|${refKey(l.invoice)}|${Math.floor(l.date / 864e5)}|${l.ccy}`)).size;
  return `${many(invoices, 'invoice')} from ${many(new Set(x.map((l) => carrierKey(l.carrier))).size, 'carrier')}, ${months(x.map((l) => l.date))}, with ${many(x.length, 'line')}.`;
}
export function ratesRead(r: ProspectRead<ProspectRate>): string {
  const x = r.items;
  if (!x.length) return 'No rates could be read.';
  return `${many(x.length, 'rate')} from ${many(new Set(x.map((l) => carrierKey(l.carrier))).size, 'carrier')}, for ${many(new Set(x.map((l) => `${placeKey(l.origin)}|${placeKey(l.destination)}`)).size, 'route')}.`;
}
/** Rows left out, by reason, the commonest first. A row with two problems counts once, under its first. */
export function leftOut(errors: readonly RowError[], examples: number): string[] {
  const first = new Map<number, string>();
  // about the headings, so about the whole file and not one row left out
  const heading = /^(More than one possible header|Repeated column heading|Missing columns)/;
  const whole = errors.filter((e) => heading.test(e.msg)).map((e) => `${e.msg.replace(/[.\s]+$/, '')}.`);
  for (const e of errors) if (!heading.test(e.msg) && !first.has(e.row)) first.set(e.row, e.msg.replace(/\s*"[^"]*"/g, '').replace(/[.\s]+$/, ''));
  const by = new Map<string, number[]>();
  for (const [row, why] of first) by.set(why, [...(by.get(why) ?? []), row]);
  const out = [...by].sort((a, b) => b[1].length - a[1].length).map(([why, rows]) => `${many(rows.length, 'row')} left out: ${why} (row${rows.length === 1 ? '' : 's'} ${rows.slice(0, 3).map(n).join(', ')}${rows.length > 3 ? ' and more' : ''}).`);
  out.unshift(...whole);
  if (examples) out.push(`${many(examples, 'example row')} of the blank sheet left out.`);
  return out;
}
