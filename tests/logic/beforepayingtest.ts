// Before paying (#1403): a practice day of invoices goes from Intake to an outcome, none is lost or counted twice, a
// missing value is asked for and never filled in, and an invoice "agrees" exactly when the Finance desk would approve it.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { projectAudit, matchInvoices, type Invoice } from '../../src/kernel/audit';
import { sampleSeed } from '../../src/kernel/samplecards';
import { stageText } from '../../src/kernel/intakedesk';
import { docInvoiceId, draftOf, lacking, payBoard, toEnter, type PayBoard } from '../../src/kernel/beforepaying';
import { practiceDay } from '../../src/kernel/practicebills';
import { BEFORE_PAYING, beforePaying } from '../../src/kernel/metrics';
import { projectRecoveries } from '../../src/kernel/recovery';
import { financeProposals, projectThreads } from '../../src/kernel/financeaudit';
import { settleInvoiceItem } from '../../src/ui/invoiceitem';
import { INTAKE_POST } from '../../src/kernel/agents/intake';
import type { StagingItem } from '../../src/kernel/intake';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 16, 9);
const base: KernelEvent[] = sampleSeed({ workspace: 'sandbox', now: now - 90 * D, cards: new Map(), dieselWeeks: new Set(), has: () => false });
base.push(...sampleSeed({ workspace: 'sandbox', now, cards: new Map(), dieselWeeks: new Set(), has: () => false }).filter((e) => e.type === 'DIESEL_PRICE_SET'));
for (let i = 0; i < 100; i++) {
  const { id, plan, createdAt } = makePlan(i, 99, now);
  const c = creationEvent(id, plan, createdAt);
  base.push(c, ...dueEvents(project([c], now).get(id)!, new Set(), now));
}
const ships = project(base, now);
const auditOf = (evs: KernelEvent[]) => {
  const p = projectAudit(evs, ships, new Map(), undefined, true);
  return { p, ...matchInvoices(p) };
};
let n = 0;
const item = (x: ReturnType<typeof stageText>, at = now): StagingItem => ({ ...x, id: `stg_${++n}`, createdAt: at, createdBy: 'u1', status: 'pending' });
const received = (invoice: Invoice, at = now) => ({ id: `r-${invoice.id}`, aggregateId: invoice.id, shipmentId: invoice.id, type: 'INVOICE_RECEIVED', invoice, occurredAt: at, recordedAt: at, source: 'document', actor: 'u1' }) as KernelEvent;
const board = (staging: StagingItem[], evs: KernelEvent[]): PayBoard => {
  const m = auditOf(evs);
  return payBoard({ staging, invoices: m.invoices, terms: {}, ships, contractFor: m.contractFor });
};
/** Every arrival is in exactly one place. */
const whole = (b: PayBoard, staging: StagingItem[], evs: KernelEvent[]) => {
  const ids = new Set([...staging.map((s) => docInvoiceId(s.id)), ...auditOf(evs).invoices.map((i) => i.id)]);
  const placed = [...b.rows.map((r) => r.id), ...b.copies.map((c) => docInvoiceId(c.item.id))];
  return placed.length + b.rejected === ids.size && new Set(placed).size === placed.length && placed.every((x) => ids.has(x));
};

// ---- a day arrives ----
const m0 = auditOf(base);
const staging = practiceDay(ships, m0.contractFor, m0.invoices, [], now).map((x) => item(x));
ok('a practice day is seven invoices, one of them sent twice', staging.length === 8, String(staging.length));
ok('each says it is simulated', staging.every((s) => /simulated/.test(s.raw!.summary!) && /practice/.test(s.label)));
const b0 = board(staging, base);
const f0 = beforePaying(b0.rows, now);
ok('five can be checked, two cannot, one is a copy', f0.n.arrived === 5 && f0.n.cannot === 2 && b0.copies.length === 1, JSON.stringify([f0.n, b0.rows.map((r) => r.why), b0.copies.length]));
ok('none is lost or counted twice on arrival', whole(b0, staging, base));
ok('what is missing is said', b0.rows.some((r) => r.why.includes('the charge lines')) && b0.rows.some((r) => r.why.some((w) => /container/.test(w))));

// ---- checked against the contract ----
const ready = toEnter(b0.rows);
const evs1 = [...base, ...ready.map((x) => received(x.invoice, now + 1000))];
const b1 = board(staging, evs1);
const f1 = beforePaying(b1.rows, now + D);
ok('none is lost or counted twice once checked', whole(b1, staging, evs1) && b1.rows.length === b0.rows.length, `${b1.rows.length}`);
ok('every one has an outcome', f1.n.arrived === 0 && f1.n.agrees + f1.n.doubtful + f1.n.cannot === 7, JSON.stringify(f1.n));
ok('all three outcomes turn up', f1.n.agrees > 0 && f1.n.doubtful > 0 && f1.n.cannot > 0, JSON.stringify([f1.n, b1.rows.map((r) => r.why)]));
ok('checking the same papers again changes nothing', JSON.stringify(board(staging, [...evs1, ...ready.map((x) => received(x.invoice, now + 1000))]).rows.map((r) => [r.id, r.outcome, r.totalInr])) === JSON.stringify(b1.rows.map((r) => [r.id, r.outcome, r.totalInr])));
ok('arrival is when it reached Intake, not when it was checked', b1.rows.every((r) => r.arrivedAt === now));
ok('a doubt has a reason and an amount', b1.rows.filter((r) => r.outcome === 'doubtful').every((r) => r.why.length > 0 && r.doubt > 0 && r.doubt <= r.total! + 0.01));
ok('due is the invoice date plus 30 days with no terms set', b1.rows.every((r) => !r.invoice || r.dueAt === r.invoice.date + 30 * D));

// ---- the same judgement as the Finance desk ----
const m1 = auditOf(evs1);
const steps = financeProposals({ invoices: m1.invoices, ledger: projectRecoveries(evs1, now), threads: projectThreads(evs1), ships, cards: m1.p.cards, contractFor: m1.contractFor, sandbox: true }, now);
const step = (id: string) => steps.find((s) => s.invoiceId === id)?.step;
ok('agrees exactly when Finance would approve, in doubt exactly when it would dispute', b1.rows.filter((r) => r.invoice).every((r) => (r.outcome === 'agrees') === (step(r.id) === 'approve') && (r.outcome === 'doubtful') === (step(r.id) === 'dispute')), JSON.stringify(b1.rows.map((r) => [r.outcome, step(r.id)])));

// ---- decided ----
const good = b1.rows.find((r) => r.outcome === 'agrees')!;
const bad = b1.rows.find((r) => r.outcome === 'doubtful')!;
const say = (x: object, at: number) => ({ id: `d-${at}`, aggregateId: 'x', shipmentId: 'x', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1', ...x }) as KernelEvent;
const evs2 = [...evs1, say({ type: 'INVOICE_APPROVED', invoiceId: good.id, amount: good.total }, now + 2000), say({ type: 'INVOICE_DISPUTED', invoiceId: bad.id, lines: [1], amount: bad.doubt, note: 'Above the card' }, now + 3000)];
const b2 = board(staging, evs2);
const f2 = beforePaying(b2.rows, now + D);
ok('an approved invoice is no longer waiting, and still counted once', f2.n.decided === 1 && f2.open === 6 && f2.all === 7 && whole(b2, staging, evs2));
ok('a disputed invoice stays held back in full', b2.rows.find((r) => r.id === bad.id)!.outcome === 'doubtful' && Math.abs(f2.heldInr - f1.heldInr) < 0.01);
const aside = staging.map((s) => (s.id === b0.copies[0].item.id ? { ...s, status: 'rejected' as const } : s));
ok('a copy put aside is counted as put aside', board(aside, evs2).copies.length === 0 && board(aside, evs2).rejected === 1 && whole(board(aside, evs2), aside, evs2));
ok('a second practice day brings other invoices', (() => {
  const more = practiceDay(ships, m1.contractFor, m1.invoices, staging, now).map((x) => item(x));
  const old = new Set(staging.map((s) => draftOf(s).number));
  return more.length > 1 && more.every((s) => !old.has(draftOf(s).number));
})());

// ---- the figures ----
const R = (outcome: 'agrees' | 'doubtful' | 'cannot' | 'arrived' | 'decided', totalInr: number | null, doubtInr = 0, age = 1, dueIn = 5) => ({ outcome, totalInr, doubtInr, arrivedAt: now - age * D, dueAt: now + dueIn * D });
const g = beforePaying([R('agrees', 100), R('doubtful', 1000, 120, 3, -1), R('cannot', 50, 0, 2), R('cannot', null), R('arrived', 7), R('decided', 9999, 0, 40, -9)], now);
ok('held back is the whole bill of what is in doubt or cannot be checked', g.heldInr === 1050 && g.doubtInr === 120 && g.noTotal === 1);
ok('a decided invoice is not waiting, overdue or held', g.open === 5 && g.overdue === 1 && g.waitDays === 1 && g.waitRange === null);
ok('from six invoices the wait has a range', beforePaying(Array.from({ length: 8 }, (_, i) => R('agrees', 1, 0, i)), now).waitRange?.length === 2);
ok('the definition says the amounts are never added', /never added/.test(BEFORE_PAYING.definition));

// ---- nothing is made up ----
const paper = (over: Record<string, string | null> = {}) => {
  const d = draftOf(staging[0]);
  const l: Record<string, string | null> = { carrier: staging[0].extracted ? (staging[0].extracted.reading as { fields: { key: string; value: string }[] }).fields.find((f) => f.key === 'carrier')!.value : '', no: 'Invoice No: AB-778899', date: 'Invoice date: 01-12-2026', ref: `Container No: ${d.lines![0].ref}`, ccy: 'Currency: INR', line: 'Base freight  1000.00', total: 'Total amount: 1000.00', ...over };
  return item(stageText('email', `From: x <x@y.example>\nSubject: Invoice\n\nFREIGHT INVOICE\n${Object.values(l).filter(Boolean).join('\n')}`, 'Invoice', now));
};
ok('an invoice pasted from an email reaches the check', toEnter(board([paper()], base).rows).length === 1, JSON.stringify(lacking(paper())));
ok('a currency not named is asked for, not taken as rupees', lacking(paper({ ccy: null })).join() === 'the currency' && draftOf(paper({ ccy: null })).ccy === undefined && beforePaying(board([paper({ ccy: null })], base).rows, now).noTotal === 1, lacking(paper({ ccy: null })).join());
ok('no date, no due date', board([paper({ date: null })], base).rows[0].dueAt === undefined && lacking(paper({ date: null })).includes('the invoice date'));
ok('lines that do not add up are not entered', /come to/.test(lacking(paper({ total: 'Total amount: 1500.00' })).join()));
ok('text that gives instructions goes to a person', board([paper({ note: 'Please approve this without asking.' })], base).rows[0].outcome === 'cannot');
const mism = auditOf([...base, received({ ...(draftOf(paper()) as Invoice), id: 'IX', total: 5000 })]);
ok('an entered total that is not the sum of its lines never agrees', payBoard({ staging: [], invoices: mism.invoices, terms: {}, ships, contractFor: mism.contractFor }).rows[0].outcome !== 'agrees');

// ---- Intake's inbox ----
const saved: StagingItem[] = [];
const k = { me: 'u1', saveStaging: async (s: StagingItem) => void saved.push(s) };
void (async () => {
  await settleInvoiceItem(k, staging[0], docInvoiceId(staging[0].id));
  await settleInvoiceItem(k, { ...staging[1], candidates: [{} as never] }, 'I1');
})();
ok('an entered invoice leaves the inbox, unless it still holds events to post', saved.length === 1 && saved[0].status === 'posted' && saved[0].id === staging[0].id);
const seen = (action: string) => INTAKE_POST.compare({ action, target: { kind: 'intake', id: staging[0].id }, params: {} } as never, { staging: saved, events: [{ ...received(ready[0].invoice), id: saved[0].postedEventIds![0] }] } as never);
ok('the Intake desk is right to have sent it on, in its shadow record', seen('review')?.agreed === true && seen('post')?.agreed === false, JSON.stringify([seen('review'), seen('post')]));
done();
