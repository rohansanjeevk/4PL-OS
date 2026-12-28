// How a dispute ends (#1590): the credit the carrier gave, what will be approved for it, and what is wrong with it said beside the
// box. A credit above what is in dispute can be right, so it is asked about and not refused.
import { useId, useState } from 'react';
import type { InvoiceState } from '@/kernel/audit';
import { readCredit } from '@/kernel/credit';
import { exactMoney } from '@/kernel/intl';
import { useKernel } from '@/kernel/kernel';
import { Btn, useDialog } from './bits';

export function SettleDispute({ inv, off }: { inv: InvoiceState; off: boolean }) {
  const k = useKernel();
  const [text, setText] = useState(inv.dispute ? inv.dispute.amount.toFixed(2) : '');
  const [ref, setRef] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const says = useId();
  const read = readCredit(text, { total: inv.total, ccy: inv.ccy, disputed: inv.dispute?.amount ?? 0 });
  const good = read.problem === undefined ? read : null;
  const wrong = err || read.problem;
  const m = (v: number) => exactMoney(v, inv.ccy);
  const settle = async (credit: number, note: string, noteNo?: string) => {
    setAsking(false);
    setBusy(true);
    setErr('');
    try {
      await k.settleDispute(inv, credit, note, noteNo);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  const take = () => good && void settle(good.credit, 'Credit note received', ref);
  return (
    <>
      <label className="flex items-center gap-1.5 text-[12.5px]">
        Credit received ({inv.ccy})
        <input
          value={text}
          onChange={(e) => (setText(e.target.value), setErr(''))}
          inputMode="decimal"
          aria-invalid={!!wrong}
          aria-describedby={wrong ? says : undefined}
          className="h-7 w-28 rounded-[4px] border border-line bg-raise px-2 text-right text-[16px] sm:text-[12.5px]"
        />
      </label>
      {wrong && (
        <span id={says} role="alert" className="text-[12.5px] text-red">
          {wrong}
        </span>
      )}
      <input
        value={ref}
        onChange={(e) => setRef(e.target.value)}
        maxLength={60}
        placeholder="Credit note number (optional)"
        aria-label="Credit note number, optional"
        className="h-7 w-56 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]"
      />
      <Btn kind="solid" disabled={busy || off || !good} onClick={() => (good?.above ? setAsking(true) : take())}>
        Settle and approve{good ? ` ${m(good.pays)}` : ''}
        {good?.above ? '…' : ''}
      </Btn>
      <Btn disabled={busy || off} onClick={() => void settle(0, 'Carrier provided support; paid in full')}>
        Carrier was right: pay in full
      </Btn>
      {asking && good && (
        <Ask onNo={() => setAsking(false)} onYes={take} yes={`Approve ${m(good.pays)}`}>
          The credit is {m(good.credit)} and {m(inv.dispute?.amount ?? 0)} is in dispute, so it is {m(good.above)} more. Of the bill of {m(inv.total)}, {m(good.pays)} will be approved to pay.
        </Ask>
      )}
    </>
  );
}

function Ask({ children, yes, onYes, onNo }: { children: React.ReactNode; yes: string; onYes: () => void; onNo: () => void }) {
  const dialog = useDialog(onNo);
  const title = 'The credit is more than what is in dispute';
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[20vh]" onClick={onNo}>
      <div className="w-[min(420px,92vw)] rounded-[6px] border border-line bg-raise p-4 shadow-2xl" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="alertdialog" aria-label={title}>
        <p className="text-[14px] font-semibold">{title}</p>
        <p className="mt-1 text-[12.5px] text-muted">{children}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn kind="solid" onClick={onNo}>
            Change the credit
          </Btn>
          <Btn onClick={onYes}>{yes}</Btn>
        </div>
      </div>
    </div>
  );
}
