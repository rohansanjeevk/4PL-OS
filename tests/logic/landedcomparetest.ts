// Landed cost comparison (#499): options for one item costed to the buyer's site, checked against landed.ts
// (the same duty formula, insurance share and border split), the incoterm deciding who pays what, freight only
// from a source that prices every leg, holding on stated assumptions, and the cheapest found.
import { ok, done } from './_ok';
import { compareLanded, freightQuotes, type LandedOption, type OrderInputs } from '../../src/kernel/landedcompare';
import { landedCost, sampleDutyTable, INSURANCE_SHARE, dutyOn } from '../../src/kernel/landed';
import { SAMPLE_CARD_SOURCE, conv } from '../../src/kernel/audit';
import { DEFAULT_MARKET } from '../../src/kernel/market';
import type { Lane } from '../../src/kernel/lanes';
import type { LaneHistory } from '../../src/kernel/lanecost';

const now = Date.UTC(2026, 11, 1);
const D = 864e5;
const LANES: Lane[] = [
  { id: 'CN', label: 'CN', legs: [{ mode: 'ocean', from: 'CNSHA', to: 'INNSA', transitH: 360, customs: true }, { mode: 'road', from: 'INNSA', to: 'BHW', transitH: 6 }] },
  { id: 'AE', label: 'AE', legs: [{ mode: 'ocean', from: 'AEJEA', to: 'INMUN', transitH: 120, customs: true }, { mode: 'road', from: 'INMUN', to: 'GGN', transitH: 30 }] },
];
const card = (id: string, from: string, to: string, mode: string, basis: string, ccy: string, base: Record<string, number>, source?: string): any => ({ id, version: 1, partyId: `P-${id}`, from, to, mode, ccy, basis, base, charges: [], validFrom: now - 30 * D, validTo: now + 30 * D, history: [], ...(source ? { source } : {}) });
const cards = [
  card('a', 'CNSHA', 'INNSA', 'ocean', 'container', 'USD', { '40HC': 1500, '20GP': 900 }),
  card('a2', 'CNSHA', 'INNSA', 'ocean', 'container', 'USD', { '*': 1700 }),
  card('b', 'INNSA', 'BHW', 'road', 'trip', 'INR', { '*': 18000 }),
  card('c', 'AEJEA', 'INMUN', 'ocean', 'container', 'USD', { '*': 700 }, SAMPLE_CARD_SOURCE),
];
const fig = (from: string, to: string, unit: any, value: number, ccy: any) => ({ ref: 'r', source: 'Practice index', indexLane: '', from, to, value, ccy, unit, asOf: now - 2 * D, via: 'sample', by: 'x', at: now });
const series: any[] = [
  { key: '1', provider: 'log', source: 'Practice index', from: 'AEJEA', to: 'INMUN', unit: '40ft container', points: [fig('AEJEA', 'INMUN', '40ft container', 650, 'USD')], stale: false },
  { key: '2', provider: 'log', source: 'Practice index', from: 'INMUN', to: 'GGN', unit: 'trip', points: [fig('INMUN', 'GGN', 'trip', 52000, 'INR')], stale: false },
];
for (const s of series) s.latest = s.points[0];
const history: LaneHistory[] = [
  { id: 'CN>BHW', fromCountry: 'CN', to: 'BHW', shipments: 6, units: 0, dailyDemand: null, modes: [{ mode: 'ocean', origins: ['CNSHA'], shipments: 6, transitMeanD: 22.5, transitSdD: 1.8708286933869707, transitP10: 20.5, transitP50: 22.5, transitP90: 24.5, costPerShipmentInr: null, costP10: null, costP90: null, costPerUnitInr: null, priced: 0, unitsPerShipment: null, units: 0, unitsKnown: 0 }] },
];
const costInputs: any = { inputs: { trucks: {} }, tolls: new Map(), diesel: [], placeDiesel: [] };
const ctx = (over: Partial<Parameters<typeof compareLanded>[2]> = {}): Parameters<typeof compareLanded>[2] => ({
  cards,
  series,
  marketSettings: DEFAULT_MARKET,
  costInputs,
  now,
  lane: (id) => LANES.find((l) => l.id === id),
  planned: (id) => (id === 'AE' ? 7 * D : 0),
  history,
  duty: sampleDutyTable,
  live: false,
  ...over,
});
const order: OrderInputs = { qty: 1000, weightKg: 12000, holdingRatePct: 20, serviceLevelPct: 95, dailyUse: null };
const opt = (o: Partial<LandedOption>): LandedOption => ({ label: 'Shanghai supplier', laneId: 'CN', incoterm: 'FOB', unitPrice: 10, ccy: 'USD', hs: '84818090', preference: false, loads: 2, freight: 'contract', ...o });

// ---------- freight: the lowest card per leg, in the card's unit ----------
const fq = freightQuotes(LANES[0], opt({}), order, ctx(), 'IN');
const contract = fq.find((q) => q.source === 'contract')!;
const ocean = conv(1500, 'USD', 'INR') * 2;
ok('contract freight takes the lowest card on each leg, base rate × containers or trips', contract && Math.abs(contract.inr - (ocean + 18000 * 2)) < 1e-6, String(contract?.inr));
ok('the leg inside the country is kept out of the international part', Math.abs(contract.intlInr - ocean) < 1e-6 && contract.legs[1].domestic);
ok('no market source where a leg has no figure', !fq.some((q) => q.source === 'market'));
ok('should-cost is offered only on an all-road lane', !fq.some((q) => q.source === 'should-cost'));
const fqAE = freightQuotes(LANES[1], opt({ laneId: 'AE' }), order, ctx(), 'IN');
ok('contract is not offered where a leg has no card', !fqAE.some((q) => q.source === 'contract'));
const mkt = fqAE.find((q) => q.source === 'market')!;
ok('market freight prices each leg from its newest figure', mkt && Math.abs(mkt.inr - (conv(650, 'USD', 'INR') * 2 + 52000 * 2)) < 1e-6);
ok('practice market figures are flagged simulated', mkt.simulated && mkt.notes.some((n) => /practice/i.test(n)));

// ---------- one FOB option against landed.ts ----------
const fob = compareLanded([opt({}), opt({ label: 'Jebel Ali supplier', laneId: 'AE', freight: 'market' })], order, ctx());
const r = fob.results[0];
const goodsInr = conv(10 * 1000, 'USD', 'INR');
const ship: any = { plan: { origin: 'CNSHA', destination: 'BHW', clientId: 'x', refs: {} }, legs: [{ seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean' }, { seq: 2, from: 'INNSA', to: 'BHW', mode: 'road' }] };
const doc: any = { id: 'inv', name: 'inv', kind: 'INVOICE', sha256: '', by: 'rules', excerpt: '', fields: { value: { value: 'USD 10000.00', evidence: '' }, hsCodes: { value: '84818090', evidence: '' } } };
const l = landedCost(ship, [doc], (seq) => (seq === 1 ? ocean : 36000), sampleDutyTable, { live: false });
ok('the goods are the price × quantity in rupees', Math.abs(r.goodsInr! - goodsInr) < 1e-6 && Math.abs(l.goods!.inr - goodsInr) < 1e-6);
ok('insurance is landed.ts’s share', Math.abs(r.insuranceInr! - goodsInr * INSURANCE_SHARE) < 1e-6 && Math.abs(r.insuranceInr! - l.insuranceInr!) < 1e-6);
ok('the assessable value matches landed.ts (goods, international freight, insurance)', Math.abs(r.assessableInr! - l.assessableInr!) < 1e-6, `${r.assessableInr} vs ${l.assessableInr}`);
ok('duties match landed.ts', Math.abs(r.dutiesInr! - l.dutiesInr!) < 1e-6, `${r.dutiesInr} vs ${l.dutiesInr}`);
ok('landed = goods + freight paid + insurance + duties', Math.abs(r.landedInr! - (goodsInr + contract.inr + r.insuranceInr! + l.dutiesInr!)) < 1e-6);
ok('landed a unit is landed ÷ quantity', Math.abs(r.landedPerUnitInr! - r.landedInr! / 1000) < 1e-9);
ok('transit comes from delivered shipments, with its range', r.transit?.from === 'history' && r.transit.p10 === 20.5 && r.transit.p90 === 24.5);
ok('holding in transit = landed × rate × mean days ÷ 365', Math.abs(r.pipelineInr! - r.landedInr! * 0.2 * (22.5 / 365)) < 1e-6);
ok('a lane without history falls back to the planned time', fob.results[1].transit?.from === 'plan' && fob.results[1].transit.p50 === 7);
ok('without daily use there is no safety stock and the total is landed + transit holding', r.spreadInr === null && Math.abs(r.totalInr! - (r.landedInr! + r.pipelineInr!)) < 1e-6 && !fob.spreadCounted);
ok('the cheapest is the lowest total', fob.cheapest === (fob.results[0].totalInr! < fob.results[1].totalInr! ? 0 : 1));

// ---------- the incoterm decides who pays ----------
const terms = compareLanded([opt({ incoterm: 'CIF' }), opt({ incoterm: 'CFR' }), opt({ incoterm: 'DDP' }), opt({ incoterm: 'EXW' })], order, ctx());
const [cif, cfr, ddp, exw] = terms.results;
ok('CIF: no freight or insurance on top, assessable is the price', cif.freightPaidInr === 0 && cif.insuranceInr === 0 && Math.abs(cif.assessableInr! - goodsInr) < 1e-6);
ok('CFR: the buyer insures, freight is in the price', cfr.freightPaidInr === 0 && Math.abs(cfr.insuranceInr! - goodsInr * INSURANCE_SHARE) < 1e-6);
ok('DDP: duty is in the price, landed is the price', ddp.dutiesInr === 0 && Math.abs(ddp.landedInr! - goodsInr) < 1e-6);
ok('EXW: the buyer pays freight and insurance like FOB', Math.abs(exw.landedInr! - r.landedInr!) < 1e-6);
const dutyCif = dutyOn(goodsInr, { bcd: 0.075, sws: 0.1, igst: 0.18 }).totalInr;
ok('CIF duty is the formula on the price', Math.abs(cif.dutiesInr! - dutyCif) < 1e-6);

// ---------- trade agreements, only when claimed and available ----------
const pref = compareLanded([opt({ laneId: 'AE', freight: 'market', preference: true }), opt({ preference: true })], order, ctx());
ok('a claimed agreement lowers the basic duty where one applies', pref.results[0].rate?.bcd === 0.0375 && /CEPA/.test(pref.results[0].rate?.agreement ?? ''));
ok('no agreement for the origin: the normal rate, and the screen says so', pref.results[1].rate?.bcd === 0.075 && pref.results[1].notes.some((n) => /No trade agreement/.test(n)));

// ---------- freight that cannot be priced, entered quotes, live work ----------
const noFreight = compareLanded([opt({ laneId: 'AE', freight: 'contract' }), opt({ laneId: 'AE', freight: 'entered', enteredFreightInr: 150000 })], order, ctx());
ok('a source that cannot price every leg leaves no total, and says so', noFreight.results[0].landedInr === null && noFreight.results[0].notes.some((n) => /cannot price every leg/.test(n)));
ok('an entered freight quote is used whole', noFreight.results[1].freightPaidInr === 150000 && noFreight.cheapest === 1);
ok('a CIF option needs no freight source', compareLanded([opt({ laneId: 'AE', incoterm: 'CIF', freight: 'contract' }), opt({})], order, ctx()).results[0].landedInr != null);
const live = compareLanded([opt({}), opt({ incoterm: 'CIF' })], order, ctx({ live: true }));
ok('live: no duty from the sample table, so no landed total', live.results.every((x) => x.dutiesInr === null && x.landedInr === null) && live.results[0].notes.some((n) => /No duty table/.test(n)) && live.cheapest === null);
ok('sample rate cards are flagged simulated', freightQuotes(LANES[1], opt({ laneId: 'AE' }), order, ctx({ cards: [...cards, card('d', 'INMUN', 'GGN', 'road', 'trip', 'INR', { '*': 40000 })] }), 'IN').find((q) => q.source === 'contract')?.simulated === true);

// ---------- safety stock for the transit spread ----------
const withUse = compareLanded([opt({}), opt({ incoterm: 'CIF' })], { ...order, dailyUse: 50 }, ctx());
const w = withUse.results[0];
const z = 1.6448536269514722;
const ss = z * 50 * 1.8708286933869707;
const expect = ss * w.landedPerUnitInr! * 0.2 * (1000 / (50 * 365));
ok('the spread’s safety stock is charged to one order by orders a year', Math.abs(w.spreadInr! - expect) < 1e-3, `${w.spreadInr} vs ${expect}`);
ok('and counted in the total when every option has it', withUse.spreadCounted && Math.abs(w.totalInr! - (w.landedInr! + w.pipelineInr! + w.spreadInr!)) < 1e-6);
const mixed = compareLanded([opt({}), opt({ laneId: 'AE', freight: 'market' })], { ...order, dailyUse: 50 }, ctx());
ok('left out of every total when an option cannot cost it', !mixed.spreadCounted && mixed.results[1].spreadInr === null && mixed.assumptions.some((a) => /left out of every total/.test(a)));

// ---------- inputs ----------
ok('two to five options', compareLanded([opt({})], order, ctx()).errors.some((e) => /between 2 and 5/.test(e)) && compareLanded(Array(6).fill(opt({})), order, ctx()).errors.length > 0);
ok('a bad quantity stops the comparison', compareLanded([opt({}), opt({})], { ...order, qty: 0 }, ctx()).results.every((x) => x.landedInr === null));
ok('an option without a lane or price says so', compareLanded([opt({ laneId: 'X', unitPrice: 0 }), opt({})], order, ctx()).results[0].errors.length === 2);
// a new option has no price yet, and a box can be emptied while typing: nothing worked out from them may show as NaN (#1427)
const noPrice = compareLanded([opt({}), opt({ label: '', unitPrice: NaN })], order, ctx());
ok('an option with no price has no cost of goods, and is never the cheapest', noPrice.results[1].goodsInr === null && noPrice.results[1].landedInr === null && noPrice.cheapest === 0, String(noPrice.results[1].goodsInr));
ok('nor does one with a price of zero', compareLanded([opt({}), opt({ unitPrice: 0 })], order, ctx()).results[1].goodsInr === null);
const emptied = compareLanded([opt({}), opt({})], { ...order, holdingRatePct: NaN, serviceLevelPct: NaN, dailyUse: 5 }, ctx());
ok('an emptied box leaves its assumption out', !emptied.assumptions.some((a) => /NaN/.test(a)) && emptied.errors.length > 0, emptied.assumptions.join(' | '));
ok('every assumption is stated', fob.assumptions.some((a) => /Insurance at 1.125%/.test(a)) && fob.assumptions.some((a) => /sample rates/.test(a)));
done();
