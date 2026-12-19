import { analyseLane, checkHighlights, counterRate } from '../../src/kernel/tenderanalysis';
import { DEFAULT_COUNTER, projectRfqs, rankLane, type BidState, type Rfq, type RfqLane } from '../../src/kernel/rfq';
import { roleFor } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';
import { done, ok } from './_ok';

const lane: RfqLane = { key: 'road|A|B', mode: 'road', from: 'A', to: 'B', volume: 10, units: 2, basis: 'trip', equipment: 'truck' };
const rfq: Rfq = { id: 'r', title: 'Test', lanes: [lane], dueAt: 10, maxShare: 0.7, lateCostPerDayInr: 100 };
const bid = (id: string, rate: number): BidState => ({
  id, partyId: id, rfqId: rfq.id, laneKey: lane.key, ccy: 'INR', rate, capacity: 6,
  validTo: 100, via: 'manual', by: 'buyer', at: 1, revisions: 0,
});
const ranked = rankLane(rfq, lane, [bid('Slow', 100), bid('Fast', 104)], id => ({
  partyId: id, basis: 'lane', n: 10, pLate: id === 'Slow' ? 0.1 : 0, late: id === 'Slow' ? 1 : 0, lo: 0, hi: 0.4, daysWhenLate: 1,
}), new Map());
const rule = analyseLane(ranked, id => id, DEFAULT_COUNTER, 5);
const summary = rule.facts.join(' ');
ok('ranking drives the suggested split and service trade-off', summary.includes('Fast 60%') && summary.includes('Slow 40%') && summary.includes('costs more up front'));
ok('close costs are called out and missing emissions stay unknown', summary.includes('Within 5%') && summary.includes('emissions unavailable'));
ok('draft for higher price only, no competitor disclosed', rule.drafts.length === 1 && rule.drafts[0].text.includes('INR 101.92') && !rule.drafts[0].text.includes('Slow'));
ok('expiry blocks drafts', !analyseLane(ranked, id => id, DEFAULT_COUNTER, 101).drafts.length);
ok('shipment floor converted to bid units', analyseLane(ranked, id => id, DEFAULT_COUNTER, 5, { shouldCostInr: 207 }).drafts[0].text.includes('103.50'));
ok('request beyond maximum is clamped', counterRate(100, DEFAULT_COUNTER, 0, 99) === 95);
ok('rounding cannot cross floor', counterRate(100, DEFAULT_COUNTER, 99.991) === null);
ok('no draft for disabled or invalid limits', counterRate(100, { stepPct: 0, maxPct: 0 }) === null && counterRate(100, { stepPct: 10, maxPct: 5 }) === null);
const benchmark = analyseLane(ranked, id => id, DEFAULT_COUNTER, 5, { marketInr: 198 });
ok('available benchmark is shown and can justify a counter', benchmark.facts.some(line => line.includes('market ₹198')) && benchmark.drafts.some(d => d.text.includes('comparable market rate')));
const quote = rule.facts[0];
const checked = checkHighlights([quote, quote, quote.replace('60%', '90%'), quote.replace('Fast', 'Slow'), 5], rule.facts);
ok('only unique verbatim facts survive, including correct figure attribution', checked.length === 1 && checked[0] === quote);
ok('malformed reply leaves rule analysis intact', !checkHighlights(null, rule.facts).length && rule.facts[0] === quote);
ok('only admins set counter limits', roleFor('RFQ_COUNTER_LIMITS_SET') === 'admin');
const events = [{ type: 'RFQ_OPENED', rfq }, { type: 'RFQ_COUNTER_LIMITS_SET', rfqId: rfq.id, limits: { stepPct: 1, maxPct: 3 } },
  { type: 'RFQ_COUNTER_LIMITS_SET', rfqId: rfq.id, limits: { stepPct: 1, maxPct: 101 } }] as KernelEvent[];
ok('replay retains the last valid limits', projectRfqs(events).get('r')?.counterLimits?.stepPct === 1 && projectRfqs(events).get('r')?.counterLimits?.maxPct === 3);
const unexpectedTerms = { ...rfq, counterLimits: { stepPct: 50, maxPct: 80 } };
const opening: KernelEvent = {
  type: 'RFQ_OPENED', rfq: unexpectedTerms, source: 'manual', actor: 'buyer',
  id: 'opening', aggregateId: '_rfq:r', shipmentId: '_rfq', occurredAt: 1, recordedAt: 1,
};
ok('opening data cannot set admin limits', projectRfqs([opening]).get('r')?.counterLimits == null);
const card: import('../../src/kernel/audit').CardState = {
  id: 'rc:Slow:A:B', mode: 'road', partyId: 'Slow', from: 'A', to: 'B', basis: 'trip', ccy: 'INR',
  base: { '*': 80 }, version: 1, validFrom: 2, validTo: 8, charges: [], publishedAt: 1, publishedBy: 'admin', history: [],
};
const compare = (at: number, changes: Partial<typeof card> = {}) =>
  rankLane(rfq, lane, [bid('Slow', 100)], () => ranked.rows[0].perf, new Map([[card.id, { ...card, ...changes }]]), at).rows[0].currentInr;
ok('active matching contract is compared per shipment', compare(5) === 160);
ok('expired or future contracts are omitted', compare(1) === null && compare(9) === null);
ok('incompatible transport modes and rate units are omitted', compare(5, { mode: 'air' }) === null && compare(5, { basis: 'kg' }) === null);
done();
