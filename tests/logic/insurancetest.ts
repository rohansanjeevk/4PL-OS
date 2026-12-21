// Cargo insurance through a licensed partner (#514): live refuses everything (no partner), the lane record and its
// range, the simulated quote and its stated basis, acceptance, the claim pack, commission from the statement only.
import { ok, done } from './_ok';
import {
  NO_LIVE_PARTNER,
  SIM_PARTNER,
  bindEvent,
  claimEvent,
  commissionEvent,
  laneRecord,
  partnerFor,
  projectInsurance,
  quoteEvent,
  requestErrors,
  type QuoteRequest,
} from '../../src/kernel/insurance';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import { allows } from '../../src/kernel/roles';
import type { ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.parse('2026-12-20T06:00:00Z');
const ship = (id: string, delivered: boolean, from = 'DEL-W', to = 'BOM-W', mode: 'road' | 'ocean' = 'road') => ({ id, plan: { origin: from, destination: to }, legs: [{ mode }], actualDelivery: delivered ? now - D : undefined }) as unknown as ShipmentState;
const ships = [...Array.from({ length: 20 }, (_, i) => ship(`s${i}`, true)), ship('open', false), ship('other', true, 'DEL-W', 'MAA-W')];
const claims = [{ shipmentId: 's1', kind: 'damage' as const }, { shipmentId: 's2', kind: 'shortage' as const }, { shipmentId: 's3', kind: 'delay' as const }];

const lane = laneRecord(ships, claims, 'DEL-W', 'BOM-W', 'road');
ok('the lane record counts delivered shipments on the lane and mode only', lane.delivered === 20, JSON.stringify(lane));
ok('delay claims do not count against the lane', lane.withClaim === 2);
ok('the claim rate has a range', lane.lo < 0.1 && lane.hi > 0.1 && lane.hi < 0.4, JSON.stringify(lane));

ok('live has no partner', partnerFor(false) === null && partnerFor(true) === SIM_PARTNER);
const r: QuoteRequest = { shipmentId: 'open', valueInr: 10_00_000, goods: 'electronics', from: 'DEL-W', to: 'BOM-W', mode: 'road' };
let refused = '';
try {
  quoteEvent(false, r, lane, now);
} catch (e) {
  refused = (e as Error).message;
}
ok('a quote in the live workspace is refused, saying why', refused === NO_LIVE_PARTNER && /IRDAI/.test(refused));
ok('a cargo value out of range is refused', requestErrors({ ...r, valueInr: 10 }).length === 1 && requestErrors(r).length === 0);

const q = quoteEvent(true, r, lane, now);
ok('the quote is priced on the goods, mode and the lane record', q.quote.premiumInr > 0 && q.quote.ratePct > 0.25 && /2 damage or shortage claims in 20 delivered shipments/.test(q.quote.basis), q.quote.basis);
ok('the quote says it is an estimate by the practice partner and is simulated', /estimate/.test(q.quote.basis) && q.quote.simulated);
const thin = SIM_PARTNER.quote(r, { delivered: 2, withClaim: 0, lo: 0, hi: 0.6 }, now);
ok('a lane with too few shipments gets a fixed loading, said in words', /fewer than 5/.test(thin.basis));
const riskier = SIM_PARTNER.quote(r, { delivered: 50, withClaim: 10, lo: 0.1, hi: 0.33 }, now);
ok('a worse lane record costs more', riskier.premiumInr > q.quote.premiumInr);
ok('the minimum premium holds for small values', SIM_PARTNER.quote({ ...r, valueInr: 1000 }, lane, now).premiumInr === 250);

const ev = <T extends { type: string }>(e: T, at = now) => ({ ...e, recordedAt: at });
let st = projectInsurance([ev(q)]).byShipment.get('open');
const b = bindEvent(true, st, q.quote.id, now + 1);
ok('accepting gives a policy with the cover and premium of the quote', b.policy.coverInr === q.quote.valueInr && b.policy.premiumInr === q.quote.premiumInr && b.policy.number.startsWith('PRAC-'));
let expired = '';
try {
  bindEvent(true, st, q.quote.id, now + 4 * D);
} catch (e) {
  expired = (e as Error).message;
}
ok('an expired quote cannot be accepted', /expired/.test(expired));
st = projectInsurance([ev(q), ev(b)]).byShipment.get('open');
let twice = '';
try {
  bindEvent(true, st, q.quote.id, now + 2);
} catch (e) {
  twice = (e as Error).message;
}
ok('a shipment cannot be covered twice', /already covered/.test(twice));
ok('a policy for a quote that is not on the shipment is ignored', !projectInsurance([ev({ ...b, policy: { ...b.policy, quoteId: 'iq_other' } })]).byShipment.get('open')?.policy);

const claim = { id: 'clm1', shipmentId: 'open', kind: 'damage' as const, amountInr: 50_00_000 };
const c = claimEvent(true, st, claim, [{ at: now, what: 'Proof of delivery received' }], now + 3);
ok('the claim pack carries the policy, the evidence and the partner reference', c.policyNumber === b.policy.number && c.evidence.length === 1 && c.ackRef.startsWith('PRAC-CLM-'));
ok('the claim is capped at the cover', c.amountInr === b.policy.coverInr);
const thr = (f: () => unknown) => {
  try {
    f();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
// k.record refuses a payload field that every event already carries (#514: shipmentId was refused in the browser)
const RESERVED = ['id', 'aggregateId', 'shipmentId', 'occurredAt', 'recordedAt', 'source', 'actor', 'ws'];
ok('no insurance event carries a field the kernel reserves', [q, b, c].every((e) => !RESERVED.some((f) => f in e)), JSON.stringify(Object.keys(q)));
ok('a delay claim is not cargo insurance', /not delay/.test(thr(() => claimEvent(true, st, { ...claim, kind: 'delay' }, [], now))));
ok('no policy, no claim', /no policy/.test(thr(() => claimEvent(true, undefined, claim, [], now))));
const st2 = projectInsurance([ev(q), ev(b), ev(c)]).byShipment.get('open');
ok('a claim is sent once', st2?.claims.length === 1 && /already been sent/.test(thr(() => claimEvent(true, st2, claim, [], now))));
ok('live cannot send a claim either', thr(() => claimEvent(false, st2, { ...claim, id: 'clm2' }, [], now)) === NO_LIVE_PARTNER);

const cm = commissionEvent(true, [b.policy], now);
ok('commission comes from the partner statement', cm.lines.length === 1 && cm.lines[0].policyNumber === b.policy.number && cm.statementRef.startsWith('PRAC-STMT-'));
const led = projectInsurance([ev(q), ev(b), ev(cm), ev(cm, now + 5)]);
ok('a statement is recorded once', led.commission.length === 1 && led.commission[0].totalInr === cm.lines[0].commissionInr);
ok('no insurance event reaches the client portal', !(PORTAL_EVENT_TYPES as readonly string[]).some((t) => t.startsWith('INSURANCE_')));
ok('contributors may practise insurance', allows('contributor', 'INSURANCE_QUOTED') && allows('contributor', 'INSURANCE_BOUND'));

done();
