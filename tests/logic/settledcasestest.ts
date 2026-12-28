// A recovery case follows how its dispute was settled on the invoice (#1605): it closes, asks for the rest, or closes as the
// carrier being right, from the log as it is. The same money is never counted twice, whichever screen was used first.
import { ok, done } from './_ok';
import { recoveryRate, recoveryRealised } from '../../src/kernel/metrics';
import { ageing, CARRIER_RIGHT, chaseDraft, chaseDue, isOpen, projectRecoveries, type RecoveryCase, type RecoveryLedger } from '../../src/kernel/recovery';
import type { KernelEvent } from '../../src/kernel/types';

const day = (n: number) => Date.UTC(2026, 11, n, 6);
const now = day(28);
let n = 0;
const E = (at: number, x: object, id = `e${String(++n).padStart(3, '0')}`) => ({ id, aggregateId: '_r', shipmentId: '_recovery', occurredAt: at, recordedAt: at, source: 'manual', actor: 'asha', ...x }) as unknown as KernelEvent;
const kase = (id: string, amount: number, lines: number[], source?: object): RecoveryCase => ({ id, type: 'overcharge', partyId: 'VRL', clientId: 'KES', ccy: 'INR', amount, amountInr: amount, description: 'Overcharge on invoice VRL/2, line 1', evidence: ['Line 1: billed 45000.10, contract 43500.55'], source: (source ?? { kind: 'audit', invoiceId: 'i', invoiceNumber: 'VRL/2', lines }) as RecoveryCase['source'] });
const ASK = 1499.55;
const dispute = E(day(1), { type: 'INVOICE_DISPUTED', invoiceId: 'i', lines: [1], amount: ASK, note: '' });
const raise = (at: number, c = kase('RC1', ASK, [1])) => E(at, { type: 'RECOVERY_RAISED', case: c });
const settle = (at: number, credit: number, ref?: string, invoiceId = 'i') => E(at, { type: 'DISPUTE_SETTLED', invoiceId, credit, ...(ref ? { ref } : {}) }, `a-settle-${invoiceId}`);
const realise = (at: number, amount: number, caseId = 'RC1', ref = 'CN-9') => E(at, { type: 'RECOVERY_REALISED', caseId, how: 'credit-note', ref, amount, amountInr: amount });
// the log is read as the app reads it: by time, then by id
const run = (...evs: KernelEvent[]) => projectRecoveries([...evs].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1)), now);
const r2 = (v: number) => Math.round(v * 100) / 100;
const back = (l: RecoveryLedger) => r2(recoveryRate(l.cases, [], day(1), now).recoveredInr);
const open = (l: RecoveryLedger) => r2(l.cases.filter(isOpen).reduce((a, c) => a + c.amount, 0));
const say = (l: RecoveryLedger) => JSON.stringify(l.cases.map((c) => [c.id, c.status, c.amount, c.realisedInr]));

ok('before it is settled the case is open and chased', chaseDue(run(dispute, raise(day(2))).cases[0], now) && open(run(dispute, raise(day(2)))) === ASK);

const full = run(dispute, raise(day(2)), settle(day(5), ASK));
const f = full.cases[0];
ok('a full credit closes it, with the amount, the date and who', full.cases.length === 1 && f.status === 'realised' && f.realisedAmount === ASK && f.realisedAt === day(5) && f.settled?.by === 'asha' && f.nextChase === null, say(full));
ok('with no number given, none is made up', f.realisedRef === '' && f.settled?.ref === undefined);
ok('a number given is kept', run(dispute, raise(day(2)), settle(day(5), ASK, 'CN-7')).cases[0].realisedRef === 'CN-7');
ok('it counts once as recovered', back(full) === ASK && open(full) === 0);

const part = run(dispute, raise(day(2)), settle(day(5), 1000, 'CN-7'));
const rest = part.byId.get('RC1')!;
ok('a part credit leaves the case open for the rest, to the paisa', isOpen(rest) && rest.amount === 499.55 && rest.amountInr === 499.55 && open(part) === 499.55, say(part));
ok('what came back stands beside it, and the two add up to what was asked', back(part) === 1000 && r2(part.cases.reduce((a, c) => a + c.amount, 0)) === ASK && part.byId.get('RC1:credit')?.status === 'realised');
const real = recoveryRealised(part.cases, day(1), now);
ok('asked against realised is not skewed by the rest', real.askedInr === 1000 && real.realisedInr === 1000);
ok('the ageing table shows only the rest', ageing(part.cases, now).map((x) => [x.n, r2(x.total)]).join() === '1,499.55');
ok('the next chase counts from the settlement', rest.nextChase === day(15));
const letter = chaseDraft(rest, now);
ok('its next letter asks only for the rest and thanks for the credit', /499\.55 INR/.test(letter.subject) && /Thank you for the credit of 1,000 INR, credit note CN-7, which we recorded on 2026-12-05\. That leaves 499\.55 INR/.test(letter.body) && /asking for 1,499\.55 INR/.test(letter.body), letter.body);
ok('with no number the letter does not speak of one', !/credit note [,.]|not recorded/.test(chaseDraft(run(dispute, raise(day(2)), settle(day(5), 1000)).byId.get('RC1')!, now).body) && !/credit note number/.test(chaseDraft(run(dispute, raise(day(2)), settle(day(5), 1000)).byId.get('RC1')!, now).body));
const later = run(dispute, raise(day(2)), settle(day(5), 1000), realise(day(9), 499.55));
ok('the rest can come back later', back(later) === ASK && open(later) === 0, say(later));

const none = run(dispute, raise(day(2)), settle(day(5), 0));
ok('settled with none it closes, the carrier was right', none.cases[0].status === 'rejected' && none.cases[0].note === CARRIER_RIGHT && open(none) === 0 && back(none) === 0);

// ---- the other way round, and twice ----
const first = run(dispute, raise(day(2)), realise(day(4), ASK), settle(day(5), ASK));
ok('closed in Recoveries first, then settled on the invoice: counted once', first.cases.length === 1 && back(first) === ASK && first.cases[0].realisedRef === 'CN-9' && !first.cases[0].settled, say(first));
const desk = run(dispute, raise(day(2)), settle(day(5), ASK), realise(day(5), ASK));
ok('the Finance desk writes both at one moment: its number is kept, counted once', back(desk) === ASK && desk.cases[0].realisedRef === 'CN-9', say(desk));
const again = run(dispute, raise(day(2)), settle(day(5), ASK), realise(day(6), ASK));
ok('recorded again in Recoveries afterwards: still once', back(again) === ASK && again.cases.length === 1, say(again));
const both = run(dispute, raise(day(2)), settle(day(5), 1000), realise(day(6), ASK));
ok('the whole amount recorded after a part credit adds only the rest', back(both) === ASK && open(both) === 0, say(both));
const two = run(E(day(1), { type: 'INVOICE_DISPUTED', invoiceId: 'i', lines: [1, 2], amount: 3000, note: '' }), raise(day(2), kase('A', 2000, [1])), raise(day(2), kase('B', 1000, [2])), realise(day(4), 2000, 'A'), settle(day(5), 3000));
ok('of two cases one was closed first: the credit closes the other for the rest of it', back(two) === 3000 && open(two) === 0, say(two));

// ---- opened after the settlement, before #1593 ----
const old = run(dispute, settle(day(3), ASK), raise(day(4)));
ok('a case opened for money already credited is closed', open(old) === 0 && back(old) === ASK, say(old));
const oldPart = run(dispute, settle(day(3), 1000), raise(day(4)));
ok('and one opened for all of it after a part credit asks for the rest', open(oldPart) === 499.55 && back(oldPart) === 1000, say(oldPart));
ok('one opened since for the rest alone is left as it is', (() => { const l = run(dispute, settle(day(3), 1000), raise(day(4), kase('RC1', 499.55, [1]))); return l.cases.length === 1 && open(l) === 499.55; })());
ok('one opened after the carrier was found right is closed', open(run(dispute, settle(day(3), 0), raise(day(4)))) === 0);

// ---- what it must not touch ----
const other = run(dispute, raise(day(2), kase('X', 700, [2])), raise(day(2), kase('Y', 800, [1], { kind: 'manual' })), raise(day(2), kase('Z', 900, [1], { kind: 'audit', invoiceId: 'j', invoiceNumber: 'J', lines: [1] })), settle(day(5), ASK));
ok('a line not in dispute, a case by hand and another invoice stay as they are', open(other) === 2400 && back(other) === 0, say(other));
const agreed = E(day(3), { type: 'RECOVERY_AGREED', caseId: 'RC1', amount: 1200, amountInr: 1200 });
ok('when what the carrier agreed has come, the case is done', (() => { const l = run(dispute, raise(day(2)), agreed, settle(day(5), 1200)); return open(l) === 0 && back(l) === 1200; })());
ok('a credit far above the case takes off no more than it asked', back(run(dispute, raise(day(2)), settle(day(5), 45000))) === ASK);
const evs = [dispute, raise(day(2)), settle(day(5), 1000), realise(day(6), ASK)];
const before = JSON.stringify(evs);
run(...evs);
ok('reading the log changes nothing in it', JSON.stringify(evs) === before);
done();
