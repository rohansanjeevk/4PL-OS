// What can still be asked back once a bill is decided (#1593): what a credit covered, and what was never paid, is not asked for
// again. The bill is ₹1,11,499.55 against a contract of ₹1,00,000: ₹9,999.55 over on the freight and ₹1,500 with no basis.
import { ok, done } from './_ok';
import { matchInvoices, projectAudit, type Invoice, type InvoiceState, type RateCard } from '../../src/kernel/audit';
import { overpayments } from '../../src/kernel/findings';
import { projectPay } from '../../src/kernel/payables';
import { candidates, caseErrors, casesFromInvoice } from '../../src/kernel/recovery';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6, 30);
let n = 0;
const E = (x: object, at = now - 5 * D + n) => ({ id: `e${++n}`, aggregateId: '_t', shipmentId: '_t', occurredAt: at, recordedAt: at, source: 'manual', actor: 'asha', ...x }) as KernelEvent;
const ships = new Map([['s1', {
  id: 's1', plan: { ref: 'S1', refs: {}, clientId: 'KES', weightKg: 8000, origin: 'GGN', destination: 'BHW' },
  legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId: 'TCI', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: now - 9 * D, act: now - 9 * D }, { code: 'DELIVERED', plannedAt: now - 7 * D, act: now - 7 * D }] }],
  actualDelivery: now - 7 * D, podUploaded: true, plannedEta: now - 7 * D, predictedEta: now - 7 * D, events: [],
}]]) as unknown as Parameters<typeof projectAudit>[1];
const card: RateCard = { id: 'rc:TCI:GGN:BHW', version: 1, partyId: 'TCI', from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 100000 }, charges: [], validFrom: now - 100 * D, validTo: now + 100 * D };
const TOTAL = 111499.55;
const OVER = 11499.55;
const invoice: Invoice = { id: 'i', partyId: 'TCI', number: 'TCI-1', date: now - 5 * D, ccy: 'INR', total: TOTAL, lines: [{ n: 1, code: 'BASE', description: 'Line haul', ref: 'S1', amount: 109999.55 }, { n: 2, code: 'LOADING', description: 'Loading', ref: 'S1', amount: 1500 }] };
const base = [E({ type: 'RATECARD_PUBLISHED', card }, now - 60 * D), E({ type: 'INVOICE_RECEIVED', invoice })];
const dispute = (lines = [1, 2], amount = OVER) => E({ type: 'INVOICE_DISPUTED', invoiceId: 'i', lines, amount, note: '' });
const settle = (credit: number) => E({ type: 'DISPUTE_SETTLED', invoiceId: 'i', credit });
const approve = E({ type: 'INVOICE_APPROVED', invoiceId: 'i', amount: TOTAL });
const none = { cases: [] };
const inv = (...evs: KernelEvent[]): InvoiceState => matchInvoices(projectAudit([...base, ...evs], ships, new Map())).invoices.find((x) => x.id === 'i')!;
const asked = (i: InvoiceState) => +casesFromInvoice(i, ships, none).reduce((a, c) => a + c.amount, 0).toFixed(2);

ok('both lines are flagged', inv().matches.map((m) => m.status).join() === 'over,unexpected', inv().matches.map((m) => m.status).join());
ok('before a decision, all of it is in question', asked(inv()) === OVER && asked(inv(dispute())) === OVER, String(asked(inv())));
ok('a full credit leaves nothing to ask', asked(inv(dispute(), settle(OVER))) === 0 && candidates([inv(dispute(), settle(OVER))], [], ships, none).invoices.length === 0);
const part = inv(dispute(), settle(3000));
ok('after a part credit only the rest is asked, to the paisa', asked(part) === 8499.55, String(asked(part)));
const c = casesFromInvoice(part, ships, none);
ok('and the case is good to open and says so', c.every((x) => !caseErrors(x).length) && c[0].evidence.some((e) => /credit of 3000\.00 INR/.test(e)), JSON.stringify(c.map((x) => x.evidence)));
ok('settled with none, the carrier was right: nothing is asked', asked(inv(dispute(), settle(0))) === 0);
ok('approved in full without a dispute, it was paid over the contract', asked(inv(approve)) === OVER);
ok('a line left out of the dispute is still asked', asked(inv(dispute([1], 9999.55), settle(9999.55))) === 1500, String(asked(inv(dispute([1], 9999.55), settle(9999.55)))));
ok('a credit above what was over leaves nothing, never less', asked(inv(dispute(), settle(50000))) === 0);

// paid in full first, settled afterwards: the credit is a finding against the payment, the rest a case, and no rupee is in both
const run = { id: 'r1', number: 'PAY-1', payOn: now - D, items: [{ invoiceId: 'i', amountInr: TOTAL }] };
const paid = [approve, E({ type: 'PAYRUN_DRAFTED', run }), E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'approved' })];
for (const [credit, rest] of [[OVER, 0], [3000, 8499.55]]) {
  const evs = [...paid, settle(credit)];
  const i = inv(...evs);
  const pay = projectPay([...base, ...evs], [i], [], now);
  const over = overpayments({ invoices: [i], runs: pay.runs, now, sandbox: false }).filter((f) => f.rule === 'paid-over').reduce((a, f) => a + f.amount, 0);
  ok(`paid, then credited ${credit}: ${rest} is a case and ${credit} a finding`, asked(i) === rest && Math.abs(over - credit) < 0.005, `case ${asked(i)}, finding ${over}`);
}
done();
