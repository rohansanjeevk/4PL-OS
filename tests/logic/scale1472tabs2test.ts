// #1472: the EU carbon tab's leg estimates formatted tonnes with Intl
// (toLocaleString 'en-IN') about five times per leg, and rescanned every
// allowance price for every leg. Tonnes are now grouped by hand in the same
// Indian style, and one pass over the legs shares each departure day's price
// window and rules. Hashes below were captured from the old code on this
// seeded log (2,000 shipments, 180 days, seed 1472) with planted allowance
// prices, so every working string must stay byte-identical.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { carbonLegs, carbonLines, estimateCarbon, type EuaEntry } from '../../src/kernel/eucarbon';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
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
// a price every week for well over a year, two sources, some practice
const prices: EuaEntry[] = [];
for (let i = 0; i < 80; i++) {
  const at = now - i * 7 * D;
  prices.push({ date: new Date(at).toISOString().slice(0, 10), eur: 55 + ((i * 37) % 45) + (i % 3) / 4, via: i % 2 ? 'Exchange page' : 'Broker note', by: 'a', sample: i % 5 === 0 });
}
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const legs = carbonLegs(ships.values(), prices, now - 365 * D, now);
ok('seeded legs exist', legs.length > 100, String(legs.length));
ok('carbon legs figures unchanged', hash(JSON.stringify(legs)) === '4a5b6d96', hash(JSON.stringify(legs)));
const bare = carbonLegs(ships.values(), [], now - 365 * D, now);
ok('carbon legs without prices unchanged', hash(JSON.stringify(bare)) === '7afa9853', hash(JSON.stringify(bare)));
// direct estimates: grouping past a lakh of tonnes, small fractions, old departures, no EU end
const direct = [
  estimateCarbon('ETS', { from: 'INNSA', to: 'NLRTM' }, 1234567891, now - 30 * D, prices),
  estimateCarbon('FUELEU', { from: 'DEHAM', to: 'NLRTM' }, 987654321, now - 30 * D, prices),
  estimateCarbon('ETS', { from: 'INNSA', to: 'NLRTM' }, 4, now - 30 * D, prices),
  estimateCarbon('ETS', { from: 'INNSA', to: 'NLRTM' }, 2000, now - 1200 * D, prices),
  estimateCarbon('FUELEU', { from: 'INNSA', to: 'NLRTM' }, 2000, now - 800 * D, prices),
  estimateCarbon('ETS', { from: 'CNSHA', to: 'INNSA' }, 2000, now - 30 * D, prices),
  estimateCarbon('ETS', { from: 'INNSA', to: 'NLRTM' }, 0, now - 30 * D, prices),
];
ok('direct estimates unchanged', hash(JSON.stringify(direct)) === 'bfc34b1', hash(JSON.stringify(direct)));
// one billed line through carbonLines, sharing the same estimate path
const ship = [...ships.values()].find((s) => s.legs.some((l) => l.mode === 'ocean'))!;
const leg = ship.legs.find((l) => l.mode === 'ocean')!;
const invoice = {
  id: 'inv1', number: 'N1', date: now - D, ccy: 'EUR', partyId: leg.partyId,
  matches: [{ n: 1, code: 'ETS', amount: 99999, shipmentId: ship.id, legSeq: leg.seq, expected: 10, status: 'pass', variance: 0, why: 'as agreed' }],
};
const lines = carbonLines({ ships, invoices: [invoice] as never, contractFor: () => ({ expected: [{ code: 'ETS', why: 'contract why' }] }) as never, prices });
ok('carbon lines figures unchanged', hash(JSON.stringify(lines)) === '61576b42', hash(JSON.stringify(lines)));
done();
