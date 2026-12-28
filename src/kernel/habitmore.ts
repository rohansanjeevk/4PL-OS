// Two more areas a person's usual way is read from (#1413, slice 2): carriers' bids above the agreed rate, and what they
// answer an agent's proposal. The counting is habits.ts; nothing here reaches the agents' gate or what an agent has earned.
//
//   price     one spot offer a person closed, where a bid was above the rate agreed with that carrier on that day. In the
//             sandbox a counter-offer is on record. In Live it is only a draft to copy, so it is never read or guessed: there
//             the choice is to award the bid, or not. Not paying above the agreed rate counts as what the OS puts first, so
//             passing a dear bid over is never called a habit
//   agent     one proposal a person answered. One in shadow mode has no answer and is never read
//
// A proposal of a kind the person usually refuses is listed last, among those that can wait. One with a clock running out,
// about an open exception, about money owed back, or whose urgency is not known keeps its place.
import type { KernelEvent, ShipmentState, ExceptionState } from './types';
import type { AgentBook, BookedProposal } from './agents/book';
import type { InvoiceState } from './audit';
import type { LoadState } from './orders';
import { contractPrice, type AgreedCtx } from './agreed';
import { SAMPLE_CARD_SOURCE } from './audit';
import { bidMandateWithdrawn, projectSpot, type SpotOfferState } from './spot';
import { DEFAULT_TERMS } from './payables';
import { BAND_PCT, human, type Band, type Choice, type DecisionCase } from './habits';

const H = 36e5;
const D = 24 * H;

// ---------- carriers' prices ----------
export const priceKey = (band: Band, partyId = '*') => `price|${band}|${partyId}`;
/** The band of a bid above the agreed rate; null at or below it. */
export function bandOf(bidInr: number, agreedInr: number): Band | null {
  const pct = ((bidInr - agreedInr) / agreedInr) * 100;
  return !(pct > 0.05) ? null : pct <= BAND_PCT ? 'some' : 'much';
}
/** The rate agreed with a carrier for an offer's leg, as it stood at a moment: a card published later is not read back. */
export type AgreedAt = (offer: Pick<SpotOfferState, 'loadId' | 'legSeq'>, partyId: string, at: number) => number | null;
export function agreedAt(loads: ReadonlyMap<string, LoadState>, ctx: AgreedCtx): AgreedAt {
  const seen = new Map<string, number | null>();
  return (o, partyId, at) => {
    const id = `${o.loadId}|${o.legSeq}|${partyId}|${Math.floor(at / D)}`;
    if (seen.has(id)) return seen.get(id)!;
    const load = loads.get(o.loadId);
    const leg = load?.legs.find((l) => l.seq === o.legSeq);
    const cardId = `rc:${partyId}:${leg?.from}:${leg?.to}`;
    const card = ctx.rateCards.get(cardId);
    let out: number | null = null;
    if (load && leg && card) {
      const vs = (card.versions?.length ? card.versions : [card]).filter((v) => v.publishedAt <= at && !(ctx.live && (v.publishedBy === 'system' || v.source === SAMPLE_CARD_SOURCE)));
      const newest = [...vs].sort((a, b) => b.version - a.version)[0];
      if (newest) out = contractPrice(load, o.legSeq, partyId, { ...ctx, now: at, rateCards: new Map([[cardId, { ...card, ...newest, versions: vs }]]) })?.rateInr ?? null;
    }
    seen.set(id, out);
    return out;
  };
}
export function priceCases(inp: { events: readonly KernelEvent[]; agreed: AgreedAt; loads?: ReadonlyMap<string, LoadState>; live: boolean }): DecisionCase[] {
  const asked = new Map<string, { by: string; at: number; bidInr?: number }>();
  if (!inp.live)
    for (const e of inp.events)
      if (e.type === 'AGENT_NEGOTIATION_OPENED' && human(e.actor) && e.terms.subject.kind === 'spot') {
        const id = `${e.terms.subject.offerId}|${e.terms.subject.partyId}`;
        if (!asked.has(id)) asked.set(id, { by: e.actor, at: e.recordedAt });
      }
  // the price a carrier first bid, before any counter-offer moved it
  const firstBid = new Map<string, number>();
  for (const e of inp.events) if (e.type === 'SPOT_BID' && e.bid?.offerId) {
    const id = `${e.bid.offerId}|${e.bid.partyId}`;
    if (!firstBid.has(id)) firstBid.set(id, e.bid.rateInr);
  }
  const out: DecisionCase[] = [];
  for (const o of projectSpot(inp.events as KernelEvent[]).offers.values()) {
    const end = o.award ?? o.cancelled;
    if (!end) continue; // still open: nothing decided
    const ref = inp.loads?.get(o.loadId)?.ref ?? o.loadId;
    const wide = new Map<Band, { choice: Choice; by: string; at: number; of: string; over: number }>();
    for (const b of o.bids) {
      if (bidMandateWithdrawn(b)) continue; // it could not have been awarded
      const c = asked.get(`${o.id}|${b.partyId}`);
      const won = o.award?.bidId === b.id;
      const by = c?.by ?? end.by;
      if (!human(by)) continue;
      const at = c?.at ?? end.at;
      const rate = inp.agreed(o, b.partyId, at);
      if (!(rate! > 0)) continue;
      const bid = c ? (firstBid.get(`${o.id}|${b.partyId}`) ?? b.rateInr) : b.rateInr;
      const band = bandOf(bid, rate!);
      if (!band) continue;
      const choice: Choice = c ? 'counter' : won ? 'award' : 'pass';
      const over = won ? Math.max(0, b.rateInr - rate!) : 0;
      out.push({ id: `${o.id}|${priceKey(band, b.partyId)}`, key: priceKey(band, b.partyId), of: b.partyId, by, at, choice, first: 'pass', ref, good: null, costInr: 0, overInr: over });
      // for any carrier, one offer is one decision: what was countered or awarded says more than what was passed over
      const was = wide.get(band);
      const rank = { counter: 3, award: 2, pass: 1 } as Record<Choice, number>;
      if (!was || rank[choice] > rank[was.choice]) wide.set(band, { choice, by, at, of: b.partyId, over });
    }
    for (const [band, w] of wide) out.push({ id: `${o.id}|${priceKey(band)}`, key: priceKey(band), of: w.of, by: w.by, at: w.at, choice: w.choice, first: 'pass', ref, good: null, costInr: 0, overInr: w.over });
  }
  return out;
}

// ---------- agents' proposals ----------
export const agentKey = (p: Pick<BookedProposal, 'duty' | 'action'>, who = '*') => `agent|${p.duty}:${p.action}|${who}`;
export interface WhoFor {
  ships: ReadonlyMap<string, ShipmentState>;
  invoices: ReadonlyMap<string, InvoiceState>;
}
/** The carrier or client a proposal is about, or null when it is about neither. */
export function whoFor(p: BookedProposal, x: WhoFor): string | null {
  if (p.target.kind === 'invoice') return x.invoices.get(p.target.id)?.partyId ?? null;
  const s = p.params?.subject as { partyId?: unknown } | undefined;
  if (typeof s?.partyId === 'string') return s.partyId;
  return (p.target.shipmentId && x.ships.get(p.target.shipmentId)?.plan.clientId) || null;
}
const ANSWER: Record<'approved' | 'changed' | 'refused', Choice> = { approved: 'agree', changed: 'change', refused: 'refuse' };
export function agentCases(book: Pick<AgentBook, 'proposals'>, x: WhoFor): DecisionCase[] {
  const out: DecisionCase[] = [];
  for (const p of book.proposals.values()) {
    if (!p.decided || p.shadow || !human(p.decided.by)) continue;
    const who = whoFor(p, x);
    const c = { of: who ?? '*', by: p.decided.by, at: p.decided.at, choice: ANSWER[p.decided.decision], first: 'agree' as const, ref: p.target.ref, good: null, costInr: 0 };
    if (!c.choice) continue;
    for (const key of [...(who ? [agentKey(p, who)] : []), agentKey(p)]) out.push({ id: `${p.id}|${key}`, key, ...c });
  }
  return out;
}

/** Steps that ask for money back or answer for it. Moving one down would make paying too much the easy way. */
const MONEY_BACK = new Set(['dispute', 'question', 'follow', 'accept', 'counter', 'settle', 'chase']);
export const BID_CLOSE_H = 24;
export const DUE_SOON_D = 7;
export interface UrgencyCtx extends WhoFor {
  now: number;
  exceptions: readonly ExceptionState[];
  offers: ReadonlyMap<string, Pick<SpotOfferState, 'closesAt'>>;
  /** payment terms per carrier, days */
  terms: Record<string, number>;
}
/** Why a proposal keeps its place whatever the person usually does, or null when it can wait. Not knowing is a reason to keep it. */
export function keepsPlace(p: BookedProposal, x: UrgencyCtx): string | null {
  const i = p.target.kind === 'invoice' ? x.invoices.get(p.target.id) : undefined;
  const about = new Set([p.target.shipmentId, ...(i?.matches.map((m) => m.shipmentId) ?? [])].filter(Boolean));
  if (p.target.kind === 'exception' || x.exceptions.some((e) => (e.state === 'open' || e.state === 'acknowledged') && about.has(e.shipmentId))) return 'it is about an open exception';
  if (p.duty === 'finance.audit' && MONEY_BACK.has(p.action)) return 'it is about money owed back';
  if (p.target.kind === 'invoice') {
    if (!i) return 'its due date is not known';
    const left = i.date + (x.terms[i.partyId] ?? DEFAULT_TERMS.carrier) * D - x.now;
    return left < 0 ? 'it is past its due date' : left < DUE_SOON_D * D ? 'it is due soon' : null;
  }
  if (p.target.kind === 'bid') {
    const s = p.params?.subject as { offerId?: string } | undefined;
    const o = s?.offerId ? x.offers.get(s.offerId) : undefined;
    return !o ? 'its closing time is not known' : o.closesAt - x.now < BID_CLOSE_H * H ? 'it closes soon' : null;
  }
  if (p.target.kind === 'intake') return p.target.shipmentId && x.ships.has(p.target.shipmentId) ? null : 'its shipment is not known';
  return 'its deadline is not known';
}
/** The list with some proposals moved to the end of those that can wait. Every other one stays exactly where it was. */
export function listedLast<T extends { id: string }>(list: readonly T[], last: ReadonlySet<string>, keep: (p: T) => boolean): T[] {
  const calm = list.filter((p) => !keep(p));
  const next = [...calm.filter((p) => !last.has(p.id)), ...calm.filter((p) => last.has(p.id))];
  let i = 0;
  return list.map((p) => (keep(p) ? p : next[i++]));
}
