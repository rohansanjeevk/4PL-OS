// The client's demand forecast in the portal (#1043): its own consensus lines with their ranges, as a planner shared
// them, and a comment or proposed figure per period. A proposal changes nothing until a planner accepts it.
import { useState } from 'react';
import { PERIOD_LABEL, filterPortalLines, proposalErrors, type PortalForecast, type PortalLineQueue } from '@/kernel/demand';
import { LOC } from '@/kernel/ref';
import { Btn, cx } from './bits';

export type OnPropose = (p: { proposalId: string; cycle: string; grain: string; key: string; period: string; qty: number; comment: string }) => Promise<void>;
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const STATUS = { pending: 'Waiting for your planner', accepted: 'Accepted into the plan', declined: 'Not taken' } as const;

export function PortalForecastPanel({ forecast: f, onPropose }: { forecast: PortalForecast; onPropose: OnPropose }) {
  const [open, setOpen] = useState('');
  const [qty, setQty] = useState('');
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<PortalLineQueue>('all');
  const send = async (key: string, period: string) => {
    const p = { proposalId: `cp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, cycle: f.cycle, grain: f.grain, key, period, qty: qty.trim() === '' ? NaN : Number(qty), comment: comment.trim() };
    const e = proposalErrors({ ...p, client: f.client });
    if (e.length) return setErr(e.join(' '));
    setBusy(true);
    setErr('');
    try {
      await onPropose(p);
      setOpen('');
      setQty('');
      setComment('');
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };
  const byLine = (key: string, period: string) => f.proposals.filter((p) => p.key === key && p.period === period);
  const shown = filterPortalLines(f.lines, f.proposals, queue);
  return (
    <section className="px-4 py-3" aria-label="Demand forecast" data-testid="portal-forecast">
      <p className="max-w-[900px] text-[12.5px] text-muted">
        Your {f.grain === 'week' ? 'weekly' : 'monthly'} demand forecast for the {f.cycle} planning cycle ({f.status === 'final' ? 'final' : 'draft'}), in units, as your planner shared it. The likely range says how sure the
        forecast is. {f.status === 'draft' ? 'Comment on a period or propose a figure: your planner accepts or declines it, and an accepted figure enters the plan with you named as its source.' : 'The plan is final; comments open again with the next draft.'}
      </p>
      {err && <p className="mt-1 text-[12.5px] text-red">{err}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Forecast lines queue">
        {(
          [
            ['waiting', 'Waiting', 'Queue: forecast lines with a proposal waiting for your planner'],
            ['decided', 'Decided', 'Queue: forecast lines whose proposals are all decided'],
            ['noProposal', 'No proposal yet', 'Queue: forecast lines with no proposal yet'],
            ['all', 'All lines', 'Queue: every forecast line'],
          ] as [PortalLineQueue, string, string][]
        ).map(([val, label, aria]) => (
          <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted" data-testid="portal-forecast-queue-count">
          {shown.length} of {f.lines.length} shown
        </span>
      </div>
      {shown.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No forecast lines in this queue.</p>}
      {shown.length > 0 && (
      <div className="overflow-x-auto">
      <table className="tnum mt-2 w-full text-left text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-muted">
            {['SKU', 'Site', 'Period', 'Forecast (units)', 'Likely range (units)', 'Your proposals', ''].map((x, i) => (
              <th key={i} className="px-2 py-1 font-medium">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((l) => {
            const id = `${l.key}|${l.period}`;
            const mine = byLine(l.key, l.period);
            return (
              <tr key={id} className="border-b border-line2 align-top">
                <td className="px-2 py-1 font-medium">{l.sku}</td>
                <td className="px-2 py-1">{LOC[l.site]?.name ?? l.site}</td>
                <td className="px-2 py-1">{PERIOD_LABEL(l.period, f.grain)}</td>
                <td className="px-2 py-1">{num(l.final)}</td>
                <td className="px-2 py-1">
                  {num(l.finalLo)} to {num(l.finalHi)}
                </td>
                <td className="px-2 py-1">
                  {mine.map((p) => (
                    <div key={p.proposalId}>
                      {num(p.qty)}: {p.comment} <span className="text-muted">({STATUS[p.status]})</span>
                    </div>
                  ))}
                  {open === id && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <input aria-label="Proposed figure (units)" className="h-7 w-24 rounded-control border border-line px-1.5" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="units" />
                      <input aria-label="Your comment" className="h-7 min-w-[220px] flex-1 rounded-control border border-line px-1.5" maxLength={400} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Why, e.g. a promotion in this period" />
                      <Btn kind="solid" disabled={busy} onClick={() => void send(l.key, l.period)}>
                        Send
                      </Btn>
                    </div>
                  )}
                </td>
                <td className="px-2 py-1">
                  {f.status === 'draft' && open !== id && (
                    <Btn kind="line" onClick={() => { setOpen(id); setQty(String(Math.round(l.final))); setComment(''); setErr(''); }}>
                      Comment
                    </Btn>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      )}
    </section>
  );
}
