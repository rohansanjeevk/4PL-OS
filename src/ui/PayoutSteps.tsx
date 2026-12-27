// Payables → an approved payment run (#562): post it to accounting, make the payout instruction for the bank, and
// record the bank's reference. Each step is an admin's event after the approval; the OS never pays on its own.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTY } from '@/kernel/ref';
import { paymentVouchers, projectAcct, runByCarrier, type RunForExport } from '@/kernel/acctexport';
import { lenderName, lenderPayees, projectEarlyPay } from '@/kernel/earlypay';
import { confirmEvent, instructEvent, payoutFile, payoutKey, postEvent, projectPayouts, simBankReference, simPostReference, SIM_LEDGER } from '@/kernel/payout';
import { Btn } from './bits';

type Rec = { type: string } & Record<string, unknown>;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

export function PayoutSteps({ run, approvedIds }: { run: RunForExport; approvedIds: Set<string> }) {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [ref, setRef] = useState('');
  const simulated = k.workspace === 'sandbox';
  const admin = k.role === 'admin';
  const acct = useMemo(() => projectAcct(k.events), [k.events]);
  const state = useMemo(() => projectPayouts(k.events, approvedIds).get(run.id), [k.events, approvedIds, run.id]);
  const invoiceOf = (id: string) => k.invoices.find((i) => i.id === id);
  const name = (id: string) => (id.startsWith('lender:') ? lenderName(id.slice(7)) : PARTY[id]?.name);
  // an invoice whose early payment was accepted (#515, sandbox only) is paid to the lender, not the carrier
  const lenders = useMemo(() => lenderPayees(projectEarlyPay(k.events, Date.now())), [k.events]);
  const payeeOf = (id: string) => {
    const inv = invoiceOf(id);
    const l = lenders.get(id);
    return inv && l ? { partyId: `lender:${l.lenderId}`, number: inv.number } : inv;
  };
  const vouchers = paymentVouchers(run, invoiceOf, acct.settings, name);
  const step = async (f: () => Rec, key: 'posted' | 'instructed' | 'confirmed', done: string) => {
    try {
      await k.record(f(), 'pay', payoutKey(run.id, key));
      setMsg(done);
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  const instruct = async () => {
    const file = payoutFile({ run, lines: runByCarrier(run, payeeOf), settings: acct.settings, payerName: acct.settings.company || 'Our company', carrierName: name, simulated, createdAt: Date.now() });
    try {
      const ev = instructEvent(run, file, state, admin);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([file.xml!], { type: 'application/xml' }));
      a.download = `${simulated ? 'PRACTICE-' : ''}payout-${run.number}.xml`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      await k.record(ev as unknown as Rec, 'pay', payoutKey(run.id, 'instructed'));
      setMsg(simulated ? 'Instruction made (practice file, not for a bank).' : 'Instruction made and downloaded. Upload it to your bank, approve it there, then record the bank’s reference.');
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  return (
    <div className="space-y-1 border-t border-line2 px-3 py-1.5 text-[12px]" data-testid="payout-steps">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Post and pay</span>
        {state?.posted ? (
          <span className="text-ok">
            Posted to {state.posted.target}: {state.posted.reference}
          </span>
        ) : simulated ? (
          <Btn kind="line" disabled={!admin} onClick={() => step(() => postEvent(run, vouchers, SIM_LEDGER, simPostReference(run.id, vouchers), state, admin, true) as unknown as Rec, 'posted', 'Posted to the simulated accounting system.')}>
            Post to accounting (simulated)
          </Btn>
        ) : (
          <span className="text-muted">Posting straight to an accounting system needs its server connection, not set up yet: use Accounting export for the Tally file.</span>
        )}
        {state?.instructed ? (
          <span className="text-ok">
            Instruction {state.instructed.msgId} made {ymd(state.instructed.at)}
          </span>
        ) : (
          <Btn kind="solid" disabled={!admin} onClick={instruct}>
            Make the payout instruction
          </Btn>
        )}
        {state?.confirmed && <span className="text-ok">Bank reference {state.confirmed.bankRef}</span>}
        {state?.instructed &&
          !state.confirmed &&
          (simulated ? (
            <Btn kind="line" disabled={!admin} onClick={() => step(() => confirmEvent(run, simBankReference(state.instructed!.msgId), state, admin, true) as unknown as Rec, 'confirmed', 'The simulated bank accepted it.')}>
              Send to the simulated bank
            </Btn>
          ) : (
            <>
              <input className="h-6 w-[180px] rounded-[4px] border border-line bg-bg px-1.5 text-[16px] sm:text-[12px]" aria-label="Bank reference" placeholder="The bank's reference" value={ref} onChange={(e) => setRef(e.target.value)} />
              <Btn kind="line" disabled={!admin || !ref.trim()} onClick={() => step(() => confirmEvent(run, ref, state, admin, false) as unknown as Rec, 'confirmed', 'Recorded.')}>
                Record it
              </Btn>
            </>
          ))}
        {!admin && <span className="text-muted">An admin posts and pays.</span>}
      </div>
      <p className="text-muted">
        The instruction is an ISO 20022 credit transfer file (pain.001) with each carrier paid the net of TDS. Your bank&apos;s own approval still applies. {simulated ? 'Practice: the accounting system, the bank and missing carrier bank details are simulated.' : 'A carrier without bank details in Accounting export stops the instruction.'}
      </p>
      {msg && <p className="text-muted">{msg}</p>}
    </div>
  );
}
