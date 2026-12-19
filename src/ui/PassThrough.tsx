// Which carrier charges a client's contract passes through (#387): fuel surcharge, detention and the road extras.
// A charge passed through is billed on its own line of the client invoice, at what the carrier billed once the
// carrier invoice is approved, and is left out of a cost-plus rate so it is not charged twice (kernel/surcharges.ts).
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CHARGE_LABEL, type ChargeCode } from '@/kernel/audit';
import { PASS_CODES } from '@/kernel/surcharges';
import { Btn, cx } from './bits';

export function PassThrough({ clientId }: { clientId: string }) {
  const k = useKernel();
  const c = k.clientContracts.get(clientId);
  const admin = k.can('CLIENT_CONTRACT_SET');
  const now = new Set<ChargeCode>(c?.terms.passThrough ?? []);
  const [pick, setPick] = useState<Set<ChargeCode> | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  if (!c) return null;
  const shown = pick ?? now;
  const changed = pick != null && (pick.size !== now.size || [...pick].some((x) => !now.has(x)));
  const save = async () => {
    if (!pick) return;
    const passThrough = PASS_CODES.filter((x) => pick.has(x));
    const { passThrough: _old, ...rest } = c.terms;
    try {
      await k.record({ type: 'CLIENT_CONTRACT_SET', clientId, terms: passThrough.length ? { ...rest, passThrough } : rest, ...(Object.keys(c.evidence).length ? { evidence: c.evidence } : {}) }, 'clientcontract', `${clientId}:pass:${Date.now()}`);
      setPick(null);
      setMsg({ ok: true, t: passThrough.length ? 'Saved. These charges go on the next client invoice once the carrier invoice is approved.' : 'Saved. No carrier charges are passed through.' });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <section aria-label="Charges passed through" className="mt-5 max-w-[960px]">
      <h2 className="text-[13px] font-semibold">Carrier charges passed through</h2>
      <p className="mt-1 text-muted">
        A charge ticked here is billed to the client on its own invoice line, at what the carrier billed and freight audit accepted, once the carrier invoice is approved. It is left out of a cost-plus rate, so it is never charged twice.
      </p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5" role="group" aria-label="Charges passed through">
        {PASS_CODES.map((x) => (
          <label key={x} className={cx('flex items-center gap-1.5', !admin && 'opacity-60')}>
            <input
              type="checkbox"
              checked={shown.has(x)}
              disabled={!admin || !k.canWrite}
              onChange={(e) => {
                const n = new Set(shown);
                if (e.target.checked) n.add(x);
                else n.delete(x);
                setPick(n);
                setMsg(null);
              }}
            />
            {CHARGE_LABEL[x]}
          </label>
        ))}
      </div>
      {admin ? (
        changed && (
          <div className="mt-2 flex gap-2">
            <Btn kind="solid" onClick={save}>
              Save charges passed through
            </Btn>
            <Btn kind="line" onClick={() => setPick(null)}>
              Cancel
            </Btn>
          </div>
        )
      ) : (
        <p className="mt-1 text-[12px] text-muted">Only an admin can change what the contract passes through.</p>
      )}
      {msg && <div className={cx('mt-1', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
    </section>
  );
}
