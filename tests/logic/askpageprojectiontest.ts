// #1664: the three pages use recorded projections, not made-up values.
import { ok, done } from './_ok';
import { pageByRules } from '../../src/kernel/pages/rules';
import { readPage, type PageSpec } from '../../src/kernel/pages/spec';
import { fillPage, type FillInput } from '../../src/kernel/pages/fill';
import { projectOrders, type Tender } from '../../src/kernel/orders';
import { projectRecoveries, type RecoveryCase } from '../../src/kernel/recovery';
import { openRecoveryAmount, declinedTenders, shipmentSnapshotChanges } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import { shown } from '../../src/kernel/teamkind';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12), D = 864e5;
let seq = 0;
const event = (type: string, at: number, fields: Record<string, unknown>): KernelEvent => ({ id: `synthetic-${++seq}`, aggregateId: 'practice', shipmentId: 'practice', type, occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1', ...fields }) as unknown as KernelEvent;
const kase = (id: string, amount: number): RecoveryCase => ({ id, type: 'overcharge', partyId: 'MAEU', clientId: 'KES', ccy: 'INR', amount, amountInr: amount, description: 'Made-up test case', evidence: ['Made-up evidence'], source: { kind: 'manual' } });
const tender = (id: string, partyId: string): Tender => ({ id, loadId: 'made-up-load', legSeq: 1, partyId, rank: 1, rate: 100, ccy: 'INR', rateInr: 100, expiresAt: now + D });
const a = makePlan(0, 1664, now, 10), b = makePlan(1, 1664, now, 10);
const evs: KernelEvent[] = [
  creationEvent(a.id, a.plan, now - 2 * D), creationEvent(b.id, b.plan, now - D / 2),
  event('RECOVERY_RAISED', now - 2 * D, { case: kase('open', 2000) }),
  event('RECOVERY_RAISED', now - 2 * D, { case: kase('closed', 5000) }),
  event('RECOVERY_REALISED', now - D, { caseId: 'closed', how: 'credit-note', ref: 'made-up', amount: 5000, amountInr: 5000 }),
  event('TENDER_SENT', now - D, { tender: tender('declined', 'MAEU') }),
  event('TENDER_RESPONSE', now - D / 2, { tenderId: 'declined', loadId: 'made-up-load', response: 'rejected', via: 'manual' }),
  event('TENDER_SENT', now - D, { tender: tender('unanswered', 'HLCU') }),
].sort((x, y) => x.recordedAt - y.recordedAt);
const shipments = project(evs, now);
const tenders = projectOrders(evs, shipments, now).tenders;
const base: FillInput = { now, me: 'u1', role: 'admin', kind: '4pl', events: evs, history: evs, tenders, shipments: [...shipments.values()], exceptions: [], rows: () => [], needs: {}, plans: [], costOf: () => ({}) as ReturnType<FillInput['costOf']>, app: (app, tab) => shown('4pl', app, tab) };
const page = (q: string): PageSpec => { const r = pageByRules(q, now); if (r.kind !== 'page') throw Error(q); const checked = readPage(r.page); if (!checked.page || checked.dropped.length) throw Error(checked.dropped.join()); return checked.page; };
const fill = (q: string, changes: Partial<FillInput> = {}, clientSafe = false) => fillPage({ ...page(q), ...(clientSafe ? { clientSafe: true as const } : {}) }, { ...base, ...changes });
const rec = 'how much money is waiting to be recovered', dec = 'any carrier turning down loads', change = 'what changed since yesterday';
const text = (q: string, changes: Partial<FillInput> = {}) => JSON.stringify(fill(q, changes).blocks);
ok('the open amount excludes realised cases and comes from the projected ledger', openRecoveryAmount(projectRecoveries(evs, now).cases).askedInr === 2000 && /2,000/.test(text(rec)) && /not money recovered/.test(text(rec)));
const disputed: RecoveryCase = { ...kase('disputed', 1000), source: { kind: 'audit', invoiceId: 'made-up-invoice', invoiceNumber: 'made-up-bill', lines: [1] } };
const settlement = [event('RECOVERY_RAISED', now - D, { case: disputed }), event('INVOICE_DISPUTED', now - D / 2, { invoiceId: 'made-up-invoice', lines: [1], amount: 1000 }), event('DISPUTE_SETTLED', now - D / 4, { invoiceId: 'made-up-invoice', credit: 400 })];
ok('a dispute settlement leaves only the uncredited amount open', openRecoveryAmount(projectRecoveries(settlement, now).cases).askedInr === 600 && /600/.test(text(rec, { events: settlement })));
ok('refusal window includes its start and excludes future responses', declinedTenders([{ ...tenders[0], respondedAt: now - 90 * D }, { ...tenders[0], id: 'old', respondedAt: now - 90 * D - 1 }, { ...tenders[0], id: 'future', respondedAt: now + 1 }], now - 90 * D, now + 1).reduce((n, t) => n + t.count, 0) === 1);
ok('tender refusals name the rejecting carrier, not the unanswered carrier', declinedTenders(tenders, now - 90 * D, now + 1).length === 1 && /Maersk/.test(text(dec)) && !/Hapag/.test(text(dec)));
ok('the event snapshots count new shipments since the same time yesterday', shipmentSnapshotChanges(project(evs, now - D, now - D), shipments).added === 1 && /1 shipment added/.test(text(change)) && /same time yesterday/.test(text(change)));
ok('empty data is an honest zero; absent projections are not presented as zero', /0 open cases/.test(text(rec, { events: [] })) && fill(rec, { events: undefined }).blocks.length === 0 && fill(dec, { tenders: undefined }).blocks.length === 0 && fill(change, { history: undefined }).blocks.length === 0);
ok('client-safe pages and viewers cannot see recovery money', fill(rec, {}, true).blocks.length === 0 && fill(rec, { role: 'viewer' }).blocks.length === 0 && fill(rec).internal);
ok('pages cannot silently discard an unsupported filter', readPage({ blocks: [{ kind: 'recovery', filter: { client: 'KES' } }] }).page === null && readPage({ blocks: [{ kind: 'declines', filter: { carrier: 'MAEU' } }] }).page === null);
for (const q of [rec, dec, change]) ok(`${q}: no action on the page`, page(q).blocks.every((x) => x.kind !== 'action'));
done();
