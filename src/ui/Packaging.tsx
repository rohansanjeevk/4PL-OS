// Returnable packaging balance (#2347): pallets, crates and totes out with
// each holder and what has come back, below the Stock by site list. Starts
// collapsed behind a button, and its rows are a list, not a table, so the
// stock tables keep their place and current tests keep their targets. A
// person records each movement here; a balance rests on recorded movements
// alone and is never inferred from pieces counted, package sizes or shipment
// weights. Advice only: nothing is charged, invoiced or contacted.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { packagingBalances, packagingErrors, PACKAGING_KINDS, PACKAGING_KIND_LABEL, type PackagingDirection, type PackagingRow } from '@/kernel/packaging';
import { Btn, cx } from './bits';
import { Def } from './Explore';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const kindLabel = (kind: string) => PACKAGING_KIND_LABEL[kind] ?? kind;

function Row({ r }: { r: PackagingRow }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line2 py-1.5 text-[12.5px]">
      <span className="font-medium">{r.holderName ?? r.holder}</span>
      <span>{kindLabel(r.kind)}</span>
      <span className={cx('tnum font-medium', r.balance > 0 && (r.ageD ?? 0) >= 60 && 'text-amber')}>
        {n0(r.balance)} still out
      </span>
      <span className="tnum text-muted">
        {n0(r.out)} sent out, {n0(r.returned)} returned
      </span>
      {r.balance > 0 && r.ageD != null && <span className="tnum">oldest still out {r.ageD} day{r.ageD === 1 ? '' : 's'}</span>}
      {r.balance === 0 && <span className="text-ok">all returned</span>}
      {r.unmatchedReturns > 0 && (
        <span className="tnum text-amber">
          {n0(r.unmatchedReturns)} returned beyond what went out, counted apart
        </span>
      )}
    </li>
  );
}

export function PackagingPanel() {
  const k = useKernel();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<{ kind: string; direction: PackagingDirection; qty: string; holder: string; shipmentRef: string }>({
    kind: 'pallet',
    direction: 'out',
    qty: '',
    holder: '',
    shipmentRef: '',
  });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const bal = useMemo(() => packagingBalances(k.events as unknown as Iterable<{ type: string } & Record<string, unknown>>, k.now), [k.events, k.now]);
  const sim = k.workspace === 'sandbox';

  const record = async () => {
    const qty = Number(form.qty);
    const holder = form.holder.trim().replace(/\s+/g, ' ');
    const err = packagingErrors({ kind: form.kind, qty, holder, direction: form.direction });
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    const shipmentRef = form.shipmentRef.trim();
    await k.record(
      {
        type: 'PACKAGING_MOVED',
        kind: form.kind,
        qty,
        holder,
        holderName: holder,
        direction: form.direction,
        ...(shipmentRef ? { shipmentRef } : {}),
      },
      'inv',
      `pack:${Date.now()}`,
    );
    setForm({ ...form, qty: '', shipmentRef: '' });
    setMsg({
      ok: true,
      t: `Recorded: ${n0(qty)} ${kindLabel(form.kind).toLowerCase()} ${form.direction === 'out' ? 'out with' : 'returned by'} ${holder}. Nothing is charged or contacted from here.`,
    });
  };

  return (
    <section className="mt-6" aria-label="Returnable packaging">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <h2 className="text-section font-semibold">
          Returnable packaging
          <Def name={OTHER_DEFINITIONS.packagingBalance.name} text={OTHER_DEFINITIONS.packagingBalance.definition} />
        </h2>
        <span className="text-[12.5px] text-muted">
          {bal.movements === 0
            ? 'No movements recorded: not checked, not zero held.'
            : `${n0(bal.balance)} still out with ${bal.holders} holder${bal.holders === 1 ? '' : 's'}, oldest outstanding first.`}
          {sim && ' Sandbox figures are simulated.'}
        </span>
        <button
          type="button"
          className="text-[12.5px] font-medium text-accent hover:underline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide returnable packaging' : 'Show returnable packaging'}
        </button>
      </div>
      {open && (
        <>
          <p className="mt-1 max-w-[1100px] text-[12.5px] text-muted">
            Pallets, crates and totes recorded as sent out and returned, balanced by holder and kind. A return is matched against the oldest packaging still out, so the age shown is the age of
            the oldest lot not yet returned. A balance rests on recorded movements alone — never inferred from pieces counted, package sizes or shipment weights — and a holder with no movement
            recorded is not checked, not zero held. Advice only: nothing is charged, invoiced or contacted; whether to chase a holder or charge for lost packaging is a person’s decision.
            {bal.unmatchedReturns > 0 &&
              ` ${n0(bal.unmatchedReturns)} returned beyond what went out ${bal.unmatchedReturns === 1 ? 'is' : 'are'} counted apart, never a negative balance: a movement was not recorded or a count was wrong.`}
            {bal.unreadable > 0 && ` ${bal.unreadable} recorded movement${bal.unreadable === 1 ? '' : 's'} cannot be read and ${bal.unreadable === 1 ? 'is' : 'are'} counted apart.`}
          </p>
          {bal.rows.length > 0 ? (
            <>
              <ul className="max-w-[1100px]">
                {bal.rows.slice(0, 12).map((r) => (
                  <Row key={r.key} r={r} />
                ))}
              </ul>
              {bal.rows.length > 12 && <p className="mt-1 text-[12px] text-muted">Oldest outstanding 12 of {bal.rows.length} holder and kind balances shown.</p>}
            </>
          ) : (
            <p className="mt-1 text-[12.5px] text-muted">Record the first movement below and the balance will rest on it.</p>
          )}

          <h3 className="mt-4 text-[13px] font-semibold">Record a packaging movement</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <select className={input} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="Packaging kind">
              {PACKAGING_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {PACKAGING_KIND_LABEL[kind]}
                </option>
              ))}
            </select>
            <select
              className={input}
              value={form.direction}
              onChange={(e) => setForm({ ...form, direction: e.target.value as PackagingDirection })}
              aria-label="Packaging direction"
            >
              <option value="out">Went out</option>
              <option value="returned">Came back</option>
            </select>
            <input
              className={cx(input, 'w-[100px]')}
              placeholder="How many"
              inputMode="numeric"
              value={form.qty}
              onChange={(e) => setForm({ ...form, qty: e.target.value })}
              aria-label="Packaging quantity"
            />
            <input
              className={cx(input, 'w-[180px]')}
              placeholder="Who holds it"
              value={form.holder}
              onChange={(e) => setForm({ ...form, holder: e.target.value })}
              aria-label="Packaging holder"
            />
            <input
              className={cx(input, 'w-[160px]')}
              placeholder="Shipment ref (optional)"
              value={form.shipmentRef}
              onChange={(e) => setForm({ ...form, shipmentRef: e.target.value })}
              aria-label="Packaging shipment reference"
            />
            <Btn kind="line" disabled={!k.canWrite} onClick={record}>
              Record packaging movement
            </Btn>
          </div>
          {msg && <div className={cx('mt-2 text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
        </>
      )}
    </section>
  );
}
