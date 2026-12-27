// Container choice (#180): cost per option from contract rates, fit from the packing plan, LCL by the
// revenue tonne, the cheapest option that fits (including a case where LCL wins and one where a high cube
// avoids a second box), the event that sets a load's equipment, and LCL downstream (quotes, packing, audit).
import { ok, done } from './_ok';
import { BOX_TYPES, oceanLeg, revenueTonnes } from '../../src/kernel/boxchoice';
import { chooseBox, lclEquipment } from '../../src/kernel/boxcost';
import { conv, legContract, marketCards, type CardState, type RateCard } from '../../src/kernel/audit';
import { planPacking } from '../../src/kernel/loading';
import { fxRate, projectOrders, quote, type Equipment, type LoadState, type OrderLine } from '../../src/kernel/orders';
import { PROFILES } from '../../src/kernel/sim';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 17);
const D = 864e5;
const lane = PROFILES.find((p) => p.legs.some((l) => l.mode === 'ocean'))!;
const roadLane = PROFILES.find((p) => p.legs.every((l) => l.mode !== 'ocean'));
const leg = oceanLeg(lane.id)!;
const usd = fxRate('USD');

const card = (partyId: string, base: Record<string, number>, over: Partial<RateCard> = {}): RateCard => ({
  id: `rc:${partyId}:${leg.from}:${leg.to}`,
  version: 1,
  partyId,
  from: leg.from,
  to: leg.to,
  mode: 'ocean',
  ccy: 'USD',
  basis: 'container',
  base,
  charges: [
    { code: 'FUEL', amount: 95, ccy: 'USD', per: 'container' },
    { code: 'DOC', amount: 45, ccy: 'USD', per: 'shipment' },
    { code: 'THC', amount: 7800, ccy: 'INR', per: 'container' },
  ],
  validFrom: NOW - 30 * D,
  validTo: NOW + 30 * D,
  ...over,
});
const A = card('CAR-A', { '20GP': 1000, '40GP': 1500, '40HC': 1600, LCL: 70 });
const line = (sku: string, volumeCbm: number, weightKg: number): OrderLine => ({ sku, description: sku, qty: 1, volumeCbm, weightKg });
const order = (id: string, lines: OrderLine[]) => ({ id, ref: `PO-${id}`, lines });
const opt = (c: ReturnType<typeof chooseBox>, t: string) => c.options.find((o) => o.type === t)!;
const near = (a: number | null, b: number) => a != null && Math.abs(a - b) < 0.01;

// ---- revenue tonnes
ok('W/M is cubic metres when the goods are light', revenueTonnes(800, 5) === 5);
ok('W/M is tonnes when the goods are heavy', revenueTonnes(7000, 3) === 7);
ok('W/M is at least one', revenueTonnes(100, 0.3) === 1);

// ---- a case where LCL wins: 5 cbm, 800 kg
const small = chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], lane.id, [A], NOW);
ok('all four options are listed', BOX_TYPES.every((t) => small.options.some((o) => o.type === t)));
ok('the sea leg of the lane is priced', small.leg?.from === leg.from && small.leg?.to === leg.to);
ok('LCL is 70 USD per W/M × 5 plus the 45 USD shipment fee, and no per-container charge', near(opt(small, 'LCL').costInr, (70 * 5 + 45) * usd), String(opt(small, 'LCL').costInr));
ok('one 20 ft is its rate, fuel and terminal handling per box, and the shipment fee', near(opt(small, '20GP').costInr, (1000 + 95 + 45) * usd + 7800));
ok('LCL is the cheapest that fits for a small shipment', small.cheapest === 'LCL', String(small.cheapest));
ok('the cheapest names the carrier whose card it came from', opt(small, 'LCL').card?.partyId === 'CAR-A');
ok('per cbm is the cost over the volume', near(opt(small, 'LCL').perCbmInr, opt(small, 'LCL').costInr! / 5));
ok('per package uses the packing plan’s packages', small.pieces > 0 && near(opt(small, '20GP').perPieceInr, opt(small, '20GP').costInr! / small.pieces));
ok('a near-empty 20 ft leaves most of its cost on empty space', opt(small, '20GP').leftoverInr! > 0.6 * opt(small, '20GP').costInr!);
ok('LCL over its minimum leaves nothing on empty space', opt(small, 'LCL').leftoverInr === 0);
ok('choosing LCL would put the load on LCL', opt(small, 'LCL').equipment.type === 'LCL' && opt(small, 'LCL').equipment.mode === 'ocean' && opt(small, 'LCL').equipment.count === 1);

// ---- a case where a high cube avoids a second box: 220 air-conditioner cartons, three high in a 40 ft, four in a high cube
const acs = [order('a', [line('KES-AC-15', 0.95 * 0.4 * 0.65 * 220, 220 * 30)])];
const tall = chooseBox(acs, lane.id, [A], NOW);
ok('a 40 ft needs two boxes for the cartons', opt(tall, '40GP').count === 2, String(opt(tall, '40GP').count));
ok('a 40 ft high cube takes them in one', opt(tall, '40HC').count === 1, String(opt(tall, '40HC').count));
ok('the box count comes from the packing plan', opt(tall, '40HC').plan?.units.length === 1 && opt(tall, '40GP').plan?.units.length === 2);
ok('two 40 ft pay the box charges twice', near(opt(tall, '40GP').costInr, (2 * 1500 + 2 * 95 + 45) * usd + 2 * 7800));
ok('the high cube is the cheapest that fits', tall.cheapest === '40HC', String(tall.cheapest));
ok('the chosen equipment carries the count', opt(tall, '40HC').equipment.label === '1 × 40HC' && opt(tall, '40GP').equipment.label === '2 × 40GP');

// ---- a big shipment: LCL is no longer cheaper than a full box
const big = chooseBox([order('b', [line('NWA-DNM-32', 50, 5000)])], lane.id, [A], NOW);
ok('for 50 cbm a full box beats LCL', big.cheapest !== 'LCL' && opt(big, 'LCL').costInr! > opt(big, big.cheapest!).costInr!);

// ---- weight-limited: the space used is weight, not volume
const steel = chooseBox([order('h', [line('VEL-BRK-01', 8, 21000)])], lane.id, [A], NOW);
const s20 = opt(steel, '20GP');
ok('a box full by weight has little cost on empty space even when it looks empty', s20.used > 0.9 && s20.leftoverInr! < 0.1 * s20.costInr!, `${s20.used}`);

// ---- rates: cheapest card per option, missing rates, expired cards
const B = card('CAR-B', { '20GP': 900, '40GP': 1700, '40HC': 1800 });
const two = chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], lane.id, [A, B], NOW);
ok('each option uses the cheapest card that quotes it', opt(two, '20GP').card?.partyId === 'CAR-B' && opt(two, '40GP').card?.partyId === 'CAR-A');
const noLcl = chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], lane.id, [B], NOW);
ok('an option no card quotes is shown but not priced, with the reason', opt(noLcl, 'LCL').costInr === null && /No LCL rate/.test(opt(noLcl, 'LCL').why ?? ''));
ok('then the cheapest is among the priced ones', noLcl.cheapest === '20GP');
const expired = chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], lane.id, [card('CAR-C', { LCL: 10 }, { validTo: NOW - D })], NOW);
ok('an expired card is not used', expired.cheapest === null && /No contract rate card/.test(expired.note));
const otherLeg = chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], lane.id, [card('CAR-D', { LCL: 10 }, { from: 'XXX' })], NOW);
ok('a card for another leg is not used', otherLeg.cheapest === null);
ok('a card in euros is converted at finance’s rate', near(chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], lane.id, [card('CAR-E', { LCL: 70 }, { ccy: 'EUR', charges: [] })], NOW).options.find((o) => o.type === 'LCL')!.costInr, conv(350, 'EUR', 'INR')));
if (roadLane) ok('a lane with no sea leg has nothing to choose', chooseBox([order('s', [line('NWA-DNM-32', 5, 800)])], roadLane.id, [A], NOW).options.length === 0);

// ---- the sample rate cards quote LCL, and the quote scales by W/M
const mc = marketCards(NOW).filter((c) => c.mode === 'ocean');
ok('every sample ocean card has an LCL rate per W/M', mc.length > 0 && mc.every((c) => (c.base.LCL ?? 0) > 0));
const tpl = { mode: 'ocean' as const, from: leg.from, to: leg.to, transitH: 300 };
const eqOf = (type: string, count = 1): Equipment => ({ mode: 'ocean', type, count, utilVol: 0, utilWt: 0, label: '' });
const q2 = quote('CAR-A', tpl, eqOf('LCL'), 400, 2, lane.id);
const q8 = quote('CAR-A', tpl, eqOf('LCL'), 400, 8, lane.id);
ok('an LCL quote is per W/M', Math.abs(q8.rate / q2.rate - 4) < 0.05 && /per W\/M/.test(q2.basis), `${q2.rate} ${q8.rate}`);
ok('for 2 cbm an LCL quote is below a 20 ft', q2.rate < quote('CAR-A', tpl, eqOf('20GP'), 400, 2, lane.id).rate);
ok('a 40 ft quote is unchanged by the LCL branch', quote('CAR-A', tpl, eqOf('40GP', 2), 400, 2, lane.id).rate === 2 * quote('CAR-A', tpl, eqOf('40GP'), 400, 2, lane.id).rate);

// ---- the packing plan for LCL
const lp = planPacking([order('s', [line('NWA-DNM-32', 5, 800)])], lclEquipment(800, 5));
ok('LCL has no box to plan, and says why', lp.units.length === 0 && lp.checks[0].level === 'ok' && /consolidator/.test(lp.checks[0].text));
ok('the LCL label gives the W/M', lclEquipment(800, 5).label === 'LCL · 5.0 W/M');

// ---- the event that sets a load's equipment
const ev = (type: string, body: Record<string, unknown>, at: number): KernelEvent => ({ id: `${type}-${at}`, aggregateId: 'L1', shipmentId: 'L1', type, occurredAt: at, recordedAt: at, source: 'manual', actor: 'ops@team', ...body }) as unknown as KernelEvent;
const ord = { id: 'o1', ref: 'PO-1', clientId: 'CL-1', origin: leg.from, destination: leg.to, readyAt: NOW, requiredAt: NOW + 30 * D, incoterm: 'FOB', lines: [line('NWA-DNM-32', 5, 800)], weightKg: 800, volumeCbm: 5 };
const planned = ev('LOAD_PLANNED', { load: { id: 'L1', ref: 'LD-1', clientId: 'CL-1', orderIds: ['o1'], laneId: lane.id, equipment: eqOf('20GP'), startAt: NOW, simulated: true, autopilot: false } }, NOW + 1);
const set = ev('LOAD_EQUIPMENT_SET', { loadId: 'L1', equipment: lclEquipment(800, 5), was: '1 × 20GP' }, NOW + 2);
const base = [ev('ORDER_CREATED', { order: ord }, NOW), planned];
const p1 = projectOrders([...base, set], new Map(), NOW + 3).loads.get('L1')!;
ok('a load being planned takes the chosen equipment', p1.equipment.type === 'LCL' && p1.equipmentSet?.was === '1 × 20GP' && p1.equipmentSet.by === 'ops@team');
const tender = ev('TENDER_SENT', { tender: { id: 'T1', loadId: 'L1', legSeq: 1, partyId: 'CAR-A', rank: 1, rate: 100, ccy: 'USD', rateInr: 8450, expiresAt: NOW + D } }, NOW + 2);
const p2 = projectOrders([...base, tender, { ...set, recordedAt: NOW + 3, occurredAt: NOW + 3 } as KernelEvent], new Map(), NOW + 4).loads.get('L1')!;
ok('once a tender is out the equipment stays as priced', p2.equipment.type === '20GP' && !p2.equipmentSet);
const roadEq = ev('LOAD_EQUIPMENT_SET', { loadId: 'L1', equipment: { ...eqOf('13.6 m trailer'), mode: 'road' }, was: '1 × 20GP' }, NOW + 2);
ok('equipment of another mode is ignored', projectOrders([...base, roadEq], new Map(), NOW + 3).loads.get('L1')!.equipment.type === '20GP');

// ---- audit: an LCL leg is billed per W/M, with no container charges or demurrage
const oceanSeq = lane.legs.findIndex((l) => l.mode === 'ocean') + 1;
const ship = {
  id: 'S1',
  plan: { weightKg: 800 },
  legs: [{ seq: oceanSeq, mode: 'ocean', from: leg.from, to: leg.to, partyId: 'CAR-A', details: { equipment: 'LCL' }, milestones: [{ code: 'LOADED', plannedAt: NOW, act: NOW }, { code: 'DISCHARGED', plannedAt: NOW + 10 * D, act: NOW + 10 * D }] }],
} as unknown as ShipmentState;
const cards = new Map<string, CardState>([[A.id, { ...A, publishedBy: 'fin', publishedAt: NOW, history: [] }]]);
const load = { ...p1, shipmentId: 'S1', legs: [] } as unknown as LoadState;
const lc = legContract(ship, oceanSeq, cards, new Map([['S1', load]]));
const baseLine = lc.expected.find((x) => x.code === 'BASE')!;
ok('the LCL base is the card’s rate per W/M × W/M', baseLine.amount === 70 * 5 && /per W\/M/.test(baseLine.why), JSON.stringify(baseLine));
ok('no per-container charge or demurrage on an LCL leg', !lc.expected.some((x) => x.code === 'FUEL' || x.code === 'THC' || x.code === 'DEMURRAGE') && lc.expected.some((x) => x.code === 'DOC'));

// ---- definitions
ok('both figures are defined in the catalogue', !!OTHER_DEFINITIONS.boxCost && !!OTHER_DEFINITIONS.boxLeftover);
ok('the cost definition names the rate cards and the packing plan', /rate card/.test(OTHER_DEFINITIONS.boxCost.definition) && /packing plan/.test(OTHER_DEFINITIONS.boxCost.definition));

done();
