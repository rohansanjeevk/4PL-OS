// Demurrage and detention clocks: day counting, free time, forecasts, and agreement with freight audit.
import { boxes, dndHits, projectReturns, simulatedReturn, DEFAULT_TERMS, WARN_DAYS, type Terms } from '../../src/kernel/dnd';
import { gateOut, conv } from '../../src/kernel/audit';
import { manualLegs } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
const usd = conv(1, 'USD', 'INR');
const terms: Terms = { demurrage: { freeDays: 4, perDay: 85, ccy: 'USD' }, detention: { freeDays: 5, perDay: 40, ccy: 'USD' }, source: 'rate card' };

// an ocean leg into Nhava Sheva followed by a road leg; `acts` sets which steps have happened and when
function ship(id: string, acts: Record<string, number>, road = true, sim = false): ShipmentState {
  const legs = manualLegs([
    { mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', departAt: now - 40 * D, arriveAt: now - 20 * D, customs: true },
    ...(road ? [{ mode: 'road' as const, partyId: 'DLV', from: 'INNSA', to: 'BHW', departAt: now - 14 * D, arriveAt: now - 13 * D }] : []),
  ]);
  const plan = { ref: `REF-${id}`, clientId: 'ACME', origin: 'CNSHA', destination: road ? 'BHW' : 'INNSA', incoterm: 'DAP', refs: {}, legs, weightKg: 8000, pieces: 1, ...(sim ? { sim: { profile: 'x' } } : {}) } as never;
  const s = project([{ id: `c${id}`, aggregateId: id, shipmentId: id, type: 'SHIPMENT_CREATED', plan, occurredAt: now - 45 * D, recordedAt: now - 45 * D, source: 'manual', actor: 'u' } as KernelEvent], now).get(id)!;
  for (const l of s.legs) for (const m of l.milestones) { const k = `${l.seq}:${m.code}`; if (acts[k] != null) m.act = acts[k]; }
  if (acts.delivered) s.actualDelivery = acts.delivered;
  return s;
}
const run = (ss: ShipmentState[], ret = new Map<string, number>(), simRet = false, t: Terms = terms, units = 1) => boxes(ss, () => t, () => units, ret, now, simRet);

// 1. demurrage: whole days, rounded up, less free days
const inTerm = run([ship('A', { '1:DISCHARGED': now - 6.2 * D })])[0];
ok('a box in the terminal 6.2 days is on day 7, 3 chargeable', inTerm.phase === 'in terminal' && inTerm.demurrage!.days === 7 && inTerm.demurrage!.chargeableDays === 3 && near(inTerm.demurrage!.costInr, 3 * 85 * usd) && inTerm.demurrage!.running, `₹${Math.round(inTerm.demurrage!.costInr)}`);
ok('once charging, each further day costs one day rate and seven cost seven', near(inTerm.perDayNowInr, 85 * usd) && near(inTerm.next7Inr, 7 * 85 * usd) && inTerm.daysToCharge! < 0);
const fresh = run([ship('B', { '1:DISCHARGED': now - 1.5 * D })])[0];
ok('inside free time nothing has accrued and the clock says how long is left', fresh.accruedInr === 0 && near(fresh.daysToCharge! * 10, 25) && fresh.perDayNowInr === 0, `${fresh.daysToCharge!.toFixed(1)} d left`);
ok('but seven idle days would cost the days beyond free time', near(fresh.next7Inr, (Math.ceil(8.5) - 4) * 85 * usd), `₹${Math.round(fresh.next7Inr)}`);
ok('four containers cost four times one', near(run([ship('A4', { '1:DISCHARGED': now - 6.2 * D })], undefined, false, terms, 4)[0].demurrage!.costInr, 4 * 3 * 85 * usd));
ok('not yet discharged means no clock', run([ship('C', {})])[0].phase === 'not discharged' && run([ship('C', {})])[0].demurrage === null);

// 2. gate-out stops demurrage and starts detention
const outAt = now - 8 * D;
const sOut = ship('D', { '1:DISCHARGED': now - 14 * D, '1:AVAILABLE': now - 9 * D, '2:PICKED_UP': outAt });
ok('gate-out is the road pick-up, not the release', gateOut(sOut, 1) === outAt);
const bOut = run([sOut])[0];
ok('demurrage is closed at gate-out: 6 days, 2 chargeable', !bOut.demurrage!.running && bOut.demurrage!.days === 6 && bOut.demurrage!.chargeableDays === 2);
ok('detention runs from gate-out until the empty comes back', bOut.phase === 'out, not returned' && bOut.detention!.running && bOut.detention!.days === 8 && bOut.detention!.chargeableDays === 3 && near(bOut.detention!.costInr, 3 * 40 * usd));
const ret = projectReturns([{ id: 'r', aggregateId: 'D', shipmentId: 'D', type: 'CONTAINER_RETURNED', legSeq: 1, at: now - 2 * D, occurredAt: now - 2 * D, recordedAt: now, source: 'manual', actor: 'u' } as KernelEvent]);
const bRet = run([sOut], ret)[0];
ok('a recorded return stops it', bRet.phase === 'returned' && !bRet.detention!.running && bRet.detention!.days === 6 && bRet.detention!.chargeableDays === 1 && bRet.next7Inr === 0 && bRet.daysToCharge === null);
ok('no detention terms on the rate card means no detention figure is made up', run([sOut], undefined, false, DEFAULT_TERMS)[0].detention === null);
const noRoad = run([ship('E', { '1:DISCHARGED': now - 10 * D, '1:AVAILABLE': now - 7 * D }, false)])[0];
ok('with no onward leg, release closes demurrage and there is no detention', noRoad.phase === 'collected' && !noRoad.demurrage!.running && noRoad.detention === null);

// 3. simulated returns only in the sandbox, and only for simulated shipments
const delivered = ship('F', { '1:DISCHARGED': now - 14 * D, '2:PICKED_UP': now - 10 * D, delivered: now - 9 * D }, true, true);
const sr = simulatedReturn(delivered)!;
ok('a simulated shipment gets a stand-in return after delivery', sr > delivered.actualDelivery! && sr < delivered.actualDelivery! + 5 * D && run([delivered], undefined, true)[0].phase === 'returned' && run([delivered], undefined, true)[0].returnSimulated);
ok('never in the live workspace', run([delivered], undefined, false)[0].phase === 'out, not returned');
ok('never for a shipment a person registered', simulatedReturn(ship('G', { delivered: now - 9 * D })) === undefined);

// 4. forecast and ranking
const late = ship('H', { '1:DISCHARGED': now - 3 * D });
late.legs[1].milestones[0].est = now + 5 * D; // pick-up now expected in five days
const fc = run([late])[0];
ok('the forecast prices the box at its expected gate-out', near(fc.forecastDemurrageInr!, (8 - 4) * 85 * usd) && fc.expectedGateOut === now + 5 * D, `₹${Math.round(fc.forecastDemurrageInr!)} by the expected pick-up`);
const ranked = run([ship('B', { '1:DISCHARGED': now - 1.5 * D }), ship('A', { '1:DISCHARGED': now - 6.2 * D }), sOut, ship('C', {})]);
ok('ranked by what can still be avoided', ranked[0].shipmentId === 'A' && ranked[ranked.length - 1].shipmentId === 'C', ranked.map((b) => `${b.shipmentId}:${Math.round(b.next7Inr)}`).join(' '));

// 5. exceptions
const hits = dndHits(run([ship('A', { '1:DISCHARGED': now - 6.2 * D }), ship('B', { '1:DISCHARGED': now - 2.5 * D }), ship('N', { '1:DISCHARGED': now - 0.5 * D }), sOut]), now);
ok('charging is a high exception, the last two free days a medium one, earlier nothing', hits.length === 3 && hits.find((h) => h.shipmentId === 'A')!.hit.severity === 'high' && hits.find((h) => h.shipmentId === 'B')!.hit.severity === 'medium' && !hits.some((h) => h.shipmentId === 'N'), hits.map((h) => `${h.shipmentId}: ${h.hit.title}`).join(' | '));
ok('the exception opens when the warning window opens, not later', hits.find((h) => h.shipmentId === 'B')!.hit.openedAt === now - 2.5 * D + (4 - WARN_DAYS) * D);
ok('a box out on detention raises its own exception', hits.find((h) => h.shipmentId === 'D')!.hit.title.startsWith('Detention running'));

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
