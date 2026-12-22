// #562: an approved payment run posted to accounting, its pain.001 payout instruction and the bank's reference.
import { ok, done } from './_ok';
import { DEFAULT_ACCT, paymentVouchers, runByCarrier, type AcctSettings, type RunForExport } from '../../src/kernel/acctexport';
import { confirmEvent, instructEvent, payoutFile, postEvent, practicePayee, projectPayouts, simBankReference, simPostReference, PAIN_FORMAT, SIM_LEDGER } from '../../src/kernel/payout';
import { allows } from '../../src/kernel/roles';

const run: RunForExport = { id: 'run1', number: 'PR-0001', payOn: Date.UTC(2026, 11, 22), status: 'approved', items: [{ invoiceId: 'i1', amountInr: 10000, tdsInr: 200 }, { invoiceId: 'i2', amountInr: 5000 }, { invoiceId: 'i3', amountInr: 2500, tdsInr: 50 }] };
const inv: Record<string, { partyId: string; number: string }> = { i1: { partyId: 'MAEU', number: 'INV-1' }, i2: { partyId: 'MAEU', number: 'INV-2' }, i3: { partyId: 'VRL', number: 'INV-3' } };
const invoiceOf = (id: string) => inv[id];
const name = (id: string) => ({ MAEU: 'Maersk & Co', VRL: 'VRL Logistics' })[id];
const settings: AcctSettings = { ...DEFAULT_ACCT, bankAccount: '123456789012', company: 'Our 4PL', payees: { MAEU: { account: '111122223333', ifsc: 'HDFC0001234' }, VRL: { account: '444455556666', ifsc: 'ICIC0004321' } } };
const lines = runByCarrier(run, invoiceOf);
const at = Date.UTC(2026, 11, 20, 9);

// ---- the instruction ----
const f = payoutFile({ run, lines, settings, payerName: 'Our 4PL', carrierName: name, simulated: false, createdAt: at });
ok('one credit transfer per carrier, each the net of TDS', f.xml != null && f.lines === 2 && f.netInr === 17250 && (f.xml.match(/<CdtTrfTxInf>/g) ?? []).length === 2, f.problems.join(' '));
ok('it is pain.001.001.03 with the control sum and the pay date', f.xml!.includes(`urn:iso:std:iso:20022:tech:xsd:${PAIN_FORMAT}`) && f.xml!.includes('<CtrlSum>17250.00</CtrlSum>') && f.xml!.includes('<ReqdExctnDt>2026-12-22</ReqdExctnDt>') && f.xml!.includes('<InstdAmt Ccy="INR">14800.00</InstdAmt>'));
ok('names are escaped and invoices are in the remittance', f.xml!.includes('Maersk &amp; Co') && /INV-1 INV-2 less TDS 200.00/.test(f.xml!));
ok('a live file does not say simulated', !/SIMULATED|Practice/.test(f.xml!));
const missing = payoutFile({ run, lines, settings: { ...settings, payees: { MAEU: settings.payees.MAEU } }, payerName: 'x', carrierName: name, simulated: false, createdAt: at });
ok('a carrier without bank details stops the instruction; nothing is made up (rule 7)', missing.xml === null && missing.problems.some((p) => /No bank details for VRL Logistics/.test(p)));
const noDebtor = payoutFile({ run, lines, settings: { ...settings, bankAccount: undefined }, payerName: 'x', carrierName: name, simulated: false, createdAt: at });
ok('and so does a missing paying account', noDebtor.xml === null && /account payments leave from/.test(noDebtor.problems.join(' ')));
const bad = payoutFile({ run, lines, settings: { ...settings, payees: { ...settings.payees, VRL: { account: '12', ifsc: 'nope' } } }, payerName: 'x', carrierName: name, simulated: false, createdAt: at });
ok('invalid bank details are refused', bad.xml === null && /not valid/.test(bad.problems.join(' ')));
const sim = payoutFile({ run, lines, settings: DEFAULT_ACCT, payerName: 'x', carrierName: name, simulated: true, createdAt: at });
ok('in the sandbox practice payees stand in, plainly simulated', sim.xml != null && sim.xml.includes('SIMB0000001') && sim.xml.includes('Practice data') && /SIMULATED/.test(sim.xml) && practicePayee('MAEU').ifsc === 'SIMB0000001');

// ---- the guards ----
const refuse = (g: () => unknown) => {
  try {
    g();
    return '';
  } catch (x) {
    return (x as Error).message;
  }
};
const draft = { ...run, status: 'draft' as const };
const vs = paymentVouchers(run, invoiceOf, settings, name);
ok('nothing is posted or instructed before the approval', /approved before/.test(refuse(() => postEvent(draft, vs, SIM_LEDGER, 'R1', undefined, true, true))) && /approved before/.test(refuse(() => instructEvent(draft, f, undefined, true))));
ok('only an admin posts, instructs or confirms, in the database too', /Only an admin/.test(refuse(() => postEvent(run, vs, SIM_LEDGER, 'R1', undefined, false, true))) && ['RUN_POSTED', 'PAYOUT_INSTRUCTED', 'PAYOUT_CONFIRMED'].every((t) => allows('admin', t) && !allows('contributor', t)));
const posted = postEvent(run, vs, SIM_LEDGER, simPostReference(run.id, vs), undefined, true, true);
ok('a posting records the reference and balanced totals', posted.vouchers === 2 && posted.debitInr === posted.creditInr && posted.debitInr === 17500 && /^SIM-JV-/.test(posted.reference));
const ins = instructEvent(run, f, undefined, true);
ok('the instruction event carries its message id and a fingerprint of the file', ins.msgId === f.msgId && ins.netInr === 17250 && ins.fingerprint.length > 4 && !ins.simulated);
ok('a confirmation needs an instruction first, and a sane reference', /instruction first/.test(refuse(() => confirmEvent(run, 'UTR12345', undefined, true, false))) && /reference is 4 to 40/.test(refuse(() => confirmEvent(run, 'x', { instructed: { msgId: 'm', netInr: 1, lines: 1, at: 1, by: 'u', simulated: false } }, true, false))));

// ---- the projection ----
const ev = (type: string, t: number, body: object) => ({ type, recordedAt: t, actor: 'u1', ...body });
const events = [ev('PAYOUT_CONFIRMED', 1, { runId: 'run1', bankRef: 'EARLY', simulated: false }), ev('RUN_POSTED', 2, posted), ev('PAYOUT_INSTRUCTED', 3, ins), ev('PAYOUT_INSTRUCTED', 4, { ...ins, msgId: 'second' }), ev('PAYOUT_CONFIRMED', 5, { runId: 'run1', bankRef: simBankReference(ins.msgId), simulated: true }), ev('RUN_POSTED', 6, { ...posted, runId: 'run2' })];
const st = projectPayouts(events, new Set(['run1']));
const s1 = st.get('run1');
ok('steps count once each, in order: a confirmation before the instruction is ignored', s1?.posted?.reference === posted.reference && s1?.instructed?.msgId === ins.msgId && /^SIMBANK-/.test(s1?.confirmed?.bankRef ?? ''));
ok('a step for a run that is not approved does not count', !st.has('run2'));
ok('a second step is refused', /Already posted/.test(refuse(() => postEvent(run, vs, SIM_LEDGER, 'R2', s1, true, true))) && /already made/.test(refuse(() => instructEvent(run, f, s1, true))) && /Already confirmed/.test(refuse(() => confirmEvent(run, 'UTR99999', s1, true, false))));
done();
