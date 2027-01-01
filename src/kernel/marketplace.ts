// The marketplace (#503): a shipper posts a lane request, listed providers whose modes fit quote from their own
// workspace, and the shipper compares the quotes side by side. Each team is sealed off, so the marketplace has its own
// small shared space in the database (…_marketplace.sql) under row-level security: a request is seen by its own team
// and by listed teams it fits; a quote only by the shipper and the quoting team; a listing holds only what the
// provider chose to publish. Posting goes through the walls (#504): a shipper that is already a 4PL's client is
// pointed to its own 4PL and its request is not opened.
//
// Each team's own steps are also events in its own log (rule 1): MARKET_REQUEST_POSTED, MARKET_QUOTE_SENT,
// MARKET_QUOTE_RECEIVED (the shipper's copy, written by the database), MARKET_LISTING_SET. In the sandbox a request
// gets practice quotes from simulated providers, marked as such (rule 8).
//
// Not built yet: tender links for carriers without accounts (#381), spot loads (#189), awards and the referral fee
// (#505), verified listings (#506).
import { hash, rng } from './ids';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export type MarketMode = 'road' | 'rail' | 'ocean' | 'air';
export const MARKET_MODES: MarketMode[] = ['road', 'rail', 'ocean', 'air'];
export interface MarketLane {
  from: string; // a place in words: city, port or region
  to: string;
  mode: MarketMode;
  volume: number;
  unit: 'trips' | 'tonnes' | 'containers' | 'kg';
  per: 'week' | 'month' | 'once';
}
export interface MarketRequest {
  id: string; // mr_…
  title: string;
  lanes: MarketLane[];
  starts: string; // YYYY-MM-DD
  ends: string;
  kind: 'contract' | 'spot';
  needs: string; // service needs in words
  closesAt: number;
}
export interface Listing {
  name: string;
  modes: MarketMode[];
  regions: string[];
  lanes: { from: string; to: string; mode: MarketMode }[];
  published: string; // figures the provider chooses to publish, in words
  active: boolean;
}
export interface QuoteLine {
  lane: number; // index into the request's lanes
  rateInr: number;
  unit: 'trip' | 'tonne' | 'container' | 'kg';
  transitDays: number;
}
export interface MarketQuote {
  id: string; // mq_…
  requestId: string;
  provider: string; // the listing's name
  lines: QuoteLine[];
  note?: string;
  validTo: number;
  version: number;
  at: number;
  sample?: boolean;
}
export type MarketplaceEvent =
  | { type: 'MARKET_REQUEST_POSTED'; request: MarketRequest; sample?: boolean }
  | { type: 'MARKET_REQUEST_CLOSED'; requestId: string }
  | { type: 'MARKET_QUOTE_SENT'; requestId: string; quote: Omit<MarketQuote, 'provider' | 'at'> }
  | { type: 'MARKET_QUOTE_RECEIVED'; quote: MarketQuote }
  | { type: 'MARKET_LISTING_SET'; listing: Listing };

// ---------- checks ----------
const place = (s: string) => s.trim().length >= 2 && s.trim().length <= 60;
const day = /^\d{4}-\d{2}-\d{2}$/;
export function requestErrors(r: MarketRequest): string[] {
  const e: string[] = [];
  if (!(r.title.trim().length >= 3 && r.title.length <= 120)) e.push('Give the request a title of 3 to 120 characters.');
  if (!r.lanes.length || r.lanes.length > 20) e.push('Give from 1 to 20 lanes.');
  r.lanes.forEach((l, i) => {
    if (!place(l.from) || !place(l.to)) e.push(`Lane ${i + 1}: give both places, 2 to 60 characters.`);
    if (!MARKET_MODES.includes(l.mode)) e.push(`Lane ${i + 1}: choose a mode.`);
    if (!(Number.isFinite(l.volume) && l.volume > 0 && l.volume <= 1e6)) e.push(`Lane ${i + 1}: the volume is a number above 0.`);
  });
  if (!day.test(r.starts) || !day.test(r.ends) || r.ends < r.starts) e.push('Give a start date and an end date after it.');
  if (r.kind !== 'contract' && r.kind !== 'spot') e.push('Choose a contract or a spot load.');
  if (r.needs.length > 1000) e.push('Keep the service needs under 1,000 characters.');
  return e;
}
export function listingErrors(l: Listing): string[] {
  const e: string[] = [];
  if (!(l.name.trim().length >= 2 && l.name.length <= 80)) e.push('Give the listing a name of 2 to 80 characters.');
  if (!l.modes.length || l.modes.some((m) => !MARKET_MODES.includes(m))) e.push('Choose at least one mode.');
  if (l.regions.length > 30 || l.regions.some((r) => !place(r))) e.push('Regions are names of 2 to 60 characters, at most 30.');
  if (l.published.length > 1000) e.push('Keep what you publish under 1,000 characters.');
  return e;
}
export function quoteErrors(lines: QuoteLine[], r: Pick<MarketRequest, 'lanes'>): string[] {
  const e: string[] = [];
  if (!lines.length) return ['Price at least one lane.'];
  const seen = new Set<number>();
  for (const q of lines) {
    if (!(Number.isInteger(q.lane) && q.lane >= 0 && q.lane < r.lanes.length)) e.push('A price is for a lane that is not on the request.');
    else if (seen.has(q.lane)) e.push(`Lane ${q.lane + 1} is priced twice.`);
    seen.add(q.lane);
    if (!(Number.isFinite(q.rateInr) && q.rateInr >= 1 && q.rateInr <= 1e8)) e.push(`Lane ${q.lane + 1}: the rate is from ₹1 to ₹10 crore.`);
    if (!(Number.isFinite(q.transitDays) && q.transitDays > 0 && q.transitDays <= 120)) e.push(`Lane ${q.lane + 1}: transit is from 1 to 120 days.`);
  }
  return e;
}
/** A listing fits a request when it serves at least one of the request's modes. */
export const fits = (l: Pick<Listing, 'modes' | 'active'>, r: Pick<MarketRequest, 'lanes'>) => l.active && r.lanes.some((x) => l.modes.includes(x.mode));
export const requestId = (title: string, now: number) => `mr_${hash(`${title}:${now}`).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 12)}`;

// ---------- comparing ----------
export interface CompareRow {
  lane: number;
  cells: { provider: string; quoteId: string; rateInr: number; unit: string; transitDays: number; lowest: boolean; fastest: boolean }[];
}
/** The latest quote from each provider, lane by lane, with the lowest rate and the fastest transit marked. */
export function compare(r: Pick<MarketRequest, 'lanes'>, quotes: readonly MarketQuote[], now: number): { rows: CompareRow[]; providers: string[]; expired: string[] } {
  const latest = new Map<string, MarketQuote>();
  for (const q of quotes) if ((latest.get(q.provider)?.version ?? -1) < q.version) latest.set(q.provider, q);
  const live = [...latest.values()].filter((q) => q.validTo >= now);
  const expired = [...latest.values()].filter((q) => q.validTo < now).map((q) => q.provider);
  const rows = r.lanes.map((_, lane) => {
    const cells = live.flatMap((q) => q.lines.filter((x) => x.lane === lane).map((x) => ({ provider: q.provider, quoteId: q.id, rateInr: x.rateInr, unit: x.unit, transitDays: x.transitDays, lowest: false, fastest: false })));
    const lo = Math.min(...cells.map((c) => c.rateInr));
    const fast = Math.min(...cells.map((c) => c.transitDays));
    for (const c of cells) {
      c.lowest = cells.length > 1 && c.rateInr === lo;
      c.fastest = cells.length > 1 && c.transitDays === fast;
    }
    return { lane, cells };
  });
  return { rows, providers: live.map((q) => q.provider).sort(), expired };
}

// ---------- filtering your lane requests by queue (#2056) ----------
export type MarketRequestQueue = 'attention' | 'open' | 'quoted' | 'finished' | 'all';
/** The facts a request card states: closed or practice-awarded (finished, else open), and how many providers
 *  have a live quote on it (the `compare` providers count the card's table shows). */
export interface MarketRequestRow {
  closed: boolean;
  awarded: boolean;
  liveQuotes: number;
}
/** Needs attention is still open with no live quote yet; open and finished partition the requests. */
export function filterMarketRequests<T extends MarketRequestRow>(rows: readonly T[], queue: MarketRequestQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) => {
    const finished = r.closed || r.awarded;
    return queue === 'attention' ? !finished && r.liveQuotes === 0 : queue === 'open' ? !finished : queue === 'quoted' ? r.liveQuotes > 0 : finished;
  });
}

// ---------- the state of this team's own log ----------
type Ev = { type: string; recordedAt: number };
export function projectMarket(events: readonly Ev[]) {
  const requests = new Map<string, MarketRequest & { closed: boolean; sample: boolean; at: number }>();
  const received = new Map<string, MarketQuote[]>();
  const sent = new Map<string, Omit<MarketQuote, 'provider' | 'at'>[]>();
  let listing: Listing | undefined;
  for (const e0 of events) {
    const e = e0 as Ev & Partial<{ request: MarketRequest; sample: boolean; requestId: string; quote: MarketQuote; listing: Listing }>;
    if (e.type === 'MARKET_REQUEST_POSTED' && e.request?.id) requests.set(e.request.id, { ...e.request, closed: false, sample: !!e.sample, at: e.recordedAt });
    else if (e.type === 'MARKET_REQUEST_CLOSED' && e.requestId && requests.has(e.requestId)) requests.get(e.requestId)!.closed = true;
    else if (e.type === 'MARKET_QUOTE_RECEIVED' && e.quote?.requestId && requests.has(e.quote.requestId)) {
      const r = requests.get(e.quote.requestId)!;
      if (quoteErrors(e.quote.lines, r).length) continue;
      received.set(r.id, [...(received.get(r.id) ?? []), e.quote]);
    } else if (e.type === 'MARKET_QUOTE_SENT' && e.requestId && e.quote) sent.set(e.requestId, [...(sent.get(e.requestId) ?? []), e.quote]);
    else if (e.type === 'MARKET_LISTING_SET' && e.listing) listing = e.listing;
  }
  return { requests, received, sent, listing };
}

// ---------- the sandbox ----------
const PRACTICE = ['Practice Freight Partners (simulated)', 'Sample Logistics Co (simulated)'];
const BASE_RATE: Record<MarketMode, [number, QuoteLine['unit'], number]> = { road: [42000, 'trip', 3], rail: [28000, 'container', 5], ocean: [65000, 'container', 18], air: [180, 'kg', 2] };
/** Practice quotes from two simulated providers for a request posted in the sandbox (the screen offers them only there). */
export function practiceQuotes(r: MarketRequest, now: number): Extract<MarketplaceEvent, { type: 'MARKET_QUOTE_RECEIVED' }>[] {
  return PRACTICE.map((provider, i) => {
    const g = rng(Number.parseInt(hash(r.id + provider).replace(/[^0-9]/g, '').slice(0, 8) || '1', 10));
    return {
      type: 'MARKET_QUOTE_RECEIVED' as const,
      quote: {
        id: `mq_${hash(r.id + provider).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 12)}`,
        requestId: r.id,
        provider,
        lines: r.lanes.map((l, lane) => {
          const [rate, unit, days] = BASE_RATE[l.mode];
          return { lane, rateInr: Math.round(rate * (0.85 + g() * 0.3)), unit, transitDays: Math.max(1, days + (i === 0 ? 0 : 1) - Math.round(g())) };
        }),
        note: 'A practice quote from a simulated provider.',
        validTo: now + 14 * D,
        version: 1,
        at: now,
        sample: true,
      },
    };
  });
}

/** Security-pack family of each MarketplaceEvent (#487, per-module maps). */
export const MARKETPLACE_EVENT_FAMILY: Record<MarketplaceEvent['type'], FamilyId> = {
  MARKET_LISTING_SET: 'quotes',
  MARKET_REQUEST_POSTED: 'quotes',
  MARKET_REQUEST_CLOSED: 'quotes',
  MARKET_QUOTE_SENT: 'quotes',
  MARKET_QUOTE_RECEIVED: 'quotes',
};
