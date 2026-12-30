// #1472: Orders → Stock by site and Carrier desk, and the Freight audit tabs
// beside them, profiled offline at 10,000 simulated shipments (seed 1472,
// 180 days, 105,332 events) with the sample rate cards published and a
// simulated invoice for every leg. The dominant tab cost was Stock's route
// costs: pricing every delivered shipment's legs through legContract, whose
// working strings format the same card rates with Intl for every leg
// (routeCosts about 256 ms; with leg pricing free it is about 14 ms).
// exactMoney now keeps its answers, Stock's leg prices are remembered per
// shipment while the cards and loads stand, route percentiles sort once,
// and Carrier desk scores group invoices and tenders by carrier instead of
// rescanning both for every carrier. Hashes below were captured from the
// old code on this seeded log (2,000 shipments) with planted cards and
// invoices, so every figure must stay identical.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectOrders } from '../../src/kernel/orders';
import { conv, legContract, marketCards, matchInvoices, projectAudit, simInvoices } from '../../src/kernel/audit';
import { routeCosts, ROUTE_WINDOW_D } from '../../src/kernel/transfercost';
import { scoreCarriers, DEFAULT_WEIGHTS } from '../../src/kernel/carrierscore';
import { exactMoney, rateMoney } from '../../src/kernel/intl';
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
const list = [...ships.values()];
const ord = projectOrders(events, ships, now);
const cardEvents = marketCards(now).map((card, i) => ({ id: `card${i}`, type: 'RATECARD_PUBLISHED', shipmentId: '_audit', aggregateId: '_audit', occurredAt: now - 200 * D, recordedAt: now - 200 * D + i, source: 'sim', actor: 'sim', card }) as unknown as KernelEvent);
const audit0 = matchInvoices(projectAudit([...cardEvents, ...events], ships, ord.loads, undefined, true));
const simInvs = simInvoices(ships, audit0.contractFor, [], now, 100000);
const invEvents = simInvs.map((invoice, i) => ({ id: `inv${i}`, type: 'INVOICE_RECEIVED', shipmentId: '_audit', aggregateId: '_audit', occurredAt: now - D, recordedAt: now - D + i, source: 'sim', actor: 'sim', invoice }) as unknown as KernelEvent);
const ev = [...cardEvents, ...events, ...invEvents];
const auditP = projectAudit(ev, ships, ord.loads, undefined, true);
const audit = matchInvoices(auditP);
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
// Stock by site's leg pricing, exactly as the screen asks it
const legCost = (s: (typeof list)[number], seq: number) => {
  const lc = legContract(s, seq, auditP.cards, ord.loads);
  return lc.source === 'none' ? null : lc.expected.reduce((t, x) => t + conv(x.amount, x.ccy, 'INR'), 0);
};
const routes = routeCosts(list, now - ROUTE_WINDOW_D * D, now, legCost);
ok('seeded routes exist', routes.size > 0, String(routes.size));
ok('route costs figures unchanged', hash(JSON.stringify([...routes.entries()].sort())) === 'c507d0e8', hash(JSON.stringify([...routes.entries()].sort())));
const routesAgain = routeCosts(list, now - ROUTE_WINDOW_D * D, now, legCost);
ok('route costs repeat unchanged', hash(JSON.stringify([...routesAgain.entries()].sort())) === 'c507d0e8', hash(JSON.stringify([...routesAgain.entries()].sort())));
// Carrier desk scores over the same invoices, with planted tenders in and out of the window
const tenders = [
  { partyId: list[0].legs[0].partyId, sentAt: now - 10 * D, status: 'accepted' },
  { partyId: list[0].legs[0].partyId, sentAt: now - 20 * D, status: 'rejected' },
  { partyId: list[1].legs[0].partyId, sentAt: now - 200 * D, status: 'accepted' },
  { partyId: 'no-such-carrier', sentAt: now - 5 * D, status: 'expired' },
] as never[];
const scores = scoreCarriers({ ships: list, invoices: audit.invoices, tenders, from: now - 90 * D, to: now, weights: DEFAULT_WEIGHTS });
ok('carrier scores figures unchanged', hash(JSON.stringify(scores)) === '809f7ac5', hash(JSON.stringify(scores)));
// the kept money answers: same value in another currency or places, a negative that rounds to zero, and repeats
const moneyCases = [
  exactMoney(1234.5, 'INR'), exactMoney(1234.5, 'USD'), exactMoney(1234.5, 'INR', 4), exactMoney(1234.5, 'INR'),
  exactMoney(-0.001, 'INR'), exactMoney(0, 'INR'), exactMoney(-0.001, 'INR'), exactMoney(99.999, 'EUR'),
  rateMoney(6.35, 'INR'), rateMoney(6.35, 'INR'), rateMoney(1200, 'USD'), exactMoney(12345678.9, 'INR'),
];
ok('money words unchanged', hash(JSON.stringify(moneyCases)) === 'd3ad6579', `${hash(JSON.stringify(moneyCases))} ${JSON.stringify(moneyCases)}`);
done();
