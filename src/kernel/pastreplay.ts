// A company's own past, replayed (#1405): which late shipments the app would have warned of, how many days ahead, what it
// missed, and which warnings were false alarms. One file goes in: the tracking history, a row for each update.
//
// Pure, and held in memory only: nothing here writes an event, reads the store, calls Claude or the network.
//
//   read     rows -> facts, each with the time the company knew it. A row with no received time counts from its event date,
//            and is counted; an expected date with no received time is refused, because it may have been written later
//   replay   once each morning, 08:00 India time, the app's own rules (`project`, `deriveExceptions`) over the facts the
//            sealed past hands over (pastvault.ts), at the settings the app came with. Beside it a plain rule: warn when a
//            step is overdue against plan
//   score    only after the last day: each shipment's warnings against how it was delivered. Late is over the allowance of
//            sla.ts; one still not delivered when the file ends is late once the file runs past it. A late shipment is
//            caught when a warning was standing at the last moment that gives the chosen notice before planned delivery,
//            and its days ahead count from when that warning began: one taken back before then is a miss. A warning on a
//            shipment that came on time is a false alarm, however little notice it gave and even if it was taken back
import type { KernelEvent, MilestoneCode, Mode, PlannedMilestone, ShipmentPlan, ShipmentState } from './types';
import { DEFAULT_CONFIG, withConfig } from './config';
import { pairedGain, GROUP_MIN } from './evoimpact';
import { codeFromText } from './intake';
import { foldShipment } from './projector';
import { dateOf, modeOf, refKey } from './prospect';
import { deriveExceptions } from './rules';
import { defaultModeSla, MODE_SLA, shipSla } from './sla';
import { guessMapping, missingFields, toRecords, type Field, type RowError, type SheetMapping } from './sheets';
import { medianRange, wilson } from './stats';
import { sealPast, type DayReader } from './pastvault';

const H = 3600_000;
const D = 24 * H;
const MIN = 60_000;
const IST = 5.5 * H;
/** each day is looked at once, at this hour in India */
export const LOOK_HOUR = 8;
/** the most rows one file may have */
export const MAX_ROWS = 300_000;
/** the second run: updates with no received time known this much later */
export const LAG_MS = D;

// ---------------------------------------------------------------------------------------------------------------
// the file

export const PAST_FIELDS: Field[] = [
  { key: 'ref', label: 'Shipment reference', required: true, aliases: ['shipment', 'shipment no', 'shipment number', 'shipment reference', 'reference', 'ref', 'container', 'container no', 'lr', 'lr no', 'awb', 'bl', 'consignment', 'consignment no', 'tracking no', 'tracking number', 'tracking id', 'container number', 'awb no', 'bl no', 'docket no', 'load', 'load id', 'shipment id', 'job no', 'job number'] },
  { key: 'step', label: 'Step', required: true, aliases: ['step', 'milestone', 'event', 'status', 'event name', 'activity', 'stage'], hint: 'picked up, departed, arrived, discharged, customs cleared, delivered' },
  { key: 'planned', label: 'Planned date', required: true, aliases: ['planned', 'planned date', 'plan', 'scheduled', 'scheduled date', 'original date', 'baseline', 'baseline date', 'due date', 'committed date', 'promised date'], hint: 'as first agreed' },
  { key: 'actual', label: 'Actual date', required: true, aliases: ['actual', 'actual date', 'event date', 'happened', 'completed', 'completed on', 'ata', 'atd'] },
  { key: 'expected', label: 'Expected date', aliases: ['expected', 'expected date', 'estimated', 'estimated date', 'eta', 'etd', 'revised date', 'revised eta', 'latest eta'], hint: 'used only with a received time' },
  { key: 'received', label: 'Received', aliases: ['received', 'received at', 'received on', 'recorded', 'recorded at', 'updated', 'updated at', 'updated on', 'update time', 'created at', 'entered on', 'message date'], hint: 'when your team got the update' },
  { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode', 'service'], hint: 'ocean, air or road' },
  { key: 'leg', label: 'Leg', aliases: ['leg', 'leg no', 'leg number', 'segment'] },
  { key: 'place', label: 'Place', aliases: ['place', 'location', 'port', 'city', 'event location'] },
];

/** The header row and the rows under it; report titles above the headings are passed over. */
export function pastTable(rows: string[][]) {
  const missing = rows.slice(0, 10).map((r) => missingFields(guessMapping(r, PAST_FIELDS), PAST_FIELDS).length);
  const at = missing.indexOf(0);
  return toRecords(rows, at < 0 ? undefined : at);
}

export type Refused = 'noPlan' | 'planChanged' | 'noDelivery';
export const REFUSED_LABEL: Record<Refused, string> = {
  noPlan: 'No planned delivery date, so nothing can be called late',
  planChanged: 'A planned date changed with no received time, so what was first promised is not known',
  noDelivery: 'Not delivered, and not yet late, when the file ends',
};
export interface PastRead {
  /** the log the company would have had: each event's `recordedAt` is when it was known */
  events: KernelEvent[];
  shipments: number;
  updates: number;
  /** updates with no received time: they count from their own date */
  undated: string[];
  /** expected dates with no received time: listed and never used */
  refusedExpected: RowError[];
  errors: RowError[];
  /** shipments that cannot be judged, by reason */
  unjudged: { ref: string; why: Refused }[];
  rows: number;
  /** the last moment an update in the file was known: where the file ends */
  end: number;
}

interface When {
  /** the start of the day when the file gives no time */
  t: number;
  timed: boolean;
}
/** Dates of a file in India time. The day is read once and kept: a large file repeats its days. */
function dateReader() {
  const days = new Map<string, number | undefined>();
  const day = (s: string) => {
    if (!days.has(s)) days.set(s, dateOf(s));
    return days.get(s);
  };
  return (raw: string): When | undefined => {
    const s = raw.trim();
    if (/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s) && /\d:\d\d/.test(s)) {
      const t = dateOf(s);
      return t == null ? undefined : { t, timed: true };
    }
    const m = /^(.*?)[ T,]+(\d{1,2})[:.](\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(s);
    if (m) {
      const d = day(m[1]);
      return d == null || +m[2] > 23 || +m[3] > 59 ? undefined : { t: d + +m[2] * H + +m[3] * MIN, timed: true };
    }
    const t = day(s);
    return t == null ? undefined : { t, timed: /^\d+\.\d+$/.test(s) && Number(s) % 1 !== 0 };
  };
}
const endOfDay = (w: When) => (w.timed ? w.t : w.t + D - MIN);
const sameDay = (a: number, b: number) => Math.floor((a + IST) / D) === Math.floor((b + IST) / D);
/**
 * A date against its plan. Days with no time are compared as days; a day against a planned hour is read as early as it can
 * be, so a file with days only never makes a shipment look later than it was.
 */
const against = (w: When, plan: When) => (w.timed ? w.t : !plan.timed ? endOfDay(w) : sameDay(w.t, plan.t) ? plan.t : w.t);

interface Row {
  row: number;
  code: MilestoneCode;
  leg: string;
  place: string;
  mode: Mode;
  planned?: When;
  actual?: When;
  expected?: When;
  received?: When;
}
interface Step {
  code: MilestoneCode;
  leg: string;
  place: string;
  mode: Mode;
  plan: When;
  rows: Row[];
}

/** Reads the file at the app's own first settings, so a word the team taught the app since does not change an old file. */
export function readPast(rows: string[][], m: SheetMapping, defaultMode?: Mode): PastRead {
  return withConfig(DEFAULT_CONFIG, () => read(rows, m, defaultMode));
}
function read(rows: string[][], m: SheetMapping, defaultMode?: Mode): PastRead {
  const out: PastRead = { events: [], shipments: 0, updates: 0, undated: [], refusedExpected: [], errors: [], unjudged: [], rows: 0, end: -Infinity };
  const { headers, records } = pastTable(rows);
  out.rows = records.length;
  const stop = (msg: string) => (out.errors.push({ row: 1, msg }), out);
  if (records.length > MAX_ROWS) return stop(`This file has ${records.length.toLocaleString('en-IN')} rows; the most is ${MAX_ROWS.toLocaleString('en-IN')}. Split it by month and choose one part.`);
  const twice = headers.find((h, i) => h && headers.indexOf(h) !== i);
  if (twice) return stop(`Repeated column heading "${twice}"; rename the columns so each has a distinct name.`);
  const miss = missingFields(m, PAST_FIELDS);
  if (miss.length) return stop(`Missing columns: ${miss.join(', ')}`);

  const when = dateReader();
  const codes = new Map<string, MilestoneCode | undefined>();
  const ships = new Map<string, { ref: string; rows: Row[] }>();
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');
    const err: string[] = [];
    if (!g('ref')) err.push('no shipment reference');
    const step = g('step');
    if (!codes.has(step)) codes.set(step, codeFromText(step));
    const code = codes.get(step);
    if (!code) err.push(step ? `step "${step}" is not one the app knows` : 'no step');
    const mode = g('mode') ? modeOf(g('mode')) : defaultMode;
    if (!mode) err.push(g('mode') ? `mode "${g('mode')}" is not ocean, air or road` : 'no mode');
    const date = (k: string) => {
      if (!g(k)) return undefined;
      const w = when(g(k));
      if (!w) err.push(`unreadable ${PAST_FIELDS.find((f) => f.key === k)!.label.toLowerCase()} "${g(k)}"`);
      return w;
    };
    const planned = date('planned'),
      actual = date('actual'),
      expected = date('expected'),
      received = date('received');
    if (actual && received && endOfDay(received) < actual.t) err.push('received before it happened');
    if (err.length || !code || !mode) {
      out.errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const key = refKey(g('ref'));
    if (!ships.has(key)) ships.set(key, { ref: g('ref'), rows: [] });
    ships.get(key)!.rows.push({ row, code, mode, leg: g('leg'), place: g('place'), planned, actual, expected, received });
  }
  for (const [key, s] of ships) shipment(key, s.ref, s.rows, out);
  return out;
}

/** One shipment's plan and updates. The plan is what was first promised: with two dates for a step, the one received first. */
function shipment(key: string, ref: string, rows: Row[], out: PastRead) {
  out.shipments++;
  const steps = new Map<string, Row[]>();
  for (const r of rows) {
    const id = `${r.leg || r.mode}|${r.code}|${r.leg ? '' : r.place.toLowerCase()}`;
    if (!steps.has(id)) steps.set(id, []);
    steps.get(id)!.push(r);
  }
  const planned: Step[] = [];
  let changed = false;
  for (const rs of steps.values()) {
    const plans = rs.filter((r) => r.planned);
    if (!plans.length) {
      for (const r of rs) out.errors.push({ row: r.row, msg: 'no planned date for this step, so it is not used' });
      continue;
    }
    const first = plans.reduce((a, b) => ((b.received ? endOfDay(b.received) : Infinity) < (a.received ? endOfDay(a.received) : Infinity) ? b : a));
    if (plans.some((r) => r.planned!.t !== first.planned!.t && !(r.received && first.received))) changed = true;
    planned.push({ code: rs[0].code, leg: rs[0].leg, place: rs[0].place, mode: rs[0].mode, plan: first.planned!, rows: rs });
  }
  const refuse = (why: Refused) => void out.unjudged.push({ ref, why });
  if (changed) return refuse('planChanged');
  planned.sort((a, b) => endOfDay(a.plan) - endOfDay(b.plan) || a.rows[0].row - b.rows[0].row);
  let last = -1;
  planned.forEach((s, i) => s.code === 'DELIVERED' && (last = i));
  if (last < 0) return refuse('noPlan');
  // what is planned after delivery (papers, an empty box returned) is not part of getting it there
  const kept = planned.slice(0, last + 1);

  // legs: the file's own where it names them; otherwise a new one when the mode changes or a step comes round again
  const legs: { seq: number; mode: Mode; name: string; steps: Step[] }[] = [];
  for (const s of kept) {
    const l = legs[legs.length - 1];
    if (l && l.name === s.leg && l.mode === s.mode && !l.steps.some((x) => x.code === s.code)) l.steps.push(s);
    else legs.push({ seq: legs.length + 1, mode: s.mode, name: s.leg, steps: [s] });
  }
  const id = `past:${key}`;
  const base = { aggregateId: id, shipmentId: id, source: 'csv' as const, actor: 'file' };
  const updates: KernelEvent[] = [];
  for (const l of legs)
    for (const s of l.steps)
      for (const r of s.rows) {
        const put = (classifier: 'ACT' | 'EST', at: number, known: number, undated: boolean) => {
          const e = { ...base, id: `${id}:${r.row}`, occurredAt: known, recordedAt: known, type: 'MILESTONE' as const, classifier, code: s.code, legSeq: l.seq, at, locationId: s.place };
          updates.push(e);
          if (undated) out.undated.push(e.id);
        };
        if (r.actual) {
          put('ACT', against(r.actual, s.plan), r.received ? Math.max(endOfDay(r.received), r.actual.t) : endOfDay(r.actual), !r.received);
        }
        if (r.expected && !r.received) out.refusedExpected.push({ row: r.row, msg: 'expected date with no received time: it may have been written later, so it is not used' });
        else if (r.expected && !r.actual) put('EST', against(r.expected, s.plan), endOfDay(r.received!), false);
      }

  // the plan is taken as agreed before anything happened: the start of the first day the file mentions
  const start = Math.min(...kept.map((s) => s.plan.t), ...updates.map((e) => e.recordedAt));
  const from = Math.floor((start + IST) / D) * D - IST;
  const plan: ShipmentPlan = {
    ref, clientId: 'past', origin: legs[0].steps[0].place, destination: kept[last].place, incoterm: '', refs: {}, weightKg: 0, pieces: 0,
    legs: legs.map((l) => ({ seq: l.seq, mode: l.mode, partyId: '', from: `past:${l.steps[0].place}`, to: `past:${l.steps[l.steps.length - 1].place}`, details: {}, milestones: l.steps.map((s): PlannedMilestone => ({ code: s.code, plannedAt: endOfDay(s.plan), locationId: s.place })) })),
  };
  out.updates += updates.length;
  for (const e of updates) out.end = Math.max(out.end, e.recordedAt);
  out.events.push({ ...base, id: `${id}:plan`, occurredAt: from, recordedAt: from, type: 'SHIPMENT_CREATED', plan }, ...updates);
}

// ---------------------------------------------------------------------------------------------------------------
// the days

/** The app's rules that say a shipment is running late. A truck gone silent is a question to the transporter, so it is
 *  counted apart; a skipped step, a missing proof of delivery and an expiring e-way bill are not about lateness. */
export const LATE_RULES: readonly string[] = ['ETA_DRIFT', 'MILESTONE_OVERDUE', 'CUSTOMS_DWELL'];
export type Who = 'app' | 'plain' | 'silent';
const WHO: readonly Who[] = ['app', 'plain', 'silent'];
export interface Raised {
  /** the look at which it was first seen, or first seen gone */
  at: number;
  id: string;
  who: Who;
  /** false when the warning was no longer there */
  on: boolean;
  /** the app's rule */
  rule?: string;
}

/** Runs `fn` at the settings the app came with. What a team set or the app learned since is later knowledge. */
function atFirstSettings<T>(fn: () => T): T {
  const modes = Object.keys(MODE_SLA) as Mode[];
  const now = modes.map((x) => ({ ...MODE_SLA[x] }));
  const put = (x: Mode, v: object) => {
    for (const k of Object.keys(MODE_SLA[x])) delete (MODE_SLA[x] as unknown as Record<string, unknown>)[k];
    Object.assign(MODE_SLA[x], v);
  };
  modes.forEach((x) => put(x, defaultModeSla(x)));
  try {
    return withConfig(DEFAULT_CONFIG, fn);
  } finally {
    modes.forEach((x, i) => put(x, now[i]));
  }
}

/** The plain rule: a step is past its planned time and nothing is reported, for it or for a later one. */
function overdue(s: ShipmentState, t: number): boolean {
  const all = s.legs.flatMap((l) => l.milestones);
  let last = -1;
  all.forEach((x, i) => x.act != null && (last = i));
  return all.some((x, i) => i > last && x.plannedAt < t);
}

/**
 * Day by day: what each side would have warned of, and when it took a warning back. It is given the reader and nothing else,
 * so it cannot see a later fact. A shipment known to be delivered is left alone.
 */
export function replayDays(reader: DayReader<KernelEvent>, onDay?: (t: number) => void): Raised[] {
  return atFirstSettings(() => {
    const out: Raised[] = [];
    if (reader.first == null) return out;
    const open = new Map<string, { events: KernelEvent[]; standing: Set<Who> }>();
    let t = Math.floor((reader.first + IST) / D) * D - IST + LOOK_HOUR * H;
    if (t < reader.first) t += D;
    for (; ; t += D) {
      for (const e of reader.next(t)) {
        const s = open.get(e.shipmentId);
        if (s) s.events.push(e);
        else if (e.type === 'SHIPMENT_CREATED') open.set(e.shipmentId, { events: [e], standing: new Set() });
      }
      for (const [id, o] of open) {
        const s = foldShipment(id, o.events, t, DEFAULT_CONFIG);
        if (!s || s.actualDelivery != null) {
          open.delete(id);
          continue;
        }
        const seen = deriveExceptions(new Map([[id, s]]), [], t);
        const today: Record<Who, string | null> = {
          app: seen.find((x) => LATE_RULES.includes(x.rule))?.rule ?? null,
          silent: seen.find((x) => x.rule === 'SILENT_LEG')?.rule ?? null,
          plain: overdue(s, t) ? 'overdue' : null,
        };
        for (const who of WHO) {
          const on = today[who] != null;
          if (on === o.standing.has(who)) continue;
          if (on) o.standing.add(who);
          else o.standing.delete(who);
          out.push(on ? { at: t, id, who, on, rule: today[who]! } : { at: t, id, who, on });
        }
      }
      onDay?.(t);
      if (!reader.more()) return out;
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// the outcome of each shipment, and the score

/** A warning from the look it was first seen at to the look it was gone at; no end when it was there until delivery was known. */
export interface Stood {
  from: number;
  to?: number;
  rule: string;
}
export interface Judged {
  id: string;
  ref: string;
  mode: Mode;
  planned: number;
  /** absent when it was still not delivered when the file ends */
  delivered?: number;
  late: boolean;
  /** absent with no delivery: how late is not known */
  lateH?: number;
  app: Stood[];
  plain: Stood[];
  silent: boolean;
}
/** Seals the file's facts, replays the days, then opens the outcomes. `lag`: updates with no received time known later. */
export function runPast(p: Pick<PastRead, 'events' | 'undated' | 'end'>, lag = 0, onDay?: (t: number) => void): Judged[] {
  const late = lag ? new Set(p.undated) : null;
  const vault = sealPast(late ? p.events.map((e) => (late.has(e.id) ? { ...e, occurredAt: e.occurredAt + lag, recordedAt: e.recordedAt + lag } : e)) : p.events);
  const raised = replayDays(vault.reader, onDay);
  return judge(vault.outcomes(), raised, p.end);
}
/** `end`: where the file ends. A shipment not delivered by then is late when its promise and allowance have both passed, and
 *  is left out when they have not. */
export function judge(outcomes: readonly KernelEvent[], raised: readonly Raised[], end: number): Judged[] {
  return atFirstSettings(() => {
    const by = new Map<string, KernelEvent[]>();
    for (const e of outcomes) (by.get(e.shipmentId) ?? by.set(e.shipmentId, []).get(e.shipmentId)!).push(e);
    const stood = new Map<string, Record<Who, Stood[]>>();
    for (const r of raised) {
      if (!stood.has(r.id)) stood.set(r.id, { app: [], plain: [], silent: [] });
      const mine = stood.get(r.id)![r.who];
      if (r.on) mine.push({ from: r.at, rule: r.rule! });
      else mine[mine.length - 1].to = r.at;
    }
    const out: Judged[] = [];
    for (const [id, evs] of by) {
      const s = foldShipment(id, evs, evs[evs.length - 1].recordedAt, DEFAULT_CONFIG);
      if (!s) continue;
      const allowed = shipSla(s).etaDriftH;
      const done = s.actualDelivery;
      if (done == null && end <= s.plannedEta + allowed * H) continue;
      const mode = (['ocean', 'air', 'road', 'warehouse'] as Mode[]).find((x) => s.modes.includes(x))!;
      const w = stood.get(id);
      out.push({ id, ref: s.plan.ref, mode, planned: s.plannedEta, ...(done != null ? { delivered: done, lateH: (done - s.plannedEta) / H } : {}), late: done == null || (done - s.plannedEta) / H > allowed, app: w?.app ?? [], plain: w?.plain ?? [], silent: !!w?.silent.length });
    }
    return out.sort((a, b) => a.planned - b.planned || (a.id < b.id ? -1 : 1));
  });
}

export interface Share {
  k: number;
  n: number;
  /** 95% range (Wilson); absent when there is nothing to divide by */
  range?: [number, number];
}
const share = (k: number, n: number): Share => (n ? { k, n, range: wilson(k, n) } : { k, n });
/** The spread of notice: how many days before planned delivery the first warning came, over late shipments warned of. */
export const NOTICE_BANDS = [[0, 1], [1, 3], [3, 7], [7, Infinity]] as const;
export type Fate = 'caught' | 'withdrawn' | 'tooLate' | 'never';
export interface SideScore {
  /** of the late shipments, those with a warning standing at the last moment that gave the notice */
  caught: Share;
  missed: Share;
  /** the missed ones: warned of with time to spare, but the warning was taken back before that moment */
  withdrawn: number;
  /** first warned of after that moment */
  tooLate: number;
  never: number;
  /** of all shipments warned of, those that came on time */
  falseAlarms: Share;
  /** late and caught, or on time and never warned of */
  right: Share;
  /** days from the start of the standing warning to planned delivery, over late shipments; not cut off at the notice */
  notice: { n: number; bands: number[]; median: number | null; range: [number, number] | null };
}
export interface PastScore {
  judged: number;
  late: number;
  /** of the late ones, those still not delivered when the file ends */
  undelivered: number;
  noticeDays: number;
  app: SideScore;
  plain: SideScore;
  /** the app against the plain rule on the same shipments: the gain in the share judged right, with its 99% range */
  against: { gain: number; lo?: number; hi?: number; verdict: 'better' | 'worse' | 'unclear' | 'few' };
  /** trucks the app would have asked about because they had gone silent; not a warning of lateness */
  silent: number;
}
const standingAt = (w: readonly Stood[], t: number) => w.find((x) => x.from <= t && (x.to == null || x.to > t));
/** What became of a late shipment at a notice of so many days, on one side. */
export function fateOf(planned: number, w: readonly Stood[], notice: number): Fate {
  const last = planned - notice * D;
  if (standingAt(w, last)) return 'caught';
  if (!w.length) return 'never';
  return w[0].from <= last ? 'withdrawn' : 'tooLate';
}
/** Days ahead of the warning that counted: the one standing at the last useful moment, else at planned delivery. */
export function aheadOf(planned: number, w: readonly Stood[], notice: number): number | null {
  const x = standingAt(w, planned - notice * D) ?? standingAt(w, planned);
  return x ? (planned - x.from) / D : null;
}
const right = (j: Judged, w: readonly Stood[], notice: number) => (j.late ? fateOf(j.planned, w, notice) === 'caught' : !w.length);

function side(js: Judged[], of: (j: Judged) => readonly Stood[], notice: number): SideScore {
  const late = js.filter((j) => j.late);
  const fates = late.map((j) => fateOf(j.planned, of(j), notice));
  const n = (f: Fate) => fates.filter((x) => x === f).length;
  const warned = js.filter((j) => of(j).length);
  const ahead = late.map((j) => aheadOf(j.planned, of(j), notice)).filter((x): x is number => x != null).sort((a, b) => a - b);
  const mid = ahead.length ? (ahead[(ahead.length - 1) >> 1] + ahead[ahead.length >> 1]) / 2 : null;
  return {
    caught: share(n('caught'), late.length),
    missed: share(late.length - n('caught'), late.length),
    withdrawn: n('withdrawn'),
    tooLate: n('tooLate'),
    never: n('never'),
    falseAlarms: share(warned.filter((j) => !j.late).length, warned.length),
    right: share(js.filter((j) => right(j, of(j), notice)).length, js.length),
    notice: { n: ahead.length, bands: NOTICE_BANDS.map(([a, b]) => ahead.filter((x) => x >= a && x < b).length), median: mid, range: medianRange(ahead) },
  };
}

/** `noticeDays`: the least notice before planned delivery that is still of use, chosen on the page. */
export function scorePast(js: Judged[], noticeDays = 1): PastScore {
  if (!(noticeDays >= 0)) throw new RangeError('The notice is a number of days.');
  const app = side(js, (j) => j.app, noticeDays);
  const plain = side(js, (j) => j.plain, noticeDays);
  const gains = js.map((j) => Number(right(j, j.app, noticeDays)) - Number(right(j, j.plain, noticeDays)));
  const gain = js.length ? gains.reduce((a, b) => a + b, 0) / js.length : 0;
  let vs: PastScore['against'] = { gain, verdict: 'few' };
  if (js.length >= GROUP_MIN) {
    const { lo, hi } = pairedGain(gains);
    vs = { gain, lo, hi, verdict: lo > 0 ? 'better' : hi < 0 ? 'worse' : 'unclear' };
  }
  return { judged: js.length, late: js.filter((j) => j.late).length, undelivered: js.filter((j) => j.delivered == null).length, noticeDays, app, plain, against: vs, silent: js.filter((j) => j.silent).length };
}

/** Both runs over one file: as it stands, and with every update that has no received time known a day later. */
export interface PastResult {
  read: Omit<PastRead, 'events' | 'undated'> & { undated: number };
  asRead: Judged[];
  /** null when every update has its received time, so nothing was assumed */
  dayLater: Judged[] | null;
}
export function replayPast(rows: string[][], m: SheetMapping, defaultMode?: Mode): PastResult {
  const { events, undated, ...read } = readPast(rows, m, defaultMode);
  const p = { events, undated, end: read.end };
  const asRead = runPast(p);
  const judged = new Set(asRead.map((j) => j.id));
  const open = events.flatMap((e) => (e.type === 'SHIPMENT_CREATED' && !judged.has(e.shipmentId) ? [{ ref: e.plan.ref, why: 'noDelivery' as const }] : []));
  return { read: { ...read, undated: undated.length, unjudged: [...read.unjudged, ...open] }, asRead, dayLater: undated.length ? runPast(p, LAG_MS) : null };
}
/** How many shipments the score rests on, and which were left out: said beside the headline, because a score over the easy
 *  ones is not a score. */
export function pastLeftOut(read: Pick<PastResult['read'], 'shipments' | 'unjudged'>): string {
  const n = (x: number) => x.toLocaleString('en-IN');
  const why = (Object.keys(REFUSED_LABEL) as Refused[]).map((k) => [k, read.unjudged.filter((u) => u.why === k).length] as const).filter(([, c]) => c);
  const head = `${n(read.shipments - read.unjudged.length)} of ${n(read.shipments)} shipments were judged.`;
  return why.length ? `${head} Left out: ${why.map(([k, c]) => `${n(c)} (${REFUSED_LABEL[k][0].toLowerCase()}${REFUSED_LABEL[k].slice(1)})`).join('; ')}.` : head;
}

const of = (s: Share) => `${s.k.toLocaleString('en-IN')} of ${s.n.toLocaleString('en-IN')}`;
/**
 * What the page says first. When the app is not clearly better than the plain rule, that comes before anything else; then
 * what it missed and its false alarms; then what it caught, and how far that rests on an assumed received time.
 */
export function pastHeadline(now: PastScore, later: PastScore | null): string[] {
  if (!now.judged) return ['No shipment in this file could be judged.'];
  const out: string[] = [];
  const v = now.against.verdict;
  if (v === 'worse') out.push('A plain rule, warning when a step is overdue, did better than the app on this file.');
  if (v === 'unclear') out.push('The app did not clearly beat a plain rule that warns when a step is overdue.');
  if (v === 'few') out.push(`Only ${now.judged} shipment${now.judged === 1 ? '' : 's'} could be judged: too few to say whether the app beats a plain rule.`);
  if (!now.late) out.push(`None of the ${now.judged.toLocaleString('en-IN')} shipments came late.`);
  else out.push(`Missed ${of(now.app.missed)} late shipments.`);
  out.push(now.app.falseAlarms.n ? `${of(now.app.falseAlarms)} warnings were false alarms.` : 'It gave no warnings.');
  if (now.late) {
    const n = now.noticeDays;
    const lead = n > 0 ? ` at least ${n} day${n === 1 ? '' : 's'} ahead` : '';
    out.push(`Warned of ${of(now.app.caught)}${lead}.`);
  }
  // hearing late mostly adds false alarms: a step that did happen looks overdue until its update comes
  if (later) out.push(`If updates with no received time reached you a day later: ${now.late ? `${of(later.app.missed)} missed, ` : ''}${of(later.app.falseAlarms)} warnings false.`);
  return out;
}
