// #1472: the Before paying board at scale. Profiled offline at 10,000 simulated
// shipments (seed 1472, 180 days, 105,332 events) with the sample rate cards
// published and a simulated invoice for every leg (20,819 invoices): payBoard
// 62-101 ms, of which carbonLines about 1 ms (the simulated invoices carry no
// ETS/FUELEU line, so it only scans 82,698 matches), building a copy key for
// every invoice the largest single cost, then judging each invoice's lines
// and writing the same money amounts out again and again. Copy keys are now
// worked out only for a staged candidate's carrier, judging walks the lines
// once and keeps each money word for the board, and the board takes only the
// carbon questions (carbonQuestions: no contract asked, no estimate worked
// out where the verdict does not rest on it, no full line built or sorted).
// The board hash below was captured from the old code on this seeded log
// (2,000 shipments), so every figure and reason must stay identical; the
// planted carbon lines and staged copy check the paths the seeded log lacks.
// The hash was ee36536b until #1628, when the simulator's Indian road invoices went from 12 to 18% GST (the rate since 22 September 2025).
// The 4,148 rows were printed on both sides: 1,994 differ, each only in its total, by exactly that tax, and one of them, an invoice received
// twice, in the amount in doubt too. No outcome, reason or due date moved. The seeded log has no bill at 12% or at two rates.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectOrders } from '../../src/kernel/orders';
import { marketCards, matchInvoices, projectAudit, simInvoices, type InvoiceState, type LineMatch } from '../../src/kernel/audit';
import { payBoard } from '../../src/kernel/beforepaying';
import { carbonLines, carbonQuestions, euEnds } from '../../src/kernel/eucarbon';
import type { StagingItem } from '../../src/kernel/intake';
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
const simInvs = simInvoices(ships, audit0.contractFor, [], now, 100000);
const invEvents = simInvs.map((invoice, i) => ({ id: `inv${i}`, type: 'INVOICE_RECEIVED', shipmentId: '_audit', aggregateId: '_audit', occurredAt: now - D, recordedAt: now - D + i, source: 'sim', actor: 'sim', invoice }) as unknown as KernelEvent);
const auditP = projectAudit([...cardEvents, ...events, ...invEvents], ships, ord.loads, undefined, true);
const audit = matchInvoices(auditP);
const invoices = audit.invoices;
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const board = payBoard({ staging: [], invoices, terms: {}, ships, contractFor: audit.contractFor });
ok('seeded board exists', board.rows.length === 4148, String(board.rows.length));
ok(
  'board figures and reasons unchanged',
  hash(JSON.stringify(board.rows.map((r) => [r.id, r.outcome, r.why, r.doubt, r.doubtInr, r.totalInr, r.dueAt ?? 0]))) === '8f2a73f3',
  hash(JSON.stringify(board.rows.map((r) => [r.id, r.outcome, r.why, r.doubt, r.doubtInr, r.totalInr, r.dueAt ?? 0]))),
);
const outcomes: Record<string, number> = {};
for (const r of board.rows) outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
ok('outcomes unchanged', outcomes.agrees === 2886 && outcomes.doubtful === 1141 && outcomes.cannot === 121, JSON.stringify(outcomes));

// a staged copy of an invoice already here, its number spaced, hyphenated and
// lower-cased: still a copy of that invoice, and no row is added
const first = invoices[0];
const stagedCopy = {
  id: 'stg-copy',
  createdAt: now,
  status: 'pending',
  label: 'copy',
  extracted: {
    invoice: { number: ` ${first.number.toLowerCase().split('').join('-')} `, currency: first.ccy, total: first.total, date: first.date, partyId: first.partyId, lines: [{ description: 'Base freight', amount: first.total }] },
    references: { container: 'MSKU1234567' },
  },
} as unknown as StagingItem;
const withCopy = payBoard({ staging: [stagedCopy], invoices, terms: {}, ships, contractFor: audit.contractFor });
ok('a staged copy is still a copy of the first invoice with its key', withCopy.copies.length === 1 && withCopy.copies[0].of === first.id && withCopy.rows.length === board.rows.length, JSON.stringify(withCopy.copies.map((c) => c.of)));

// planted carbon lines: every verdict, on an EU-touching and a non-EU ocean leg
let euShip = '', euSeq = 0, outShip = '', outSeq = 0;
for (const s of ships.values())
  for (const l of s.legs) {
    if (l.mode !== 'ocean' || l.milestones[0]?.act == null) continue;
    if (euEnds(l.from, l.to) && !euShip) { euShip = s.id; euSeq = l.seq; }
    if (!euEnds(l.from, l.to) && !outShip) { outShip = s.id; outSeq = l.seq; }
  }
ok('planted legs exist', !!euShip && !!outShip, `${euShip} ${outShip}`);
const line = (n: number, code: string, status: LineMatch['status'], shipmentId: string, legSeq: number, amount = 500): LineMatch =>
  ({ n, code, description: `${code} surcharge`, ref: 'MSKU1234567', amount, status, shipmentId, legSeq, variance: status === 'over' ? amount : 0, why: `why ${n}`, ...(status === 'accepted' ? { override: 'agreed' } : {}) }) as LineMatch;
const planted = (id: string, date: number, matches: LineMatch[]): InvoiceState =>
  ({ id, number: id, partyId: first.partyId, ccy: 'EUR', total: 1000, date, receivedAt: date, receivedBy: 'sim', source: 'sim', lines: matches, matches, holds: [], status: 'Review', overbilled: 0, overbilledInr: 0, usesCardsBy: [] }) as unknown as InvoiceState;
const carbonInvs = [
  planted('C1', now - D, [
    line(10, 'ETS', 'no-evidence', euShip, euSeq),
    line(2, 'FUELEU', 'ok', euShip, euSeq, 100000),
    line(3, 'ETS', 'ok', euShip, euSeq),
    line(4, 'ETS', 'over', euShip, euSeq),
    line(5, 'ETS', 'accepted', euShip, euSeq),
    line(6, 'ETS', 'duplicate', euShip, euSeq),
    line(7, 'ETS', 'unmatched', euShip, euSeq),
    line(8, 'FUELEU', 'no-evidence', outShip, outSeq),
    line(9, 'BASE', 'no-evidence', euShip, euSeq),
  ]),
  planted('C2', now, [line(1, 'ETS', 'ok', outShip, outSeq), line(2, 'FUELEU', 'under', euShip, euSeq, 100000)]),
];
let contractCalls = 0;
const contractFor = (sid: string, seq: number) => { contractCalls++; return audit.contractFor(sid, seq); };
const questions = carbonQuestions({ ships, invoices: carbonInvs, prices: [] });
const full = carbonLines({ ships, invoices: carbonInvs, contractFor, prices: [] }).filter((c) => c.verdict === 'question');
ok('carbon questions are the full lines’ questions, in their order', JSON.stringify(questions) === JSON.stringify(full.map((c) => ({ invoiceId: c.invoiceId, n: c.n, why: c.why }))), JSON.stringify([questions, full]));
ok('questions were found', questions.length >= 3, JSON.stringify(questions));
const carbonBoard = payBoard({ staging: [], invoices: carbonInvs, terms: {}, ships, contractFor });
ok('the board asks for no contract', contractCalls > 0 && (() => { const before = contractCalls; payBoard({ staging: [], invoices: carbonInvs, terms: {}, ships, contractFor }); return contractCalls === before; })(), String(contractCalls));
ok('a carbon question is a reason on the board, once', carbonBoard.rows.find((r) => r.id === 'C2')!.why.some((w) => /Neither port/.test(w)), JSON.stringify(carbonBoard.rows.map((r) => r.why)));
done();
