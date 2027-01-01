import { ok, done } from './_ok';
import { PRACTICE_SPOT_CEILING_DEFINITION, practiceSpotCeiling } from '../../src/kernel/metrics';
import { projectSpot, type SpotOffer } from '../../src/kernel/spot';
import type { KernelEvent } from '../../src/kernel/types';

const now = 1_000_000;
const offer: SpotOffer = { id: 'o', loadId: 'load', legSeq: 1, partyIds: ['A', 'B', 'C', 'D'], closesAt: now + 100, ceilingInr: 200 };
let n = 0;
const ev = (data: object, at: number): KernelEvent => ({ id: `e${n++}`, aggregateId: '_spot', shipmentId: '_spot', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u', ...data }) as KernelEvent;
const bid = (partyId: string, rateInr: number, via: 'sample' | 'manual' = 'sample') => ({ id: `b-${partyId}`, offerId: 'o', partyId, rate: rateInr, ccy: 'INR' as const, rateInr, via });
const state = projectSpot([ev({ type: 'SPOT_OFFERED', offer }, now - 100), ev({ type: 'SPOT_BID', bid: bid('A', 100) }, now - 5), ev({ type: 'SPOT_BID', bid: bid('B', 200) }, now), ev({ type: 'SPOT_BID', bid: bid('C', 300) }, now), ev({ type: 'SPOT_BID', bid: bid('D', 1, 'manual') }, now)]).offers.get('o')!;
const load = { id: 'load', simulated: true };
const result = practiceSpotCeiling(state, load, now, true, '4pl', true)!;
ok('the recorded ceiling includes equality and counts only current sample bids', result.count === 3 && result.atOrBelow === 2);
ok('a missing or invalid ceiling yields no comparison rather than a guessed ceiling', practiceSpotCeiling({ ...state, ceilingInr: undefined }, load, now, true, '4pl', true)?.atOrBelow === null && practiceSpotCeiling({ ...state, ceilingInr: NaN }, load, now, true, '4pl', true)?.atOrBelow === null && practiceSpotCeiling({ ...state, ceilingInr: 0 }, load, now, true, '4pl', true)?.atOrBelow === null);
ok('no sample bids yields an explicit zero compared, not a market or eligibility claim', practiceSpotCeiling({ ...state, bids: [] }, load, now, true, '4pl', true)?.count === 0 && PRACTICE_SPOT_CEILING_DEFINITION.internal && PRACTICE_SPOT_CEILING_DEFINITION.definition.includes('does not establish award eligibility'));
ok('shipper, users without cost access, live mode and real or unrelated loads cannot expose the comparison', practiceSpotCeiling(state, load, now, true, 'shipper', true) === null && practiceSpotCeiling(state, load, now, true, '4pl', false) === null && practiceSpotCeiling(state, load, now, false, '4pl', true) === null && practiceSpotCeiling(state, { ...load, simulated: false }, now, true, '4pl', true) === null && practiceSpotCeiling(state, { ...load, id: 'other' }, now, true, '4pl', true) === null);
ok('future bids and invalid clocks cannot enter the comparison', practiceSpotCeiling({ ...state, bids: state.bids.map((b) => ({ ...b, at: now + 1 })) }, load, now, true, '4pl', true)?.count === 0 && practiceSpotCeiling(state, load, NaN, true, '4pl', true) === null);
done();
