// Quotes and the sales pipeline (#121): price a client's request for new lanes, send it once a person has
// approved it, and track it to won or lost.
//
// For each lane the freight cost per shipment comes from the rate cards on that lane (the carrier with the
// lowest cost per shipment), or from a cost a person enters. The price is that freight cost divided by
// (1 − the target margin). Separately, the lane's expected lateness cost per shipment (the carriers' late share
// on the lane × days late × the cost of a day late, an estimate) can be offered as a risk surcharge on its own
// line. Contract freight and the lateness estimate are never added into one cost (rule 10). The client's copy
// shows prices and any surcharge only, never cost or margin (rule 11). Sending needs a person (rule 4); a won
// quote's prices become the client's rates for those lanes, which needs admin access like any rate change.
import type { KernelEvent, Mode, ShipmentState } from './types';
import type { CardState } from './audit';
import { conv } from './audit';
import { CLIENT, LOC } from './ref';
import { carrierPerf, modeAverage, DEFAULT_BASIS } from './rfq';
import { wilson } from './metrics';
import type { ClientRate } from './billing';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export interface QuoteLane {
  key: string; // mode|from|to
  mode: Mode;
  from: string;
  to: string;
  volume: number; // shipments a month
  units: number;
  equipment: string;
  enteredCostInr?: number; // a cost a person entered, used when no rate card prices the lane
}
export interface Quote {
  id: string;
  number: string;
  clientId: string; // an existing client, or '' for a prospect
  prospect?: string;
  title: string;
  lanes: QuoteLane[];
  margin: number; // target margin, 0..0.9
  lateCostPerDayInr: number;
  surcharge: boolean; // offer the lateness allowance as its own line
  validDays: number;
  requestId?: string; // the client's request it prices (#188)
}
export interface PricedLine {
  laneKey: string;
  freightInr: number | null; // contract cost a shipment (or entered)
  freightFrom: 'rate card' | 'entered' | 'none';
  carrier?: string;
  lateInr: number | null; // expected lateness cost a shipment, estimate
  lateLo: number | null;
  lateHi: number | null;
  priceInr: number | null; // freight ÷ (1 − margin)
  surchargeInr: number | null; // the lateness allowance, if offered
}
export type QuoteEvent =
  | { type: 'QUOTE_DRAFTED'; quote: Quote }
  // offer: what the client sees in the portal, for a quote that prices a client's request (#188, portalquote.ts)
  | { type: 'QUOTE_SENT'; quoteId: string; version: number; lines: PricedLine[]; margin: number; validTo: number; offer?: import('./portalquote').QuoteOffer }
  // clientId: set for a quote priced from a client's request, so the client's copy learns it was withdrawn
  | { type: 'QUOTE_OUTCOME'; quoteId: string; outcome: 'won' | 'lost' | 'withdrawn'; reason: string; clientId?: string };

/** Security-pack family of each QuoteEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const QUOTE_EVENT_FAMILY: Record<QuoteEvent['type'], FamilyId> = {
  QUOTE_DRAFTED: 'quotes',
  QUOTE_SENT: 'quotes',
  QUOTE_OUTCOME: 'quotes',
};

type Ev<T extends QuoteEvent['type']> = Extract<KernelEvent, { type: T }>;

export interface QuoteState extends Quote {
  draftedBy: string;
  draftedAt: number;
  versions: { version: number; lines: PricedLine[]; margin: number; validTo: number; by: string; at: number }[];
  status: 'draft' | 'sent' | 'won' | 'lost' | 'withdrawn';
  outcome?: { reason: string; by: string; at: number };
  /** the client's answer to the latest version, in the portal or recorded for them (#188) */
  answer?: { answer: 'accepted' | 'declined'; version: number; via: 'portal' | 'email' | 'phone'; reason?: string; by: string; at: number };
}
export function projectQuotes(events: KernelEvent[]): Map<string, QuoteState> {
  const out = new Map<string, QuoteState>();
  for (const e of events) {
    if (e.type === 'QUOTE_DRAFTED') {
      const q = (e as Ev<'QUOTE_DRAFTED'>).quote;
      const prev = out.get(q.id);
      // a redraft keeps what was sent; once decided it is closed
      if (!prev) out.set(q.id, { ...q, draftedBy: e.actor, draftedAt: e.recordedAt, versions: [], status: 'draft' });
      else if (prev.status === 'draft' || prev.status === 'sent') Object.assign(prev, q, { status: 'draft' });
    } else if (e.type === 'QUOTE_SENT') {
      const x = e as Ev<'QUOTE_SENT'>;
      const q = out.get(x.quoteId);
      if (!q || (q.status !== 'draft' && q.status !== 'sent') || x.lines.every((l) => l.priceInr == null)) continue;
      q.versions.push({ version: x.version, lines: x.lines, margin: x.margin, validTo: x.validTo, by: e.actor, at: e.recordedAt });
      q.status = 'sent';
    } else if (e.type === 'QUOTE_OUTCOME') {
      const x = e as Ev<'QUOTE_OUTCOME'>;
      const q = out.get(x.quoteId);
      if (!q || q.status === 'won' || q.status === 'lost' || q.status === 'withdrawn') continue;
      if (x.outcome !== 'withdrawn' && q.status !== 'sent') continue; // only a sent quote can be won or lost
      q.status = x.outcome;
      q.outcome = { reason: x.reason, by: e.actor, at: e.recordedAt };
    } else if (e.type === 'QUOTE_ANSWERED') {
      // the client's answer counts only for the latest approved version, before it expires, and once; a redraft
      // not yet approved does not change what the client was shown
      // (the same rule as answer_portal_quote in the database and portalQuotes in portalquote.ts)
      const x = e as Extract<KernelEvent, { type: 'QUOTE_ANSWERED' }>;
      const q = out.get(x.quoteId);
      const v = q?.versions[q.versions.length - 1];
      if (!q || !v || (q.status !== 'sent' && q.status !== 'draft') || q.answer || !q.clientId || x.clientId !== q.clientId || x.version !== v.version || e.recordedAt > v.validTo) continue;
      q.answer = { answer: x.answer, version: x.version, via: x.via, ...(x.reason ? { reason: x.reason } : {}), by: e.actor, at: e.recordedAt };
      q.status = x.answer === 'accepted' ? 'won' : 'lost';
      q.outcome = { reason: x.answer === 'accepted' ? 'Accepted by the client' : `Declined by the client${x.reason ? `: ${x.reason}` : ''}`, by: e.actor, at: e.recordedAt };
    }
  }
  return out;
}

const cardRate = (c: CardState, eq: string) => c.base[eq] ?? c.base['*'] ?? null;
/** Price one lane: the lowest-cost rate card on it (or the entered cost), and the expected lateness of the carriers that run it. */
export function priceLane(q: Pick<Quote, 'margin' | 'lateCostPerDayInr' | 'surcharge'>, lane: QuoteLane, cards: Map<string, CardState>, ships: Iterable<ShipmentState>, now: number): PricedLine {
  const onLane = [...cards.values()].filter((c) => c.from === lane.from && c.to === lane.to && c.mode === lane.mode && c.validFrom <= now && (c.validTo ?? Infinity) > now);
  const priced = onLane
    .map((c) => ({ c, r: cardRate(c, lane.equipment) }))
    .filter((x): x is { c: CardState; r: number } => x.r != null)
    .map((x) => ({ carrier: x.c.partyId, inr: conv(x.r, x.c.ccy, 'INR') * lane.units }))
    .sort((a, b) => a.inr - b.inr);
  const best = priced[0];
  const freightInr = best ? best.inr : lane.enteredCostInr ?? null;
  const freightFrom: PricedLine['freightFrom'] = best ? 'rate card' : lane.enteredCostInr != null ? 'entered' : 'none';
  const list = [...ships];
  const perfs = (best ? [best.carrier] : [...new Set(list.flatMap((s) => s.legs.filter((l) => l.mode === lane.mode && l.from === lane.from && l.to === lane.to).map((l) => l.partyId)))]).map((p) => carrierPerf(list, p, lane, now - 180 * D));
  const known = perfs.filter((p) => p.n > 0);
  const avg = modeAverage(known.length ? known : perfs);
  const hasHistory = known.length > 0;
  const lateInr = hasHistory ? avg.pLate * avg.daysWhenLate * q.lateCostPerDayInr : null;
  const lateLo = hasHistory ? avg.lo * avg.daysWhenLate * q.lateCostPerDayInr : null;
  const lateHi = hasHistory ? avg.hi * avg.daysWhenLate * q.lateCostPerDayInr : null;
  const priceInr = freightInr == null ? null : freightInr / (1 - Math.min(0.9, Math.max(0, q.margin)));
  return { laneKey: lane.key, freightInr, freightFrom, carrier: best?.carrier, lateInr, lateLo, lateHi, priceInr, surchargeInr: q.surcharge ? lateInr : null };
}

const inr = (v: number | null) => (v == null ? 'to be confirmed' : `₹${Math.round(v).toLocaleString('en-IN')}`);
export const laneName = (l: Pick<QuoteLane, 'from' | 'to'>) => `${LOC[l.from]?.name ?? l.from} → ${LOC[l.to]?.name ?? l.to}`;
/** What the client receives: prices and any surcharge, never cost or margin. */
export function clientCopy(q: Quote, lines: PricedLine[], validTo: number): string {
  const who = q.clientId ? CLIENT[q.clientId]?.name ?? q.clientId : q.prospect ?? 'Prospective client';
  const rows = q.lanes.map((l) => {
    const p = lines.find((x) => x.laneKey === l.key);
    const s = p?.surchargeInr != null ? `, plus a delay-risk surcharge of ${inr(p.surchargeInr)}` : '';
    return `- ${laneName(l)} (${l.mode}), about ${l.volume} shipments a month: ${inr(p?.priceInr ?? null)} a shipment${s}`;
  });
  return `Quote ${q.number} for ${who}\n${q.title}\n\n${rows.join('\n')}\n\nPrices in Indian rupees, before GST, valid until ${new Date(validTo).toISOString().slice(0, 10)}.`;
}

/** The client rates a won quote creates: a fee per shipment on each priced lane. */
export function ratesFromQuote(q: QuoteState, at: number): ClientRate[] {
  const v = q.versions[q.versions.length - 1];
  if (!v || !q.clientId) return [];
  return q.lanes.flatMap((l) => {
    const p = v.lines.find((x) => x.laneKey === l.key);
    if (p?.priceInr == null) return [];
    return [{ id: `CR-${q.clientId}-${q.id}-${l.key.replace(/\|/g, '-')}`, clientId: q.clientId, mode: l.mode, from: l.from, to: l.to, basis: 'perShipment' as const, value: Math.round(p.priceInr + (p.surchargeInr ?? 0)), ccy: 'INR' as const, validFrom: at }];
  });
}

/** The queues the Quotes list can be filtered to (#1862): draft still needs a person’s approval,
 *  sent is out with the client, and won, lost and withdrawn are finished. Filtering changes only
 *  what is shown; it never approves, sends or decides a quote. */
export type QuoteQueue = QuoteState['status'] | 'all';
export function filterQuotes<T extends { status: QuoteState['status'] }>(quotes: readonly T[], queue: QuoteQueue): T[] {
  return queue === 'all' ? [...quotes] : quotes.filter((q) => q.status === queue);
}

export interface WinRate {
  decided: number;
  won: number;
  rate: number | null;
  lo: number | null;
  hi: number | null;
}
/** Won over decided (won + lost), with a 95% range. Withdrawn quotes are not counted. */
export function winRate(qs: Iterable<QuoteState>): WinRate {
  let won = 0,
    decided = 0;
  for (const q of qs)
    if (q.status === 'won' || q.status === 'lost') {
      decided++;
      if (q.status === 'won') won++;
    }
  const [lo, hi] = decided ? wilson(won, decided) : [null, null];
  return { decided, won, rate: decided ? won / decided : null, lo, hi };
}

export const newLane = (mode: Mode, from: string, to: string, volume: number): QuoteLane => ({ key: `${mode}|${from}|${to}`, mode, from, to, volume, units: DEFAULT_BASIS[mode].units, equipment: DEFAULT_BASIS[mode].equipment });
