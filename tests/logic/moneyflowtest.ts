// Where the money goes (#1076): every node and band adds up to the figures the screens show.
import { ok, done } from './_ok';
import { conv, type InvoiceState, type LineMatch, type LineStatus } from '../../src/kernel/audit';
import { ageing, practiceRecoveries, projectRecoveries, type RecoveryState } from '../../src/kernel/recovery';
import { recoveryRealised } from '../../src/kernel/metrics';
import { buildFlow, CASE_OUTCOMES, invoiceCells, invoiceFlow, MAX_TYPES, priceSteps, recoveryFlow, type Flow } from '../../src/kernel/moneyflow';

const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const T = Date.UTC(2026, 11, 1);
let n = 0;
/** An invoice the way matchInvoices leaves it: overbilled is the positive difference on the four flagged statuses. */
function inv(lines: [LineStatus, number, number | undefined][], more: Partial<InvoiceState> = {}): InvoiceState {
  const matches = lines.map(([status, amount, expected], i): LineMatch => ({
    n: i + 1, code: 'BASE', description: `Charge ${i + 1}`, ref: 'R', amount, status, expected, why: 'why',
    variance: expected != null ? amount - expected : ['duplicate', 'unexpected', 'included'].includes(status) ? amount : 0,
  }));
  const overbilled = matches.filter((m) => ['over', 'included', 'unexpected', 'duplicate'].includes(m.status)).reduce((a, m) => a + Math.max(0, m.variance), 0);
  const ccy = more.ccy ?? 'INR';
  return { id: `I${++n}`, partyId: 'MAEU', number: `N${n}`, date: T, ccy, lines: matches, total: matches.reduce((a, m) => a + m.amount, 0), receivedAt: T, receivedBy: 'u', source: 'sim', matches, holds: [], status: 'Review', overbilled, overbilledInr: conv(overbilled, ccy, 'INR'), usesCardsBy: [], ...more } as InvoiceState;
}
const adds = (f: Flow) =>
  near(f.sources.reduce((a, x) => a + x.inr, 0), f.inr) && near(f.targets.reduce((a, x) => a + x.inr, 0), f.inr) &&
  f.sources.every((s) => near(s.inr, f.bands.filter((b) => b.from === s.id).reduce((a, b) => a + b.inr, 0))) &&
  f.targets.every((t) => near(t.inr, f.bands.filter((b) => b.to === t.id).reduce((a, b) => a + b.inr, 0)));

const clean = inv([['ok', 1000, 990], ['pass', 180, undefined]], { status: 'Clean' });
const over = inv([['over', 1100, 1000], ['no-evidence', 300, undefined]]);
const disputed = inv([['over', 1200.337, 1000], ['no-evidence', 50, undefined]], { status: 'Disputed', dispute: { lines: [1], amount: 200.34, note: '', by: 'u', at: T } });
const credited = inv([['ok', 5000, 5000], ['unexpected', 400, 0], ['included', 100, 0]], { ccy: 'USD', status: 'Exported', dispute: { lines: [3], amount: 500, note: '', by: 'u', at: T }, credit: 350, approvedAmount: 5150 });
const generous = inv([['ok', 5000, 5000], ['over', 1100, 1000]], { status: 'Approved', credit: 250, approvedAmount: 5850 });
const cut = inv([['over', 900, 700]], { status: 'Approved', approvedAmount: 750 });
const paid = inv([['duplicate', 800, undefined]], { status: 'Exported', approvedAmount: 800 });
const loose = inv([['ok', 100, 100], ['accepted', 40, 10], ['under', 80, 100], ['over', -20, -50]], { total: 260 });
const all = [clean, over, disputed, credited, generous, cut, paid, loose];
const f = invoiceFlow(all);
const caught = all.reduce((a, i) => a + i.overbilledInr, 0);
const recovered = all.reduce((a, i) => a + (i.credit ? conv(i.credit, i.ccy, 'INR') : 0), 0);

ok('each invoice\'s parts add up to what it billed', all.every((i) => near(invoiceCells(i).reduce((a, c) => a + c.inr, 0), conv(i.total, i.ccy, 'INR'))));
ok('questioned and settled money add up to the total billed', near(f.questioned.inr + f.settled.inr, f.billedInr) && f.billedInr > 0);
ok('nodes and bands add up on both sides', adds(f.questioned) && adds(f.settled));
ok('the overbilling reasons are Overbilling caught', near(f.overbilledInr, caught) && near(f.questioned.sources.filter((s) => ['over', 'included', 'unexpected', 'duplicate'].includes(s.id)).reduce((a, s) => a + s.inr, 0), caught), `${f.overbilledInr} ${caught}`);
ok('the credit node is Credits recovered, also when it is more than was questioned', near(f.creditInr, recovered) && near(f.questioned.targets.find((t) => t.id === 'credit')!.inr, recovered), `${f.creditInr} ${recovered}`);
const flow = (i: InvoiceState) => Object.fromEntries(invoiceCells(i).map((c) => [`${c.from}>${c.to}`, Math.round(c.inr * 100) / 100]));
ok('a credit comes off the disputed line first', near(flow(credited)['included>credit'], conv(100, 'USD', 'INR')) && near(flow(credited)['unexpected>credit'], conv(250, 'USD', 'INR')) && near(flow(credited)['unexpected>approved'], conv(150, 'USD', 'INR')), JSON.stringify(flow(credited)));
ok('a credit beyond the flags is named', flow(generous)['beyond>credit'] === 150 && flow(generous)['matched>approved'] === 5850);
ok('approved for less is a cut, the rest was approved as billed', flow(cut)['over>cut'] === 150 && flow(cut)['over>approved'] === 50);
ok('a line in dispute is in dispute, the unproven line beside it is still open', near(flow(disputed)['over>dispute'], 200.34) && flow(disputed)['no-evidence>open'] === 50);
ok('an open flagged invoice is still open', flow(over)['over>open'] === 100 && flow(over)['no-evidence>open'] === 300 && flow(over)['matched>waiting'] === 1000);
ok('no invoices, no flow', invoiceFlow([]).billedInr === 0 && !invoiceFlow([]).questioned.bands.length);
ok('rounding is summed but never counted as an invoice', buildFlow([{ id: 'a', from: 'x', to: 'y', inr: 0.01 }], [['x', 'X']], [['y', 'Y']]).inr === 0.01 && !buildFlow([{ id: 'a', from: 'x', to: 'y', inr: 0.01 }], [['x', 'X']], [['y', 'Y']]).bands.length);

// ---------- one invoice ----------
ok('contract price and every step add up to the billed price', all.every((i) => { const p = priceSteps(i); return near(p.contract + p.steps.reduce((a, s) => a + s.delta, 0), i.total) && p.billed === i.total; }));
ok('the steps over contract are the invoice\'s overbilled amount', all.filter((i) => i !== loose).every((i) => near(priceSteps(i).steps.filter((s) => s.kind === 'over').reduce((a, s) => a + s.delta, 0), i.overbilled)));
ok('tax passed through is not a step', priceSteps(clean).steps.length === 1 && priceSteps(clean).same === 1);

// ---------- recoveries ----------
const now = T;
const L = projectRecoveries(practiceRecoveries({ canSimulate: true, now, clients: ['KES', 'ORB'], carriers: ['MAEU', 'CMDU'], ships: [], ledger: { cases: [], terms: new Map() } }), now);
const r = recoveryFlow(L.cases);
const to = (id: string) => r.targets.find((t) => t.id === id)?.inr ?? 0;
const real = recoveryRealised(L.cases, 0, now + 1);
ok('recovery nodes and bands add up to everything asked', L.cases.length > 5 && adds(r) && near(r.inr, L.cases.reduce((a, c) => a + c.amountInr, 0)));
ok('the open steps are the open total on the page', near(to('raised') + to('acknowledged') + to('agreed'), ageing(L.cases, now).reduce((a, x) => a + x.total, 0)));
ok('what came back is the realised figure, and the shortfall is the rest of what was asked', near(to('realised'), real.realisedInr) && near(to('short'), real.askedInr - real.realisedInr));
ok('every case status has a place', L.cases.every((c) => CASE_OUTCOMES.some(([id]) => id === c.status)));
const many = Array.from({ length: MAX_TYPES + 3 }, (_, i) => ({ ...L.cases[0], id: `m${i}`, type: `type-${i}`, amountInr: 100 + i, status: 'raised' }) as RecoveryState);
ok('smaller types share one node and nothing is lost', recoveryFlow(many).sources.length === MAX_TYPES && adds(recoveryFlow(many)) && near(recoveryFlow(many).inr, many.reduce((a, c) => a + c.amountInr, 0)));
const gain = { ...L.cases[0], id: 'g', status: 'realised', amountInr: 100, realisedInr: 104 } as RecoveryState;
ok('more back than asked, from the exchange rate, still adds up', near(recoveryFlow([gain]).inr, 100) && adds(recoveryFlow([gain])));
done();
