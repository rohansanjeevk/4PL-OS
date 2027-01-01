// Feed health (#1205, part of #1203): whether each source of data still arrives as it usually does. Pure, with no React
// and no storage, so the scheduled worker can run it as well as the page.
//
// The sources and their runs come from kernel/datafeeds.ts (#1204). Each feed is judged against its own history only:
//
//   quiet     no data for longer than this feed usually leaves between arrivals. Arrivals less than an hour apart count
//             as one. Time is counted only on days of the week the feed is known to send on, so a weekday feed is
//             not quiet on a Sunday. The limit is the larger of 1.5 times the usual gap and 1.25 times the long gaps
//             (the 95th percentile of the last 30), and never under 2 hours.
//   format    a matched column is no longer sent, or dates or the unit read differently from before the match was
//             last confirmed. A new column nobody reads is mentioned and raises nothing.
//   refused   the latest run refused at least 5 records and 10 points more than usual, more than chance would give
//             (the 95% ranges do not meet) and more than any earlier run in the history looked at.
//   failing   the last two or more tries both ended in an error.
//
// A feed with fewer than 6 runs says it is learning and raises nothing it would have to infer; two failed tries in a
// row are a fact, so those are raised at any length of history. A source whose arrivals are not logged is "not known".
// Public holidays are not known to it: a feed can be called quiet on one, and the wording says so.
import type { FamilyId } from './eventfamily';
import type { FeedRun, FeedSource } from './datafeeds';
import { quantile, wilson } from './metrics';
import { guessMapping, normHeader, SHEET_KINDS, type Field, type SheetKind } from './sheets';
import { SHIPMENT_FIELDS } from './shipsheet';
import type { ShipmentState } from './types';

export type FeedHealthEvent = {
  /** a person sets a feed's problem aside ('later'), or says the feed has stopped for good ('ended') */
  type: 'FEED_ISSUE_SET';
  sourceId: string;
  issue: string;
  action: 'later' | 'ended';
  note?: string;
};
export const FEED_HEALTH_EVENT_FAMILY: Record<FeedHealthEvent['type'], FamilyId> = { FEED_ISSUE_SET: 'workspace' };

const H = 3600_000;
const D = 24 * H;
/** What the id of a practice feed starts with (practicefeeds.ts). */
export const PRACTICE_FEED = 'practice-';
export const MIN_RUNS = 6;
export const JOIN_MS = H;
export const MIN_QUIET_MS = 2 * H;
const LAST_GAPS = 30;
/** Days of the week are read on this clock: India time unless the caller says otherwise. */
export const FEED_TZ_MIN = 330;

export type FeedState = 'fine' | 'learning' | 'waiting' | 'quiet' | 'format' | 'refused' | 'failing' | 'paused' | 'ended' | 'unknown';
export const STATE_WORD: Record<FeedState, string> = {
  fine: 'Arriving as usual',
  learning: 'Too little history',
  waiting: 'Waiting for the next run',
  quiet: 'Gone quiet',
  format: 'Format changed',
  refused: 'Refusing more than usual',
  failing: 'Failing',
  paused: 'Paused',
  ended: 'Stopped for good',
  unknown: 'Not known',
};
/** States that mean what rests on the feed may be out of date. */
export const STALE_STATES: readonly FeedState[] = ['waiting', 'quiet', 'format', 'refused', 'failing'];

export interface FormatChange {
  kind: 'missing' | 'added' | 'dates' | 'unit';
  /** our field, where the column is matched */
  field?: string;
  label?: string;
  before?: string;
  after?: string;
  /** a new match to confirm; `blocked` says why the OS will not suggest one it found */
  suggest?: string;
  blocked?: string;
}
export interface Rhythm {
  /** arrivals behind it, near ones counted once */
  arrivals: number;
  usualMs: number;
  limitMs: number;
  /** days of the week (0 = Sunday) on which waiting counts */
  days: number[];
}
export interface FeedIssue {
  /** stays the same while the same problem lasts, so one problem is one item however many runs it covers */
  key: string;
  state: 'quiet' | 'format' | 'refused' | 'failing';
  text: string;
  todo: string;
  since: number;
}
export interface FeedHealth {
  source: FeedSource;
  state: FeedState;
  /** the state in a sentence */
  text: string;
  lastAt?: number;
  runs: number;
  rhythm?: Rhythm;
  latest?: FeedRun;
  /** over the runs looked at (the last 20 with records) */
  refusedUsual?: { k: number; n: number };
  changes: FormatChange[];
  issue?: FeedIssue;
  /** a person set this very problem aside */
  aside?: { by: string; at: number; note?: string };
  affects: { screens: FeedScreen[]; shipments: { id: string; ref: string }[] };
}

// ---------- what rests on a feed ----------
export type FeedScreen = 'tower' | 'shipments' | 'exceptions' | 'clients' | 'radar' | 'orders' | 'audit' | 'network';
export const SCREEN_WORD: Record<FeedScreen, string> = { tower: 'Tower', shipments: 'Shipments', exceptions: 'Exceptions', clients: 'Client updates', radar: 'Radar', orders: 'Orders', audit: 'Audit', network: 'Network' };
const MOVES: FeedScreen[] = ['tower', 'shipments', 'exceptions', 'clients', 'radar'];
/** By what a feed holds. Anything not listed names no screen rather than guessing one. */
export const FEED_SCREENS: Record<string, FeedScreen[]> = {
  milestones: MOVES,
  'status updates': MOVES,
  shipments: MOVES,
  readings: ['shipments', 'exceptions'],
  orders: ['orders'],
  items: ['orders'],
  products: ['orders'],
  rates: ['orders', 'audit'],
  'rate cards': ['orders', 'audit'],
  scores: ['orders'],
  invoices: ['audit'],
  diesel: ['audit'],
  tolls: ['audit'],
  market: ['audit'],
  tariff: ['shipments'],
  weather: ['radar'],
  clients: ['network'],
  parties: ['network'],
  sites: ['network'],
  lanes: ['network'],
};

// ---------- its rhythm ----------
const weekday = (t: number, tz: number) => new Date(t + tz * 60_000).getUTCDay();
/** The time between two moments that falls on the given days of the week. */
export function countedMs(from: number, to: number, days: readonly number[], tz = FEED_TZ_MIN): number {
  if (to <= from) return 0;
  if (days.length === 7) return to - from;
  let total = 0;
  const off = tz * 60_000;
  for (let t = from; t < to; ) {
    const end = Math.min(to, (Math.floor((t + off) / D) + 1) * D - off);
    if (days.includes(weekday(t, tz))) total += end - t;
    t = end;
  }
  return total;
}
/** When data came: runs with records, oldest first, runs within an hour of the one before counted once. */
export function arrivalsOf(runs: readonly FeedRun[]): number[] {
  const at = runs.filter((r) => !r.error && r.got > 0).map((r) => r.at).sort((a, b) => a - b);
  const out: number[] = [];
  let prev = -Infinity;
  for (const t of at) {
    if (t - prev >= JOIN_MS) out.push(t);
    prev = t;
  }
  return out;
}
/** What is usual for the feed, from its own arrivals; undefined with fewer than 6. */
export function rhythmOf(runs: readonly FeedRun[], tz = FEED_TZ_MIN): Rhythm | undefined {
  const at = arrivalsOf(runs).slice(-(LAST_GAPS + 1));
  if (at.length < MIN_RUNS) return undefined;
  const sent = [...new Set(at.map((t) => weekday(t, tz)))].sort();
  // A feed seen for under two weeks has not shown which days it skips, so only days it has sent on count. One that
  // sends on three days of the week or fewer (a weekly file) is measured in whole weeks, on every day.
  const short = at[at.length - 1] - at[0] < 14 * D;
  const days = short || sent.length >= 4 ? sent : [0, 1, 2, 3, 4, 5, 6];
  const gaps = at.slice(1).map((t, i) => countedMs(at[i], t, days, tz)).sort((a, b) => a - b);
  const usualMs = quantile(gaps, 0.5) ?? 0;
  return { arrivals: at.length, usualMs, limitMs: Math.max(MIN_QUIET_MS, 1.5 * usualMs, 1.25 * (quantile(gaps, 0.95) ?? 0)), days };
}
const DAY_NAME = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const span = (ms: number) => {
  const h = ms / H;
  if (h < 1) return 'less than an hour';
  if (h < 36) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'}`;
};
export function rhythmText(r: Rhythm): string {
  const h = r.usualMs / H;
  const every = h >= 20 && h <= 28 ? 'day' : h >= 6.5 * 24 && h <= 7.5 * 24 ? 'week' : h < 1.5 ? 'hour' : span(r.usualMs);
  const wk = r.days.length === 7 ? '' : r.days.join() === '1,2,3,4,5' ? ', Monday to Friday' : `, on ${r.days.map((d) => DAY_NAME[d]).join(', ')}`;
  return `About every ${every}${wk}, from ${r.arrivals} arrivals`;
}

// ---------- its format ----------
/** What a feed holds, in the list's own words (datafeeds.ts), as the fields it can be matched to. */
const SHEET_OF: Record<string, SheetKind> = { items: 'products', 'rate cards': 'rates' };
const fieldsFor = (holds: string): Field[] => (holds === 'shipments' ? SHIPMENT_FIELDS : (SHEET_KINDS[SHEET_OF[holds] ?? (holds as SheetKind)]?.fields ?? []));
const UNITS: [RegExp, string][] = [
  [/(^|[^a-z])kgs?([^a-z]|$)|kilogram/i, 'kg'],
  [/(^|[^a-z])lbs?([^a-z]|$)|pound/i, 'lb'],
  [/tonne|(^|[^a-z])mt([^a-z]|$)/i, 'tonne'],
  [/(^|[^a-z])(cbm|m3)([^a-z]|$)|cubic met/i, 'cbm'],
  [/(^|[^a-z])(cft|ft3)([^a-z]|$)|cubic f/i, 'cubic feet'],
];
/** The unit a column's name states, if it states one. */
export const unitIn = (column: string) => UNITS.find(([rx]) => rx.test(column))?.[1];
const DATE_WORD: Record<string, string> = { dmy: 'day first (31/12)', mdy: 'month first (12/31)', iso: 'year first (2026-12-31)' };

/** What the latest run sent against the match on record and the runs before it. */
export function formatChanges(s: FeedSource, okRuns: readonly FeedRun[]): FormatChange[] {
  const latest = okRuns.find((r) => r.columns?.length);
  if (!latest?.columns) return [];
  const cols = latest.columns;
  const fields = fieldsFor(s.holds);
  const label = (f: string) => fields.find((x) => x.key === f)?.label ?? f;
  const map = Object.entries(s.mapping ?? {}).filter(([, c]) => c);
  const used = new Set(map.map(([, c]) => c));
  const earlier = okRuns.filter((r) => r.at < latest.at && r.columns?.length);
  const out: FormatChange[] = [];

  const missing = map.filter(([, c]) => !cols.includes(c));
  // the last run that still had what is missing now, or simply the run before
  const before = earlier.find((r) => !missing.length || missing.some(([, c]) => r.columns!.includes(c)));
  const added = before ? cols.filter((c) => c && !before.columns!.includes(c) && !used.has(c)) : [];
  const guess = guessMapping(added, fields);
  const taken = new Set<string>();
  for (const [f, c] of missing) {
    const g = guess[f] || added.find((a) => normHeader(a) === normHeader(c)) || (missing.length === 1 && added.length === 1 ? added[0] : '');
    const ch: FormatChange = { kind: 'missing', field: f, label: label(f), before: c };
    if (g && !taken.has(g)) {
      taken.add(g);
      ch.after = g;
      const a = unitIn(c);
      const b = unitIn(g);
      if (a && b && a !== b) ch.blocked = `The new column is in ${b} and the old one was in ${a}. Matching it as it is would read every figure wrongly.`;
      else ch.suggest = g;
    }
    out.push(ch);
  }
  for (const c of added) if (!taken.has(c)) out.push({ kind: 'added', after: c });

  // dates and units: against the way most runs read before the latest stretch, unless a person has confirmed since
  const shifted = (of: (r: FeedRun) => string | undefined): { before: string; after: string } | null => {
    const now = of(latest);
    if (!now) return null;
    const i = earlier.findIndex((r) => of(r) && of(r) !== now);
    if (i < 0) return null;
    const first = i === 0 ? latest : earlier[i - 1]; // the oldest run of the stretch that reads as the latest does
    if (s.matchedAt != null && s.matchedAt >= first.at) return null;
    const was = of(earlier[i])!;
    const steady = earlier.slice(i, i + 3).filter((r) => of(r) === was).length;
    return steady >= 3 ? { before: was, after: now } : null;
  };
  for (const [f, c] of map) {
    const d = shifted((r) => r.dates?.[c]);
    if (d) out.push({ kind: 'dates', field: f, label: label(f), before: DATE_WORD[d.before] ?? d.before, after: DATE_WORD[d.after] ?? d.after });
  }
  const u = shifted((r) => r.unit);
  if (u) out.push({ kind: 'unit', before: u.before, after: u.after });
  return out;
}
/** The match with every suggestion taken, or null when some missing column has none: then a person chooses. */
export function suggestedMapping(s: FeedSource, changes: readonly FormatChange[]): Record<string, string> | null {
  const miss = changes.filter((c) => c.kind === 'missing');
  if (!miss.length || miss.some((c) => !c.suggest)) return null;
  return { ...(s.mapping ?? {}), ...Object.fromEntries(miss.map((c) => [c.field!, c.suggest!])) };
}
const changeText = (c: FormatChange) =>
  c.kind === 'missing' ? `“${c.before}” (${c.label}) is no longer sent` : c.kind === 'added' ? `“${c.after}” is new` : c.kind === 'dates' ? `${c.label} now reads ${c.after}, before ${c.before}` : `The unit is now ${c.after}, before ${c.before}`;

// ---------- its refusals ----------
const LOOK_BACK = 20;
const refusedIn = (r: FeedRun) => r.refused ?? 0; // left out only by routes that are not judged
const rate = (r: FeedRun) => refusedIn(r) / r.got;
/** A jump in refused records in the latest run, against up to 20 runs before it. */
export function refusedJump(dataRuns: readonly FeedRun[]): { latest: FeedRun; k: number; n: number } | null {
  const [latest, ...rest] = dataRuns;
  const prior = rest.slice(0, LOOK_BACK);
  if (!latest || prior.length < MIN_RUNS - 1 || refusedIn(latest) < 5) return null;
  // a stretch of bad runs is one problem: compare with the runs before it
  const worse = (r: FeedRun) => rate(r) >= rate(latest) - 0.1 && refusedIn(r) >= 5;
  const base = prior.slice(prior.findIndex((r) => !worse(r)));
  if (prior.every(worse) || base.length < MIN_RUNS - 1) return null;
  const k = base.reduce((a, r) => a + refusedIn(r), 0);
  const n = base.reduce((a, r) => a + r.got, 0);
  if (rate(latest) - k / n < 0.1 || base.some((r) => rate(r) >= rate(latest))) return null;
  return wilson(Math.min(refusedIn(latest), latest.got), latest.got)[0] > wilson(k, n)[1] ? { latest, k, n } : null;
}

// ---------- all of it ----------
export interface FeedAnswer extends Omit<FeedHealthEvent, 'type'> {
  by: string;
  at: number;
}
/** The last thing a person said about each feed's problem. */
export function feedAnswers(events: readonly { type: string; actor: string; recordedAt: number }[]): Map<string, FeedAnswer> {
  const m = new Map<string, FeedAnswer>();
  for (const e of events) {
    if (e.type !== 'FEED_ISSUE_SET') continue;
    const x = e as unknown as FeedHealthEvent & { actor: string; recordedAt: number };
    const old = m.get(x.sourceId);
    if (!old || old.at <= x.recordedAt) m.set(x.sourceId, { sourceId: x.sourceId, issue: x.issue, action: x.action, note: x.note, by: x.actor, at: x.recordedAt });
  }
  return m;
}
export interface FeedContext {
  answers?: Map<string, FeedAnswer>;
  shipments?: Iterable<ShipmentState>;
  tz?: number;
}

export function healthOf(s: FeedSource, now: number, ctx: FeedContext = {}): FeedHealth {
  const tz = ctx.tz ?? FEED_TZ_MIN;
  const runs = s.runs.filter((r) => r.at <= now).sort((a, b) => b.at - a.at);
  const okRuns = runs.filter((r) => !r.error);
  const data = okRuns.filter((r) => r.got > 0);
  const lastAt = data[0]?.at;
  const base: Omit<FeedHealth, 'state' | 'text'> = { source: s, lastAt, runs: runs.length, latest: runs[0], changes: [], affects: { screens: FEED_SCREENS[s.holds] ?? [], shipments: [] } };
  if (!s.logged) return { ...base, state: 'unknown', text: 'Its arrivals are not logged one by one, so the OS cannot say whether anything is overdue.' };

  const rhythm = rhythmOf(data, tz);
  const changes = formatChanges(s, data);
  const prior = data.slice(1, 1 + LOOK_BACK);
  const full = { ...base, rhythm, changes, refusedUsual: prior.length ? { k: prior.reduce((a, r) => a + refusedIn(r), 0), n: prior.reduce((a, r) => a + r.got, 0) } : undefined };
  if (s.paused) return { ...full, state: 'paused', text: 'A person paused it, so nothing is expected.' };
  if (!runs.length) return { ...full, state: 'learning', text: 'Nothing has come yet.' };

  const answer = ctx.answers?.get(s.id);
  if (answer?.action === 'ended' && answer.at >= runs[0].at) return { ...full, state: 'ended', text: 'A person said this feed has stopped for good. It is judged again if data comes.', aside: answer };

  let issue: FeedIssue | undefined;
  const failed = runs.findIndex((r) => !r.error);
  const tries = failed < 0 ? runs.length : failed;
  const enough = data.length >= MIN_RUNS;
  const broken = changes.filter((c) => c.kind !== 'added');
  const surge = enough ? refusedJump(data) : null;
  // refused under the old match: a person has since corrected it, and the next run will show whether that was it
  const corrected = !!surge && s.matchedAt != null && s.matchedAt > surge.latest.at;
  const jump = corrected ? null : surge;
  if (tries >= 2)
    issue = { key: `failing:${failed < 0 ? 0 : runs[failed].at}`, state: 'failing', since: runs[tries - 1].at, text: `The last ${tries} tries failed: ${runs[0].error}`, todo: 'Check that the other system is up and that its sign-in still works, then run it again.' };
  else if (enough && broken.length)
    issue = {
      key: `format:${broken.map((c) => `${c.kind}.${c.field ?? ''}.${c.before}.${c.after ?? ''}`).sort().join('|')}`,
      state: 'format',
      since: data[0].at,
      text: `${broken.map(changeText).join('. ')}.`,
      todo: suggestedMapping(s, changes) ? 'Check the new match below and confirm it.' : 'Check with the sender, then correct the match where the source is set up.',
    };
  else if (jump)
    issue = {
      key: `refused:${data.find((r) => r.at < jump.latest.at && rate(r) < rate(jump.latest) - 0.1)?.at ?? 0}`,
      state: 'refused',
      since: jump.latest.at,
      text: `The latest run refused ${jump.latest.refused} of ${jump.latest.got} records. Before it, ${jump.k} of ${jump.n} were refused.`,
      todo: 'Read the reasons on the latest run and send them to whoever sends the file.',
    };
  else if (rhythm && lastAt != null) {
    const waited = countedMs(lastAt, now, rhythm.days, tz);
    if (waited > rhythm.limitMs)
      issue = { key: `quiet:${lastAt}`, state: 'quiet', since: lastAt, text: `Nothing has come for ${span(now - lastAt)}, longer than this feed usually leaves. A public holiday would look the same.`, todo: 'Ask the sender whether the file went out, or run the feed again.' };
  }
  if (issue) {
    const affects = { ...full.affects, shipments: restingOn(s, ctx.shipments) };
    const aside = answer?.action === 'later' && answer.issue === issue.key ? { by: answer.by, at: answer.at, note: answer.note } : undefined;
    return { ...full, state: issue.state, text: issue.text, issue, aside, affects };
  }
  if (corrected) return { ...full, state: 'waiting', text: `The match was corrected after the latest run, which refused ${surge.latest.refused} of ${surge.latest.got} records. Bring that file in again: those records are not here yet.` };
  if (!enough || !rhythm) {
    const n = enough ? arrivalsOf(data).length : data.length;
    const seen = changes.length ? ` Seen, not raised: ${changes.map(changeText).join('. ')}.` : '';
    return { ...full, state: 'learning', text: `${n} ${enough ? 'separate arrival' : 'run'}${n === 1 ? '' : 's'} so far; ${MIN_RUNS} are needed to say what is usual.${seen}` };
  }
  return { ...full, state: 'fine', text: changes.length ? `Arriving as usual. ${changes.map(changeText).join('. ')}; nothing reads it, so nothing is lost.` : tries === 1 ? 'The last try failed; the one before worked.' : 'Arriving as usual.' };
}

/** Shipments in flight with a leg still to finish by the carrier whose feed this is. None where the feed names no carrier. */
function restingOn(s: FeedSource, shipments?: Iterable<ShipmentState>) {
  const out: { id: string; ref: string }[] = [];
  if (!s.partyId || !shipments || !['milestones', 'status updates', 'shipments', 'readings'].includes(s.holds)) return out;
  for (const x of shipments) if (!x.actualDelivery && x.legs.some((l) => l.partyId === s.partyId && l.status !== 'done')) out.push({ id: x.id, ref: x.plan.ref });
  return out;
}

const ORDER: FeedState[] = ['failing', 'format', 'refused', 'quiet', 'waiting', 'learning', 'fine', 'unknown', 'paused', 'ended'];
/** Every feed's health, what needs a person first. */
export function feedHealth(sources: readonly FeedSource[], now: number, ctx: FeedContext = {}): FeedHealth[] {
  return sources.map((s) => healthOf(s, now, ctx)).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.source.name.localeCompare(b.source.name));
}
/** What waits for a person: one per feed, not set aside. */
export const feedsToCheck = (h: readonly FeedHealth[]) => h.filter((x) => x.issue && !x.aside);
/** The feeds a screen rests on whose data may be out of date. A problem set aside is still said here. */
export const staleOn = (h: readonly FeedHealth[], screen: string) => h.filter((x) => STALE_STATES.includes(x.state) && (x.affects.screens as string[]).includes(screen));

/** Queue filter for the Feed health list (#2106): the same issue, aside and state facts each row states. */
export type FeedHealthQueue = 'attention' | 'aside' | 'usual' | 'other' | 'all';
export function filterFeedHealth<T extends Pick<FeedHealth, 'state' | 'issue' | 'aside'>>(list: readonly T[], queue: FeedHealthQueue): T[] {
  if (queue === 'all') return [...list];
  return list.filter((x) => {
    if (queue === 'attention') return !!x.issue && !x.aside;
    if (queue === 'aside') return !!x.issue && !!x.aside;
    if (queue === 'usual') return !x.issue && x.state === 'fine';
    return !x.issue && x.state !== 'fine';
  });
}
