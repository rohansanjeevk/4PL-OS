import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { DEFAULT_ASSUMPTIONS, valueDelivered, type ValueLine } from '@/kernel/value';
import { useUi } from './Shell';
import { cx } from './bits';
import { day } from './format';

const inr = (v: number) => `${v < 0 ? '−' : ''}₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`;
const show = (l: ValueLine) => (l.unit === 'INR' ? inr(l.amount) : l.unit === 'hours' ? `${l.amount.toFixed(1)} h` : String(l.amount));

/** What the OS itself delivered in the period. Measured figures and estimates are never added together. */
export function Value({ f }: { f: Filter }) {
  const k = useKernel();
  const ui = useUi();
  const [mins, setMins] = useState({ u: String(DEFAULT_ASSUMPTIONS.minutesPerUpdate), i: String(DEFAULT_ASSUMPTIONS.minutesPerInvoice) });
  const [open, setOpen] = useState<string | null>('overbilling');
  const a = { minutesPerUpdate: Math.max(0, Number(mins.u) || 0), minutesPerInvoice: Math.max(0, Number(mins.i) || 0) };
  const v = useMemo(
    // the period ends "now"; allow a minute for records stamped just after the last clock tick
    () => valueDelivered({ ...f, to: f.to + 60_000 }, { invoices: k.invoices, plans: k.plans, staging: k.staging, exceptions: k.exceptions, shipments: k.archived.size ? new Map([...k.archived, ...k.shipments]) : k.shipments }, a),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f, k.invoices, k.plans, k.staging, k.exceptions, k.shipments, k.archived, a.minutesPerUpdate, a.minutesPerInvoice],
  );
  const field = 'tnum h-6 w-12 rounded-[4px] border border-line bg-raise px-1.5 text-[12px]';
  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-line bg-raise px-5 py-4">
        <div className="text-[12px] text-muted">
          Value delivered · {day(f.from)} to {day(f.to)}
        </div>
        <h2 className="mt-0.5 max-w-[100ch] text-[18px] font-semibold leading-snug">
          {v.measuredInr > 0 ? `Freight audit caught ${inr(v.measuredInr)} of overbilling.` : 'No overbilling was found in this period.'}{' '}
          {v.estimatedInr !== 0 && `Approved plans are estimated to have ${v.estimatedInr > 0 ? 'avoided' : 'cost'} ${inr(Math.abs(v.estimatedInr))} ${v.estimatedInr > 0 ? 'of delay cost, net of what they cost' : 'more than the delay cost they avoided'}.`}
        </h2>
        <p className="mt-1 max-w-[100ch] text-[12.5px] text-muted">The first figure is measured from invoices. The second is an estimate from the twin and rests on an assumed cost per late delivery. They are shown side by side and never added together.</p>
      </div>
      {k.workspace === 'sandbox' && <p className="border-b border-line bg-amberbg px-5 py-1.5 text-[12px] text-amber">Sandbox: the invoices, plans and shipments behind these figures are simulated.</p>}
      <div className="grid grid-cols-2 border-b border-line md:grid-cols-4">
        {v.lines.map((l) => (
          <button key={l.id} onClick={() => setOpen(open === l.id ? null : l.id)} className={cx('border-r border-line px-5 py-3 text-left last:border-r-0 hover:bg-raise', open === l.id && 'bg-raise')}>
            <div className="flex items-center gap-2 text-[11.5px] text-muted">
              {l.title}
              <Basis b={l.basis} />
            </div>
            <div className="mt-0.5 text-[24px] font-semibold leading-none">{show(l)}</div>
          </button>
        ))}
      </div>
      {v.lines.map((l) => (
        <section key={l.id} className="border-b border-line">
          <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-3 text-left hover:bg-raise" onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}>
            <span className="text-[12px] text-muted">{open === l.id ? '▾' : '▸'}</span>
            <span className="text-[14px] font-semibold">{l.title}</span>
            <Basis b={l.basis} />
            <span className="text-[13px]">{l.headline}</span>
          </button>
          {open === l.id && (
            <div className="px-5 pb-4 pl-10">
              <p className="max-w-[100ch] text-[12.5px] text-muted">{l.how}</p>
              {l.id === 'hours' && (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
                  <label className="flex items-center gap-1.5">
                    Minutes to key one status update
                    <input className={field} value={mins.u} onChange={(e) => setMins({ ...mins, u: e.target.value })} inputMode="decimal" />
                  </label>
                  <label className="flex items-center gap-1.5">
                    Minutes to check one invoice
                    <input className={field} value={mins.i} onChange={(e) => setMins({ ...mins, i: e.target.value })} inputMode="decimal" />
                  </label>
                </div>
              )}
              {l.items.length > 0 && (
                <table className="mt-2 w-full max-w-[1000px] border-collapse text-[12.5px]">
                  <tbody>
                    {l.items.map((it, i) => (
                      <tr key={i} className="hover:bg-raise">
                        <td className="border-b border-line py-1.5 pr-3 align-top">
                          {it.shipmentId && k.shipments.has(it.shipmentId) ? (
                            <button className="mono hover:underline" onClick={() => ui.select(it.shipmentId!)}>
                              {it.label}
                            </button>
                          ) : (
                            <span className={cx(it.shipmentId && 'mono')}>{it.label}</span>
                          )}
                          {it.sub && <div className="text-muted">{it.sub}</div>}
                        </td>
                        <td className="tnum w-[130px] border-b border-line py-1.5 text-right align-top font-medium">{it.amount == null ? '' : l.unit === 'INR' ? inr(it.amount) : it.amount.toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      ))}
      <p className="max-w-[100ch] px-5 py-3 text-[12px] text-muted">
        Not counted here, because it cannot be measured honestly yet: demurrage and detention avoided after a free-time warning, and the time a warning saved. This board is for the team; it is not part of the client report.
      </p>
    </div>
  );
}

function Basis({ b }: { b: ValueLine['basis'] }) {
  return <span className={cx('rounded-[3px] px-1.5 py-px text-[10.5px] font-medium', b === 'measured' ? 'bg-okbg text-ok' : 'bg-aibg text-ai')}>{b === 'measured' ? 'Measured' : 'Estimate'}</span>;
}
