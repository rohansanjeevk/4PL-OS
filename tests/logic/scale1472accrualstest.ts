// #1472: Accruals and the pay projection at 10,000 simulated shipments (seed 1472, 180 days,
// sample rate cards published, a simulated invoice for every leg). Accruals was 23–45 ms and
// projectPay 21–28 ms offline (boxes 10–30 ms beside them, left alone). Profiled apart:
// accruals' largest cost was summing every leg's expected charges through conv (75,634 charges
// at 10,000, two FX lookups per non-rupee charge), then the contract cache key, then writing
// the same month word out per row; projectPay scanned the whole 126,201-event log about six
// times (terms, merges, TDS, tax markets, what was owed, the runs) for the handful of event
// types it reads. Accruals now takes the FX rates once and sums in place, keeps each month
// word for the length of the call, and builds no approved key when nothing is approved;
// projectPay reads the log once, collecting only the types terms, TDS, owed and the runs
// need, and builds its invoice index only when an event asks for it. Hashes were captured
// from the old code on this seeded log (2,000 shipments) and checked identical at 10,000
// offline; the planted pay events below name every type the one pass collects, so dropping
// one from the collection changes a figure here.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectOrders } from '../../src/kernel/orders';
import { accruals, marketCards, matchInvoices, projectAudit, simInvoices } from '../../src/kernel/audit';
import { projectPay } from '../../src/kernel/payables';
import { projectBilling } from '../../src/kernel/billing';
import { cleanMarkets } from '../../src/kernel/taxmarkets';
import { setFx } from '../../src/kernel/orders';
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
const ord = projectOrders(events, ships, now);
const cardEvents = marketCards(now).map((card, i) => ({ id: `card${i}`, type: 'RATECARD_PUBLISHED', shipmentId: '_audit', aggregateId: '_audit', occurredAt: now - 200 * D, recordedAt: now - 200 * D + i, source: 'sim', actor: 'sim', card }) as unknown as KernelEvent);
const audit0 = matchInvoices(projectAudit([...cardEvents, ...events], ships, ord.loads, undefined, true));
const simInvs = simInvoices(ships, audit0.contractFor, [], now, 1000000);
const invEvents = simInvs.map((invoice, i) => ({ id: `inv${i}`, type: 'INVOICE_RECEIVED', shipmentId: '_audit', aggregateId: '_audit', occurredAt: now - D, recordedAt: now - D + i, source: 'sim', actor: 'sim', invoice }) as unknown as KernelEvent);
const ev = [...cardEvents, ...events, ...invEvents];
const audit = matchInvoices(projectAudit(ev, ships, ord.loads, undefined, true));
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const payHash = (st: ReturnType<typeof projectPay>) => hash(JSON.stringify({ ...st, tds: { ...st.tds, carriers: [...st.tds.carriers.entries()].sort() } }));

ok('seeded accruals unchanged', hash(JSON.stringify(accruals(ships, audit.contractFor, audit.invoices))) === 'e37f9678', hash(JSON.stringify(accruals(ships, audit.contractFor, audit.invoices))));
// some invoices approved, so the approved amounts are read back into the rows
const approvedInvs = audit.invoices.map((inv, i) => (i % 7 === 0 ? { ...inv, status: 'Approved' as const, approvedAmount: inv.total } : inv));
ok('accruals with approved invoices unchanged', hash(JSON.stringify(accruals(ships, audit.contractFor, approvedInvs))) === '6b6b744b', hash(JSON.stringify(accruals(ships, audit.contractFor, approvedInvs))));
// finance’s FX rate, not the sample one, prices the expected charges
setFx({ USD: 90.25, EUR: 99.5 });
ok('accruals at finance FX unchanged', hash(JSON.stringify(accruals(ships, audit.contractFor, approvedInvs))) === 'd4a26f18', hash(JSON.stringify(accruals(ships, audit.contractFor, approvedInvs))));
setFx({});
ok('seeded pay projection unchanged', payHash(projectPay(ev, audit.invoices, projectBilling(ev).invoices, now)) === 'ba852ead', payHash(projectPay(ev, audit.invoices, projectBilling(ev).invoices, now)));

// every event type the one pass collects, planted: terms, a client contract, TDS rates and a
// carrier’s tax details, tax markets, an approval, a dispute settled, a run drafted and
// approved, a receipt — over invoices approved, disputed and in review
let t = 1;
const E = (x: Record<string, unknown>) => ({ id: 'e' + t, aggregateId: '_pay', shipmentId: '_pay', occurredAt: now - 30 * D + t, recordedAt: now - 30 * D + t++, source: 'manual', actor: 'u', ...x }) as unknown as KernelEvent;
const inv = (id: string, partyId: string, status: string, total = 11800) =>
  ({ id, number: id.toUpperCase(), partyId, date: now - 25 * D, ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: '', amount: total - 1800 }, { n: 2, code: 'TAX', description: 'GST', ref: '', amount: 1800 }], total, status, approvedAmount: status === 'Approved' ? total : undefined, matches: [] }) as never;
const plantedInvs = [inv('a', 'TCI', 'Approved'), inv('b', 'VRL', 'Approved'), inv('c', 'DLV', 'Disputed'), inv('d', 'MAEU', 'Review')];
const clientInvs = [
  { id: 'ci1', number: 'CI-1', clientId: 'KES', status: 'approved', totalInr: 50000, credits: [{ status: 'approved', totalInr: 5000 }, { status: 'draft', totalInr: 999 }], draftedAt: now - 20 * D, decidedAt: now - 19 * D },
  { id: 'ci2', number: 'CI-2', clientId: 'AUR', status: 'draft', totalInr: 70000, credits: [], draftedAt: now - 10 * D },
] as never[];
const planted = [
  E({ type: 'PAY_TERMS_SET', scope: 'carrier', key: 'TCI', days: 60 }),
  E({ type: 'CLIENT_CONTRACT_SET', clientId: 'KES', terms: { paymentDays: 15 } }),
  E({ type: 'PAY_TERMS_SET', scope: 'client', key: 'KES', days: 90 }),
  E({ type: 'TDS_RATES_SET', rates: { individual: 1, other: 3, noPan: 20 } }),
  E({ type: 'CARRIER_TAX_SET', partyId: 'TCI', entity: 'other', panHeld: true, declarationFy: null }),
  E({ type: 'CARRIER_TAX_SET', partyId: 'VRL', entity: 'other', panHeld: false }),
  E({ type: 'TAX_MARKETS_SET', settings: cleanMarkets({ entities: [{ id: 'de-gmbh', name: 'Example GmbH', country: 'DE' }], rates: [], freightTaxedStates: [], clientEntity: {} }) }),
  E({ type: 'INVOICE_APPROVED', invoiceId: 'a', amount: 11800 }),
  E({ type: 'INVOICE_DISPUTED', invoiceId: 'c' }),
  E({ type: 'DISPUTE_SETTLED', invoiceId: 'b', credit: 800 }),
  E({ type: 'PAYRUN_DRAFTED', run: { id: 'r1', number: 'PAY-1', payOn: now - D, items: [{ invoiceId: 'a', amountInr: 11800, tdsInr: 300, tdsPct: 3 }] } }),
  E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'approved' }),
  E({ type: 'RECEIPT_RECORDED', invoiceId: 'ci1', amountInr: 20000 }),
  // noise the one pass must walk past, in the seeded log’s shape
  ...ev.slice(0, 500),
];
const st = projectPay(planted, plantedInvs, clientInvs, now);
ok('planted pay projection unchanged', payHash(st) === 'e8c49b5b', payHash(st));
ok('planted terms hold', st.terms.carrier.TCI === 60 && st.terms.client.KES === 90);
ok('the approved run paid its invoice at the run amount', st.payables.find((p) => p.invoiceId === 'a')?.paid === true && st.runs[0]?.status === 'approved');
ok('the receipt leaves the rest outstanding', st.receivables[0]?.outstandingInr === 25000, JSON.stringify(st.receivables));
done();
