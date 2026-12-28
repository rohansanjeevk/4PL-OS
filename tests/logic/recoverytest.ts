// Recovery ledger and gainshare (#566): share rules, caps, minimums, realised-only, prevention kept apart, statement
// totals and the share invoice.
import { ok, done } from './_ok';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { InvoiceState } from '../../src/kernel/audit';
import type { ClaimState } from '../../src/kernel/claims';
import { draftInvoice } from '../../src/kernel/billing';
import { DEFAULT_GST } from '../../src/kernel/gst';
import { recoveryRate, recoveryRealised, recoveryTime } from '../../src/kernel/metrics';
import { readdirSync, readFileSync } from 'node:fs';
import { allows } from '../../src/kernel/roles';
import { portalEvents, PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import {
  ageing,
  caseFromClaim,
  casesFromInvoice,
  chaseDraft,
  clientStatement,
  gainshareStatement,
  periodMonths,
  practiceRecoveries,
  prevention,
  projectRecoveries,
  registerRecoveryType,
  shareStatementEvent,
  sharedStatements,
  shareInvoiceLines,
  termsEvent,
  typeLabel,
  type GainshareTerms,
  type RecoveryCase,
} from '../../src/kernel/recovery';

const D = 864e5;
const T0 = Date.UTC(2026, 0, 1);
let n = 0;
const ev = (type: string, at: number, body: Record<string, unknown>, actor = 'u1'): KernelEvent => ({ id: `e${++n}`, aggregateId: '_recovery:x', shipmentId: '_recovery', occurredAt: at, recordedAt: at, source: 'manual', actor, type, ...body }) as unknown as KernelEvent;
const kase = (id: string, type: string, amountInr: number, clientId = 'KES', partyId = 'MAEU'): RecoveryCase => ({ id, type, partyId, clientId, ccy: 'INR', amount: amountInr, amountInr, description: `${type} ${id}`, evidence: [`evidence for ${id}`], source: { kind: 'manual' } });
const raise = (c: RecoveryCase, at: number) => ev('RECOVERY_RAISED', at, { case: c });
const realise = (id: string, at: number, amount: number, how = 'credit-note', ref = `CN-${id}`) => ev('RECOVERY_REALISED', at, { caseId: id, how, ref, amount, amountInr: amount });
const terms = (clientId: string, t: GainshareTerms, at = T0 - 10 * D) => ev('GAINSHARE_TERMS_SET', at, { clientId, terms: { ...t, validFrom: at } });
const jan = (d: number) => Date.UTC(2026, 0, d);
const feb = (d: number) => Date.UTC(2026, 1, d);
const mar = (d: number) => Date.UTC(2026, 2, d);

// ---------- the ledger ----------
{
  const evs = [
    raise(kase('A', 'overcharge', 10000), jan(2)),
    ev('RECOVERY_ACKNOWLEDGED', jan(4), { caseId: 'A', ref: 'MAEU-77' }),
    ev('RECOVERY_AGREED', jan(6), { caseId: 'A', amount: 8000, amountInr: 8000 }),
    realise('A', jan(10), 8000),
    raise(kase('B', 'claim', 5000), jan(3)),
    ev('RECOVERY_REJECTED', jan(9), { caseId: 'B', note: 'in the contract' }),
    raise(kase('C', 'duplicate', 3000), jan(5)),
    realise('C', jan(6), 4000), // more than asked: ignored
    ev('RECOVERY_CHASED', jan(20), { caseId: 'C' }),
    raise(kase('A', 'overcharge', 99), jan(7)), // same id again: ignored
  ];
  const L = projectRecoveries(evs, jan(25));
  const a = L.byId.get('A')!;
  ok('a case goes raised, acknowledged, agreed, realised', a.status === 'realised' && a.carrierRef === 'MAEU-77' && a.agreedAmount === 8000 && a.realisedInr === 8000 && a.how === 'credit-note' && a.realisedRef === 'CN-A');
  ok('a repeated raise does not replace the case', a.amount === 10000 && L.cases.length === 3);
  ok('rejected closes the case with its note', L.byId.get('B')!.status === 'rejected' && L.byId.get('B')!.note === 'in the contract');
  const c = L.byId.get('C')!;
  ok('realising more than was asked is refused by the projection', c.status === 'raised' && c.realisedInr === 0);
  ok('a chase moves the next chase date', c.nextChase === jan(20) + 10 * D, String(c.nextChase));
  ok('a closed case has no next chase', a.nextChase === null);
  const age = ageing(L.cases, jan(25));
  ok('ageing counts open cases only, by carrier', age.length === 1 && age[0].n === 1 && age[0].total === 3000 && age[0].askedInr[0] === 3000);
  const draft = chaseDraft(c, jan(25));
  ok('the chase draft names the amount and the evidence', draft.body.includes('asking for ₹3,000: ') && draft.body.includes('evidence for C') && !draft.body.includes('Practice'));
}

// ---------- open from audit and claims ----------
{
  const ship = { id: 'S1', plan: { clientId: 'AUR', ref: '4PL-1' } } as unknown as ShipmentState;
  const ships = new Map([[ship.id, ship]]);
  const inv = {
    id: 'I1',
    number: 'INV-9',
    partyId: 'MAEU',
    ccy: 'INR',
    status: 'Disputed',
    total: 12000,
    dispute: { lines: [1, 2], amount: 3000, note: 'x', by: 'u1', at: jan(3) },
    matches: [
      { n: 1, code: 'BASE', description: 'Freight', ref: '', amount: 10000, status: 'over', shipmentId: 'S1', expected: 8000, variance: 2000, why: 'Above the card' },
      { n: 2, code: 'DOC', description: 'Docs', ref: '', amount: 1000, status: 'duplicate', shipmentId: 'S1', variance: 1000, why: 'Already billed' },
      { n: 3, code: 'TAX', description: 'GST', ref: '', amount: 1000, status: 'pass', variance: 0, why: '' },
    ],
  } as unknown as InvoiceState;
  const cs = casesFromInvoice(inv, ships, { cases: [] });
  ok('a disputed invoice gives one case per type', cs.length === 2 && cs.some((c) => c.type === 'overcharge' && c.amount === 2000) && cs.some((c) => c.type === 'duplicate' && c.amount === 1000));
  ok('the case carries the client and the dispute as evidence', cs.every((c) => c.clientId === 'AUR' && c.ref === '4PL-1' && c.evidence.some((e) => e.startsWith('Disputed on'))));
  const L = projectRecoveries(cs.map((c) => raise(c, jan(4))), jan(5));
  ok('lines already in a case are not offered again', casesFromInvoice(inv, ships, L).length === 0);
  const claim = { id: 'CL1', shipmentId: 'S1', legSeq: 1, partyId: 'MAEU', kind: 'damage', amount: 7000, ccy: 'INR', amountInr: 7000, description: 'Crushed cartons', status: 'Filed', filedRef: 'F-1', ref: '4PL-1', clientId: 'AUR' } as unknown as ClaimState;
  const cc = caseFromClaim(claim, L);
  ok('a claim becomes a recovery case of type claim', !!cc && cc.type === 'claim' && cc.amount === 7000 && cc.evidence[0].includes('F-1'));
  const L2 = projectRecoveries([...cs.map((c) => raise(c, jan(4))), raise(cc!, jan(4))], jan(5));
  ok('a claim already in a case is not offered again', caseFromClaim(claim, L2) === null);

  // the issue's done-when: a disputed line and a claim, realised by a credit note and a deduction, on one statement
  const done1 = projectRecoveries(
    [terms('AUR', { sharePct: 20, byType: { claim: 10 }, period: 'month', prevention: 'reported' }), ...cs.map((c) => raise(c, jan(4))), raise(cc!, jan(4)), realise(cs[0].id, jan(12), cs[0].amount, 'credit-note', 'CN-1'), realise(cc!.id, jan(20), 7000, 'deduction', 'PR-2601-01')],
    jan(25),
  );
  const st = gainshareStatement({ ledger: done1, prevention: [] }, 'AUR', '2026-01');
  ok('the statement shows the audit recovery and the claim with their shares', st.lines.length === 2 && st.lines.some((l) => l.how === 'credit-note' && l.pct === 20) && st.lines.some((l) => l.how === 'deduction' && l.pct === 10 && l.feeInr === 700));
}

// ---------- gainshare rules ----------
{
  const base = [
    raise(kase('R1', 'overcharge', 100000), jan(2)),
    realise('R1', jan(15), 100000),
    raise(kase('R2', 'claim', 50000), jan(3)),
    realise('R2', jan(20), 40000),
    raise(kase('R3', 'overcharge', 30000), jan(3)),
    ev('RECOVERY_AGREED', jan(20), { caseId: 'R3', amount: 30000, amountInr: 30000 }), // agreed, not realised
    raise(kase('R4', 'duplicate', 20000), jan(3)),
    realise('R4', feb(2), 20000), // next month
    raise(kase('R5', 'overcharge', 9000, 'NWA'), jan(3)),
    realise('R5', jan(9), 9000), // another client
  ];
  const run = (t: GainshareTerms, month = '2026-01', extra: KernelEvent[] = [], prev = [] as ReturnType<typeof prevention>) => gainshareStatement({ ledger: projectRecoveries([terms('KES', t), ...base, ...extra], mar(30)), prevention: prev }, 'KES', month);

  const s1 = run({ sharePct: 20, period: 'month', prevention: 'hidden' });
  ok('only realised money counts', s1.recoveredInr === 140000 && s1.lines.length === 2, String(s1.recoveredInr));
  ok('the share applies to each realised recovery', s1.feeInr === 28000 && s1.lines.every((l) => l.feeInr === l.realisedInr * 0.2));
  ok('another client and another month stay out', !s1.lines.some((l) => l.caseId === 'R5' || l.caseId === 'R4'));

  const s2 = run({ sharePct: 20, byType: { claim: 10 }, period: 'month', prevention: 'hidden' });
  ok('a share per type replaces the general share for that type', s2.feeInr === 20000 + 4000 && s2.lines.find((l) => l.caseId === 'R2')!.pct === 10);

  const s3 = run({ sharePct: 20, capInr: 25000, period: 'month', prevention: 'hidden' });
  ok('the cap cuts the fee', s3.feeInr === 25000 && s3.capCutInr === 3000 && s3.grossFeeInr === 28000);

  const s4 = run({ sharePct: 20, minimumInr: 10000, period: 'month', prevention: 'hidden' }, '2026-02');
  ok('the minimum tops up a thin month', s4.feeInr === 10000 && s4.minimumTopUpInr === 6000, JSON.stringify([s4.feeInr, s4.minimumTopUpInr]));
  const s4b = run({ sharePct: 20, minimumInr: 10000, period: 'month', prevention: 'hidden' }, '2026-03');
  ok('the minimum applies with no recoveries at all', s4b.feeInr === 10000 && s4b.lines.length === 0);

  // quarter: cap and minimum over January to March
  const q = { sharePct: 20, capInr: 30000, minimumInr: 25000, period: 'quarter', prevention: 'hidden' } as GainshareTerms;
  const qmin = { sharePct: 20, minimumInr: 35000, period: 'quarter', prevention: 'hidden' } as GainshareTerms;
  ok('a quarter starts in January, April, July or October', periodMonths('2026-03', 'quarter').join(',') === '2026-01,2026-02,2026-03' && periodMonths('2026-05', 'quarter').join(',') === '2026-04,2026-05');
  const qj = run(q, '2026-01');
  const qf = run(q, '2026-02');
  const qm = run(q, '2026-03');
  ok('within a quarter the cap holds across months', qj.feeInr === 28000 && qf.earlierInPeriodInr === 28000 && qf.feeInr === 2000 && qf.capCutInr === 2000, JSON.stringify([qj.feeInr, qf.feeInr, qf.capCutInr]));
  ok('the minimum is checked only in the last month of the quarter', qj.minimumTopUpInr === 0 && qf.minimumTopUpInr === 0);
  ok('a quarter that reached the cap has nothing left in its last month', qm.earlierInPeriodInr === 30000 && qm.minimumTopUpInr === 0 && qm.feeInr === 0, JSON.stringify([qm.earlierInPeriodInr, qm.minimumTopUpInr]));
  const mm = run(qmin, '2026-03');
  ok('in the last month the quarter is topped up to the minimum', mm.earlierInPeriodInr === 32000 && mm.minimumTopUpInr === 3000 && mm.feeInr === 3000, JSON.stringify([mm.earlierInPeriodInr, mm.minimumTopUpInr]));

  // prevention: reported or charged, never added to recoveries
  const prev = [{ invoiceId: 'P1', number: 'P-1', partyId: 'MAEU', clientId: 'KES', at: jan(18), inr: 50000 }];
  const s5 = run({ sharePct: 20, period: 'month', prevention: 'reported' }, '2026-01', [], prev);
  ok('reported prevention is shown and not charged', s5.prevention?.inr === 50000 && s5.prevention.feeInr === 0 && s5.feeInr === 28000);
  ok('prevention is never added to recoveries', s5.recoveredInr === 140000);
  const s6 = run({ sharePct: 20, period: 'month', prevention: 'charged', preventionPct: 5 }, '2026-01', [], prev);
  ok('charged prevention is its own fee line', s6.prevention?.feeInr === 2500 && s6.feeOnRecoveriesInr === 28000 && s6.feeInr === 30500 && s6.recoveredInr === 140000);
  const s7 = run({ sharePct: 20, period: 'month', prevention: 'hidden' }, '2026-01', [], prev);
  ok('hidden prevention stays off the statement', s7.prevention === null);

  // terms in force
  const none = gainshareStatement({ ledger: projectRecoveries(base, mar(30)), prevention: [] }, 'KES', '2026-01');
  ok('no terms, no fee', none.feeInr === 0 && none.recoveredInr === 140000 && none.notes.length === 1);
  const later = gainshareStatement({ ledger: projectRecoveries([terms('KES', { sharePct: 20, period: 'month', prevention: 'hidden' }, feb(1)), ...base], mar(30)), prevention: [] }, 'KES', '2026-01');
  ok('terms valid from a later date do not reach back', later.feeInr === 0);
  const ended = gainshareStatement({ ledger: projectRecoveries([terms('KES', { sharePct: 20, period: 'month', prevention: 'hidden' }), ev('GAINSHARE_TERMS_SET', feb(1), { clientId: 'KES', terms: null }), ...base], mar(30)), prevention: [] }, 'KES', '2026-02');
  ok('ended terms stop the fee', ended.feeInr === 0 && ended.terms === null);
  ok('terms that fail the checks are ignored', projectRecoveries([terms('KES', { sharePct: 140, period: 'month', prevention: 'hidden' })], jan(1)).terms.size === 0);

  // the share invoice
  const lines = shareInvoiceLines(s3);
  ok('the share invoice lines add up to the fee after the cap', Math.abs(lines.reduce((a, l) => a + l.amountInr, 0) - s3.feeInr) < 0.01 && lines.every((l) => l.sac === '9967' && l.shipmentId.startsWith('gainshare:KES:2026-01:')));
  const l6 = shareInvoiceLines(s6);
  ok('charged prevention is a separate invoice line', l6.length === 2 && l6.some((l) => l.shipmentId.endsWith(':prev') && l.amountInr === 2500));
  const l4 = shareInvoiceLines(s4);
  ok('a minimum top-up is a separate invoice line', l4.length === 2 && l4.some((l) => l.shipmentId.endsWith(':min') && l.amountInr === 6000));
  ok('a month already billed gives no lines', shareInvoiceLines(s3, new Map([[lines[0].shipmentId, 'CI1']])).length === 0);
  ok('no fee, no lines', shareInvoiceLines(none).length === 0);
  const gstInv = draftInvoice([], 'KES', s3.from, s3.to, 18, 1, 'CI-T', lines, { supplier: { state: '27' }, recipient: { state: '29' }, settings: DEFAULT_GST });
  ok('the share invoice goes through billing with GST', !!gstInv && gstInv.subtotalInr === 25000 && gstInv.gstInr === 4500 && gstInv.totalInr === 29500 && gstInv.gst?.kind === 'inter', JSON.stringify(gstInv && [gstInv.subtotalInr, gstInv.gstInr]));

  // the client's copy
  const cs = clientStatement(s6);
  const text = JSON.stringify(cs);
  ok("the client's copy carries recoveries and the fee", cs.recoveredInr === 140000 && cs.feeInr === 30500 && cs.lines.length === 2);
  ok("the client's copy carries no margin, cost, revenue or internal note", !/margin|cost|revenue|earlierInPeriod|notes|grossFee/i.test(text));
}

// ---------- prevention from the audit ----------
{
  const ship = { id: 'S1', plan: { clientId: 'KES', ref: '4PL-1' } } as unknown as ShipmentState;
  const ships = new Map([[ship.id, ship]]);
  const inv = (id: string, total: number, approved: number) =>
    ({ id, number: id, partyId: 'MAEU', ccy: 'INR', status: 'Approved', total, approvedAmount: approved, approvedAt: jan(10), date: jan(5), matches: [{ n: 1, status: 'over', shipmentId: 'S1', amount: total, variance: total - approved }] }) as unknown as InvoiceState;
  const rows = prevention([inv('V1', 10000, 8000), inv('V2', 5000, 5000), inv('V3', 6000, 5000)], ships, projectRecoveries([raise({ ...kase('X', 'overcharge', 1000), source: { kind: 'audit', invoiceId: 'V3', invoiceNumber: 'V3', lines: [1] } }, jan(6))], jan(20)));
  ok('prevention is what was billed less what was approved', rows.length === 1 && rows[0].inr === 2000 && rows[0].clientId === 'KES');
  ok('an invoice a recovery case covers is not counted as prevention', !rows.some((r) => r.invoiceId === 'V3'));
}

// ---------- value figures ----------
{
  const evs = [raise(kase('A', 'overcharge', 10000), jan(1)), realise('A', jan(11), 8000), raise(kase('B', 'claim', 4000), jan(1)), realise('B', jan(21), 4000), raise(kase('C', 'claim', 4000), jan(1)), ev('RECOVERY_WRITTEN_OFF', jan(5), { caseId: 'C', note: 'small' })];
  const L = projectRecoveries(evs, feb(1));
  const invs = [{ id: 'I', status: 'Approved', ccy: 'INR', total: 600000, approvedAmount: 600000, approvedAt: jan(15) }] as unknown as InvoiceState[];
  const r = recoveryRate(L.cases, invs, jan(1), feb(1));
  ok('recovered against spend uses realised money and approved spend', r.recoveredInr === 12000 && r.spendInr === 600000 && Math.abs(r.value! - 0.02) < 1e-9 && r.lo != null && r.lo <= r.value! && r.hi! >= r.value!);
  const rr = recoveryRealised(L.cases, jan(1), feb(1));
  ok('cases realised has a Wilson range; asked against realised by value', rr.k === 2 && rr.n === 3 && rr.lo < rr.value! && rr.askedInr === 14000 && rr.realisedInr === 12000);
  const t = recoveryTime(L.cases, jan(1), feb(1));
  ok('time to realise is a median in days', t.n === 2 && t.median === 15 && t.range === null);
}

// ---------- types, admin rule, practice ----------
{
  registerRecoveryType({ id: 'accessorial', label: 'Accessorial charge', from: 'audit', blurb: 'A detector added later' });
  ok('a new type can be added without changing the ledger', typeLabel('accessorial') === 'Accessorial charge');
  const L = projectRecoveries([raise(kase('N', 'some-future-type', 500), jan(1))], jan(2));
  ok('a case of a type this build does not know is still projected', L.cases.length === 1 && typeLabel('some-future-type') === 'some-future-type');
  let refused = false;
  try {
    termsEvent('KES', { sharePct: 20, period: 'month', prevention: 'hidden' }, false);
  } catch {
    refused = true;
  }
  ok('only an admin can set gainshare terms', refused && termsEvent('KES', { sharePct: 20, period: 'month', prevention: 'hidden' }, true).type === 'GAINSHARE_TERMS_SET');
  let live = false;
  try {
    practiceRecoveries({ canSimulate: false, now: mar(1), clients: ['KES'], carriers: ['MAEU'], ships: [], ledger: { cases: [], terms: new Map() } });
  } catch {
    live = true;
  }
  ok('practice recoveries are refused outside the sandbox', live);
  const p = practiceRecoveries({ canSimulate: true, now: mar(1), clients: ['KES', 'AUR', 'NWA'], carriers: ['MAEU', 'HLCU'], ships: [], ledger: { cases: [], terms: new Map() } });
  const PL = projectRecoveries(p, mar(1));
  ok('practice recoveries are written as simulated', p.every((e) => e.source === 'sim'));
  ok('practice covers every base type and several outcomes', new Set(PL.cases.map((c) => c.type)).size >= 7 && new Set(PL.cases.map((c) => c.status)).size >= 5 && PL.cases.every((c) => c.simulated));
  ok('practice adds sample terms per client', PL.terms.size === 3);
  ok('a practice chase draft says it must not be sent', chaseDraft(PL.cases.find((c) => c.status === 'raised')!, mar(1)).body.startsWith('Practice data'));
  const p2 = practiceRecoveries({ canSimulate: true, now: mar(1), clients: ['KES'], carriers: ['MAEU'], ships: [], ledger: { cases: [], terms: new Map() } });
  ok('practice cases are deterministic', JSON.stringify(p2.map((e) => e.id)) === JSON.stringify(practiceRecoveries({ canSimulate: true, now: mar(1), clients: ['KES'], carriers: ['MAEU'], ships: [], ledger: { cases: [], terms: new Map() } }).map((e) => e.id)));
}
// ---- #569: a statement shared with the client portal ----
{
  const evs = [terms('KES', { sharePct: 20, period: 'month', prevention: 'reported' }), raise(kase('s1', 'demurrage', 50000), jan(3)), realise('s1', feb(5), 40000)];
  const st = gainshareStatement({ ledger: projectRecoveries(evs, mar(1)), prevention: [] }, 'KES', '2026-02');
  let refused = '';
  try {
    shareStatementEvent(st, false);
  } catch (x) {
    refused = (x as Error).message;
  }
  ok('only an admin shares a statement with the client', /admin/.test(refused) && !allows('contributor', 'GAINSHARE_STATEMENT_SHARED') && allows('admin', 'GAINSHARE_STATEMENT_SHARED'));
  const e = shareStatementEvent(st, true);
  const flat = JSON.stringify(e);
  ok('the shared statement is the client copy: recoveries and the fee, no terms, notes or asked amounts', e.statement.feeInr === 8000 && e.statement.recoveredInr === 40000 && !/notes|terms|askedInr|grossFeeInr|earlierInPeriod|margin/i.test(flat), flat);
  let simRefused = false;
  try {
    shareStatementEvent({ ...st, simulated: true }, true);
  } catch {
    simRefused = true;
  }
  let noTerms = false;
  try {
    shareStatementEvent(gainshareStatement({ ledger: projectRecoveries([], mar(1)), prevention: [] }, 'KES', '2026-02'), true);
  } catch {
    noTerms = true;
  }
  ok('a simulated statement, or one with no terms in force, is never shared', simRefused && noTerms);
  const live = (body: Record<string, unknown>, at: number) => ({ ...ev('GAINSHARE_STATEMENT_SHARED', at, body), ws: 'live' }) as KernelEvent;
  const v1 = live({ clientId: 'KES', month: '2026-02', statement: { ...e.statement, feeInr: 1 } }, mar(2));
  const v2 = live(e as unknown as Record<string, unknown>, mar(3));
  const other = live({ ...(e as unknown as Record<string, unknown>), clientId: 'AUR' }, mar(3));
  const sim = live({ clientId: 'KES', month: '2026-01', statement: { ...e.statement, simulated: true } }, mar(3));
  const got = sharedStatements([v2, v1, other, sim], 'KES');
  ok('the portal shows the latest version per month, for this client only, never a simulated one', got.length === 1 && got[0].statement.feeInr === 8000 && got[0].month === '2026-02');
  ok('the portal keeps the shared statement type', (PORTAL_EVENT_TYPES as readonly string[]).includes('GAINSHARE_STATEMENT_SHARED') && portalEvents([v2]).length === 1);
  // the server copy is an allowlist: the newest client_safe names the type, keeps named fields only and drops simulated ones
  const dir = 'supabase/migrations';
  const sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(`${dir}/${f}`, 'utf8'));
  const lastDef = (name: string) => {
    const x = sql.filter((y) => new RegExp(`function public\\.${name}\\(`).test(y)).pop() ?? '';
    return x.slice(x.search(new RegExp(`function public\\.${name}\\(`)));
  };
  const safe = lastDef('client_safe');
  const branch = safe.slice(safe.indexOf("'GAINSHARE_STATEMENT_SHARED'"), safe.indexOf('else null'));
  ok('the client-safe copy rebuilds a shared statement from named fields and refuses a simulated one', branch.length > 100 && /simulated/.test(branch) && /public\.pick/.test(branch) && !/notes|terms|askedInr|grossFeeInr/.test(branch));
  ok('and routes it to the client the event names', /GAINSHARE_STATEMENT_SHARED' then nullif\(e ->> 'clientId'/.test(lastDef('copy_client_events')));
}
done();
