import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { fitSteps, runTwin } from '@/kernel/twin';
import { buildRows } from '@/kernel/metrics';
import { monthOf } from '@/kernel/monthend';
import { filterBudgets, slaBudget, targetFor, type Budget, type BudgetQueue } from '@/kernel/slabudget';
import { CLIENT, CLIENTS, LOC } from '@/kernel/ref';
import { useUi } from './Shell';
import { Btn, Chevron, cx, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';

const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
const VERDICT: Record<Budget['verdict'], { text: string; cls: string }> = {
  missed: { text: 'Target out of reach', cls: 'text-red' },
  'at risk': { text: 'At risk', cls: 'text-amber' },
  'on track': { text: 'On track', cls: 'text-ok' },
  'no deliveries': { text: 'Nothing due', cls: 'text-muted' },
};

/** Tower panel: per client, the late deliveries the month can still absorb against its on-time target. */
export function SlaBudgetPanel() {
  const k = useKernel();
  const ui = useUi();
  const [grids, setGrids] = useState<{ map: Map<string, number[]>; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [val, setVal] = useState('');
  const [queue, setQueue] = useState<BudgetQueue>('all');
  const all = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const { from, to } = monthOf(k.now);
  const budgets = useMemo(() => {
    const rows = buildRows({ from, to }, all, k.exceptions, k.contractFor, k.orders, k.loads);
    const onTime = new Map(rows.map((r) => [r.id, r.onTime]));
    return CLIENTS.map((c) => slaBudget({ ships: all, clientId: c.id, target: targetFor(c.id, k.targets), now: k.now, onTimeOf: (s) => onTime.get(s.id) ?? true, grids: grids?.map })).filter((b) => b.delivered || b.due);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, k.exceptions, k.contractFor, k.orders, k.loads, k.targets, grids, from, to, Math.floor(k.now / 600_000)]);
  const own = useMemo(() => [...k.shipments.values()], [k.shipments]);
  const twinReady = own.length >= 20 || (k.radarSource === 'network' && !!k.panel?.ships.length);
  const runTheTwin = () => {
    setBusy(true);
    setTimeout(() => {
      try {
        const net = k.radarSource === 'network' && k.panel ? k.panel.ships : [];
        const model = fitSteps([...net, ...own, ...k.archived.values()], Date.now());
        const res = runTwin(model, own.filter((s) => !s.actualDelivery), Date.now(), null, k.radar?.incidents ?? [], 300);
        setGrids({ map: new Map(res.ships.map((x) => [x.sid, x.base.grid])), at: Date.now() });
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  const queueOptions: readonly QueueOption<BudgetQueue>[] = [
    ['attention', 'Needs attention', 'Queue: clients needing attention on SLA budget', filterBudgets(budgets, 'attention').length],
    ['missed', 'Target out of reach', 'Queue: clients whose SLA target is out of reach', filterBudgets(budgets, 'missed').length],
    ['at risk', 'At risk', 'Queue: clients at risk on SLA budget', filterBudgets(budgets, 'at risk').length],
    ['on track', 'On track', 'Queue: clients on track on SLA budget', filterBudgets(budgets, 'on track').length],
    ['all', 'All clients', 'Queue: every client on SLA budget', budgets.length],
  ];
  const shown = queueShown(budgets, filterBudgets(budgets, queue), queueOptions.map((o) => o[3]));
  if (!budgets.length) return null;
  const th = 'px-2 py-1 text-left text-[11.5px] font-normal text-muted';
  return (
    <section className="border-b border-line bg-bg" aria-label="SLA budget">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-2 pt-4">
        <h2 className="text-[14px] font-semibold">SLA budget, {new Date(from).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })}</h2>
        <span className="text-[12.5px] text-muted">Late deliveries each client&apos;s on-time target can still absorb this month. Late so far is measured; expected late is an estimate.</span>
        <span className="ml-auto flex items-center gap-2 text-[12px] text-muted">
          {grids ? (
            <>
              <span>Chances from the twin, run {day(grids.at)}</span>
              <Btn onClick={() => setGrids(null)}>Use the predicted ETA</Btn>
            </>
          ) : (
            <>
              <span>From each shipment&apos;s predicted ETA</span>
              <Btn busy={!!busy} kind="line" disabled={busy || !twinReady} onClick={runTheTwin}>
                {busy ? 'Running the twin…' : 'Check against the twin'}
              </Btn>
            </>
          )}
        </span>
      </div>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={budgets.length} shown={shown.length} groupLabel="SLA budget queue" countTestId="sla-budget-queue-count" className="px-5 pb-2" />
      {!shown.length && <p className="px-5 pb-3 text-[12.5px] text-muted">No clients in this queue.</p>}
      <div className="overflow-x-auto">
      <table className="mb-3 w-full min-w-[720px] text-[12.5px]" aria-label="SLA budget by client">
        <thead>
          <tr className="border-b border-line">
            <th className={cx(th, 'pl-5')}>Client</th>
            <th className={th}>On-time target</th>
            <th className={cx(th, 'text-right')}>Delivered</th>
            <th className={cx(th, 'text-right')}>Late so far</th>
            <th className={cx(th, 'text-right')}>Late allowed this month</th>
            <th className={cx(th, 'text-right')}>Can still absorb</th>
            <th className={cx(th, 'text-right')}>Expected late of those due</th>
            <th className={cx(th, 'pr-5')}>Outlook</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((b) => (
            <Fragment key={b.clientId}>
              <tr className="tnum cursor-pointer border-b border-line hover:bg-hover" {...rowOpen(() => setOpen(open === b.clientId ? null : b.clientId))} aria-expanded={open === b.clientId}>
                <td className="px-2 py-1.5 pl-5">
                  <Chevron open={open === b.clientId} className="mr-1 align-[-1px]" />
                  {CLIENT[b.clientId]?.short}
                </td>
                <td className="px-2" onClick={(e) => e.stopPropagation()}>
                  {editing === b.clientId ? (
                    <form
                      className="flex items-center gap-1"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const v = Number(val) / 100;
                        if (v > 0.5 && v <= 1) await k.setTarget(b.clientId, v);
                        setEditing(null);
                      }}
                    >
                      <input autoFocus className="h-6 w-14 rounded-[4px] border border-line bg-raise px-1 text-right text-[16px] sm:text-[12px]" value={val} onChange={(e) => setVal(e.target.value)} aria-label={`On-time target for ${CLIENT[b.clientId]?.short}, percent`} />
                      <span>%</span>
                      <Btn kind="line" type="submit">
                        Save
                      </Btn>
                      {b.target.source === 'set' && (
                        <Btn
                          onClick={async () => {
                            await k.setTarget(b.clientId, null);
                            setEditing(null);
                          }}
                        >
                          Use default
                        </Btn>
                      )}
                    </form>
                  ) : (
                    <button className="hover:underline disabled:no-underline" disabled={!k.canWrite} onClick={() => (setEditing(b.clientId), setVal(String(Math.round(b.target.value * 100))))} title={b.target.source === 'set' ? `Set by ${k.nameOf(b.target.by!)} on ${day(b.target.at!)}` : `Default for the ${CLIENT[b.clientId]?.sla} tier, an assumption until agreed with the client`}>
                      {pct(b.target.value)} <span className="text-[11px] text-muted">{b.target.source === 'set' ? 'agreed' : 'default'}</span>
                    </button>
                  )}
                </td>
                <td className="px-2 text-right">
                  {b.delivered} <span className="text-[11px] text-muted">({pct(b.onTimeSoFar)} on time)</span>
                </td>
                <td className="px-2 text-right">{b.late}</td>
                <td className="px-2 text-right">
                  {b.allowedLate} <span className="text-[11px] text-muted">of ~{Math.round(b.expectedTotal)}</span>
                </td>
                <td className={cx('px-2 text-right font-semibold', b.left < 0 && 'text-red')}>{b.left}</td>
                <td className="px-2 text-right">{b.basis === 'twin' ? b.expectedLate.toFixed(1) : b.expectedLate}</td>
                <td className={cx('px-2 pr-5 font-medium', VERDICT[b.verdict].cls)}>{VERDICT[b.verdict].text}</td>
              </tr>
              {open === b.clientId && (
                <tr className="border-b border-line bg-panel">
                  <td colSpan={8} className="px-5 py-2">
                    {b.atRisk.length === 0 ? (
                      <p className="text-[12.5px] text-muted">No shipment of {CLIENT[b.clientId]?.short} is due to deliver in the rest of the month.</p>
                    ) : (
                      <>
                        <p className="mb-1 text-[12px] text-muted">Shipments due this month, most likely to be late first{b.basis === 'twin' ? ' (chances from 300 futures each)' : ' (predicted ETA against plan; check against the twin for chances)'}.</p>
                        <ul className="divide-y divide-line rounded-[4px] border border-line bg-bg">
                          {b.atRisk.slice(0, 10).map((r) => (
                            <li key={r.s.id}>
                              <button className="flex w-full items-baseline gap-3 px-2.5 py-1 text-left text-[12.5px] hover:bg-hover" onClick={() => ui.select(r.s.id)}>
                                <span className="mono">{r.s.plan.ref}</span>
                                <span className="truncate text-muted">
                                  {LOC[r.s.plan.origin]?.name} → {LOC[r.s.plan.destination]?.name}
                                </span>
                                <span className="tnum ml-auto shrink-0">
                                  {r.chanceLate != null ? `${pct(r.chanceLate)} chance late · ${pct(r.chanceThisMonth!)} chance it delivers this month` : `${r.predictedLate ? 'predicted late' : 'predicted on time'} · ${r.predictedLateH >= 0 ? '+' : ''}${Math.round(r.predictedLateH)} h against plan`}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                        {b.atRisk.length > 10 && <p className="mt-1 text-[12px] text-muted">and {b.atRisk.length - 10} more.</p>}
                      </>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      </div>
      {k.workspace === 'sandbox' && <p className="px-5 pb-2 text-[12px] text-amber">Sandbox: these deliveries and targets are practice data.</p>}
    </section>
  );
}
