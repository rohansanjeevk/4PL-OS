// Weekly rate requests to transporters by link (#406, after #381 and #398). An admin sets up a request: road lanes,
// truck types, the transporters to ask, the weekday it goes out, how long it stays open and how long an answer holds.
// Each week a person makes one link per transporter and sends it themselves (copy, Slack or Teams); nothing is sent
// by the OS on its own (rule 4). The transporter's page (rates.html) calls database functions that check the link's
// token (supabase/migrations/…_rate_requests.sql); a link past its deadline is refused there. No Edge Function.
//
// The transporter sees only what `transporterView` builds here, cut again to an allowlist by the database: the lanes,
// the truck types and the deadline. Never other transporters' answers, the contracted rate or margin (rule 11).
// An answer arrives as RATE_QUOTE_RECEIVED (via 'link'): a dated indication, not a booking. The answers become market
// figures with source "Carrier rate request: <transporter>", one series per transporter (`rateRequestMarket`, added to
// kernel/marketproviders.ts), so #398's comparisons and the own index (#405) read them like any other market source.
//
// Links are made by a person when they send them, not prepared by the scheduled worker: the token is shown once, so a
// link made in advance would have to be stored where someone could read it. Expiry closes each link in the database.
import type { KernelEvent } from './types';
import type { MarketFigure, MarketProvider } from './market';
import { marketRef } from './market';
import { LOC, PARTY } from './ref';
import type { FamilyId } from './eventfamily';

const D = 864e5;

export interface RateRequestLane {
  from: string;
  to: string;
}
export interface RateRequest {
  id: string;
  name: string;
  /** road lanes, by place id, 1 to 10 */
  lanes: RateRequestLane[];
  /** truck types asked for, as written on rate cards ("32 ft MXL closed"), 1 to 6 */
  trucks: string[];
  /** the transporters asked, by party id, 1 to 10 */
  carriers: string[];
  /** the day the links go out: 0 Sunday to 6 Saturday */
  weekday: number;
  /** how many days a link stays open, 1 to 7 */
  openDays: number;
  /** how many days an answer holds, 1 to 30 */
  validDays: number;
  active: boolean;
}
export interface RateQuoteLine {
  from: string;
  to: string;
  truck: string;
  rateInr: number;
}
export type RateRequestEvent =
  | { type: 'RATE_REQUEST_SET'; request: RateRequest }
  // written by the database from a transporter's link (rate_request_link_answer), or by practice data in the sandbox
  | { type: 'RATE_QUOTE_RECEIVED'; requestId: string; week: string; partyId: string; rates: RateQuoteLine[]; validTo: number; note?: string; via: 'link' | 'sample' };

/** Security-pack family of each RateRequestEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const RATE_REQUEST_EVENT_FAMILY: Record<RateRequestEvent['type'], FamilyId> = {
  RATE_REQUEST_SET: 'quotes',
  RATE_QUOTE_RECEIVED: 'quotes',
};

export const RATE_MIN_INR = 500;
export const RATE_MAX_INR = 2_000_000;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function requestErrors(r: Partial<RateRequest>): string[] {
  const e: string[] = [];
  if (!r.id || !/^rr_[a-z0-9]{4,40}$/.test(r.id)) e.push('The request needs an id.');
  if (!r.name?.trim() || r.name.trim().length > 80) e.push('Give the request a name, up to 80 characters.');
  const lanes = r.lanes ?? [];
  if (lanes.length < 1 || lanes.length > 10) e.push('Choose 1 to 10 lanes.');
  for (const l of lanes) {
    if (!/^[A-Za-z0-9_.-]{2,20}$/.test(l.from) || !/^[A-Za-z0-9_.-]{2,20}$/.test(l.to)) e.push('Each lane needs a start and an end place.');
    else if (l.from === l.to) e.push('A lane must start and end in different places.');
  }
  if (new Set(lanes.map((l) => `${l.from}>${l.to}`)).size !== lanes.length) e.push('A lane is listed twice.');
  const trucks = (r.trucks ?? []).map((t) => t.trim());
  if (trucks.length < 1 || trucks.length > 6) e.push('Choose 1 to 6 truck types.');
  if (trucks.some((t) => !t || t.length > 40)) e.push('A truck type can be up to 40 characters.');
  if (new Set(trucks.map((t) => t.toLowerCase())).size !== trucks.length) e.push('A truck type is listed twice.');
  const carriers = r.carriers ?? [];
  if (carriers.length < 1 || carriers.length > 10) e.push('Choose 1 to 10 transporters.');
  if (carriers.some((c) => !/^[A-Za-z0-9_-]{2,40}$/.test(c))) e.push('A transporter is not recognised.');
  if (new Set(carriers).size !== carriers.length) e.push('A transporter is listed twice.');
  if (!Number.isInteger(r.weekday) || r.weekday! < 0 || r.weekday! > 6) e.push('Choose the day the request goes out.');
  if (!Number.isInteger(r.openDays) || r.openDays! < 1 || r.openDays! > 7) e.push('A link stays open 1 to 7 days.');
  if (!Number.isInteger(r.validDays) || r.validDays! < 1 || r.validDays! > 30) e.push('An answer holds 1 to 30 days.');
  return e;
}

/** The event that saves a request: an admin's decision (admin-only in roles.ts and in the database). */
export function requestEvent(r: RateRequest, isAdmin: boolean): Extract<RateRequestEvent, { type: 'RATE_REQUEST_SET' }> {
  if (!isAdmin) throw new Error('Only an admin can set up a rate request.');
  const clean: RateRequest = { ...r, name: r.name.trim(), trucks: r.trucks.map((t) => t.trim()) };
  const errs = requestErrors(clean);
  if (errs.length) throw new Error(errs.join(' '));
  return { type: 'RATE_REQUEST_SET', request: clean };
}

/** The week a request round belongs to: the date of its send day on or before `at`, as YYYY-MM-DD (UTC). */
export function weekOf(at: number, weekday: number): string {
  const d = new Date(at);
  const back = (d.getUTCDay() - weekday + 7) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

/** The checks rate_request_link_answer makes, for the transporter's form and the tests. */
export function answerErrors(view: Pick<TransporterView, 'lanes' | 'trucks'>, rates: { lane: number; truck: string; rateInr: number }[], note?: string): string[] {
  const e: string[] = [];
  if (!rates.length) e.push('Enter at least one rate.');
  if (rates.length > view.lanes.length * view.trucks.length) e.push('There are more rates than lanes and trucks.');
  for (const r of rates) {
    if (!Number.isInteger(r.lane) || r.lane < 0 || r.lane >= view.lanes.length) e.push('A rate is for a lane not in this request.');
    if (!view.trucks.includes(r.truck)) e.push('A rate is for a truck type not in this request.');
    if (!(Number.isFinite(r.rateInr) && r.rateInr >= RATE_MIN_INR && r.rateInr <= RATE_MAX_INR)) e.push(`Each rate must be from ₹${RATE_MIN_INR.toLocaleString('en-IN')} to ₹${RATE_MAX_INR.toLocaleString('en-IN')} per trip.`);
  }
  if (new Set(rates.map((r) => `${r.lane}|${r.truck}`)).size !== rates.length) e.push('A lane and truck has two rates.');
  if (note != null && note.length > 500) e.push('The note can be up to 500 characters.');
  return [...new Set(e)];
}

// ---------- what the transporter sees ----------
export interface TransporterView {
  request: string;
  carrier: string;
  lanes: { from: string; to: string; fromName: string; toName: string }[];
  trucks: string[];
  validDays: number;
}
/** The keys the database keeps from the page's view; it adds the request id, week, deadline and the lanes and trucks from the log. */
export const TRANSPORTER_VIEW_KEYS = ['request', 'carrier'] as const;

export function transporterView(r: RateRequest, partyId: string): TransporterView {
  if (!r.carriers.includes(partyId)) throw new Error('This transporter is not on the request.');
  return {
    request: r.name,
    carrier: PARTY[partyId]?.name ?? partyId,
    lanes: r.lanes.map((l) => ({ from: l.from, to: l.to, fromName: LOC[l.from]?.name ?? l.from, toName: LOC[l.to]?.name ?? l.to })),
    trucks: r.trucks,
    validDays: r.validDays,
  };
}
export const rateLinkUrl = (origin: string, token: string) => `${origin.replace(/\/+$/, '')}/rates.html#t=${token}`;

/** One link as a team member sees it. */
export interface RateLinkRow {
  requestId: string;
  week: string;
  partyId: string;
  createdAt: number;
  expiresAt: number;
  answeredAt?: number;
}
export type RateLinkState = 'open' | 'answered' | 'expired';
export const rateLinkState = (l: RateLinkRow, now: number): RateLinkState => (l.answeredAt ? 'answered' : now > l.expiresAt ? 'expired' : 'open');

// ---------- projection ----------
type QuoteEvent = KernelEvent & Extract<RateRequestEvent, { type: 'RATE_QUOTE_RECEIVED' }>;
export interface RateQuote {
  id: string;
  requestId: string;
  week: string;
  partyId: string;
  rates: RateQuoteLine[];
  validTo: number;
  note?: string;
  at: number;
  via: 'link' | 'sample';
}
export interface RateRequestState {
  requests: Map<string, RateRequest & { by: string; at: number }>;
  quotes: RateQuote[];
}
export function projectRateRequests(events: readonly KernelEvent[]): RateRequestState {
  const requests = new Map<string, RateRequest & { by: string; at: number }>();
  const quotes: RateQuote[] = [];
  for (const e of events) {
    if (e.type === 'RATE_REQUEST_SET') {
      const r = (e as KernelEvent & { request: RateRequest }).request;
      if (r && !requestErrors(r).length) requests.set(r.id, { ...r, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'RATE_QUOTE_RECEIVED') {
      const q = e as QuoteEvent;
      const rates = (q.rates ?? []).filter((x) => x && typeof x.from === 'string' && typeof x.to === 'string' && typeof x.truck === 'string' && x.rateInr >= RATE_MIN_INR && x.rateInr <= RATE_MAX_INR);
      if (!q.requestId || !q.partyId || !/^\d{4}-\d{2}-\d{2}$/.test(q.week ?? '') || !rates.length) continue;
      quotes.push({ id: e.id, requestId: q.requestId, week: q.week, partyId: q.partyId, rates, validTo: q.validTo, ...(q.note ? { note: q.note } : {}), at: e.recordedAt, via: q.via === 'sample' ? 'sample' : 'link' });
    }
  }
  quotes.sort((a, b) => b.at - a.at);
  return { requests, quotes };
}

/** One week of a request: who was asked, who answered, and each answer's lines. */
export function weekSummary(st: RateRequestState, requestId: string, week: string) {
  const r = st.requests.get(requestId);
  if (!r) return null;
  const answers = new Map<string, RateQuote>();
  for (const q of st.quotes) if (q.requestId === requestId && q.week === week && !answers.has(q.partyId)) answers.set(q.partyId, q);
  return {
    request: r,
    week,
    answered: r.carriers.filter((c) => answers.has(c)),
    notAnswered: r.carriers.filter((c) => !answers.has(c)),
    answers: [...answers.values()],
  };
}

/** The operator queues on the rate-request list (#1864): an active request is waiting while any transporter
 *  asked this week has not answered, and answered once every one has; a paused request is its own queue. The
 *  week and the answered/not-answered split are `weekOf`/`weekSummary`, the same ones each request card shows. */
export type RateRequestQueue = 'waiting' | 'answered' | 'paused' | 'all';
export function filterRateRequests(st: RateRequestState, queue: RateRequestQueue, now: number) {
  const list = [...st.requests.values()];
  if (queue === 'all') return list;
  if (queue === 'paused') return list.filter((r) => !r.active);
  return list.filter((r) => {
    if (!r.active) return false;
    const sum = weekSummary(st, r.id, weekOf(now, r.weekday));
    return queue === 'waiting' ? (sum?.notAnswered.length ?? 0) > 0 : (sum?.notAnswered.length ?? 1) === 0;
  });
}

// ---------- market figures (#398) ----------
export const RATE_REQUEST_SOURCE = 'Carrier rate request';
export const quoteSource = (partyId: string) => `${RATE_REQUEST_SOURCE}: ${PARTY[partyId]?.name ?? partyId}`;

/** Each answered line as a dated market figure per trip, one series per transporter. */
export function quoteFigures(st: RateRequestState): MarketFigure[] {
  const out: MarketFigure[] = [];
  for (const q of st.quotes)
    for (const l of q.rates) {
      const base = { provider: 'rate-request', source: quoteSource(q.partyId), from: l.from, to: l.to, unit: 'trip' as const, truck: l.truck, asOf: q.at };
      out.push({ ...base, ref: marketRef(base), indexLane: `${LOC[l.from]?.name ?? l.from} to ${LOC[l.to]?.name ?? l.to}`, value: l.rateInr, ccy: 'INR', mode: 'road', via: q.via === 'sample' ? 'sample' : 'link', by: `carrier:${q.partyId}`, at: q.at });
    }
  return out;
}

/** Answers to rate requests, as a market source (kernel/marketproviders.ts). Live answers in the live workspace; practice ones in the sandbox. */
export const rateRequestMarket: MarketProvider = {
  id: 'rate-request',
  label: 'Rate requests to transporters (answers by link)',
  kind: 'entered',
  simulated: false,
  figures: ({ events }) => quoteFigures(projectRateRequests(events)),
};

// ---------- practice answers (sandbox only) ----------
/** A practice week of answers for a request, written as `source: 'sim'` with via 'sample'. Refused outside the sandbox. */
export function practiceAnswers(r: RateRequest, week: string, canSimulate: boolean, now: number): { event: Extract<RateRequestEvent, { type: 'RATE_QUOTE_RECEIVED' }>; key: string }[] {
  if (!canSimulate) throw new Error('Practice answers are for the sandbox only.');
  const out: { event: Extract<RateRequestEvent, { type: 'RATE_QUOTE_RECEIVED' }>; key: string }[] = [];
  r.carriers.forEach((c, ci) => {
    if (ci % 4 === 3) return; // some transporters never answer
    const rates = r.lanes.flatMap((l, li) =>
      r.trucks.map((t, ti) => {
        const seed = [...`${c}|${l.from}|${l.to}|${t}|${week}`].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
        const base = 18000 + ((li * 7919 + ti * 4111) % 30000);
        return { from: l.from, to: l.to, truck: t, rateInr: Math.round((base * (0.9 + (seed % 200) / 1000)) / 100) * 100 };
      }),
    );
    out.push({ event: { type: 'RATE_QUOTE_RECEIVED', requestId: r.id, week, partyId: c, rates, validTo: now + r.validDays * D, note: 'Practice answer (sandbox, made up)', via: 'sample' }, key: `ratequote:${r.id}:${week}:${c}` });
  });
  return out;
}

