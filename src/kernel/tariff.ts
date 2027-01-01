// The Indian customs tariff at eight digits (#460): rates by tariff item, imported from the schedule the team
// downloads, with exemption notifications the team adds and shipments claim.
//
//   schedule      the team downloads the official schedule as a spreadsheet (the page never fetches it) and imports
//                 it under Network → Master data → Customs tariff, giving the date of the schedule and where it came
//                 from. Each line: the tariff item (8 digits, or a 4 or 6 digit heading that carries a rate), basic
//                 customs duty, IGST, whether the social welfare surcharge applies and at what share of the basic
//                 duty (10% unless the row says otherwise), and the unit. Stored as TARIFF_IMPORTED events, 800 lines
//                 to a document; a schedule counts once every part of it is in. The newest schedule by its own date
//                 is the one used, and its date is shown wherever one of its rates is.
//   lookup        by the shipment's code at 8 digits, then 6, 4 and the chapter, and the level used is said. Below
//                 8 digits a heading's own row is used when the schedule has one; otherwise the lines under it, and
//                 where those differ the highest is used and the screen says so.
//   exemptions    notification rows the team adds (TARIFF_EXEMPTION_SET, admin): the notification number, the codes
//                 it covers (prefixes), the basic duty it sets and optionally the IGST and whether the surcharge
//                 still applies, a condition in words and the dates it holds. One applies to a shipment only when
//                 the shipment says it claims it (DUTY_EXEMPTION_CLAIMED, a contributor), never on its own.
//   sample        "Try a sample file" in the sandbox only makes a short made-up schedule, marked sample. In the
//                 live workspace a schedule marked sample is ignored.
//
// Not covered: specific duties (so many rupees a kilo), the agriculture infrastructure cess, anti-dumping and
// safeguard duties, and preferential rates under trade agreements. A row with a specific duty is refused with that
// reason rather than guessed. Rates change with every budget: they are master data with a source and a date, never
// presented as current law.
import { sampleDutyTable, type DutyRate, type DutyTable } from './landed';
import { dateFormat } from './intl';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

export interface TariffLine {
  code: string; // digits only: 8, or a 4 or 6 digit heading with its own rate
  description?: string;
  unit?: string;
  bcd: number; // fraction of the assessable value
  igst: number; // fraction
  sws: number; // fraction of the basic duty; 0 when the surcharge does not apply
}
export interface Exemption {
  id: string;
  notification: string; // e.g. 50/2017-Customs
  slNo?: string; // the entry in the notification
  codes: string[]; // digit prefixes, 4 to 8 long
  bcd: number; // the basic duty the notification sets, fraction
  igst?: number; // when it also sets the IGST
  swsApplies?: boolean; // false when the surcharge is exempted too
  condition?: string;
  from?: number;
  to?: number;
}
export type TariffEvent =
  | { type: 'TARIFF_IMPORTED'; tariffId: string; asOf: number; provenance: string; part: number; parts: number; lines: TariffLine[]; via: string; sample?: boolean }
  | { type: 'TARIFF_EXEMPTION_SET'; exemption: Exemption; removed?: boolean }
  | { type: 'DUTY_EXEMPTION_CLAIMED'; shipment: string; exemptionId: string; claimed: boolean; note?: string };

/** Security-pack family of each TariffEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TARIFF_EVENT_FAMILY: Record<TariffEvent['type'], FamilyId> = {
  TARIFF_IMPORTED: 'reference',
  TARIFF_EXEMPTION_SET: 'reference',
  DUTY_EXEMPTION_CLAIMED: 'reference',
};

export interface TariffSchedule {
  id: string;
  asOf: number; // the schedule's own date
  source: string;
  sample: boolean;
  lines: Map<string, TariffLine>;
  parts: number;
  partsIn: number;
  recordedAt: number;
}
export interface TariffBook {
  /** the schedule in use: the newest complete one by its own date */
  current: TariffSchedule | null;
  /** every schedule imported, newest first, complete or not */
  schedules: TariffSchedule[];
  exemptions: Map<string, Exemption>;
  /** exemption ids each shipment claims */
  claims: Map<string, Set<string>>;
}
export type TariffLevel = 8 | 6 | 4 | 2;
export const LEVEL_LABEL: Record<TariffLevel, string> = { 8: '8 digits (tariff item)', 6: '6 digits (subheading)', 4: '4 digits (heading)', 2: 'chapter' };
export const LINES_PER_EVENT = 800;

export const digits = (s: string) => String(s ?? '').replace(/\D/g, '');
const frac = (x: unknown, hi = 1.5) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= hi;

/** What is wrong with a tariff line, in words; empty when it may be written. */
export function lineErrors(l: TariffLine): string[] {
  const e: string[] = [];
  if (!l || !/^(\d{4}|\d{6}|\d{8})$/.test(l.code ?? '')) return [`tariff item "${l?.code ?? ''}" is not 4, 6 or 8 digits`];
  if (!frac(l.bcd)) e.push(`basic duty ${l.bcd} is not a share between 0 and 150%`);
  if (!frac(l.igst, 0.4)) e.push(`IGST ${l.igst} is not a share between 0 and 40%`);
  if (!frac(l.sws, 1)) e.push(`surcharge ${l.sws} is not a share of the basic duty between 0 and 100%`);
  if (l.description != null && l.description.length > 200) e.push('description is longer than 200 characters');
  if (l.unit != null && l.unit.length > 20) e.push('unit is longer than 20 characters');
  return e;
}
export function exemptionErrors(x: Exemption): string[] {
  const e: string[] = [];
  if (!x || typeof x.id !== 'string' || !/^[A-Za-z0-9._:/#-]{1,80}$/.test(x.id)) e.push('an exemption needs an id');
  if (!x?.notification?.trim() || x.notification.length > 60) e.push('give the notification number, up to 60 characters');
  if (!Array.isArray(x?.codes) || !x.codes.length) e.push('give at least one tariff code it covers');
  else for (const c of x.codes) if (!/^\d{4,8}$/.test(c)) e.push(`code "${c}" is not 4 to 8 digits`);
  if (!frac(x?.bcd)) e.push('give the basic duty the notification sets, between 0 and 150%');
  if (x?.igst != null && !frac(x.igst, 0.4)) e.push('IGST is not between 0 and 40%');
  if (x?.from != null && x?.to != null && x.to < x.from) e.push('it ends before it starts');
  if (x?.condition != null && x.condition.length > 300) e.push('the condition is longer than 300 characters');
  if (x?.slNo != null && x.slNo.length > 20) e.push('the entry number is longer than 20 characters');
  return e;
}

// ---------- projection ----------
type Ev = { type: string; recordedAt?: number };
/** The tariff book from the log: schedules (sample ones only outside Live), exemptions (latest write wins) and claims. */
export function projectTariff(events: Iterable<Ev>, opts: { live: boolean }): TariffBook {
  const byId = new Map<string, TariffSchedule>();
  const exemptions = new Map<string, Exemption>();
  const claims = new Map<string, Set<string>>();
  const list = [...events].filter((e) => e.type === 'TARIFF_IMPORTED' || e.type === 'TARIFF_EXEMPTION_SET' || e.type === 'DUTY_EXEMPTION_CLAIMED');
  list.sort((a, b) => (a.recordedAt ?? 0) - (b.recordedAt ?? 0));
  const seen = new Map<string, Set<number>>();
  for (const e of list) {
    const x = e as Ev & Record<string, unknown>;
    if (x.type === 'TARIFF_IMPORTED') {
      const ev = x as unknown as Extract<TariffEvent, { type: 'TARIFF_IMPORTED' }> & Ev;
      if (typeof ev.tariffId !== 'string' || !Number.isFinite(ev.asOf) || !Array.isArray(ev.lines)) continue;
      if (opts.live && ev.sample) continue;
      let t = byId.get(ev.tariffId);
      if (!t) byId.set(ev.tariffId, (t = { id: ev.tariffId, asOf: ev.asOf, source: String(ev.provenance ?? ''), sample: !!ev.sample, lines: new Map(), parts: Math.max(1, ev.parts | 0), partsIn: 0, recordedAt: ev.recordedAt ?? 0 }));
      const ps = seen.get(ev.tariffId) ?? new Set<number>();
      seen.set(ev.tariffId, ps);
      if (!ps.has(ev.part)) {
        ps.add(ev.part);
        t.partsIn = ps.size;
      }
      t.recordedAt = Math.max(t.recordedAt, ev.recordedAt ?? 0);
      for (const l of ev.lines) if (!lineErrors(l).length) t.lines.set(l.code, l);
    } else if (x.type === 'TARIFF_EXEMPTION_SET') {
      const ex = x.exemption as Exemption | undefined;
      if (!ex || typeof ex.id !== 'string') continue;
      if (x.removed) exemptions.delete(ex.id);
      else if (!exemptionErrors(ex).length) exemptions.set(ex.id, ex);
    } else {
      const sid = x.shipment as string;
      const id = x.exemptionId as string;
      if (typeof sid !== 'string' || typeof id !== 'string') continue;
      const set = claims.get(sid) ?? new Set<string>();
      if (x.claimed) set.add(id);
      else set.delete(id);
      claims.set(sid, set);
    }
  }
  const schedules = [...byId.values()].sort((a, b) => b.asOf - a.asOf || b.recordedAt - a.recordedAt);
  const current = schedules.find((t) => t.partsIn >= t.parts && t.lines.size > 0) ?? null;
  return { current, schedules, exemptions, claims };
}

let memo: { ev: unknown; live: boolean; b: TariffBook } | null = null;
/** `projectTariff`, kept while the log and the workspace are the same. */
export function tariffBook(events: Ev[], live: boolean): TariffBook {
  if (memo?.ev !== events || memo.live !== live) memo = { ev: events, live, b: projectTariff(events, { live }) };
  return memo.b;
}

// ---------- lookup ----------
export interface TariffHit {
  line: Pick<TariffLine, 'bcd' | 'igst' | 'sws'>;
  level: TariffLevel;
  code: string; // the code whose rate is used (the row, or the prefix whose lines were used)
  description?: string;
  unit?: string;
  /** set when the lines under a heading differ and the highest was used */
  note?: string;
}
const prefixIndex = new WeakMap<TariffSchedule, Map<string, TariffLine[]>>();
function under(t: TariffSchedule, prefix: string): TariffLine[] {
  let idx = prefixIndex.get(t);
  if (!idx) {
    idx = new Map();
    for (const l of t.lines.values())
      for (const n of [2, 4, 6]) {
        if (l.code.length <= n) continue;
        const p = l.code.slice(0, n);
        const a = idx.get(p);
        if (a) a.push(l);
        else idx.set(p, [l]);
      }
    prefixIndex.set(t, idx);
  }
  return idx.get(prefix) ?? [];
}
const burden = (l: Pick<TariffLine, 'bcd' | 'igst' | 'sws'>) => (1 + l.bcd * (1 + l.sws)) * (1 + l.igst);
export const fmtCode = (c: string) => (c.length <= 4 ? c : c.length <= 6 ? `${c.slice(0, 4)}.${c.slice(4)}` : `${c.slice(0, 4)}.${c.slice(4, 6)}.${c.slice(6)}`);
export { fmtCode as tariffCode };

/** The rate for a code: at 8 digits, else 6, 4, then the chapter, saying which. Null when nothing in the schedule covers it. */
export function lookupTariff(t: TariffSchedule, hs: string): TariffHit | null {
  const d = digits(hs).slice(0, 8);
  if (d.length < 2) return null;
  for (const level of [8, 6, 4, 2] as TariffLevel[]) {
    if (d.length < level) continue;
    const p = d.slice(0, level);
    const own = t.lines.get(p);
    if (own) return { line: own, level, code: p, description: own.description, unit: own.unit };
    if (level === 8) continue;
    const ls = under(t, p);
    if (!ls.length) continue;
    const top = [...ls].sort((a, b) => burden(b) - burden(a) || a.code.localeCompare(b.code))[0];
    const same = ls.every((l) => l.bcd === top.bcd && l.igst === top.igst && l.sws === top.sws);
    return {
      line: top,
      level,
      code: p,
      description: same && ls.length === 1 ? top.description : undefined,
      note: same ? undefined : `The ${ls.length} lines under ${fmtCode(p)} differ; the highest (${fmtCode(top.code)}) is used. Give the full eight-digit code for the exact rate.`,
    };
  }
  return null;
}

/** The queues the Exemption notifications list can be filtered to (#1882), in the same from/to
 *  meanings exemptionsFor uses: holding now includes rows with no dates given (they hold at any
 *  time), and the no-dates queue picks those rows out on their own. Filtering changes only what
 *  is shown; it never adds, removes or claims an exemption. */
export type ExemptionQueue = 'now' | 'not-yet' | 'ended' | 'undated' | 'all';
export function filterExemptions<T extends Pick<Exemption, 'from' | 'to'>>(list: readonly T[], queue: ExemptionQueue, at: number): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'now') return list.filter((x) => (x.from == null || at >= x.from) && (x.to == null || at <= x.to));
  if (queue === 'not-yet') return list.filter((x) => x.from != null && at < x.from);
  if (queue === 'ended') return list.filter((x) => x.to != null && at > x.to);
  return list.filter((x) => x.from == null && x.to == null);
}

/** The queues the Schedules imported list can be filtered to (#2074), in the same sample,
 *  parts-in and in-use meanings each row states: needs attention is a sample schedule (made-up
 *  rates) or one with parts still missing, and in use / parts missing / older partition the
 *  list. A sample schedule can also be in use. Filtering changes only what is shown; the
 *  schedule in use never changes with the queue. */
export type ScheduleQueue = 'attention' | 'in-use' | 'sample' | 'parts-missing' | 'older' | 'all';
export function filterSchedules<T extends Pick<TariffSchedule, 'id' | 'sample' | 'parts' | 'partsIn'>>(list: readonly T[], queue: ScheduleQueue, currentId: string | null): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((s) => s.sample || s.partsIn < s.parts);
  if (queue === 'in-use') return list.filter((s) => s.id === currentId);
  if (queue === 'sample') return list.filter((s) => s.sample);
  if (queue === 'parts-missing') return list.filter((s) => s.id !== currentId && s.partsIn < s.parts);
  return list.filter((s) => s.id !== currentId && s.partsIn >= s.parts);
}

/** Exemptions on file that cover a code and hold at a time (the shipment may claim them). */
export function exemptionsFor(book: Pick<TariffBook, 'exemptions'>, hs: string, at: number): Exemption[] {
  const d = digits(hs);
  return [...book.exemptions.values()].filter((x) => x.codes.some((c) => d.startsWith(c)) && (x.from == null || at >= x.from) && (x.to == null || at <= x.to)).sort((a, b) => a.bcd - b.bcd || a.id.localeCompare(b.id));
}

const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;
const dayText = (ms: number) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(ms);
export const tariffDate = dayText;

/** A duty table on an imported schedule and the exemptions on file (`sources.tariff`). Imports into India only. */
export function tariffTable(t: TariffSchedule, book: Pick<TariffBook, 'exemptions'>): DutyTable {
  return {
    id: `tariff:${t.id}`,
    label: `${t.sample ? 'Sample customs tariff (made up, sandbox only)' : 'Customs tariff'} dated ${dayText(t.asOf)}, ${t.source}`,
    simulated: t.sample,
    asOf: t.asOf,
    rate(hs, into, claim) {
      if (into !== 'IN') return null;
      const h = lookupTariff(t, hs);
      if (!h) return null;
      const base: DutyRate = {
        bcd: h.line.bcd,
        sws: h.line.sws,
        igst: h.line.igst,
        label: `${fmtCode(h.code)} at ${LEVEL_LABEL[h.level]}${h.description ? `, ${h.description}` : ''}, tariff dated ${dayText(t.asOf)}`,
        level: h.level,
        code: h.code,
        asOf: t.asOf,
        ...(h.note ? { note: h.note } : {}),
      };
      if (!claim?.ids.length) return base;
      const ex = exemptionsFor(book, hs, claim.at).filter((x) => claim.ids.includes(x.id))[0];
      if (!ex) return base;
      const r: DutyRate = {
        ...base,
        bcd: ex.bcd,
        igst: ex.igst ?? base.igst,
        sws: ex.swsApplies === false ? 0 : base.sws,
        exemption: { id: ex.id, notification: ex.notification, slNo: ex.slNo, normal: { bcd: base.bcd, sws: base.sws, igst: base.igst } },
      };
      r.label = `${base.label}; notification ${ex.notification}${ex.slNo ? ` entry ${ex.slNo}` : ''} claimed (basic duty ${pct(ex.bcd)} instead of ${pct(base.bcd)})`;
      return r;
    },
    exemptions: (hs, into, at) => (into === 'IN' ? exemptionsFor(book, hs, at) : []),
  };
}

// ---------- spreadsheet (its rows are read in sheetreads.ts) ----------
/** The import's events, LINES_PER_EVENT lines to a document, all parts of one schedule sharing its id. */
export function tariffBatches(lines: TariffLine[], meta: { asOf: number; source: string; via: string; sample?: boolean }): { event: Extract<TariffEvent, { type: 'TARIFF_IMPORTED' }>; key: string }[] {
  const tariffId = `t${hash(`${meta.asOf}|${meta.source}|${hash(JSON.stringify(lines))}`)}`;
  const parts = Math.max(1, Math.ceil(lines.length / LINES_PER_EVENT));
  const out: { event: Extract<TariffEvent, { type: 'TARIFF_IMPORTED' }>; key: string }[] = [];
  for (let i = 0; i < parts; i++) {
    const part = lines.slice(i * LINES_PER_EVENT, (i + 1) * LINES_PER_EVENT);
    out.push({ event: { type: 'TARIFF_IMPORTED', tariffId, asOf: meta.asOf, provenance: meta.source.slice(0, 160), part: i, parts, lines: part, via: meta.via.slice(0, 120), ...(meta.sample ? { sample: true } : {}) }, key: `${tariffId}:${i}` });
  }
  return out;
}

export const TARIFF_HEADER = ['Tariff item', 'Description', 'Unit', 'Basic duty', 'IGST', 'SWS applies', 'SWS %'];
/** A short made-up schedule for the sandbox's "Try a sample file": headings with no rate, a few eight-digit lines,
 *  one heading that carries its own rate, one line without the surcharge, and one specific duty the reader refuses. */
export function sampleTariffRows(): string[][] {
  return [
    ['SAMPLE customs tariff: made-up rates for practice, not the schedule'],
    TARIFF_HEADER,
    ['8418', 'Refrigerators, freezers (sample)', '', '', '', '', ''],
    ['8418 10 10', 'Combined refrigerator-freezers, compression type (sample)', 'u', '20%', '18%', 'yes', ''],
    ['8418 10 90', 'Other combined refrigerator-freezers (sample)', 'u', '15%', '18%', 'yes', ''],
    ['8418 21 00', 'Household refrigerators, compression type (sample)', 'u', '20%', '28%', 'yes', ''],
    ['8471', 'Computers (sample)', '', '', '', '', ''],
    ['8471 30 10', 'Personal computers, portable (sample)', 'u', 'Free', '18%', 'no', ''],
    ['8471 30 90', 'Other portable machines (sample)', 'u', '10%', '18%', 'yes', ''],
    ['8481 80', 'Taps, cocks and valves, other (sample heading with its own rate)', 'kg', '7.5%', '18%', 'yes', ''],
    ['8481 80 30', 'Valves, isolating (sample)', 'kg', '10%', '18%', 'yes', ''],
    ['3004 90 99', 'Medicaments, other (sample)', 'kg', '10%', '12%', 'yes', ''],
    ['6109 10 00', 'T-shirts of cotton (sample)', 'u', '20%', '12%', 'yes', ''],
    ['8708 99 00', 'Other parts of motor vehicles (sample)', 'kg', '15%', '28%', 'yes', ''],
    ['7108 13 00', 'Gold, semi-manufactured (sample, a specific duty)', 'kg', 'Rs. 500 per kg', '3%', 'no', ''],
  ];
}

/** The worked example shown beside the formula (and checked by the unit test). */
export const WORKED_EXAMPLE = { assessableInr: 100000, bcd: 0.1, sws: 0.1, igst: 0.18, bcdInr: 10000, swsInr: 1000, igstInr: 19980, totalInr: 30980 };

/** The duty table to use (#460): the imported tariff when this workspace has one, else the sample table
 *  (sample rates, which landed cost does not use for live shipments). Lives here, not in sources.ts, so the
 *  tariff book stays off the first screen (#2123); screens that show duty import it with this module. */
export function dutyTable(ctx: { events: { type: string; recordedAt?: number }[]; live: boolean }): DutyTable {
  const b = tariffBook(ctx.events, ctx.live);
  return b.current ? tariffTable(b.current, b) : sampleDutyTable;
}
