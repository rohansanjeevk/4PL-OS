import type { Ccy } from './orders';
import { dateFormat } from './intl';
import { LOC } from './ref';

const DAY = 864e5;
export type Daily = { freeDays: number; perDay: number; ccy: Ccy };
export interface Schedule extends Daily {
  direction: 'import' | 'export';
  kind: 'demurrage' | 'detention';
  port: string;
  equipment: string;
  skipWeekends: boolean;
  holidays: string[];
  // Last chargeable day at this rate, inclusive. The final band is open ended.
  slabs: { through: number | null; rate: number }[];
}
export type Rate = Daily | Schedule;
export type Terms = {
  source: 'rate card' | 'default' | 'missing';
  name?: string;
  returned?: number;
  gate?: number;
  demurrage?: Rate;
  detention?: Rate;
  origin?: { demurrage?: Schedule; detention?: Schedule; release?: number };
};
export const example = 'Import demurrage INNSA 40HC: 2 free days, days 1-5 USD 50, days 6+ USD 80, weekends excluded, holidays excluded 2026-12-25';
export function describe(t: Rate): string {
  if (!('slabs' in t)) return `${t.freeDays} free days, then ${t.ccy} ${t.perDay} per calendar day`;
  let first = 1;
  const slabs = t.slabs.map(({through, rate}) => {
    const label = `days ${first}${through == null ? '+' : '-' + through} ${t.ccy} ${rate}`;
    if (through != null) first = through + 1;
    return label;
  });
  return `${t.direction} ${t.kind} ${t.port} ${t.equipment}: ${t.freeDays} free days, ${slabs.join(', ')}, weekends ${t.skipWeekends ? 'excluded' : 'included'}, holidays ${t.holidays.length ? 'excluded ' + t.holidays.join(' ') : 'included'}`;
}

// Accept one complete clause. Never flatten a missing band, mixed currency or unknown calendar.
export function parseSchedule(line: string): Schedule | undefined {
  const parts = line.trim().replace(/[.;]$/, '').split(/\s*,\s*/);
  const head = /^(import|export)\s+(demurrage|detention)\s+(\w+)\s+(\w+):\s*(\d{1,3}) free days?$/i.exec(parts.shift()!);
  const holidays = /^holidays (included|excluded((?: \d{4}-\d\d-\d\d)+))$/i.exec(parts.pop() ?? '');
  const weekends = /^weekends (included|excluded)$/i.exec(parts.pop() ?? '');
  if (!head || !holidays || !weekends) return;
  const dates = holidays[2]?.trim().split(' ') ?? [];
  if (dates.some(d => !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0,10) !== d)) return;
  const slabs: Schedule['slabs'] = [];
  let first: number | null = 1;
  let ccy: Ccy | undefined;
  for (const part of parts) {
    const m = /^days? (\d+)(?:[-–](\d+)|\+) (USD|EUR|INR) (\d{1,9}(?:\.\d{1,2})?)$/i.exec(part);
    if (!m || +m[1] !== first || (ccy && ccy !== m[3].toUpperCase())) return;
    ccy = m[3].toUpperCase() as Ccy;
    const through = m[2] ? +m[2] : null;
    if (through != null && (!Number.isSafeInteger(through) || through < +m[1])) return;
    slabs.push({ through, rate: +m[4] });
    first = through == null ? null : through + 1;
  }
  if (first != null || !ccy) return;
  return { direction: head[1].toLowerCase() as Schedule['direction'], kind: head[2].toLowerCase() as Schedule['kind'],
    port: head[3].toUpperCase(), equipment: head[4].toUpperCase(), freeDays: +head[5], perDay: slabs[0].rate,
    slabs, ccy, holidays: dates, skipWeekends: weekends[1].toLowerCase() === 'excluded' };
}
export function scheduleErrors(card: { from: string; to: string; containerTerms?: Schedule[] }): string[] {
  const keys = new Set<string>();
  for (const t of card.containerTerms ?? []) {
    const key = [t.direction, t.kind, t.equipment].join(' ');
    if (keys.has(key)) return [`Duplicate terms for ${key}.`];
    if (t.port !== (t.direction === 'import' ? card.to : card.from) || !LOC[t.port]?.tz || t.equipment === 'LCL' || !parseSchedule(describe(t)))
      return [`Check the port, equipment and day bands for ${key}.`];
    keys.add(key);
  }
  return [];
}

// Count started 24-hour periods. Each period takes the local date at its start.
export function measure(start: number, end: number, t: Rate) {
  const elapsed = Math.max(0, Math.ceil((end - start) / DAY));
  let days = elapsed, freeUntil = start + t.freeDays * DAY;
  if ('slabs' in t && (t.skipWeekends || t.holidays.length)) {
    const fmt = dateFormat('sv-SE', { timeZone: LOC[t.port].tz });
    days = 0;
    let counted = 0;
    for (let i = 0; i < elapsed || counted <= t.freeDays; i++) {
      const at = start + i * DAY;
      const date = fmt.format(at);
      if (t.holidays.includes(date) || (t.skipWeekends && [0, 6].includes(new Date(date).getUTCDay()))) continue;
      if (counted++ === t.freeDays) freeUntil = at;
      if (i < elapsed) days++;
    }
  }
  const chargeableDays = Math.max(0, days - t.freeDays);
  let amount = 0, last = 0, nextRate = t.perDay;
  for (const band of 'slabs' in t ? t.slabs : [{through: null, rate: t.perDay}]) {
    const through = Math.min(band.through ?? Infinity, chargeableDays);
    amount += (through - last) * band.rate;
    nextRate = band.rate;
    if (band.through == null || band.through > chargeableDays) break;
    last = through;
  }
  return { days, freeUntil, chargeableDays, amount, nextRate };
}
