// Cost of lateness: parts from agreed penalties, stock-out and stoppage with their sources, the flat
// figure only when nothing is known, the charge rule (once, per day, cap), and the twin pricing with it.
import { ok, done } from './_ok';
import { chargeFor, costModelFrom, lateCostOf, projectLateness, FALLBACK } from '../../src/kernel/lateness';
import { fitSteps, runTwin } from '../../src/kernel/twin';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import type { ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 16, 10);
const ev = (o: Record<string, unknown>, t: number) => ({ recordedAt: t, actor: 'u1', ...o }) as unknown as { type: string; recordedAt: number; actor: string };
const st = projectLateness([
  ev({ type: 'LATENESS_SET', scope: 'client', key: 'KES', values: { perDay: 10000, perLate: 25000, cap: 100000, note: 'MSA clause 9.2' } }, 1),
  ev({ type: 'LATENESS_SET', scope: 'site', key: 'INBLR', values: { stockoutPerLineDay: 2000, stoppagePerDay: 50000 } }, 2),
  ev({ type: 'LATENESS_SET', scope: 'client', key: 'VEL', values: { perDay: -5, perLate: 'x' } }, 3),
  ev({ type: 'LATENESS_SET', scope: 'client', key: 'NWA', values: { perDay: 9000 } }, 4),
  ev({ type: 'LATENESS_SET', scope: 'client', key: 'NWA', values: null }, 5),
]);
ok('settings replay; bad values are dropped; a cleared one is gone', st.clients.get('KES')!.perDay === 10000 && st.clients.get('VEL')!.perDay === undefined && !st.clients.has('NWA') && st.sites.get('INBLR')!.stoppagePerDay === 50000);

const base = (client: string, lines: { needBy: number; site?: string }[] = []): ShipmentState =>
  ({ id: client, plan: { ref: client, clientId: client, origin: 'CNSHA', destination: 'INBLR', incoterm: 'FOB', refs: {}, legs: [], weightKg: 1, pieces: 1, lines: lines.map((l, i) => ({ sku: `S${i}`, description: '', qty: 1, ...l })) }, plannedEta: now + 10 * D, legs: [], modes: ['ocean'] }) as unknown as ShipmentState;
const kes = lateCostOf(base('KES', [{ needBy: now + 11 * D }, { needBy: now + 12 * D }, { needBy: now + 30 * D }]), st, FALLBACK, (x) => (x === 'u1' ? 'Asha' : x));
ok('client penalty with its source', kes.parts[0].perDay === 10000 && kes.parts[0].perLate === 25000 && /Asha/.test(kes.parts[0].source) && /MSA clause 9.2/.test(kes.parts[0].source));
ok('stock-out counts only lines needed within 7 days of plan', kes.parts.some((p) => /Stock-out/.test(p.label) && p.perDay === 4000));
ok('stoppage only when a line is needed within 2 days', kes.parts.some((p) => /Line stoppage/.test(p.label) && p.perDay === 50000));
ok('totals and cap', kes.perDay === 64000 && kes.perLate === 25000 && kes.cap === 100000 && !kes.assumed);
const none = lateCostOf(base('AUR'), projectLateness([]));
ok('nothing known: the flat figure, labelled as an assumption', none.assumed && none.perDay === FALLBACK.premium && /assumption/.test(none.parts[0].source));
const farLines = lateCostOf(base('AUR', [{ needBy: now + 40 * D }]), st);
ok('a site cost with no line needed soon adds nothing, so the fallback stands', farLines.assumed);
ok('charge: nothing on time, once plus per day, capped', chargeFor(kes, 0) === 0 && chargeFor({ perDay: 1000, perLate: 500 }, 2) === 2500 && chargeFor(kes, 5) === 100000);

// the twin prices with it: two identical shipments, one with costs set, the other on the flat figure
const ships: ShipmentState[] = [];
for (let i = 0; i < 60; i++) {
  const { id, plan, createdAt } = makePlan(i, 4141, now - 20 * D);
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [])].filter((e) => e.recordedAt <= now), now).get(id);
  if (s) ships.push(s);
}
const M = fitSteps(ships, now);
const first = runTwin(M, ships.filter((s) => !s.actualDelivery), now, null, [], 200);
const worst = [...first.ships].sort((x, y) => y.base.pLate - x.base.pLate)[0];
const open = ships.find((s) => s.id === worst.sid)!;
const a = { ...open, id: 'A', plan: { ...open.plan, clientId: 'KES', destination: 'INBLR', lines: [{ sku: 'X', description: '', qty: 1, needBy: open.plannedEta + D }] } } as ShipmentState;
const b = { ...open, id: 'B', plan: { ...open.plan, clientId: 'VEL', destination: 'INBLR', lines: [] } } as ShipmentState;
const res = runTwin(M, [a, b], now, null, [], 300, costModelFrom(st));
const ra = res.ships.find((x) => x.sid === 'A')!;
const rb = res.ships.find((x) => x.sid === 'B')!;
ok('each twin shipment carries its own cost of lateness', !ra.lateCost.assumed && rb.lateCost.assumed);
ok('with the same late chance, the shipment carrying a penalty and a stock-out has the larger exposure', Math.abs(ra.base.pLate - rb.base.pLate) < 1e-9 && ra.base.pLate > 0 && ra.exposure.base > rb.exposure.base, `${ra.exposure.base} vs ${rb.exposure.base}, p ${ra.base.pLate}`);
const flat = runTwin(M, [b], now, null, [], 300);
ok('without settings the twin prices exactly as before', Math.abs(flat.costBase - runTwin(M, [b], now, null, [], 300, costModelFrom(projectLateness([]))).costBase) < 1e-6);
done();
