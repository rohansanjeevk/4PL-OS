// An invoice whose lines do not come to its total is never Clean (#1423): one rule in audit.ts, used by the Invoices tab,
// the Finance desk, Before paying and the free audit. What was approved before stays approved, and is listed once.
import { ok, done } from './_ok';
import { chargeFromText, matchInvoices, projectAudit, totalGap, type Invoice, type InvoiceState, type RateCard } from '../../src/kernel/audit';
import { financeProposals, mayGoAlone, projectThreads } from '../../src/kernel/financeaudit';
import { payBoard } from '../../src/kernel/beforepaying';
import { overpayments } from '../../src/kernel/findings';
import { projectRecoveries } from '../../src/kernel/recovery';
import { auditProspect, type ProspectLine } from '../../src/kernel/prospect';
import { invoicesMatched } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6, 30);
let n = 0;
const E = (x: object, at = now - 5 * D) => ({ id: `e${++n}`, aggregateId: '_t', shipmentId: '_t', occurredAt: at, recordedAt: at, source: 'manual', actor: 'admin', ...x }) as KernelEvent;
const ids = ['exact', 'round', 'short', 'less', 'tax', 'credit', 'broken'];
const ships = new Map(ids.map((id) => [id, {
  id, plan: { ref: id.toUpperCase(), refs: {}, clientId: 'KES', weightKg: 8000, origin: 'GGN', destination: 'BHW' },
  legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId: 'TCI', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: now - 9 * D, act: now - 9 * D }, { code: 'DELIVERED', plannedAt: now - 7 * D, act: now - 7 * D }] }],
  actualDelivery: now - 7 * D, podUploaded: true, plannedEta: now - 7 * D, predictedEta: now - 7 * D, events: [],
}])) as unknown as Parameters<typeof projectAudit>[1];
const card: RateCard = { id: 'rc:TCI:GGN:BHW', version: 1, partyId: 'TCI', from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 100000 }, charges: [], validFrom: now - 100 * D, validTo: now + 100 * D };
const inv = (id: string, lines: [string, number][], total: number): Invoice => ({ id, partyId: 'TCI', number: `TCI-${id}`, date: now - 5 * D, ccy: 'INR', lines: lines.map(([d, a], i) => ({ n: i + 1, code: chargeFromText(d), description: d, ref: id.toUpperCase(), amount: a })), total });
const base = [
  E({ type: 'RATECARD_PUBLISHED', card }, now - 60 * D),
  ...[
    inv('exact', [['Line haul', 100000]], 100000),
    inv('round', [['Line haul', 99999.6]], 100000),
    inv('short', [['Line haul', 100000]], 150000),
    inv('less', [['Line haul', 100000]], 90000),
    inv('tax', [['Line haul', 100000], ['GST 12%', 12000]], 100000), // the tax line left out of the total
    inv('credit', [['Line haul credit', -5000]], -5200),
    inv('broken', [['Line haul', 100000]], NaN),
  ].map((invoice) => E({ type: 'INVOICE_RECEIVED', invoice })),
];
const run = (evs: KernelEvent[]) => {
  const p = projectAudit(evs, ships, new Map());
  const m = matchInvoices(p);
  return { p, m, of: (id: string) => m.invoices.find((i) => i.id === id)! };
};
const a = run(base);
ok('lines that come to the total are clean', a.of('exact').status === 'Clean' && a.of('exact').totalOff === undefined);
ok('rounding within a rupee is allowed', a.of('round').status === 'Clean');
ok('a total above the lines goes to review, and says by how much', a.of('short').status === 'Review' && a.of('short').totalOff === 50000 && a.of('short').holds.some((h) => /₹1,00,000.*₹1,50,000.*₹50,000 more/.test(h)), a.of('short').holds.join());
ok('so does a total below them', a.of('less').status === 'Review' && a.of('less').totalOff === -10000 && a.of('less').holds.some((h) => /₹10,000 less/.test(h)));
ok('a tax line counts as a line', a.of('tax').status === 'Review' && a.of('tax').totalOff === -12000 && a.of('tax').matches.every((m) => m.status === 'ok' || m.status === 'pass'));
ok('a credit note keeps its own rules', a.of('credit').status === 'Clean' && !a.of('credit').holds.length);
ok('a total that is not a number is never clean', a.of('broken').status === 'Review');
ok('a foreign currency allows 5 cents, exactly', totalGap(100.05, [{ amount: 100 }], 'USD') === null && totalGap(100.06, [{ amount: 100 }], 'USD') === 0.06 && totalGap(101, [{ amount: 100 }], 'INR') === null);

const forty = Array.from({ length: 40 }, () => ({ amount: 100 }));
ok('a 40-line invoice may be out by half a rupee a line, and no more', totalGap(4020, forty, 'INR') === null && totalGap(3980, forty, 'INR') === null && totalGap(4020.01, forty, 'INR') === 20.01 && totalGap(3979.99, forty, 'INR') === -20.01);
ok('and by half a cent a line in another currency', totalGap(4000.2, forty, 'USD') === null && totalGap(4000.21, forty, 'USD') === 0.21);
ok('two lines or fewer keep the flat rupee', totalGap(202, forty.slice(0, 2), 'INR') === 2);
const first = invoicesMatched(a.m.invoices);
ok('“Matched first time” leaves out a total its lines do not come to', first.n === 7 && first.k === 3, JSON.stringify(first));

const st = { invoices: a.m.invoices, ledger: projectRecoveries(base, now), threads: projectThreads(base), ships, cards: a.p.cards, contractFor: a.m.contractFor, sandbox: false };
const steps = financeProposals(st, now);
const step = (id: string) => steps.find((s) => s.invoiceId === id);
ok('Finance asks about it and never approves it', ['short', 'less', 'tax'].every((id) => step(id)?.step === 'question') && step('exact')?.step === 'approve');
ok('and may not approve it alone, even from an older proposal', mayGoAlone({ ...step('exact')!, invoiceId: 'short' }, a.of('short'), now) !== null);
const rows = payBoard({ staging: [], invoices: a.m.invoices, terms: {}, ships, contractFor: a.m.contractFor }).rows;
ok('Before paying says it once', ['short', 'less', 'tax'].every((id) => { const r = rows.find((x) => x.id === id)!; return r.outcome === 'cannot' && r.why.length === 1 && /the total says/.test(r.why[0]); }));

// ---- approved before the rule ----
const decided = [...base, E({ type: 'INVOICE_APPROVED', invoiceId: 'short', amount: 150000 }, now - D), E({ type: 'INVOICE_APPROVED', invoiceId: 'less', amount: 90000 }, now - D), E({ type: 'INVOICE_APPROVED', invoiceId: 'exact', amount: 100000 }, now - D)];
const b = run(decided);
ok('what was approved stays approved at its amount', b.of('short').status === 'Approved' && b.of('short').approvedAmount === 150000);
const find = (invoices: InvoiceState[]) => overpayments({ invoices, runs: [], now, sandbox: false });
const fs = find(b.m.invoices);
ok('and is listed once, for what went beyond the lines', fs.length === 1 && fs[0].rule === 'over-lines' && fs[0].amount === 50000 && /not paid yet/.test(fs[0].evidence.join()), JSON.stringify(fs));
ok('a credit settled since takes its part off', find(run([...decided, E({ type: 'DISPUTE_SETTLED', invoiceId: 'short', credit: 50000 })]).m.invoices).length === 0);

// ---- the free audit ----
const line = (total: number): ProspectLine => ({ row: 2, invoice: 'X1', carrier: 'Konkan', date: now - 5 * D, ref: 'R1', origin: 'Pune', destination: 'Mumbai', charge: 'Freight', code: 'BASE', amount: 200000, ccy: 'INR', total }) as ProspectLine;
const free = (total: number) => auditProspect({ lines: [line(total)], rates: [], legs: [], simulated: true, files: [] }, now).findings.filter((f) => f.kind === 'arithmetic').map((f) => f.recoverable).join();
ok('the free audit uses the same rounding', free(200001) === '' && free(200150) === '150' && free(199000) === '');
done();
