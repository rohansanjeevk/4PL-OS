// Spend and category management (#725): categories add up to approved spend, Kraljic positioning with a
// reasoned override, the sourcing calendar, and negotiated savings against realised savings from invoices —
// with recoveries never read into either figure.
import { ok, done } from './_ok';
import {
  categoryOf, categoryRows, projectCategoryRisk, sourcingCalendar, spendByClient, tenderSavings,
} from '../../src/kernel/category';
import type { SpendLine } from '../../src/kernel/spend';
import type { CardState } from '../../src/kernel/audit';
import type { RfqState } from '../../src/kernel/rfq';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { categoryCard } from '../../src/kernel/processhub';
import { TRACKS } from '../../src/kernel/lessons/index';

const D = 864e5;
const NOW = Date.UTC(2026, 11, 22);
const line = (p: Partial<SpendLine>): SpendLine => ({
  invoiceId: 'inv1', invoiceNumber: 'INV-1', carrier: 'MAERSK', code: 'BASE', description: 'Base freight',
  month: '2026-12', date: NOW - 30 * D, sid: 's1', lane: 'INNSA→NLRTM', mode: 'ocean', inr: 100_000,
  leak: null, leakInr: 0, ...p,
});
const ship = (id: string, clientId: string) => ({ id, plan: { clientId } }) as unknown as ShipmentState;
const ships = new Map([['s1', ship('s1', 'client-a')], ['s2', ship('s2', 'client-b')], ['s3', ship('s3', 'client-a')]]);

// category mapping
ok('ocean base freight is ocean freight', categoryOf(line({})) === 'ocean-freight');
ok('fuel follows its mode', categoryOf(line({ code: 'FUEL', mode: 'road' })) === 'road-freight');
ok('demurrage is its own category', categoryOf(line({ code: 'DEMURRAGE' })) === 'demurrage-detention');
ok('tax is passed through, not sourced', categoryOf(line({ code: 'TAX' })) === 'tax');
ok('unmatched other charges are other', categoryOf(line({ code: 'OTHER', mode: 'not matched' })) === 'other');

const lines: SpendLine[] = [
  line({ inr: 600_000, carrier: 'MAERSK' }),
  line({ inr: 200_000, carrier: 'CMA', sid: 's2' }),
  line({ code: 'DEMURRAGE', inr: 50_000, leak: 'no contract basis', leakInr: 50_000 }),
  line({ code: 'BASE', mode: 'road', lane: 'INBOM→INPNQ', carrier: 'VRL', inr: 100_000, sid: 's3' }),
  line({ code: 'TAX', inr: 50_000 }),
];
const rows = categoryRows(lines, ships, new Map());
ok('categories add up to approved spend exactly', rows.reduce((a, r) => a + r.inr, 0) === 1_000_000);
ok('shares add up to one', Math.abs(rows.reduce((a, r) => a + r.share, 0) - 1) < 1e-9);
const ocean = rows.find((r) => r.id === 'ocean-freight')!;
ok('ocean spend, carriers and concentration', ocean.inr === 800_000 && ocean.carriers === 2 && Math.abs(ocean.topCarrierShare - 0.75) < 1e-9);
ok('ocean counts its clients', ocean.clients === 2);
ok('derived risk weights concentration, few carriers and leakage',
  Math.abs(ocean.riskDerived - (0.5 * 0.75 + 0.3 * (1 - 2 / 5) + 0)) < 1e-9);
const dem = rows.find((r) => r.id === 'demurrage-detention')!;
ok('a small single-carrier leaking category is a bottleneck', dem.quadrant === 'bottleneck' && dem.risk >= 0.5);
ok('every quadrant carries a strategy', rows.every((r) => r.strategy.length > 20));

// a reasoned override wins; an unreasoned or out-of-range one is ignored; null restores the derived risk
const ev = (body: object, at: number, actor = 'alice'): KernelEvent =>
  ({ id: `e${at}`, aggregateId: '_category', shipmentId: '_category', occurredAt: at, recordedAt: at, source: 'manual', actor, ...body } as KernelEvent);
let overrides = projectCategoryRisk([
  ev({ type: 'CATEGORY_RISK_SET', category: 'ocean-freight', risk: 0.9, reason: 'Only two lines call this port.' }, 1),
  ev({ type: 'CATEGORY_RISK_SET', category: 'road-freight', risk: 0.9, reason: ' ' }, 2),
  ev({ type: 'CATEGORY_RISK_SET', category: 'tax', risk: 1.5, reason: 'Too much.' }, 3),
]);
ok('a reasoned override stands with its author', overrides.get('ocean-freight')?.risk === 0.9 && overrides.get('ocean-freight')?.by === 'alice');
ok('an override without a reason is ignored', !overrides.has('road-freight'));
ok('an out-of-range override is ignored', !overrides.has('tax'));
const withOverride = categoryRows(lines, ships, overrides).find((r) => r.id === 'ocean-freight')!;
ok('the override moves the category and the derived figure stays beside it',
  withOverride.risk === 0.9 && withOverride.riskDerived === ocean.riskDerived && withOverride.quadrant === 'strategic');
overrides = projectCategoryRisk([
  ev({ type: 'CATEGORY_RISK_SET', category: 'ocean-freight', risk: 0.9, reason: 'Only two lines call this port.' }, 1),
  ev({ type: 'CATEGORY_RISK_SET', category: 'ocean-freight', risk: null, reason: 'A third line now calls.' }, 2),
]);
ok('clearing an override restores the derived risk', !overrides.has('ocean-freight'));

// spend by client adds up too, unmatched kept apart
const byClient = spendByClient([...lines, line({ sid: undefined, lane: 'not matched', mode: 'not matched', inr: 25_000 })], ships);
ok('spend by client adds up to the same total', byClient.reduce((a, c) => a + c.inr, 0) === 1_025_000);
ok('unmatched spend is its own client row', byClient.some((c) => c.clientId === 'not matched' && c.inr === 25_000));

// sourcing calendar
const card = (p: Partial<CardState>): CardState => ({
  id: 'rc:MAERSK:INNSA:NLRTM', version: 1, partyId: 'MAERSK', from: 'INNSA', to: 'NLRTM', mode: 'ocean',
  ccy: 'INR', basis: 'container', base: { '40HC': 100_000 }, charges: [], validFrom: NOW - 300 * D,
  validTo: NOW + 30 * D, publishedBy: 'alice', publishedAt: NOW - 300 * D, history: [], ...p,
} as CardState);
const cal = sourcingCalendar(
  [
    card({}), // ocean, ends in 30 days: tender-by was 60 days before the end, so overdue
    card({ id: 'rc:VRL:INBOM:INPNQ', partyId: 'VRL', from: 'INBOM', to: 'INPNQ', mode: 'road', basis: 'trip', validTo: NOW + 200 * D }),
    card({ id: 'rc:OLD:INMAA:AEJEA', partyId: 'OLD', from: 'INMAA', to: 'AEJEA', validFrom: NOW - 400 * D, validTo: NOW - 10 * D }),
  ],
  [],
  [...lines, line({ lane: 'INMAA→AEJEA', inr: 10_000 }), line({ lane: 'INDEL→INBLR', mode: 'air', code: 'BASE', inr: 20_000 })],
  NOW,
);
ok('an ocean card ending in 30 days is tender overdue', cal.find((c) => c.lane === 'INNSA→NLRTM')?.status === 'overdue');
ok('a road card ending in 200 days is planned, tender-by 45 days before the end',
  cal.find((c) => c.lane === 'INBOM→INPNQ')?.status === 'planned' &&
  cal.find((c) => c.lane === 'INBOM→INPNQ')?.tenderBy === NOW + 155 * D);
ok('spend on an expired card is no contract in force', cal.find((c) => c.lane === 'INMAA→AEJEA')?.status === 'no-contract');
ok('spend with no card at all is no contract in force', cal.find((c) => c.lane === 'INDEL→INBLR')?.status === 'no-contract');
ok('the calendar is soonest first', cal.every((c, i) => i === 0 || cal[i - 1].tenderBy <= c.tenderBy));

// negotiated against realised savings
const awardAt = NOW - 60 * D;
const rfq = {
  id: 'rfq1', title: 'Ocean tender 2026', dueAt: awardAt - 10 * D, lateCostPerDayInr: 5000, maxShare: 0.7,
  lanes: [{ key: 'ocean|INNSA|NLRTM', mode: 'ocean', from: 'INNSA', to: 'NLRTM', volume: 10, units: 1, basis: 'container', equipment: '40HC' }],
  openedBy: 'alice', openedAt: awardAt - 40 * D, status: 'awarded',
  bids: [
    { id: 'b1', rfqId: 'rfq1', partyId: 'MAERSK', laneKey: 'ocean|INNSA|NLRTM', ccy: 'INR', rate: 90_000, capacity: 10, validTo: NOW + 300 * D, via: 'manual', by: 'alice', at: awardAt - 5 * D, revisions: 0 },
    { id: 'b2', rfqId: 'rfq1', partyId: 'CMA', laneKey: 'ocean|INNSA|NLRTM', ccy: 'INR', rate: 110_000, capacity: 10, validTo: NOW + 300 * D, via: 'manual', by: 'alice', at: awardAt - 5 * D, revisions: 0 },
  ],
  award: { awards: [{ laneKey: 'ocean|INNSA|NLRTM', partyId: 'MAERSK', bidId: 'b1', share: 1 }], by: 'alice', at: awardAt },
} as unknown as RfqState;
const cards = new Map<string, CardState>([
  ['rc:MAERSK:INNSA:NLRTM', card({
    version: 2, base: { '40HC': 90_000 }, validFrom: awardAt, validTo: NOW + 300 * D, publishedAt: awardAt,
    versions: [
      { ...card({}), version: 1, base: { '40HC': 100_000 }, publishedBy: 'alice', publishedAt: NOW - 300 * D },
      { ...card({}), version: 2, base: { '40HC': 90_000 }, publishedBy: 'alice', publishedAt: awardAt },
    ],
  })],
]);
const savingLines: SpendLine[] = [
  line({ date: awardAt - 20 * D, inr: 100_000, sid: 's1' }),
  line({ date: awardAt - 10 * D, inr: 100_000, sid: 's2' }),
  line({ date: awardAt + 20 * D, inr: 92_000, sid: 's3' }),
  line({ date: awardAt + 30 * D, inr: 92_000, sid: 's1' }),
  // a recovery-shaped line (demurrage, after) must not move realised savings
  line({ date: awardAt + 30 * D, code: 'DEMURRAGE', inr: 500_000, sid: 's1' }),
];
const savings = tenderSavings([rfq], cards, savingLines);
ok('one saving row per awarded share', savings.length === 1);
ok('the baseline is the previous card where one exists', savings[0].baselineKind === 'previous-card' && savings[0].baselineInr === 100_000);
ok('negotiated saving is rate gap × volume × a year', savings[0].negotiatedAnnualInr === 10_000 * 10 * 12);
ok('realised saving is per-shipment base freight before against after, from invoices',
  savings[0].realisedInr === (100_000 - 92_000) * 2 && savings[0].shipmentsBefore === 2 && savings[0].shipmentsAfter === 2);
const noPrior = tenderSavings([rfq], new Map(), savingLines);
ok('with no previous card the baseline is the bid average, labelled',
  noPrior[0].baselineKind === 'bid-average' && noPrior[0].baselineInr === 100_000);
ok('no invoiced shipments after the award means realised is not yet, not zero',
  tenderSavings([rfq], cards, savingLines.slice(0, 2))[0].realisedInr === null);

// processes hub card and Academy lessons (owner rule)
const hub = categoryCard('3 categories', false);
ok('the hub card names its issue, route and Academy track', hub.issue === 725 && hub.route === 'analytics' && hub.academyTrack === 'money' && hub.stages.length >= 4);
const money = TRACKS.find((t) => t.id === 'money');
ok('the money track teaches Kraljic and savings',
  !!money?.lessons.some((l) => l.id === 'money-kraljic') && !!money?.lessons.some((l) => l.id === 'money-savings'));

done();
