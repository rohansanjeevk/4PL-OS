// ML bench, unusual invoices (#939): invoices are compared with their own lane, what the audit found never reaches the
// model, the same invoices give the same answer, Math.random is put back, and the model is used only when it is clearly better.
import { ok, done } from './_ok';
import { buildInvoices, INVOICE_INPUTS, judgeInvoices, MIN_INVOICES, standouts, whyUnusual } from '../../src/kernel/mlinvoice';
import { fitUnusual } from '../../src/kernel/work/mliforest';
import { marketCards, matchInvoices, projectAudit, simInvoices, type InvoiceState } from '../../src/kernel/audit';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 1);
const D = 864e5;
const ships = new Map(
  Array.from({ length: 300 }, (_, i) => {
    const { id, plan, createdAt } = makePlan(i, 11, now, 180);
    const c = creationEvent(id, plan, createdAt);
    return [id, project([c, ...dueEvents(project([c], now).get(id)!, new Set(), now)], now).get(id)!] as const;
  }),
);
const ev = (type: string, x: object, i: number) => ({ id: `${type}${i}`, aggregateId: 'a', shipmentId: 'a', type, occurredAt: now - 200 * D, recordedAt: now - 200 * D + i, source: 'sim', actor: 'sim', ...x }) as unknown as KernelEvent;
const cards = marketCards(now - 200 * D).map((card, i) => ev('RATECARD_PUBLISHED', { card: { ...card, validFrom: now - 300 * D, validTo: now + 300 * D } }, i));
const made = simInvoices(ships, matchInvoices(projectAudit(cards, ships, new Map(), undefined, true)).contractFor, [], now, 200);
const invoices = matchInvoices(projectAudit([...cards, ...made.map((invoice, i) => ev('INVOICE_RECEIVED', { invoice }, i))], ships, new Map(), undefined, true)).invoices;
const t = buildInvoices(invoices, ships);

ok('the practice book gives enough', t.short === null && t.rows.length > 120, `${t.rows.length}`);
ok('every invoice is either compared or counted as unmatched', t.rows.length + t.unmatched === invoices.length);
ok('every row has a value and words for every input', t.rows.every((r) => r.x.length === INVOICE_INPUTS.length && r.x.every(Number.isFinite) && r.say.length === INVOICE_INPUTS.length));
ok('peers are the same carrier and lane when there are enough', t.rows.some((r) => r.peerKind === 'carrier') && t.rows.every((r) => r.peerKind === 'mode' || r.peers >= 5));
ok('some have something found and most do not', t.found > 10 && t.found < t.rows.length / 2, `${t.found}`);

// ---- what the audit found must not reach the inputs ----
const blind = buildInvoices(
  invoices.map((i): InvoiceState => ({ ...i, status: 'Clean', holds: [], overbilled: 0, overbilledInr: 0, dispute: undefined, matches: i.matches.map((m) => ({ ...m, status: 'ok', variance: 0, expected: undefined, why: '' })) })),
  ships,
);
ok('wiping every audit result leaves the inputs exactly as they were', JSON.stringify(blind.rows.map((r) => r.x)) === JSON.stringify(t.rows.map((r) => r.x)) && blind.found === 0);
const one = t.rows.find((r) => r.found && r.open)!;
const accepted = buildInvoices(invoices.map((i) => (i.id === one.id ? { ...i, duplicateOf: undefined, matches: i.matches.map((m) => ({ ...m, status: 'accepted' as const, shipmentId: m.shipmentId ?? 'x' })) } : i)), ships).rows.find((r) => r.id === one.id);
ok('a line a person accepted no longer counts as found', !accepted || !accepted.found);

// ---- the forest ----
const rnd = Math.random;
const x = t.rows.map((r) => r.x);
const [a, b] = [await fitUnusual(x, 1), await fitUnusual(x, 1)];
ok('the same invoices give the same answer', JSON.stringify(a) === JSON.stringify(b));
ok('Math.random is put back', Math.random === rnd);
const odd = [...Array.from({ length: 80 }, (_, i) => [((i % 7) - 3) / 20, ((i % 5) - 2) / 20, 0]), [3, 0, 0]];
const f = await fitUnusual(odd, 1);
ok('a row far from the rest scores highest', f.score[80] === Math.max(...f.score) && f.score[80] > 0.6, `${f.score[80]}`);
ok('and the input that did it is the reason', f.part[80][0] > 0.05 && f.part[80][0] === Math.max(...f.part[80]) && f.part[80][2] === 0);
ok('reasons come biggest first and skip what does not matter', whyUnusual({ ...one, say: ['p', 'q', 'r', 's', 't', 'u'] }, [0.01, 0.2, 0, -0.1, 0.1, 0.001]).join() === 'q,t');

// ---- the check and the list ----
const j = judgeInvoices(t, a);
ok('the top fifth is compared', j.model.n === Math.round(t.rows.length * 0.2) && j.simple.n === j.model.n);
ok('the model is used only when it is clearly better', j.used === (j.change.verdict === 'better' ? 'model' : 'simple'));
ok('the way used beats picking at random', j[j.used].found / j[j.used].n > t.found / t.rows.length);
const list = standouts(t, a, 'simple');
ok('only open invoices are listed, highest above peers first', list.length > 0 && list.every((s, i) => s.row.open && (!i || list[i - 1].row.simple >= s.row.simple)));
ok('each says how the bill compares', list.every((s) => /its peers/.test(s.why[0]) && s.why.length <= 2));
ok('too few invoices says so', !!buildInvoices(invoices.slice(0, MIN_INVOICES - 1), ships).short && !!buildInvoices([], ships).short);
done();
