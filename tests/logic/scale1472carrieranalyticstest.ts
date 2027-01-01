// #1472 carrier errors and analytics compute: the next two in the ranking
// after inventory/intake (#1722), carrier errors about 105 ms and analytics
// compute about 92 ms at 10,000 simulated shipments on a busy machine.
// carrierErrors built a map with a string key per estimate and per milestone
// for shipments carrying a handful of estimates, and a lane name per leg;
// it now scans the few estimates directly (the map stays for many), caches
// lane names by the leg's two ends and builds one only for a leg that yields
// an error. Analytics compute walked the delivered shipments five times,
// built every carrier's week buckets for every leg, set aside an id set even
// unfiltered, and rebuilt each SLA drift allowance's lane key per shipment
// and per leg; it now makes one delivered pass, creates week buckets once
// per carrier, and caches drift allowances by client and lane for the pass
// (shipSla/legSla still define them). Hashes were captured from the old code
// on this seeded log (2,000 shipments, 180 days, seed 1472) and checked
// identical at 10,000 offline, rich inputs included.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { carrierErrors } from '../../src/kernel/quality';
import { compute } from '../../src/kernel/analytics';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const H = 3600_000;
const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const ships = project(events, now);
const list = [...ships.values()];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
ok('carrier errors unchanged', hash(JSON.stringify(carrierErrors(list))) === '1b107d30');

// rich analytics inputs: exceptions, invoices, orders/loads required dates
// and a contract with expected lines in two currencies, under every filter
const f = { from: now - 180 * D, to: now + D };
const exc = list.slice(0, 500).map((s, i) => ({ id: 'x' + i, shipmentId: s.id, rule: 'r' + (i % 7), openedAt: now - (i % 100) * D, ackedAt: i % 3 ? now - (i % 100) * D + 5 * H : undefined, resolvedAt: i % 4 ? now - (i % 100) * D + 50 * H : undefined })) as never[];
const inv = list.slice(0, 400).map((s, i) => ({ receivedAt: now - (i % 90) * D, overbilledInr: i * 13.5, credit: i % 5 ? i * 2 : undefined, ccy: i % 2 ? 'USD' : 'INR', matches: [{ shipmentId: i % 6 ? s.id : 'nope' }] })) as never[];
const orders = new Map(list.slice(0, 300).map((s, i) => ['o' + i, { requiredAt: (s.actualDelivery ?? now) + (i % 5 - 2) * D }] as never));
const loads = new Map(list.slice(0, 300).map((s, i) => ['l' + i, { shipmentId: s.id, orderIds: ['o' + i, 'missing' + i] }] as never));
const contractFor = (_sid: string, seq: number) => ({ source: seq % 3 ? 'contract' : 'none', expected: [{ amount: 1000 + seq, ccy: 'INR' }, { amount: 10, ccy: 'USD' }] }) as never;
const strip = (a: ReturnType<typeof compute>) => hash(JSON.stringify({ ...a, delivered: a.delivered.map((s) => s.id) }));
ok('analytics unchanged', strip(compute(f, ships, exc, inv, contractFor, orders as never, loads as never)) === 'a041db8a');
ok('analytics by client unchanged', strip(compute({ ...f, client: list[0].plan.clientId }, ships, exc, inv, contractFor, orders as never, loads as never)) === 'f7d31299');
ok('analytics by mode unchanged', strip(compute({ ...f, mode: 'road' }, ships, exc, inv, contractFor, orders as never, loads as never)) === '374237dc');
ok('analytics by client and mode unchanged', strip(compute({ ...f, client: list[0].plan.clientId, mode: 'ocean' }, ships, exc, inv, contractFor, orders as never, loads as never)) === 'fbd46517');

// a required date that resolves to nothing (only missing orders) or to zero
// leaves the SLA drift rule in charge, exactly as onTime read it before
const none = () => ({ source: 'none', expected: [] }) as never;
const base = compute(f, ships, [], [], none, new Map(), new Map());
const ghostLoads = new Map(list.slice(0, 300).map((s, i) => ['g' + i, { shipmentId: s.id, orderIds: ['missing' + i] }] as never));
ok('missing-order required dates change nothing', strip(compute(f, ships, [], [], none, new Map(), ghostLoads as never)) === strip(base));
const zeroOrders = new Map(list.slice(0, 300).map((_s, i) => ['z' + i, { requiredAt: 0 }] as never));
const zeroLoads = new Map(list.slice(0, 300).map((s, i) => ['g' + i, { shipmentId: s.id, orderIds: ['z' + i] }] as never));
ok('zero required dates change nothing', strip(compute(f, ships, [], [], none, zeroOrders as never, zeroLoads as never)) === strip(base));

// planted carrier estimates: order per leg and step, a day's lead required,
// other legs and unhappened steps ignored — the same whether the shipment
// carries few estimates (scanned) or many (mapped, past the threshold)
const act = now;
const est = (code: string, legSeq: number, errH: number, leadH: number) =>
  ({ type: 'MILESTONE', classifier: 'EST', code, legSeq, at: act + errH * H, recordedAt: act - leadH * H }) as unknown as KernelEvent;
const core = [est('Y', 1, 3, 48), est('X', 1, -5, 48), est('X', 1, -2, 30), est('X', 2, 9, 48), est('X', 1, 7, 12), est('Z', 1, 1, 48)];
const mkShip = (ests: KernelEvent[]) =>
  ({
    id: 'planted',
    legs: [
      { seq: 1, partyId: 'P1', from: 'AAA', to: 'BBB', milestones: [{ code: 'X', act }, { code: 'Y', act }, { code: 'Z', act: null }] },
      { seq: 2, partyId: 'P2', from: 'BBB', to: 'CCC', milestones: [{ code: 'X', act: null }] },
    ],
    events: ests,
  }) as unknown as ShipmentState;
const want = JSON.stringify([
  { who: 'P1', lane: 'AAA → BBB', leadH: 48, errH: -5, sid: 'planted' },
  { who: 'P1', lane: 'AAA → BBB', leadH: 30, errH: -2, sid: 'planted' },
  { who: 'P1', lane: 'AAA → BBB', leadH: 48, errH: 3, sid: 'planted' },
]);
ok('few estimates scanned in order', JSON.stringify(carrierErrors([mkShip(core)])) === want);
const padded = [...core, ...Array.from({ length: 14 }, () => est('X', 1, 99, 1))]; // under a day's lead: never scored
ok('many estimates mapped in the same order', JSON.stringify(carrierErrors([mkShip(padded)])) === want);
done();
