// World news near the network (#440), from GDELT (https://www.gdeltproject.org/) through BigQuery.
//
// The scheduled worker scans GDELT's event table and its knowledge graph (GKG) of articles for news geocoded near
// the team's places (sites, ports, lane ends) and articles naming the team's carriers, and records what it finds
// as dated events. This file is the pure part: what to watch, what the worker writes, and what is read back from
// the log (attention spikes against each place's own baseline, stories grouped from articles, news tone per
// carrier). The query and the BigQuery client live in server/gdelt; nothing here calls out.
//
// Internal only (rule 11 in spirit): news matches are about the team's network and partners and never appear in
// anything a client sees. The portal, tracking links and client exports do not read these events.
// Matches are news, not facts about a shipment (rule 7): nothing here changes a shipment, an ETA or a milestone.
import type { KernelEvent } from './types';
import type { StressDef } from './stress';
import type { Effect } from './twin';
import type { Location, Party } from './ref';
import type { Lane } from './lanes';
import { wilson } from './metrics';
import type { FamilyId } from './eventfamily';

const H = 36e5;
const DAY = 24 * H;
/** Lower case, no accents, no punctuation (as kernel/places.ts, without loading the gazetteer). */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A place in the watch list. `km` is how close an article's or event's geocode must be to count. */
export interface WatchPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  km: number;
}
/** A name in the watch list: `pattern` is matched (as a regular expression) against GDELT's lower-case
 *  organisation names, so it only ever holds a-z, 0-9 and the separators added here. */
export interface WatchName {
  id: string;
  name: string;
  pattern: string;
}
export interface Watch {
  places: WatchPlace[];
  names: WatchName[];
}

/** What one scan cost and covered. Written once per scan into every team that was watched, with the same id. */
export interface NewsScan {
  /** the window of GDELT batch times covered: after `from`, up to and including `to` (ms, UTC) */
  from: number;
  to: number;
  bytesEstimated: number;
  bytesProcessed: number;
  bytesBilled: number;
  /** rows returned by BigQuery across both tables */
  rows: number;
  /** a scan that sent a real query and then failed (or ran out of time): its bytes still count against the
   *  month (the billed figure when known, otherwise the estimate), and the next try waits `retryH` */
  failed?: boolean;
}

export type NewsKind = 'event' | 'article';
/** One piece of news matched to the network. */
export interface NewsSignal {
  /** GDELT's own id: GLOBALEVENTID for an event, GKGRECORDID for an article */
  key: string;
  kind: NewsKind;
  /** when GDELT saw it (its 15-minute batch time), ms UTC */
  at: number;
  url: string;
  domain: string;
  /** headline words read from the address, when it has them ("port workers strike in mumbai") */
  title: string;
  /** the team's place ids it was geocoded near, and party ids it names */
  places: string[];
  parties: string[];
  /** GDELT's average tone, about -10 (very negative) to +10 */
  tone: number;
  /** for an event: the CAMEO code, what it means in plain words, and how many articles reported it */
  code?: string;
  what?: string;
  articles?: number;
}

/** Coverage counted in one scan, by day: all GKG articles that day, those geocoded near each place, and those
 *  naming each party with their summed tone. Scans do not overlap, so a day's figures are the sum over scans. */
export interface AttentionDay {
  day: string;
  total: number;
  places: Record<string, number>;
  parties: Record<string, { n: number; toneSum: number }>;
}

export type NewsEvent =
  | { type: 'NEWS_SCAN'; scan: NewsScan }
  | { type: 'NEWS_SIGNAL'; signal: NewsSignal }
  | { type: 'NEWS_ATTENTION'; scanTo: number; days: AttentionDay[] }
  /** a person's decision on a story (#538): confirmed (and so a twin scenario, with its delay assumption) or dismissed */
  | { type: 'NEWS_STORY_REVIEWED'; review: NewsReview }
  /** a free model's sorting of one match (#736): likely to affect freight or set aside, with one plain line. Advice
   *  for the person who reviews; it confirms nothing */
  | { type: 'NEWS_TRIAGED'; triage: NewsTriage };

/** Security-pack family of each NewsEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const NEWS_EVENT_FAMILY: Record<NewsEvent['type'], FamilyId> = {
  NEWS_SCAN: 'radar',
  NEWS_SIGNAL: 'radar',
  NEWS_ATTENTION: 'radar',
  NEWS_STORY_REVIEWED: 'radar',
  NEWS_TRIAGED: 'radar',
};

export const NEWS_AGG = '_news';

// ---- what to watch ---------------------------------------------------------------------------------------

/** How near counts, by kind of place. GDELT geocodes to a town or landmark, so a port's town counts as the port. */
const RADIUS_KM: Record<Location['kind'], number> = { port: 30, airport: 20, dc: 25, plant: 25, customer: 25 };

const LEGAL = new Set(['pvt', 'private', 'ltd', 'limited', 'inc', 'llc', 'gmbh', 'co', 'corp', 'corporation', 'company', 'plc', 'sa', 'ag', 'bv', 'nv', 'llp', 'the']);

/** The pattern for a party's name, or null when it is too short or too plain to match safely. */
export function namePattern(name: string): string | null {
  const words = fold(name)
    .split(' ')
    .filter((w) => w && !LEGAL.has(w));
  if (!words.length || words.join('').length < 4) return null;
  return `\\b${words.join('[^a-z0-9]+')}\\b`;
}

export interface TeamNetwork {
  /** places and carriers the team defined itself (from its reference events) */
  locations: (Location & { removed?: boolean })[];
  parties: (Party & { removed?: boolean })[];
  lanes: Lane[];
  /** the legs of its live shipments */
  legs: { from: string; to: string; partyId: string }[];
  /** resolves an id to a place or carrier (the kernel's LOC and PARTY while the team's settings are held) */
  loc: (id: string) => Location | undefined;
  party: (id: string) => Party | undefined;
}

/**
 * The places and names worth watching for a team: what it defined itself, the ends of its lanes, and the places and
 * carriers on its live shipments. Built-in sample places that the team never uses are not watched.
 */
export function watchFor(n: TeamNetwork): Watch {
  const placeIds = new Set<string>();
  const partyIds = new Set<string>();
  for (const l of n.locations) if (!l.removed) placeIds.add(l.id);
  for (const p of n.parties) if (!p.removed) partyIds.add(p.id);
  for (const lane of n.lanes) for (const g of lane.legs) placeIds.add(g.from).add(g.to);
  for (const g of n.legs) {
    placeIds.add(g.from).add(g.to);
    if (g.partyId) partyIds.add(g.partyId);
  }
  const places: WatchPlace[] = [];
  for (const id of [...placeIds].sort()) {
    const l = n.loc(id);
    if (!l || !Number.isFinite(l.lat) || !Number.isFinite(l.lon) || (l.lat === 0 && l.lon === 0)) continue;
    places.push({ id, name: l.name, lat: l.lat, lon: l.lon, km: RADIUS_KM[l.kind] ?? 25 });
  }
  const names: WatchName[] = [];
  for (const id of [...partyIds].sort()) {
    const p = n.party(id);
    const pattern = p && namePattern(p.name);
    if (p && pattern) names.push({ id, name: p.name, pattern });
  }
  return { places, names };
}

// ---- when to scan, and how much ---------------------------------------------------------------------------

export interface ScanPolicy {
  /** hours between scans */
  everyH: number;
  /** a scan never reaches back further than this, so a worker that was off for a week does not scan a week */
  maxWindowH: number;
  /** GDELT publishes every 15 minutes and BigQuery takes a while to load a batch: leave the latest hour */
  lagH: number;
  /** bytes one scan may bill; set on the job itself, so BigQuery refuses rather than charges more */
  maxBytesPerScan: number;
  /** bytes all scans in a calendar month (UTC) may bill together */
  maxBytesPerMonth: number;
  /** hours to wait after a failed scan before trying again */
  retryH: number;
}
const GB = 1e9;
/** Defaults: four scans a day, each about 20 to 200 MB (README "World news from GDELT"), so about 10 to 15 GB a
 *  month against BigQuery's free 1 TiB. */
export const DEFAULT_SCAN_POLICY: ScanPolicy = { everyH: 6, maxWindowH: 48, lagH: 1, maxBytesPerScan: 2 * GB, maxBytesPerMonth: 200 * GB, retryH: 2 };

const QUARTER = 15 * 60_000;
const monthStart = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};

export type ScanPlan = { due: true; from: number; to: number; monthBilled: number } | { due: false; reason: string; monthBilled: number };

/** Whether a scan is due now, and its window, from the scans already recorded (in any team's log). Every attempt
 *  counts against the month; the window starts where the last successful scan ended. */
export function planScan(scans: NewsScan[], now: number, p: ScanPolicy = DEFAULT_SCAN_POLICY): ScanPlan {
  const to = Math.floor((now - p.lagH * H) / QUARTER) * QUARTER;
  const last = scans.filter((s) => !s.failed).reduce((m, s) => Math.max(m, s.to), -Infinity);
  const lastFail = scans.filter((s) => s.failed).reduce((m, s) => Math.max(m, s.to), -Infinity);
  const monthBilled = scans.filter((s) => s.to >= monthStart(now)).reduce((a, s) => a + (s.bytesBilled || 0), 0);
  if (monthBilled >= p.maxBytesPerMonth) return { due: false, reason: `monthly cap reached: ${mb(monthBilled)} of ${mb(p.maxBytesPerMonth)} billed this month`, monthBilled };
  if (Number.isFinite(last) && to - last < p.everyH * H) return { due: false, reason: `next scan due ${new Date(last + p.everyH * H).toISOString().slice(0, 16)}Z`, monthBilled };
  if (lastFail > last && to - lastFail < p.retryH * H) return { due: false, reason: `the last scan failed; next try ${new Date(lastFail + p.retryH * H).toISOString().slice(0, 16)}Z`, monthBilled };
  // the first scan looks back a day; later ones start where the last ended, never more than maxWindowH back
  const from = Number.isFinite(last) ? Math.max(last, to - p.maxWindowH * H) : to - 24 * H;
  if (from >= to) return { due: false, reason: 'nothing new to scan', monthBilled };
  return { due: true, from, to, monthBilled };
}

export const mb = (bytes: number) => (bytes >= GB ? `${(bytes / GB).toFixed(2)} GB` : `${Math.round(bytes / 1e6)} MB`);

// ---- reading GDELT's rows ---------------------------------------------------------------------------------

/** GDELT dates are numbers like 20261219104500 (UTC). */
export function gdeltTime(n: number | string): number {
  const s = String(n);
  if (!/^\d{14}$/.test(s)) return NaN;
  return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14));
}
export const gdeltNumber = (t: number) => Number(new Date(t).toISOString().replace(/\D/g, '').slice(0, 14));
export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Headline words from an article's address: the longest path part that reads as words ("port-strike-hits-mumbai"). */
export function titleFromUrl(url: string): string {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return '';
  }
  const parts = path
    .split('/')
    .map((p) => decodeURIComponent(p).replace(/\.(html?|php|aspx?|cms|ece)$/i, ''))
    .map((p) => p.replace(/[-_+]+/g, ' ').replace(/\b[a-z]*\d[a-z\d]*\b/gi, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.split(' ').length >= 3);
  return (parts.sort((a, b) => b.length - a.length)[0] ?? '').toLowerCase().slice(0, 140);
}
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The CAMEO event codes that can hold up freight, with what they mean in plain words. Anything else is left out. */
export const DISRUPTIVE_CODES: Record<string, string> = {
  '14': 'Protest',
  '143': 'Strike or boycott',
  '1431': 'Strike or boycott',
  '1432': 'Strike or boycott',
  '1433': 'Strike or boycott',
  '1434': 'Strike or boycott',
  '144': 'Blockade or obstruction',
  '1441': 'Blockade or obstruction',
  '1442': 'Blockade or obstruction',
  '1443': 'Blockade or obstruction',
  '1444': 'Blockade or obstruction',
  '145': 'Violent protest or riot',
  '1451': 'Violent protest or riot',
  '1452': 'Violent protest or riot',
  '1453': 'Violent protest or riot',
  '1454': 'Violent protest or riot',
  '1724': 'State of emergency or curfew',
  '191': 'Movement restricted or blockade',
};
/** Words in an article's address that make news near a place worth showing (the rest only counts as attention). */
export const DISRUPTION_WORDS = [
  'strike', 'strikes', 'bandh', 'hartal', 'protest', 'protests', 'blockade', 'blocked', 'shutdown', 'closure', 'closed', 'curfew', 'riot', 'clash', 'flood', 'floods', 'flooding', 'cyclone', 'storm', 'landslide', 'earthquake', 'fire', 'blaze', 'explosion', 'collapse', 'accident', 'derail', 'derailment', 'congestion', 'jam', 'gridlock', 'truckers', 'transporters', 'port', 'dock', 'dockworkers', 'customs', 'highway', 'expressway', 'rail', 'airport', 'cargo', 'freight', 'shipping', 'container', 'vessel', 'outage', 'cyberattack', 'ransomware', 'fog', 'heatwave',
];

// ---- reading the log back -----------------------------------------------------------------------------------

export interface NewsState {
  scans: NewsScan[];
  signals: NewsSignal[];
  /** day -> totals summed over scans */
  attention: Map<string, AttentionDay>;
  /** the free model's sorting of each match, by `kind:key` (#736); empty when it has not run */
  triage: Map<string, NewsTriage>;
}

export function projectNews(events: KernelEvent[]): NewsState {
  const scans = new Map<number, NewsScan>();
  const signals = new Map<string, NewsSignal>();
  const att = new Map<number, AttentionDay[]>();
  const triage = new Map<string, NewsTriage>();
  for (const e of events) {
    if (e.type === 'NEWS_SCAN') scans.set(e.scan.to, e.scan);
    else if (e.type === 'NEWS_SIGNAL') signals.set(`${e.signal.kind}:${e.signal.key}`, e.signal);
    else if (e.type === 'NEWS_ATTENTION') att.set(e.scanTo, e.days); // one per scan, whatever the number of copies
    else if (e.type === 'NEWS_TRIAGED' && e.triage?.signal) triage.set(e.triage.signal, e.triage);
  }
  const attention = new Map<string, AttentionDay>();
  for (const days of att.values())
    for (const d of days) {
      const a = attention.get(d.day) ?? { day: d.day, total: 0, places: {}, parties: {} };
      a.total += d.total;
      for (const [k, v] of Object.entries(d.places)) a.places[k] = (a.places[k] ?? 0) + v;
      for (const [k, v] of Object.entries(d.parties)) {
        const x = (a.parties[k] ??= { n: 0, toneSum: 0 });
        x.n += v.n;
        x.toneSum += v.toneSum;
      }
      attention.set(d.day, a);
    }
  return { scans: [...scans.values()].sort((a, b) => a.to - b.to), signals: [...signals.values()].sort((a, b) => b.at - a.at), attention, triage };
}

export interface Spike {
  placeId: string;
  day: string;
  /** articles near the place that day, and all articles that day */
  n: number;
  total: number;
  /** the place's share of all coverage that day, with its 95% range, and its usual share (median of earlier days) */
  share: number;
  lo: number;
  hi: number;
  baseline: number;
  /** how many earlier days the baseline rests on */
  baseDays: number;
  ratio: number;
}

/**
 * Attention spikes: days when a place's share of all GDELT coverage is well above its own usual share. Normalising by
 * the day's total means a busy news day everywhere is not a spike. A spike needs at least `minDays` earlier days of
 * history, at least `minN` articles, and the low end of the day's range at least `factor` times the usual share.
 */
export function attentionSpikes(att: Map<string, AttentionDay>, opts: { days?: string[]; baseDays?: number; minDays?: number; minN?: number; factor?: number } = {}): Spike[] {
  const baseDays = opts.baseDays ?? 28,
    minDays = opts.minDays ?? 7,
    minN = opts.minN ?? 5,
    factor = opts.factor ?? 2;
  const all = [...att.values()].filter((d) => d.total > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  const want = new Set(opts.days ?? all.map((d) => d.day));
  const out: Spike[] = [];
  all.forEach((d, i) => {
    if (!want.has(d.day)) return;
    const before = all.slice(Math.max(0, i - baseDays), i);
    for (const [placeId, n] of Object.entries(d.places)) {
      if (n < minN || before.length < minDays) continue;
      const shares = before.map((b) => (b.places[placeId] ?? 0) / b.total).sort((a, b) => a - b);
      const m = shares.length;
      const baseline = m % 2 ? shares[(m - 1) / 2] : (shares[m / 2 - 1] + shares[m / 2]) / 2;
      const [lo, hi] = wilson(n, d.total);
      // a place usually never in the news has a zero baseline: then one article in a thousand is the floor
      const floor = Math.max(baseline, 1 / Math.max(1000, d.total));
      if (lo >= factor * floor) out.push({ placeId, day: d.day, n, total: d.total, share: n / d.total, lo, hi, baseline, baseDays: m, ratio: n / d.total / floor });
    }
  });
  return out.sort((a, b) => b.ratio - a.ratio);
}

export interface Story {
  id: string;
  /** the headline words most of its articles share, or the event type */
  title: string;
  places: string[];
  parties: string[];
  first: number;
  last: number;
  signals: NewsSignal[];
  /** sources that reported it */
  domains: string[];
  tone: number;
  /** 'rules' here; a Claude grouping, when one is added, says 'claude' */
  by: 'rules' | 'claude';
}

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'with', 'by', 'from', 'as', 'is', 'are', 'was', 'after', 'over', 'amid', 'news', 'india', 'says', 'said', 'new', 'how', 'why', 'what', 'its', 'his', 'her', 'their', 'will', 'be', 'has', 'have', 'into', 'up', 'out', 'more', 'than']);
const words = (s: string) => new Set(fold(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));
function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let k = 0;
  for (const w of a) if (b.has(w)) k++;
  return k / (a.size + b.size - k);
}

/**
 * Related signals grouped into stories by rules (the fallback, and for now the only grouping): two signals are one
 * story when they share a place or a party, fall within `withinH` hours of each other, and either share enough
 * headline words or are events of the same kind. Works with no AI.
 */
export function groupStories(signals: NewsSignal[], opts: { withinH?: number; minOverlap?: number } = {}): Story[] {
  const withinH = opts.withinH ?? 48,
    minOverlap = opts.minOverlap ?? 0.3;
  const sorted = [...signals].sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
  const ws = sorted.map((s) => words(s.title));
  const parent = sorted.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length && sorted[j].at - sorted[i].at <= withinH * H; j++) {
      const a = sorted[i],
        b = sorted[j];
      const near = a.places.some((p) => b.places.includes(p)) || a.parties.some((p) => b.parties.includes(p));
      if (!near) continue;
      // headline words decide; two events of the same kind at the same place on the same day count as one story
      // only when neither address gives a headline to compare
      const sameEvent = a.kind === 'event' && b.kind === 'event' && !!a.code && a.code.slice(0, 3) === b.code?.slice(0, 3) && dayOf(a.at) === dayOf(b.at) && (!ws[i].size || !ws[j].size);
      const same = jaccard(ws[i], ws[j]) >= minOverlap || sameEvent;
      if (same) parent[find(j)] = find(i);
    }
  const groups = new Map<number, number[]>();
  sorted.forEach((_, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });
  const stories: Story[] = [];
  for (const idx of groups.values()) {
    const sig = idx.map((i) => sorted[i]);
    const count = new Map<string, number>();
    for (const i of idx) for (const w of ws[i]) count.set(w, (count.get(w) ?? 0) + 1);
    const common = [...count.entries()].filter(([, c]) => c >= Math.max(2, Math.ceil(idx.length / 2))).map(([w]) => w);
    const best = sig.filter((s) => s.title).sort((a, b) => [...words(b.title)].filter((w) => common.includes(w)).length - [...words(a.title)].filter((w) => common.includes(w)).length)[0];
    const title = best?.title || sig.find((s) => s.what)?.what || sig[0].domain;
    stories.push({
      id: `story:${sig[0].kind}:${sig[0].key}`,
      title,
      places: [...new Set(sig.flatMap((s) => s.places))],
      parties: [...new Set(sig.flatMap((s) => s.parties))],
      first: sig[0].at,
      last: sig[sig.length - 1].at,
      signals: sig,
      domains: [...new Set(sig.map((s) => s.domain).filter(Boolean))],
      tone: sig.reduce((a, s) => a + s.tone, 0) / sig.length,
      by: 'rules',
    });
  }
  return stories.sort((a, b) => b.signals.length - a.signals.length || b.last - a.last);
}

export interface PartyTone {
  partyId: string;
  /** articles naming the party over the window, and their average tone */
  n: number;
  tone: number;
  /** by day, oldest first */
  days: { day: string; n: number; tone: number }[];
}

/** News tone on each watched party over the last `days` days. This is the tone of coverage, not a performance score. */
export function partyTone(att: Map<string, AttentionDay>, now: number, days = 30): PartyTone[] {
  const since = dayOf(now - days * DAY);
  const by = new Map<string, PartyTone>();
  for (const d of [...att.values()].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (d.day < since) continue;
    for (const [id, v] of Object.entries(d.parties)) {
      if (!v.n) continue;
      const t = by.get(id) ?? { partyId: id, n: 0, tone: 0, days: [] };
      t.tone = (t.tone * t.n + v.toneSum) / (t.n + v.n);
      t.n += v.n;
      t.days.push({ day: d.day, n: v.n, tone: v.toneSum / v.n });
      by.set(id, t);
    }
  }
  return [...by.values()].sort((a, b) => b.n - a.n);
}

/** The most useful signals first, at most `max`: events reported by more articles, then the most negative tone. */
export function rankSignals(signals: NewsSignal[], max: number): NewsSignal[] {
  const score = (s: NewsSignal) => (s.kind === 'event' ? Math.log2(1 + (s.articles ?? 1)) * 2 : 1) + Math.max(0, -s.tone) / 2 + (s.parties.length ? 3 : 0);
  return [...signals].sort((a, b) => score(b) - score(a) || b.at - a.at).slice(0, max);
}

export interface PlaceNews {
  placeId: string;
  /** matches near the place in the period */
  n: number;
  stories: Story[];
  /** the place's latest attention spike in the period, if any */
  spike?: Spike;
}

/** What the Globe shows (#534): each place with news in the last `days` days, its stories, and any attention spike. */
export function newsByPlace(st: NewsState, now: number, days = 7): PlaceNews[] {
  const since = now - days * DAY;
  const recent = st.signals.filter((s) => s.at >= since);
  const sinceDay = dayOf(since);
  const spikes = attentionSpikes(st.attention, { days: [...st.attention.keys()].filter((d) => d >= sinceDay) });
  const ids = new Set([...recent.flatMap((s) => s.places), ...spikes.map((s) => s.placeId)]);
  return [...ids]
    .map((placeId) => {
      const mine = recent.filter((s) => s.places.includes(placeId));
      const spike = spikes.filter((s) => s.placeId === placeId).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
      return { placeId, n: mine.length, stories: groupStories(mine), spike };
    })
    .sort((a, b) => Number(!!b.spike) - Number(!!a.spike) || b.n - a.n);
}

// ---- into the Radar and the twin (#538) ---------------------------------------------------------------------

export type NewsImpact = 'strike' | 'blockade' | 'weather' | 'closure' | 'other';
export const IMPACT_LABEL: Record<NewsImpact, string> = { strike: 'Strike or shutdown', blockade: 'Road blockade or protest', weather: 'Weather', closure: 'Closure or outage', other: 'Something else' };
/** The delay assumed for each kind of news, before a person changes it: hours added per shipment at the place, and
 *  for how many days. An assumption, written out wherever it is used (rule 10), not a measurement. */
export const IMPACT_DEFAULT: Record<NewsImpact, { hours: number; days: number }> = {
  strike: { hours: 36, days: 3 },
  blockade: { hours: 12, days: 2 },
  weather: { hours: 18, days: 3 },
  closure: { hours: 48, days: 2 },
  other: { hours: 8, days: 2 },
};
const IMPACT_WORDS: [NewsImpact, RegExp][] = [
  ['strike', /\b(strike|strikes|bandh|hartal|walkout|stoppage|boycott)\b/],
  ['blockade', /\b(block|blocks|blocked|blockade|protest|protests|chakka|jam|agitation|riot|clash)\b/],
  ['weather', /\b(rain|rains|flood|floods|flooding|cyclone|storm|fog|landslide|heatwave|snow)\b/],
  ['closure', /\b(closed|closure|shut|shutdown|outage|suspended|halted|fire|blaze|explosion|collapse|cyberattack)\b/],
];
/** The kind of impact a story suggests, by rules from its headline words and event types. */
export function guessImpact(story: Story): NewsImpact {
  const text = fold([story.title, ...story.signals.map((s) => `${s.title} ${s.what ?? ''}`)].join(' '));
  for (const [k, re] of IMPACT_WORDS) if (re.test(text)) return k;
  return 'other';
}

export interface NewsReview {
  storyId: string;
  decision: 'confirmed' | 'dismissed';
  title: string;
  placeId: string;
  impact: NewsImpact;
  /** hours added per shipment at the place, and for how many days from `start`: the person's assumption */
  hours: number;
  days: number;
  start: number;
  /** up to five source addresses, so the scenario can be traced back to the news */
  urls: string[];
}

/** The latest decision on each story. */
export function projectReviews(events: KernelEvent[]): Map<string, NewsReview & { by: string; at: number }> {
  const out = new Map<string, NewsReview & { by: string; at: number }>();
  for (const e of events) if (e.type === 'NEWS_STORY_REVIEWED' && e.review?.storyId) out.set(e.review.storyId, { ...e.review, by: e.actor, at: e.recordedAt });
  return out;
}

/** Why a review cannot be recorded, or null. Checked in code, not left to the screen. */
export function reviewErrors(r: NewsReview): string | null {
  if (!r.storyId || !r.placeId) return 'The story or its place is missing.';
  if (!(r.impact in IMPACT_LABEL)) return 'Choose what kind of impact it has.';
  if (r.decision === 'confirmed') {
    if (!Number.isFinite(r.hours) || r.hours < 1 || r.hours > 240) return 'The delay assumed must be between 1 and 240 hours.';
    if (!Number.isFinite(r.days) || r.days < 1 || r.days > 21) return 'The length must be between 1 and 21 days.';
    if (!Number.isFinite(r.start)) return 'Give a start date.';
  }
  return null;
}

export interface NewsLead {
  story: Story;
  placeId: string;
  impact: NewsImpact;
  /** the free model's line on the story's first match it kept, when it has sorted the story (#736) */
  note?: string;
}

/** Radar → News to check: stories near the team's places in the last 7 days that nobody has reviewed, newest first.
 *  `stories` is the grouping to use (Claude's when it has run, the rules' otherwise), per place. */
export function newsLeads(places: PlaceNews[], reviews: Map<string, NewsReview>, triage: Map<string, NewsTriage> = new Map()): NewsLead[] {
  const seen = new Set<string>();
  const out: NewsLead[] = [];
  for (const p of places)
    for (const story of p.stories) {
      if (reviews.has(story.id) || seen.has(story.id) || setAside(story, triage)) continue;
      seen.add(story.id);
      const kept = story.signals.map((s) => triage.get(`${s.kind}:${s.key}`)).find((t) => t?.freight);
      out.push({ story, placeId: p.placeId, impact: kept?.impact ?? guessImpact(story), ...(kept ? { note: kept.line } : {}) });
    }
  return out.sort((a, b) => b.story.last - a.story.last);
}

export type LeadQueue = 'several' | 'one' | 'noted' | 'all';

/** Queue filter for the waiting leads list, by the same source count and free-model note each lead row states;
 *  several-sources and one-source partition the leads. */
export function filterLeads<T extends { story: { signals: readonly unknown[] }; note?: string }>(leads: readonly T[], queue: LeadQueue): T[] {
  if (queue === 'all') return [...leads];
  if (queue === 'noted') return leads.filter((l) => !!l.note);
  return leads.filter((l) => (queue === 'several' ? l.story.signals.length > 1 : l.story.signals.length === 1));
}

/** A story the free model set aside: every one of its matches sorted, none likely to affect freight. A story with any
 *  match unsorted stays a lead, so nothing is dropped on a partial run. */
export const setAside = (story: Story, triage: Map<string, NewsTriage>) =>
  story.signals.length > 0 && story.signals.every((s) => triage.get(`${s.kind}:${s.key}`)?.freight === false);

/** The stories the free model set aside, not reviewed, for the screen's "set aside" list (kept, not deleted). */
export function setAsideStories(places: PlaceNews[], reviews: Map<string, NewsReview>, triage: Map<string, NewsTriage>): Story[] {
  const seen = new Map<string, Story>();
  for (const p of places) for (const s of p.stories) if (!reviews.has(s.id) && setAside(s, triage)) seen.set(s.id, s);
  return [...seen.values()].sort((a, b) => b.last - a.last);
}

// ---- sorting matches with a free model (#736) -----------------------------------------------------------------

export interface NewsTriage {
  /** the match, `kind:key` */
  signal: string;
  /** likely to affect freight (a port, road, airport, plant or warehouse being disrupted) */
  freight: boolean;
  impact: NewsImpact;
  /** one plain line for the radar, at most 140 characters */
  line: string;
  /** the model that answered */
  model: string;
}

/** Matches in one request: small enough for a free model to answer in time. */
export const TRIAGE_BATCH = 10;

/** The prompt for one batch. Only what is public about each article goes out: its headline words, source site,
 *  GDELT event code and tone. Never the team's places, carriers or clients (a free provider may log prompts). */
export function triagePrompt(batch: NewsSignal[]): string {
  const lines = batch.map((s, i) => `${i + 1}. ${JSON.stringify({ headline: s.title.slice(0, 160), source: s.domain.slice(0, 60), event: s.what ?? null, code: s.code ?? null, tone: Math.round(s.tone * 10) / 10 })}`);
  return [
    'You sort news reports for a freight operations team in India. For each numbered report, decide whether it is likely to disrupt freight movement (a strike, blockade, closure, outage, accident, flood or storm affecting a port, road, rail line, airport, plant or warehouse), or is unrelated (politics, crime, sport, business results, opinion).',
    `Answer with JSON only: {"items":[{"n":1,"freight":true,"impact":"strike|blockade|weather|closure|other","line":"one plain sentence, at most 120 characters, saying what happened and where"}]} with one item per report, n as numbered.`,
    'Use only what the report says. Do not guess numbers, dates or delays.',
    '',
    ...lines,
  ].join('\n');
}

const IMPACTS = new Set<NewsImpact>(['strike', 'blockade', 'weather', 'closure', 'other']);
/** The free model's answer, checked: only numbers that were asked, once each, a known impact and a short line with no
 *  markup. Anything else is dropped, and a match with no usable answer stays unsorted (the rules then apply). */
export function triageFromReply(raw: unknown, batch: NewsSignal[], model: string): NewsTriage[] {
  const items = (raw as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  const out = new Map<number, NewsTriage>();
  for (const it of items as { n?: unknown; freight?: unknown; impact?: unknown; line?: unknown }[]) {
    const n = typeof it?.n === 'number' ? it.n : Number(it?.n);
    if (!Number.isInteger(n) || n < 1 || n > batch.length || out.has(n) || typeof it.freight !== 'boolean') continue;
    const line = typeof it.line === 'string' ? it.line.replace(/[<>`|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) : '';
    const s = batch[n - 1];
    out.set(n, { signal: `${s.kind}:${s.key}`, freight: it.freight, impact: IMPACTS.has(it.impact as NewsImpact) ? (it.impact as NewsImpact) : 'other', line: line || s.title || s.what || s.domain, model: model.slice(0, 80) });
  }
  return [...out.values()];
}

/** A confirmed story as a twin scenario, on the dates and with the delay the person set (rule 10: stated). */
export function newsDef(r: NewsReview, loc: (id: string) => { name: string; kind: string; country: string } | undefined): StressDef | null {
  if (r.decision !== 'confirmed') return null;
  const L = loc(r.placeId);
  if (!L) return null;
  const win = { start: r.start, end: r.start + r.days * DAY };
  const share = Math.min(1, r.hours / 24);
  const where = L.kind === 'port' ? `${L.name}: arrivals ${r.hours} h later` : L.kind === 'airport' ? `${L.name}: about half of departures offloaded, a day late` : `road legs in ${L.country}: the hours driven take ${Math.round(share * 100)}% longer`;
  return {
    id: `news:${r.storyId}`,
    name: `${IMPACT_LABEL[r.impact]} near ${L.name}`,
    shape: `From the news, confirmed by a person: ${r.title.slice(0, 80)}`,
    days: r.days,
    effects: () => {
      const e: Effect = L.kind === 'port' ? { kind: 'port', loc: r.placeId, hours: r.hours, ...win } : L.kind === 'airport' ? { kind: 'aircap', loc: r.placeId, ...win } : { kind: 'road', country: L.country, factor: share, ...win };
      return [e];
    },
    params: () => [
      { label: 'Window', value: `${new Date(win.start).toISOString().slice(0, 10)} to ${new Date(win.end).toISOString().slice(0, 10)} (${r.days} days), as confirmed (the start date above does not move it)` },
      { label: 'Where', value: where },
      { label: 'Sources', value: `${r.urls.length} news report${r.urls.length === 1 ? '' : 's'} from GDELT` },
    ],
    assumes: [
      `The delay is the person's assumption for ${IMPACT_LABEL[r.impact].toLowerCase()} (${r.hours} h for ${r.days} days), not measured.`,
      'The news is right about where and when; no freight is rerouted or held back.',
    ],
  };
}

/** Claude's grouping, checked: every id must be one of the signals given and appear once; a signal Claude leaves out
 *  stays in as its own story, so nothing is lost. Off-topic groups are kept apart, not deleted. */
export function storiesFromAi(raw: unknown, signals: NewsSignal[]): { stories: Story[]; offTopic: Story[] } | null {
  const groups = (raw as { stories?: { ids?: unknown; title?: unknown; relevant?: unknown }[] })?.stories;
  if (!Array.isArray(groups)) return null;
  const byKey = new Map(signals.map((s) => [`${s.kind}:${s.key}`, s]));
  const used = new Set<string>();
  const stories: Story[] = [];
  const offTopic: Story[] = [];
  for (const g of groups) {
    const ids = Array.isArray(g.ids) ? g.ids.filter((x): x is string => typeof x === 'string' && byKey.has(x) && !used.has(x)) : [];
    if (!ids.length) continue;
    ids.forEach((x) => used.add(x));
    const sig = ids.map((x) => byKey.get(x)!).sort((a, b) => a.at - b.at);
    const title = typeof g.title === 'string' && g.title.trim() ? g.title.trim().slice(0, 140) : sig[0].title || sig[0].what || sig[0].domain;
    const story: Story = { id: `story:${sig[0].kind}:${sig[0].key}`, title, places: [...new Set(sig.flatMap((s) => s.places))], parties: [...new Set(sig.flatMap((s) => s.parties))], first: sig[0].at, last: sig[sig.length - 1].at, signals: sig, domains: [...new Set(sig.map((s) => s.domain).filter(Boolean))], tone: sig.reduce((a, s) => a + s.tone, 0) / sig.length, by: 'claude' };
    (g.relevant === false ? offTopic : stories).push(story);
  }
  const left = signals.filter((s) => !used.has(`${s.kind}:${s.key}`));
  return { stories: [...stories, ...groupStories(left)].sort((a, b) => b.last - a.last), offTopic };
}
