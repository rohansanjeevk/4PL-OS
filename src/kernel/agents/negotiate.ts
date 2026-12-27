// The Carrier desk's counter-offers as a duty (#1185, #1181): which open bids are worth asking about. The judgement, the limits and
// the gate are in ../negotiation.ts. A person starts every negotiation, since it contacts a carrier; this only proposes it.
import type { KernelEvent } from '../types';
import { bookingCtxOf, type BookingCtx } from '../bookingagent';
import { negotiationTerms, nextMove, openBids, openNegotiation, projectNegotiations, rateText, type Subject } from '../negotiation';
import { projectSpot } from '../spot';
import { projectRfqs } from '../rfq';
import { PARTY } from '../ref';
import { effectId, factsKey, type AgentFacts, type Draft, type DutyModule, type Json } from './contract';

const ctxOf = (f: AgentFacts, now: number): BookingCtx => f.once(`carrier:ctx:${now}`, () => bookingCtxOf(f.events as KernelEvent[], now));
const bookOf = (f: AgentFacts) => f.once('carrier:negotiations', () => projectNegotiations(f.events));

export const negotiate: DutyModule = {
  id: 'carrier.negotiate',
  propose(f, now) {
    if (f.workspace !== 'sandbox') return [];
    const ctx = ctxOf(f, now);
    return openBids(ctx).flatMap((s): Draft[] => {
      const { terms: t, no } = negotiationTerms(s, ctx, bookOf(f));
      if (!t || no.length) return [];
      const m = nextMove(t, t.first, null, 1);
      const who = PARTY[s.partyId]?.name ?? s.partyId;
      return [
        {
          action: 'negotiate',
          target: { kind: 'bid', id: t.id, ref: t.ref },
          key: factsKey(t.bidId, t.first, t.floor, t.ceiling, t.limits.rounds, t.counter.stepPct, t.counter.maxPct),
          title: `Ask ${who} for a better price on ${t.ref}`.slice(0, 200),
          reason: `The bid is ${rateText(t.first, t.ccy)} per ${t.unit} against a target of ${rateText(t.target.mid, t.ccy)}. The first counter-offer would be ${rateText(m.rate, t.ccy)}.`,
          evidence: [
            { text: `${who} bid ${rateText(t.first, t.ccy)} per ${t.unit}`, source: t.bidId },
            ...[t.target, ...t.others].map((r) => ({ text: `${r.label}: median ${rateText(r.mid, t.ccy)}, range ${rateText(r.lo, t.ccy)} to ${rateText(r.hi, t.ccy)}, ${r.n} price${r.n === 1 ? '' : 's'}`, source: t.bidId })),
          ],
          moneyInr: 0, // asking costs nothing; an award is another step, with its own limits
          contacts: 'carrier',
          params: { subject: s as unknown as Json },
        },
      ];
    });
  },
  effects: (p, f, by) => openNegotiation(p.params?.subject as unknown as Subject, { ...ctxOf(f, by.at), me: by.actor }).map((e, i) => ({ ...e, id: effectId(p, i) })),
  compare(p, f) {
    if (bookOf(f).all.has(p.target.id)) return { agreed: true, did: 'Asked for a better price' };
    const s = p.params?.subject as unknown as Subject;
    const open = s.kind === 'spot' ? projectSpot(f.events as KernelEvent[]).offers.get(s.offerId)?.status === 'open' : projectRfqs(f.events as KernelEvent[]).get(s.rfqId)?.status === 'open';
    return open ? null : { agreed: false, did: s.kind === 'spot' ? 'Closed the offer without asking' : 'Closed the tender without asking' };
  },
  outcome(p, f) {
    const n = bookOf(f).all.get(p.target.id);
    if (!n || n.status === 'open') return null;
    const good = n.status === 'settled' && n.ask < n.first;
    return { good, why: good ? `Settled ${rateText(n.first - n.ask, n.ccy)} below the first bid.` : n.status === 'settled' ? 'The price did not move.' : 'It went to a person.' };
  },
};
