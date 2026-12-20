// Paying carriers and cash (#124): payables from approved invoices and terms, disputes held, payment runs
// checked in code and approved by an admin, receivables net of credits and receipts, ageing and cash by week.
import { ok, done } from './_ok';
import { projectPay, duePayables, ageing, cashByWeek, openPayables, openReceivables, DEFAULT_TERMS } from '../../src/kernel/payables';
import { overpayments } from '../../src/kernel/findings';
import { weekStart, WEEK } from '../../src/kernel/allocation';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const now = weekStart(Date.UTC(2026, 11, 16)) + 2 * D;
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_pay', shipmentId: '_pay', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const inv = (id: string, status: string, total: number, daysAgo: number, extra: any = {}) => ({ id, number: id.toUpperCase(), partyId: 'MAEU', date: now - daysAgo * D, ccy: 'INR', lines: [], total, status, ...extra }) as any;
const invoices = [inv('a', 'Approved', 1000, 40, { approvedAmount: 900 }), inv('b', 'Exported', 2000, 10), inv('c', 'Disputed', 500, 5), inv('d', 'Review', 700, 3), inv('e', 'Approved', 300, 100)];
const cinv = (id: string, total: number, daysAgo: number, credits: any[] = []) => ({ id, number: id.toUpperCase(), clientId: 'KES', status: 'approved', totalInr: total, subtotalInr: total / 1.18, decidedAt: now - daysAgo * D, draftedAt: 0, credits, creditedInr: 0 }) as any;
const clients = [cinv('x', 11800, 50, [{ status: 'approved', totalInr: 1180, amountInr: 1000 }, { status: 'draft', totalInr: 590, amountInr: 500 }]), cinv('y', 5000, 5), { ...cinv('z', 999, 5), status: 'draft' }];
let st = projectPay([], invoices, clients, now);
ok('approved and exported invoices are payable at the approved amount', st.payables.length === 3 && st.payables.find((p) => p.invoiceId === 'a')!.amountInr === 900);
ok('a payable is due on the invoice date plus the default terms', st.payables.find((p) => p.invoiceId === 'b')!.dueAt === now - 10 * D + DEFAULT_TERMS.carrier * D);
ok('disputed invoices are held in full; invoices in review are not payable', st.held === 1 && st.heldInr === 500 && st.inReview === 1);
st = projectPay([E({ type: 'PAY_TERMS_SET', scope: 'carrier', key: 'MAEU', days: 60 }), E({ type: 'PAY_TERMS_SET', scope: 'carrier', key: 'MAEU', days: 9999 })], invoices, clients, now);
ok('carrier terms move the due date; absurd terms are ignored', st.payables.find((p) => p.invoiceId === 'b')!.dueAt === now + 50 * D);
st = projectPay([], invoices, clients, now);
ok('what is due within a week and not in a run', duePayables(st, now + 7 * D).map((p) => p.invoiceId).join() === 'e,a');
const x = st.receivables.find((r) => r.invoiceId === 'x')!;
ok('a receivable is the invoice less approved credit notes with GST', st.receivables.length === 2 && x.amountInr === 11800 - 1180 && x.dueAt === now - 5 * D);

const run = { id: 'r1', number: 'PAY-1', payOn: now + 2 * D, items: [{ invoiceId: 'a', amountInr: 900 }, { invoiceId: 'e', amountInr: 300 }] };
const drafted = E({ type: 'PAYRUN_DRAFTED', run });
st = projectPay([drafted], invoices, clients, now);
ok('a drafted run holds its invoices', st.runs[0].status === 'draft' && st.runs[0].totalInr === 1200 && duePayables(st, now + 7 * D).length === 0);
const bad = (items: any[]) => projectPay([E({ type: 'PAYRUN_DRAFTED', run: { ...run, id: 'bad', items } })], invoices, clients, now).runs.length;
ok('a run paying more than is owed is refused', bad([{ invoiceId: 'a', amountInr: 1000 }]) === 0);
ok('a run holding a disputed or unknown invoice is refused', bad([{ invoiceId: 'c', amountInr: 500 }]) === 0 && bad([{ invoiceId: 'nope', amountInr: 1 }]) === 0);
ok('a run listing an invoice twice is refused', bad([{ invoiceId: 'a', amountInr: 400 }, { invoiceId: 'a', amountInr: 400 }]) === 0);
st = projectPay([drafted, E({ type: 'PAYRUN_DRAFTED', run: { ...run, id: 'r2', items: [{ invoiceId: 'a', amountInr: 900 }] } })], invoices, clients, now);
ok('an invoice sits in one live run only', st.runs.length === 1);
st = projectPay([drafted, E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'void' })], invoices, clients, now);
ok('voiding a run frees its invoices', st.runs[0].status === 'void' && duePayables(st, now + 7 * D).length === 2);
const approved = [drafted, E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'approved' }), E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'void' })];
st = projectPay(approved, invoices, clients, now);
ok('an approved run stays approved and records who approved it', st.runs[0].status === 'approved' && st.runs[0].decidedBy === 'u');
ok('approving a payment run needs admin access', !allows('contributor', 'PAYRUN_DECIDED') && allows('admin', 'PAYRUN_DECIDED') && allows('contributor', 'PAYRUN_DRAFTED'));
ok('an approved run counts as paid once its pay date has passed', openPayables(projectPay(approved, invoices, clients, now + 3 * D)).map((p) => p.invoiceId).join() === 'b' && openPayables(st).length === 3);

// a credit settled after a run was approved (#581): the run keeps the amounts it was approved with, and the
// difference is a paid-over finding, not a missing run
const credited = invoices.map((i: any) => (i.id === 'a' ? { ...i, approvedAmount: 700, credit: 300 } : i));
const run9 = { id: 'r9', number: 'PAY-9', payOn: now - D, items: [{ invoiceId: 'a', amountInr: 900 }] };
const creditAfter = [
  E({ type: 'INVOICE_APPROVED', invoiceId: 'a', amount: 900 }),
  E({ type: 'PAYRUN_DRAFTED', run: run9 }),
  E({ type: 'PAYRUN_DECIDED', runId: 'r9', decision: 'approved' }),
  E({ type: 'DISPUTE_SETTLED', invoiceId: 'a', credit: 300 }),
];
st = projectPay(creditAfter, credited, clients, now);
ok('a credit settled after approval does not make the run vanish', st.runs.length === 1 && st.runs[0].status === 'approved' && st.runs[0].totalInr === 900, JSON.stringify(st.runs));
ok('the payable in an approved run leaves at the approved amount and counts as paid', (() => { const p = st.payables.find((x) => x.invoiceId === 'a')!; return p.amountInr === 900 && p.runId === 'r9' && p.paid; })(), JSON.stringify(st.payables.find((x) => x.invoiceId === 'a')));
ok('the difference appears as a paid-over finding', overpayments({ invoices: credited, runs: st.runs, now, sandbox: false }).some((f) => f.rule === 'paid-over' && f.amount === 200), JSON.stringify(overpayments({ invoices: credited, runs: st.runs, now, sandbox: false })));
const creditBefore = [E({ type: 'INVOICE_APPROVED', invoiceId: 'a', amount: 900 }), E({ type: 'DISPUTE_SETTLED', invoiceId: 'a', credit: 300 })];
ok('a run drafted after the credit for the old amount is still refused', projectPay([...creditBefore, E({ type: 'PAYRUN_DRAFTED', run: { ...run9, id: 'r10' } })], credited, clients, now).runs.length === 0);
ok('a run drafted after the credit for the amount now owed is accepted', projectPay([...creditBefore, E({ type: 'PAYRUN_DRAFTED', run: { ...run9, id: 'r11', items: [{ invoiceId: 'a', amountInr: 700 }] } })], credited, clients, now).runs.length === 1);
ok('a run drafted before the invoice was approved is refused', projectPay([E({ type: 'PAYRUN_DRAFTED', run: { ...run9, id: 'r12' } }), E({ type: 'INVOICE_APPROVED', invoiceId: 'a', amount: 900 })], invoices, clients, now).runs.length === 0);

const ag = ageing(openPayables(projectPay([], invoices, clients, now)), now);
ok('ageing groups by days past due', ag.notDue === 2000 && ag.d30 === 900 && ag.d60 === 0 && ag.over === 300 && ag.total === 3200);
st = projectPay([E({ type: 'RECEIPT_RECORDED', invoiceId: 'x', amountInr: 5000 }), E({ type: 'RECEIPT_RECORDED', invoiceId: 'y', amountInr: 99999 })], invoices, clients, now);
ok('receipts reduce what is outstanding, never below zero', st.receivables.find((r) => r.invoiceId === 'x')!.outstandingInr === 5620 && openReceivables(st).length === 1);

const cw = cashByWeek(projectPay(approved, invoices, clients, now), now, 8);
ok('overdue money lands in the first week; an approved run moves to its pay date', cw[0].week === weekStart(now) && cw[0].outInr === 1200 && cw[0].inInr === 10620);
const wb = Math.floor((weekStart(now + 20 * D) - weekStart(now)) / WEEK);
ok('each payable and receivable falls in the week it is due', cw[wb].outInr === 2000 && cw.reduce((a, w) => a + w.inInr, 0) === 10620 + 5000);
ok('the running net adds up', Math.abs(cw[7].cumulativeInr - (15620 - 3200)) < 1e-6);
done();
