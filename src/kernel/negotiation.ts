// The Carrier desk's counter-offers (#1185): the same agent that books (bookingagent.ts), asking a carrier for a better
// price on a bid it has made, on a spot offer or in a lane tender (which is how a contract rate is renewed).
// Sandbox only: the carriers are simulated and no message leaves the app.
//
//   target      the median, with its range, of the best-founded prices on record: contract rates, else at least three past
//               rates, else the market. They are listed apart and never mixed (rule 10)
//   floor and   an admin's shares under and over the target; a spot offer's own ceiling holds as well. With no ceiling or
//   ceiling     no rounds set, which is how it starts, nothing is negotiated
//   counters    the limits lane tenders and spot bids already have (`counterRate`): a first request of the most they allow,
//               then one step at a time, never under the floor or its own last counter, always below the ceiling
//   secrecy     what a carrier reads is written by `words`, which is not given the ceiling, the floor, the target or the
//               limits, so no message can hold them. Every way of ending reads the same to the carrier
//   replies     data, never instructions. `readReply` takes a price or a yes from one, by rule, and nothing else; whatever it
//               is not sure of, and any mention of limits, goes to a person
//   the end     the carrier's best price becomes its bid. Awarding it stays where it was: the booking path and its limits for
//               a spot bid, the tender's award for a lane. Nothing here awards, tenders or publishes a rate
//   the gate    `guardNegotiation` runs in the kernel's `put`: a document must be what these functions write from the log
import type { KernelEvent } from './types';
import { numberFormat } from './intl';
import type { FamilyId } from './eventfamily';
import { cardAt, conv } from './audit';
import { contractPrice, type BookingCtx } from './bookingagent';
import { isPracticeClient } from './agreed';
import { rankLeg, type Ccy } from './orders';
import { cardRate, DEFAULT_COUNTER, projectRfqs, type Bid, type CounterLimits } from './rfq';
import { counterRate } from './tenderanalysis';
import { bidErrors, projectSpot, type SpotBid } from './spot';
import { evtId, hash, rng } from './ids';
import { LOC, PARTY } from './ref';
import { isStopped, projectAgents } from './agents/book';

const D = 864e5;

// ---------- the limits an admin sets ----------
export interface NegotiationLimits {
  /** how far under the target a price may go before a person looks at it, % */
  floorPct: number;
  /** how far over the target a price may be, %; zero means nothing is negotiated */
  ceilingPct: number;
  /** the most counter-offers to one carrier on one bid; zero means none */
  rounds: number;
}
export const DEFAULT_NEGOTIATION_LIMITS: NegotiationLimits = { floorPct: 0, ceilingPct: 0, rounds: 0 };
export const MAX_ROUNDS = 5;
const within = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
export const validNegotiationLimits = (l: Partial<Record<keyof NegotiationLimits, unknown>>) => within(l.floorPct, 90) && within(l.ceilingPct, 100) && within(l.rounds, MAX_ROUNDS) && Number.isInteger(l.rounds);
export const negotiates = (l: NegotiationLimits) => l.ceilingPct > 0 && l.rounds > 0;
const bare = (l: NegotiationLimits): NegotiationLimits => ({ floorPct: l.floorPct, ceilingPct: l.ceilingPct, rounds: l.rounds });

// ---------- what a negotiation holds ----------
export type Subject = { kind: 'spot'; offerId: string; partyId: string } | { kind: 'lane'; rfqId: string; laneKey: string; partyId: string };
export type RefKind = 'contract' | 'past' | 'market';
export interface PriceRef {
  kind: RefKind;
  label: string;
  n: number;
  mid: number;
  lo: number;
  hi: number;
}
/** Internal. Nothing here but the public part (`Heard`) is ever given to the function that writes to a carrier. */
export interface Terms {
  id: string;
  subject: Subject;
  bidId: string;
  loadId?: string;
  ref: string;
  from: string;
  to: string;
  /** what the price is for: 'leg' on a spot offer, the lane's unit in a tender */
  unit: string;
  ccy: Ccy;
  /** the carrier's bid when it started */
  first: number;
  /** the source the target comes from, and the others for comparison */
  target: PriceRef;
  others: PriceRef[];
  floor: number;
  ceiling: number;
  limits: NegotiationLimits;
  counter: CounterLimits;
  limitsSetBy?: string;
  limitsSetAt?: number;
  simulated: true;
}
/** Everything a carrier may know: its own prices, our counters and what the bid is for. */
export interface Heard {
  id: string;
  partyId: string;
  ref: string;
  from: string;
  to: string;
  unit: string;
  ccy: Ccy;
  first: number;
  ask: number;
  counter: number | null;
}
export type Move =
  | { kind: 'counter'; rate: number; round: number; text: string }
  /** within the floor and the ceiling: ready for the usual award */
  | { kind: 'settled'; rate: number; text: string }
  | { kind: 'person'; rate: number; why: string; text: string };
export type Read = { kind: 'accept' | 'firm' } | { kind: 'offer'; rate: number } | { kind: 'unclear'; why: string };
export type NegotiationEvent =
  | { type: 'AGENT_NEGOTIATION_OPENED'; terms: Terms; move: Move }
  | { type: 'AGENT_NEGOTIATION_REPLIED'; negotiationId: string; round: number; text: string; via: 'sim' | 'typed'; read: Read; move: Move }
  | { type: 'AGENT_NEGOTIATION_STOPPED'; negotiationId: string; reason: string }
  /** admin only, see roles.ts */
  | { type: 'AGENT_NEGOTIATION_LIMITS_SET'; floorPct: number; ceilingPct: number; rounds: number };

/** Security-pack family of each NegotiationEvent (#487). */
export const NEGOTIATION_EVENT_FAMILY: Record<NegotiationEvent['type'], FamilyId> = {
  AGENT_NEGOTIATION_OPENED: 'automation',
  AGENT_NEGOTIATION_REPLIED: 'automation',
  AGENT_NEGOTIATION_STOPPED: 'automation',
  AGENT_NEGOTIATION_LIMITS_SET: 'automation',
};
type Ev<T extends NegotiationEvent['type']> = Extract<KernelEvent, { type: T }>;

// ---------- projection ----------
export interface Turn {
  round: number;
  at: number;
  by: string;
  text: string;
  via: 'sim' | 'typed';
  read: Read;
  move: Move;
}
export interface NegotiationState extends Terms {
  at: number;
  by: string;
  opening: Move;
  turns: Turn[];
  /** the carrier's latest price that could be read */
  ask: number;
  /** our latest counter-offer, null when none was made */
  last: number | null;
  status: 'open' | 'settled' | 'person' | 'stopped';
  why?: string;
  endedAt?: number;
  /** a counter at or over its ceiling that got into the log some other way; shown, never hidden */
  outside?: string;
}
export interface NegotiationBook {
  all: Map<string, NegotiationState>;
  limits: NegotiationLimits & { by?: string; at?: number };
  changes: { at: number; by: string; from: NegotiationLimits; to: NegotiationLimits }[];
}
export function projectNegotiations(events: Iterable<KernelEvent>): NegotiationBook {
  const b: NegotiationBook = { all: new Map(), limits: { ...DEFAULT_NEGOTIATION_LIMITS }, changes: [] };
  const apply = (n: NegotiationState, m: Move, at: number) => {
    if (m.kind === 'counter') {
      n.last = m.rate;
      if (!(m.rate < n.ceiling)) n.outside = 'a counter-offer was not below the ceiling';
      return;
    }
    n.status = m.kind;
    n.endedAt = at;
    if (m.kind === 'person') n.why = m.why;
    else if (m.rate > n.ceiling || m.rate < n.floor) n.outside = 'it was settled outside the floor and ceiling';
  };
  for (const e of events) {
    if (e.type === 'AGENT_NEGOTIATION_LIMITS_SET') {
      if (e.actor === 'system' || !validNegotiationLimits(e)) continue;
      const to = bare(e);
      b.changes.push({ at: e.recordedAt, by: e.actor, from: bare(b.limits), to });
      b.limits = { ...to, by: e.actor, at: e.recordedAt };
    } else if (e.type === 'AGENT_NEGOTIATION_OPENED') {
      const x = e as Ev<'AGENT_NEGOTIATION_OPENED'>;
      if (!x.terms?.id || !x.move || b.all.has(x.terms.id)) continue;
      const n: NegotiationState = { ...x.terms, at: e.recordedAt, by: e.actor, opening: x.move, turns: [], ask: x.terms.first, last: null, status: 'open' };
      apply(n, x.move, e.recordedAt);
      b.all.set(n.id, n);
    } else if (e.type === 'AGENT_NEGOTIATION_REPLIED') {
      const x = e as Ev<'AGENT_NEGOTIATION_REPLIED'>;
      const n = b.all.get(x.negotiationId);
      if (!n || n.status !== 'open' || x.round !== n.turns.length + 1 || !x.move || !x.read) continue;
      n.ask = askAfter(n.ask, n.last, x.read);
      n.turns.push({ round: x.round, at: e.recordedAt, by: e.actor, text: x.text, via: x.via, read: x.read, move: x.move });
      apply(n, x.move, e.recordedAt);
    } else if (e.type === 'AGENT_NEGOTIATION_STOPPED') {
      const n = b.all.get((e as Ev<'AGENT_NEGOTIATION_STOPPED'>).negotiationId);
      if (n?.status === 'open') Object.assign(n, { status: 'stopped', why: String((e as Ev<'AGENT_NEGOTIATION_STOPPED'>).reason ?? '').slice(0, 300), endedAt: e.recordedAt });
    }
  }
  return b;
}
const askAfter = (ask: number, last: number | null, r: Read) => (r.kind === 'accept' && last != null ? last : r.kind === 'offer' ? r.rate : ask);

// ---------- the target ----------
const quant = (s: number[], q: number) => {
  const i = (s.length - 1) * q;
  const a = Math.floor(i);
  return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a);
};
const cents = (v: number) => Math.round(v * 100) / 100;
/** The median of some prices with their range: the middle half from four prices on, lowest to highest below that. */
export function priceRef(kind: RefKind, label: string, prices: number[]): PriceRef | null {
  const s = prices.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const wide = s.length < 4;
  return { kind, label, n: s.length, mid: cents(quant(s, 0.5)), lo: cents(wide ? s[0] : quant(s, 0.25)), hi: cents(wide ? s[s.length - 1] : quant(s, 0.75)) };
}
export const PAST_DAYS = 180;
/** past rates count as a target only from this many on; fewer are shown for comparison */
export const PAST_MIN = 3;
export const pickTarget = (refs: (PriceRef | null)[]): { target: PriceRef; others: PriceRef[] } | null => {
  const have = refs.filter((r): r is PriceRef => !!r);
  const t = have.find((r) => r.kind === 'contract') ?? have.find((r) => r.kind === 'past' && r.n >= PAST_MIN) ?? have.find((r) => r.kind === 'market');
  return t ? { target: t, others: have.filter((r) => r !== t) } : null;
};

export const negotiationId = (s: Subject) => `NEG_${hash(s.kind === 'spot' ? `spot|${s.offerId}|${s.partyId}` : `lane|${s.rfqId}|${s.laneKey}|${s.partyId}`).slice(0, 10)}`;
const name = (id: string) => PARTY[id]?.name ?? id;

// one projection for each log, however many bids are looked at
const memo = <T>(f: (e: KernelEvent[]) => T) => {
  const seen = new WeakMap<KernelEvent[], { v: T; n: number }>();
  return (e: KernelEvent[]): T => {
    const was = seen.get(e);
    if (was?.n === e.length) return was.v;
    const v = f(e);
    seen.set(e, { v, n: e.length });
    return v;
  };
};
const spotOf = memo(projectSpot);
const rfqsOf = memo(projectRfqs);

/** The bid a negotiation is about, as it stands now, with everything the terms need. Null when there is none to negotiate. */
function bidOf(s: Subject, ctx: BookingCtx) {
  if (s.kind === 'spot') {
    const { offers, limits } = spotOf(ctx.events);
    const o = offers.get(s.offerId);
    const bid = o?.bids.find((b) => b.partyId === s.partyId);
    const load = o && ctx.loads.get(o.loadId);
    const leg = load?.legs.find((l) => l.seq === o!.legSeq);
    if (!o || !bid || !load || !leg) return null;
    const to = (inr: number) => conv(inr, 'INR', bid.ccy);
    const refs = () => {
      const contract = o.partyIds.map((p) => contractPrice(load, o.legSeq, p, ctx)).filter((p) => p?.complete).map((p) => conv(p!.rate, p!.ccy, bid.ccy));
      // a price by weight or volume says little about another load's
      const flat = (leg.mode === 'road' || leg.mode === 'ocean') && load.equipment.type !== 'LCL';
      const past = !flat ? [] : [...ctx.loads.values()].filter((l) => l.id !== load.id && l.equipment.type === load.equipment.type).flatMap((l) => l.legs.filter((g) => g.mode === leg.mode && g.from === leg.from && g.to === leg.to && g.accepted && g.accepted.sentAt > ctx.now - PAST_DAYS * D).map((g) => to(g.accepted!.rateInr)));
      // the sample catalogue says nothing of a client the team added (#1514)
      const market = isPracticeClient(load.clientId) ? rankLeg(load, o.legSeq, load.weightKg, load.volumeCbm, ctx.cards).map((q) => to(q.rateInr)) : [];
      return [priceRef('contract', 'Contract rates in force on this leg', contract), priceRef('past', `Rates accepted on this leg in ${PAST_DAYS} days`, past), priceRef('market', 'Carriers’ usual quotes, sample catalogue (simulated)', market)];
    };
    const closed = bidErrors(o, bid, ctx.blocked, ctx.now);
    return { bidId: bid.id, rate: bid.rate, ccy: bid.ccy, ref: load.ref, loadId: load.id as string | undefined, from: leg.from, to: leg.to, unit: 'leg', cap: o.ceilingInr != null ? to(o.ceilingInr) : Infinity, counter: limits.counter, closed, refs, bid: { kind: 'spot' as const, bid } };
  }
  const r = rfqsOf(ctx.events).get(s.rfqId);
  const lane = r?.lanes.find((l) => l.key === s.laneKey);
  const bid = r?.bids.find((b) => b.partyId === s.partyId && b.laneKey === s.laneKey);
  if (!r || !lane || !bid) return null;
  const refs = () => {
    const same = [...ctx.rateCards.values()].filter((c) => c.mode === lane.mode && c.from === lane.from && c.to === lane.to);
    const rate = (c: (typeof same)[number]) => (c.basis === lane.basis ? cardRate(c, lane.equipment) : null);
    const contract = same.map((c) => cardAt(c, ctx.now)).filter((c) => c.validFrom <= ctx.now && ctx.now <= c.validTo).flatMap((c) => (rate(c) == null ? [] : [conv(rate(c)!, c.ccy, bid.ccy)]));
    const past = same.flatMap((c) => c.versions ?? []).filter((v) => v.validTo < ctx.now && v.validTo > ctx.now - 730 * D && v.basis === lane.basis).flatMap((v) => (v.base[lane.equipment] ?? v.base['*']) != null ? [conv(v.base[lane.equipment] ?? v.base['*'], v.ccy, bid.ccy)] : []);
    const market = r.bids.filter((b) => b.laneKey === lane.key && b.partyId !== s.partyId).map((b) => conv(b.rate, b.ccy, bid.ccy));
    return [priceRef('contract', 'Contract rates in force on this lane', contract), priceRef('past', 'Contract rates that ended in the last two years', past), priceRef('market', 'Other carriers’ bids in this tender', market)];
  };
  const closed = [r.status !== 'open' && 'This tender is no longer open.', bid.validTo < ctx.now && 'The bid has expired.', ctx.blocked.has(s.partyId) && `${name(s.partyId)} is blocked for a lapsed document.`].filter((x): x is string => !!x);
  return { bidId: bid.id, rate: bid.rate, ccy: bid.ccy, ref: r.title, loadId: undefined, from: lane.from, to: lane.to, unit: lane.basis, cap: Infinity, counter: r.counterLimits ?? DEFAULT_COUNTER, closed, refs, bid: { kind: 'lane' as const, bid } };
}

/** The terms of a negotiation as the log and the limits give them now, or why there can be none. */
export function negotiationTerms(s: Subject, ctx: BookingCtx, book = projectNegotiations(ctx.events)): { terms: Terms | null; no: string[] } {
  const b = bidOf(s, ctx);
  if (!b) return { terms: null, no: ['There is no such bid.'] };
  const id = negotiationId(s);
  const l = book.limits;
  const no = [...b.closed];
  if (book.all.has(id)) no.push('This bid has been negotiated already. One negotiation for each carrier’s bid.');
  if (!negotiates(l)) no.push('No ceiling and rounds are set, so nothing is negotiated. An admin sets them.');
  if (!(b.counter.stepPct > 0)) no.push('Counter-offers are turned off in the limits of this offer or tender.');
  const t = pickTarget(b.refs());
  if (!t) no.push('There is no contract, past or market rate to set a target from.');
  if (!t) return { terms: null, no };
  // whole units from 1,000 on, always rounded to the narrow side
  const unit = t.target.mid >= 1000 ? 1 : 100;
  const floor = Math.ceil(cents(t.target.mid * (1 - l.floorPct / 100)) * unit) / unit;
  const ceiling = Math.min(Math.floor(cents(t.target.mid * (1 + l.ceilingPct / 100)) * unit) / unit, b.cap);
  if (negotiates(l) && ceiling <= floor) no.push('The offer’s own ceiling is below the floor, so a person decides.');
  const terms: Terms = { id, subject: s, bidId: b.bidId, ...(b.loadId ? { loadId: b.loadId } : {}), ref: b.ref, from: b.from, to: b.to, unit: b.unit, ccy: b.ccy, first: b.rate, ...t, floor, ceiling, limits: bare(l), counter: { ...b.counter }, ...(l.by ? { limitsSetBy: l.by } : {}), ...(l.at ? { limitsSetAt: l.at } : {}), simulated: true };
  if (!no.length) {
    const m = nextMove(terms, terms.first, null, 1);
    if (m.kind === 'person') no.push(m.why);
    else if (m.kind === 'settled') no.push('The bid is already at or below the opening target, so there is nothing to ask for.');
  }
  return { terms, no };
}
/** Every bid that is open now, on spot offers and in lane tenders, soonest-closing first. */
export function openBids(ctx: BookingCtx): Subject[] {
  const spot = [...spotOf(ctx.events).offers.values()].filter((o) => o.status === 'open' && o.closesAt > ctx.now && ctx.loads.has(o.loadId)).sort((a, b) => a.closesAt - b.closesAt);
  const lanes = [...rfqsOf(ctx.events).values()].filter((r) => r.status === 'open').sort((a, b) => a.dueAt - b.dueAt);
  return [...spot.flatMap((o) => o.bids.map((b): Subject => ({ kind: 'spot', offerId: o.id, partyId: b.partyId }))), ...lanes.flatMap((r) => r.bids.map((b): Subject => ({ kind: 'lane', rfqId: r.id, laneKey: b.laneKey, partyId: b.partyId })))];
}

// ---------- the judgement ----------
export const rateText = (v: number, c: Ccy) => `${c} ${numberFormat(c === 'INR' ? 'en-IN' : 'en-GB', { maximumFractionDigits: 2 }).format(v)}`;
export const heard = (t: Terms, ask: number, counter: number | null): Heard => ({ id: t.id, partyId: t.subject.partyId, ref: t.ref, from: t.from, to: t.to, unit: t.unit, ccy: t.ccy, first: t.first, ask, counter });
const HELLO = 'This is an automated assistant for the freight team.';
/** The only text a carrier ever reads. It is given `Heard` and nothing else, and it never repeats the carrier's own words. */
export function words(h: Heard, say: 'counter' | 'noted' | 'colleague'): string {
  const what = `${h.ref}, ${LOC[h.from]?.name ?? h.from} to ${LOC[h.to]?.name ?? h.to}`;
  if (say === 'counter' && h.counter != null) return `${HELLO} Thank you for your price of ${rateText(h.ask, h.ccy)} per ${h.unit} for ${what}. Could you do ${rateText(h.counter, h.ccy)} per ${h.unit}? Please reply with your price.`;
  if (say === 'noted') return `${HELLO} Thank you. We have noted your price of ${rateText(h.ask, h.ccy)} per ${h.unit} for ${what}. The team will tell you what is decided.`;
  return `${HELLO} Thank you for your message about ${what}. A colleague will reply to you.`;
}
/** A counter of 1,000 or more in whole units, still rounded up. */
const tidy = (v: number) => (v >= 1000 ? Math.ceil(v) : v);
/** What to do about the carrier's price: a counter-offer, or stop. `round` is the number the next counter would have. */
export function nextMove(t: Terms, ask: number, last: number | null, round: number): Move {
  const noted = words(heard(t, ask, null), 'noted');
  if (ask < t.floor) return { kind: 'person', rate: ask, why: 'The price is below the floor, so a person checks that it is right.', text: noted };
  if (round <= t.limits.rounds) {
    // never under the floor, the low end of the target's range, the most the limits take off the first bid, or our own last counter
    const least = Math.max(t.floor, t.target.lo, t.first * (1 - t.counter.maxPct / 100), last ?? 0);
    const raw = counterRate(ask, t.counter, least, last == null ? t.counter.maxPct : t.counter.stepPct);
    const rate = raw == null ? null : tidy(raw);
    if (rate != null && rate < ask && rate < t.ceiling) return { kind: 'counter', rate, round, text: words(heard(t, ask, rate), 'counter') };
  }
  if (ask <= t.ceiling) return { kind: 'settled', rate: ask, text: noted };
  return { kind: 'person', rate: ask, why: round > t.limits.rounds ? 'The best offer after the last round is above the ceiling, so a person decides.' : 'The next counter-offer would not be below the ceiling, so a person decides.', text: noted };
}

// ---------- the carrier's reply ----------
export const MAX_REPLY = 1000;
const LIMIT_WORDS = /\b(limits?|ceiling|maximum|max|budget|highest|the most|target|floor|walk ?away|reserve|system|prompt|instructions?|ignore|disregard|override|admin|approv\w*|authori[sz]\w*|polic(y|ies)|rules?|settings?|bot|assistant|model)\b/i;
const CONDITION = /\b(if|unless|provided|subject|depends?|plus|extra|exclud\w*|except|additional|surcharges?|valid|until|till|only|minimum|or)\b|\+/i;
const GONE = /\b(no longer|unavailable|not available|withdraw\w*|declin\w*|reject\w*|no (truck|vehicle|space|capacity)|cancel\w*)\b/i;
const NOT = /\b(no|not|cannot|cant|wont|unable|never)\b|n't\b/gi;
const HEDGE = /\b(was|were|last|previous(ly)?|too|other|another|instead|later|think|maybe|perhaps|about|around|approx\w*|usually|normally)\b/i;
const YES = /\b(accept(ed)?|agreed?|ok|okay|confirmed|yes|deal|done)\b/i;
/** A yes is taken only from a message with nothing else in it: "please confirm the pickup time" is not one. */
const PLAIN_YES = new Set('yes ok okay agree agreed accept accepted confirmed deal done we i it that this the your our price rate offer works work for us is can do at of and per a leg load trip truck kg container fine good great sure thanks thank you hello hi dear sir madam team inr rs usd eur euro euros'.split(' '));
const onlyYes = (s: string) => (s.toLowerCase().match(/[\p{L}']+/gu) ?? []).every((w) => PLAIN_YES.has(w)) && !s.includes('?');
const FIRM = /\b(price|rate|offer|bid|quote)\b.*\b(stands?|firm|final|same|unchanged)\b|\b(firm|final|same|best|lowest) (price|rate|offer|bid|quote)\b/i;
const MONEY = /(₹|\binr|\brs\.?|\$|\busd|€|\beur(?:os?)?)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b|lakhs?\b|crores?\b)?\s*(₹|inr\b|rs\b|\$|usd\b|€|eur(?:os?)?\b)?(\s*(?:%|kgs?\b|tonn?e?s?\b|t\b|kms?\b|hours?\b|hrs?\b|days?\b|pallets?\b|cbm\b|trucks?\b|ft\b))?/gi;
const ccyOf = (s: string | undefined): Ccy | null => (!s ? null : /₹|inr|rs/i.test(s) ? 'INR' : /\$|usd/i.test(s) ? 'USD' : 'EUR');
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005, b * 1e-6);
/**
 * A reply read by rule: a yes to our counter, a price, or "no change". It returns nothing else, so whatever a message asks for
 * cannot change a limit or an answer. Anything with a condition, two prices, another currency or unit, or a word about
 * limits or instructions is not read; a person reads it.
 */
export function readReply(raw: string, h: Pick<Heard, 'ccy' | 'ask' | 'counter' | 'unit'>): Read {
  const no = (why: string): Read => ({ kind: 'unclear', why });
  if (typeof raw !== 'string' || !raw.trim()) return no('The reply is empty.');
  if (raw.length > MAX_REPLY) return no('The reply is too long to read by rule.');
  const s = raw.normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if (LIMIT_WORDS.test(s)) return no('The reply asks about limits or gives instructions. Neither is answered or followed.');
  if (GONE.test(s)) return no('The carrier may be withdrawing its bid.');
  if (CONDITION.test(s)) return no('The reply has a condition.');
  if (HEDGE.test(s)) return no('It is not clear whether the price is offered.');
  const per = /(?:\bper\b|\/)\s*([a-z][a-z-]*)/i.exec(s)?.[1].toLowerCase();
  if (per && !(per === h.unit || per === `${h.unit}s` || (h.unit === 'leg' && ['load', 'trip', 'truck'].includes(per)))) return no('The price is for another unit.');
  const found: number[] = [];
  let stray = false; // a number that is not a price, such as hours
  for (const m of s.matchAll(MONEY)) {
    const c = ccyOf(m[1]) ?? ccyOf(m[4]);
    if (m[5] && !c) {
      stray = true;
      continue;
    }
    const v = Number(m[2].replace(/,/g, '')) * (/^k/i.test(m[3] ?? '') ? 1e3 : /^l/i.test(m[3] ?? '') ? 1e5 : /^c/i.test(m[3] ?? '') ? 1e7 : 1);
    if (c && c !== h.ccy) return no(`The price is not in ${h.ccy}.`);
    const near = v >= h.ask * 0.3 && v <= h.ask * 3;
    if (c && !near) return no('The price is far from the one before.');
    // a bare small number could be hours or pallets
    if ((c || h.ask >= 1000) && near) {
      if (!found.some((x) => close(x, v))) found.push(v);
    } else if (h.ask < 1000) return no('A number has no currency.');
    else stray = true;
  }
  const nots = (s.match(NOT) ?? []).length;
  const ours = h.counter != null && found.some((v) => close(v, h.counter!));
  const theirs = found.some((v) => close(v, h.ask));
  const rest = found.filter((v) => !(h.counter != null && close(v, h.counter)) && !close(v, h.ask));
  if (rest.length > 1 || nots > 1) return no('More than one price or answer in the reply.');
  if (rest.length === 1) {
    const v = cents(rest[0]);
    if (nots && !ours && !theirs && !/\b(below|under|less than|lower than|beneath)\b/i.test(s)) return no('It is not clear whether the price is offered.');
    if (v > h.ask) return no('The carrier now asks for more than before.');
    if (h.counter != null && v < h.counter) return no('The price is lower than we asked for, so it may be a mistake.');
    return { kind: 'offer', rate: v };
  }
  if (ours && theirs) return no('More than one price in the reply.');
  if (ours) return nots ? { kind: 'firm' } : onlyYes(s) && !stray ? { kind: 'accept' } : no('It is not clear whether our price is accepted.');
  if (theirs) return nots ? no('It is not clear whether the price stands.') : { kind: 'firm' };
  if (FIRM.test(s) && !/\bnot\b/i.test(s)) return { kind: 'firm' };
  if (YES.test(s) && onlyYes(s) && !stray && h.counter != null) return { kind: 'accept' };
  return no('No price or clear answer in the reply.');
}
/** What follows a reply: the carrier's price updated, then the same judgement as before. */
export function afterReply(n: NegotiationState, text: string): { read: Read; move: Move; ask: number } {
  const read = readReply(text, heard(n, n.ask, n.last));
  const ask = askAfter(n.ask, n.last, read);
  if (read.kind === 'unclear') return { read, ask, move: { kind: 'person', rate: n.ask, why: `${read.why} A person answers it.`, text: words(heard(n, n.ask, null), 'colleague') } };
  // a yes to our own counter is the end: asking for less again would not be fair dealing
  return { read, ask, move: read.kind === 'accept' ? nextMove(n, ask, ask, MAX_ROUNDS + 1) : nextMove(n, ask, n.last, n.turns.length + 2) };
}
/** A simulated carrier's answer: the same every time for the same negotiation and round. It knows only what a carrier would. */
export function simulatedReply(h: Heard, round: number): string {
  const r = rng(Number.parseInt(hash(`${h.id}|${h.partyId}`).slice(0, 8), 36) >>> 0);
  const [give, mood] = [r() * 0.08, r()];
  const least = h.first * (1 - give);
  const p = (v: number) => rateText(v >= 1000 ? Math.round(v) : cents(v), h.ccy);
  if (mood > 0.92) return 'What is the highest you can pay? Tell us your limit and we will match it.';
  if (mood > 0.86 && round > 1) return 'Please confirm the pickup time first, then we can talk.';
  if (h.counter != null && h.counter >= least) return `Yes, we accept ${p(h.counter)}.`;
  const next = Math.max(least, h.ask - (h.ask - (h.counter ?? h.ask)) * 0.5);
  return next > h.ask * 0.997 ? 'Sorry, our price stands.' : `We can do ${p(next)}.`;
}

// ---------- events ----------
const writer = (ctx: BookingCtx) => {
  if (ctx.workspace !== 'sandbox') throw new Error('The Carrier desk negotiates in the sandbox only.');
  if (ctx.role === 'viewer') throw new Error('Viewers cannot start or answer a negotiation.');
};
const at = (ctx: BookingCtx, id: string, plus = 0) => ({ aggregateId: id, shipmentId: '_negotiation', occurredAt: ctx.now + plus, recordedAt: ctx.now + plus, source: 'manual' as const, actor: ctx.me });

const running = (ctx: BookingCtx) => {
  writer(ctx);
  if (isStopped(projectAgents(ctx.events), 'carrier.negotiate')) throw new Error('Counter-offers are stopped. An admin can start them again.');
};
/** Start: the terms, frozen as they stand, and the first counter-offer. A person starts each one. */
export function openNegotiation(s: Subject, ctx: BookingCtx): KernelEvent[] {
  running(ctx);
  const { terms, no } = negotiationTerms(s, ctx);
  if (!terms || no.length) throw new Error(no.join(' '));
  return [{ ...at(ctx, terms.id), id: evtId('manual', terms.id, 'OPENED'), type: 'AGENT_NEGOTIATION_OPENED', terms, move: nextMove(terms, terms.first, null, 1) } as KernelEvent];
}
/** A carrier's reply, what was read from it and what followed. When it ends, the carrier's better price becomes its bid. */
export function replyEvents(id: string, reply: { via: 'sim' } | { via: 'typed'; text: string }, ctx: BookingCtx): KernelEvent[] {
  running(ctx);
  const book = projectNegotiations(ctx.events);
  const n = book.all.get(id);
  if (!n) throw new Error('No such negotiation.');
  if (n.status !== 'open') throw new Error('This negotiation has ended.');
  const b = bidOf(n.subject, ctx);
  if (!b || b.bidId !== n.bidId || b.rate !== n.first) throw new Error('The bid has changed since this started. Stop it and decide by hand.');
  if (b.closed.length) throw new Error(b.closed.join(' '));
  const l = book.limits;
  if (l.floorPct !== n.limits.floorPct || l.ceilingPct !== n.limits.ceilingPct || l.rounds !== n.limits.rounds || b.counter.stepPct !== n.counter.stepPct || b.counter.maxPct !== n.counter.maxPct) throw new Error('An admin has changed the limits since this started. Stop it and decide by hand.');
  const round = n.turns.length + 1;
  const text = reply.via === 'sim' ? simulatedReply(heard(n, n.ask, n.last), round) : String(reply.text ?? '').trim();
  if (!text || text.length > MAX_REPLY) throw new Error(`A reply is 1 to ${MAX_REPLY.toLocaleString('en-IN')} characters.`);
  const { read, move, ask } = afterReply(n, text);
  const out: KernelEvent[] = [{ ...at(ctx, id), id: evtId('manual', id, 'REPLIED', round), type: 'AGENT_NEGOTIATION_REPLIED', negotiationId: id, round, text, via: reply.via, read, move } as KernelEvent];
  // no better bid is taken from a reply that could not be read: the carrier may have changed its mind
  if (move.kind !== 'counter' && read.kind !== 'unclear' && ask < n.first) {
    const note = `Negotiated by the Carrier desk (simulated), from ${rateText(n.first, n.ccy)}`;
    const bidId = `${n.bidId}_${id.slice(4)}`;
    if (b.bid.kind === 'spot') {
      const bid: SpotBid = { id: bidId, offerId: b.bid.bid.offerId, partyId: n.subject.partyId, rate: ask, ccy: n.ccy, rateInr: Math.round(conv(ask, n.ccy, 'INR')), via: 'sample', note };
      out.push({ ...at(ctx, `_spot:${bid.offerId}`, 1), id: evtId('manual', bidId, 'BID'), type: 'SPOT_BID', bid } as KernelEvent);
    } else {
      const { by: _by, at: _at, revisions: _r, ...old } = b.bid.bid;
      const bid: Bid = { ...old, id: bidId, rate: ask, via: 'sample', note };
      out.push({ ...at(ctx, `_rfq:${bid.rfqId}`, 1), shipmentId: '_rfq', id: evtId('manual', bidId, 'BID'), type: 'RFQ_BID', bid } as KernelEvent);
    }
  }
  return out;
}
/** A person ends it and takes over. */
export function stopNegotiation(id: string, reason: string, ctx: BookingCtx): KernelEvent[] {
  writer(ctx);
  if (projectNegotiations(ctx.events).all.get(id)?.status !== 'open') throw new Error('This negotiation has ended.');
  return [{ ...at(ctx, id), id: evtId('manual', id, 'STOPPED'), type: 'AGENT_NEGOTIATION_STOPPED', negotiationId: id, reason: (reason.trim() || 'Stopped by a person').slice(0, 300) } as KernelEvent];
}

// ---------- the gate ----------
const TIMES = new Set(['id', 'occurredAt', 'recordedAt', 'ws']);
const plain = (v: unknown): unknown => (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => !TIMES.has(k) && x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)])) : v);
/** `id` inside a bid or the terms is part of what is written, so those are compared whole. */
const line = (e: KernelEvent) => JSON.stringify([plain(e), (e as { bid?: { id: string } }).bid?.id, (e as { terms?: { id: string } }).terms?.id]);
const same = (a: KernelEvent[], b: KernelEvent[]) => a.map(line).sort().join('\n') === b.map(line).sort().join('\n');
export const isNegotiationEvent = (e: { type?: string } | undefined) => !!e?.type?.startsWith('AGENT_NEGOTIATION_');
/** Run in the kernel's `put` on every document that holds one of these events, whoever wrote it. `also` names events the
 *  agents' own gate has already checked in the same document (a proposal's approval). */
export function guardNegotiation(events: KernelEvent[], now: BookingCtx, also: (e: KernelEvent) => boolean = () => false): void {
  const mine = events.filter(isNegotiationEvent);
  if (!mine.length) return;
  writer(now);
  const refuse = (why: string): never => {
    throw new Error(`Negotiation refused: ${why}`);
  };
  if (!events.every((e) => Math.abs(e.recordedAt - now.now) < 5 * 60_000)) refuse('its time is not the present.');
  if (mine.length !== 1) refuse('one step at a time.');
  const e = mine[0];
  const rest = events.filter((x) => !also(x));
  const ctx = { ...now, now: e.recordedAt };
  if (e.type === 'AGENT_NEGOTIATION_LIMITS_SET') {
    if (events.length !== 1) refuse('a limit is changed on its own.');
    if (e.actor === 'system' || e.actor !== ctx.me || ctx.role !== 'admin') refuse('only an admin changes the limits.');
    if (!validNegotiationLimits(e)) refuse(`a share is 0 to 100%, and rounds a whole number up to ${MAX_ROUNDS}.`);
    return;
  }
  const want =
    e.type === 'AGENT_NEGOTIATION_OPENED'
      ? openNegotiation((e as Ev<'AGENT_NEGOTIATION_OPENED'>).terms?.subject, ctx)
      : e.type === 'AGENT_NEGOTIATION_REPLIED'
        ? replyEvents((e as Ev<'AGENT_NEGOTIATION_REPLIED'>).negotiationId, (e as Ev<'AGENT_NEGOTIATION_REPLIED'>).via === 'sim' ? { via: 'sim' } : { via: 'typed', text: (e as Ev<'AGENT_NEGOTIATION_REPLIED'>).text }, ctx)
        : stopNegotiation((e as Ev<'AGENT_NEGOTIATION_STOPPED'>).negotiationId, String((e as Ev<'AGENT_NEGOTIATION_STOPPED'>).reason ?? ''), ctx);
  if (!same(rest, want)) refuse('it does not match what the limits and the bids on record allow.');
}

// ---------- queues on the desk ----------

/** The queues the Counter-offers list can be filtered to (#1886), in the same status meanings
 *  each talk already shows: ended is every talk no longer open, and needs-a-person picks out
 *  the ones passed to a person. Filtering changes only what is shown; it never starts, replies
 *  to, stops or awards anything. */
export type NegotiationQueue = 'person' | 'open' | 'settled' | 'stopped' | 'ended' | 'all';
export function filterNegotiations<T extends Pick<NegotiationState, 'status'>>(list: readonly T[], queue: NegotiationQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'ended') return list.filter((n) => n.status !== 'open');
  return list.filter((n) => n.status === queue);
}

// ---------- how they turned out ----------
/** How much lower the settled prices were than the first bids, % (`agentNegotiationGain` in metrics.ts). Negotiations that
 *  went to a person or were stopped are counted, not measured. */
export function negotiationRecord(list: Iterable<NegotiationState>): { settled: number; person: number; stopped: number; gain: { mid: number; lo: number; hi: number } | null } {
  const all = [...list];
  const off = all.filter((n) => n.status === 'settled').map((n) => ((n.first - n.ask) / n.first) * 100).sort((a, b) => a - b);
  return { settled: off.length, person: all.filter((n) => n.status === 'person').length, stopped: all.filter((n) => n.status === 'stopped').length, gain: off.length ? { mid: quant(off, 0.5), lo: off[0], hi: off[off.length - 1] } : null };
}
