// Emissions per shipment (#101): one definition, carried to the client view, the weekly summary and tender bids,
// always called an estimate, with totals that match the sum of the legs.
import { ok, done } from './_ok';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { project } from '../../src/kernel/projector';
import { chainKg, shipmentCo2, emissions, quoteCo2, carrierIndex } from '../../src/kernel/carbon';
import { trackingView, weekly, weeklyByRules } from '../../src/kernel/client';
import { rankLane, laneVolumes, laneKey, type Perf } from '../../src/kernel/rfq';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Math.floor(Date.now() / D) * D;
const W = new World({ ...DEFAULT_WORLD, seed: 5 });
const evs: KernelEvent[] = [];
for (let i = 0; i < 120; i++) {
  const { id, plan, createdAt } = makePlan(i, 21, now, 40);
  evs.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W));
}
const ships = [...project(evs.sort((a, b) => a.recordedAt - b.recordedAt), now).values()] as ShipmentState[];
const s0 = ships[0];
const c0 = shipmentCo2(s0);
ok('a shipment’s emissions are the sum of its legs', Math.abs(chainKg(c0) - c0.legs.reduce((a, l) => a + l.kg, 0)) < 0.2 && c0.legs.length === s0.legs.length);
const em = emissions(ships, { from: 0, to: Infinity });
const sum = ships.filter((s) => s.actualDelivery).reduce((a, s) => a + shipmentCo2(s).estimatedKg, 0);
ok('the period total is the sum of its shipments', Math.abs(em.estimatedKg - sum) <= 1, `${em.estimatedKg} vs ${sum}`);
ok('the totals by mode add up to the period total', Math.abs(em.byMode.reduce((a, m) => a + m.estimatedKg, 0) - em.estimatedKg) <= em.byMode.length);
const client = s0.plan.clientId;
const rows = trackingView(ships, client);
ok('the client view carries each shipment’s estimate from the same definition', rows.length > 0 && rows.every((r) => r.co2Kg === shipmentCo2(ships.find((s) => s.id === r.id)!).estimatedKg));
ok('the client view still has no money field', rows.every((r) => !Object.keys(r).some((k) => /inr|cost|margin|revenue|price/i.test(k))));
const w = weekly(ships, client, now, []);
ok('the weekly total is the sum of the week’s deliveries', w.deliveredCo2Kg === Math.round(w.delivered.reduce((a, r) => a + r.co2Kg, 0)));
const txt = weeklyByRules({ ...w, delivered: w.delivered.length ? w.delivered : rows.slice(0, 1), deliveredCo2Kg: 1234 }, true).body;
ok('the weekly summary calls emissions an estimate and says how', /Estimated emissions/.test(txt) && /not carrier-reported/.test(txt));

// tender bids
const lv = laneVolumes(ships, 0, Infinity).find((l) => l.mode === 'ocean')!;
ok('lanes carry a typical shipment weight', lv.avgWeightKg > 0);
const lane = { key: laneKey(lv.mode, lv.from, lv.to), mode: lv.mode, from: lv.from, to: lv.to, volume: 10, units: 1, basis: 'container' as const, equipment: '40HC', weightKg: lv.avgWeightKg };
const bid = (p: string) => ({ id: p, rfqId: 'r', partyId: p, laneKey: lane.key, ccy: 'INR' as const, rate: 1000, capacity: 10, validTo: 9e12, via: 'manual' as const, by: 'u', at: 0, revisions: 0 });
const perf = (p: string): Perf => ({ partyId: p, basis: 'none', n: 0, late: 0, pLate: NaN, lo: 0, hi: 1, daysWhenLate: NaN });
const lr = rankLane({ lateCostPerDayInr: 1, maxShare: 1 }, lane, [bid('MAEU'), bid('HLCU')], perf, new Map());
const m = lr.rows.find((x) => x.bid.partyId === 'MAEU')!;
ok('a bid shows the emissions of a typical shipment with that carrier', m.co2Kg === quoteCo2('MAEU', 'ocean', lv.from, lv.to, lv.avgWeightKg).kg);
ok('carriers with a cleaner fleet show less', (carrierIndex('MAEU') < carrierIndex('HLCU')) === (m.co2Kg! < lr.rows.find((x) => x.bid.partyId === 'HLCU')!.co2Kg!));
ok('emissions do not change the ranking', lr.rows.every((x) => x.costInr === x.priceInr + x.lateInr));
const noW = rankLane({ lateCostPerDayInr: 1, maxShare: 1 }, { ...lane, weightKg: undefined }, [bid('MAEU')], perf, new Map());
ok('without a weight there is no estimate rather than a guess', noW.rows[0].co2Kg === null);
done();
