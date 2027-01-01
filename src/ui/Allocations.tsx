import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, MODE_LABEL, PARTIES, PARTY } from '@/kernel/ref';
import type { Mode } from '@/kernel/types';
import { backtest, filterAllocationLanes, filterLaneWeeks, laneWeek, penaltiesIncurred, projectAllocations, sampleAllocations, weeklyVolumes, weekStart, WEEK, type Allocation, type AllocationLaneQueue, type LaneWeekQueue } from '@/kernel/allocation';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { planSource, projectDemand, siteIndex } from '@/kernel/demand';
import { wholeInr as inr } from './numberwords';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const wk = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const laneLabel = (k: string) => {
  const [m, f, t] = k.split('|');
  return `${MODE_LABEL[m as Mode]} ${LOC[f]?.name ?? f} → ${LOC[t]?.name ?? t}`;
};

/** Volume forecast and carrier allocations (#122). */
export function AllocationsView() {
  const k = useKernel();
  const now = Date.now();
  const thisWeek = weekStart(now);
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const vols = useMemo(() => weeklyVolumes(ships), [ships]);
  const { allocations, agreed } = useMemo(() => projectAllocations(k.events), [k.events]);
  const lanes = useMemo(() => {
    const recent = (key: string) => {
      let n = 0;
      for (let w = thisWeek - 8 * WEEK; w <= thisWeek; w += WEEK) for (const v of vols.get(key)?.get(w)?.values() ?? []) n += v;
      return n;
    };
    return [...vols.keys()].map((key) => ({ key, n: recent(key) })).filter((x) => x.n > 0 || allocations.some((a) => a.laneKey === x.key)).sort((a, b) => b.n - a.n);
  }, [vols, allocations, thisWeek]);
  const [sel, setSel] = useState('');
  const [queue, setQueue] = useState<AllocationLaneQueue>('all');
  const queueOptions: readonly QueueOption<AllocationLaneQueue>[] = [
    ['minimum', 'With a minimum', 'Queue: forecast lanes with a minimum', filterAllocationLanes(lanes, allocations, 'minimum').length],
    ['held', 'Space held', 'Queue: forecast lanes with space held', filterAllocationLanes(lanes, allocations, 'held').length],
    ['none', 'No space held', 'Queue: forecast lanes with no space held', filterAllocationLanes(lanes, allocations, 'none').length],
    ['all', 'All lanes', 'Queue: every forecast lane', lanes.length],
  ];
  const shown = queueShown(lanes, filterAllocationLanes(lanes, allocations, queue), queueOptions.map((o) => o[3]));
  const lane = shown.some((l) => l.key === sel) ? sel : shown.find((l) => allocations.some((a) => a.laneKey === l.key))?.key ?? shown[0]?.key ?? lanes[0]?.key ?? '';
  const weeks = useMemo(() => Array.from({ length: 9 }, (_, i) => laneWeek(lane, thisWeek + (i - 4) * WEEK, vols, allocations, thisWeek)), [lane, vols, allocations, thisWeek]);
  const [weekQueue, setWeekQueue] = useState<LaneWeekQueue>('all');
  const shownWeeks = filterLaneWeeks(weeks, weekQueue);
  const bt = useMemo(() => backtest(vols.get(lane), thisWeek), [vols, lane, thisWeek]);
  // the consensus demand plan at the lane's origin (#712): shown beside the lane forecast, never added to it
  const demand = useMemo(() => (lane ? siteIndex(projectDemand(k.events), lane.split('|')[1], thisWeek, now) : null), [k.events, lane, thisWeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const pen = useMemo(() => penaltiesIncurred(vols, allocations, thisWeek - 8 * WEEK, thisWeek), [vols, allocations, thisWeek]);
  const mine = allocations.filter((a) => a.laneKey === lane);
  const [f, setF] = useState({ partyId: '', perWeek: '', min: '', penalty: '' });
  const mode = lane.split('|')[0] as Mode;
  const carriers = PARTIES.filter((p) => p.kind === mode);
  const admin = k.can('ALLOCATION_SET');
  if (!lanes.length) return <Empty title="No lanes with recent volume">The forecast is built from legs that departed in the last eight weeks.</Empty>;
  const add = async () => {
    const pid = carriers.some((c) => c.id === f.partyId) ? f.partyId : carriers[0]?.id;
    if (!pid || !(Number(f.perWeek) > 0)) return;
    const a: Allocation = { id: `al:${pid}:${lane}`, partyId: pid, laneKey: lane, perWeek: Number(f.perWeek), from: thisWeek, to: thisWeek + 26 * WEEK, ...(Number(f.min) > 0 ? { minPerWeek: Math.min(Number(f.min), Number(f.perWeek)), penaltyInr: Math.max(0, Number(f.penalty) || 0) } : {}) };
    await k.record({ type: 'ALLOCATION_SET', allocation: a }, 'alloc', `${a.id}:${Date.now()}`);
    setF({ partyId: '', perWeek: '', min: '', penalty: '' });
  };
  const samples = async () => {
    for (const a of sampleAllocations(vols, thisWeek)) await k.record({ type: 'ALLOCATION_SET', allocation: a }, 'alloc', `${a.id}:${Date.now()}`);
  };
  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Forecast and space"
        sub={
          <>
            <Intro className="" more={<>Legs already booked are measured and shown beside it, never added to it. Space held and minimums come from the allocations below. The suggested split shares out the volume not yet booked, minimums first; nothing is booked from here.</>}>
              A coming week’s forecast is the mean of the last 8 complete weeks, with the 10th to 90th percentile as its range: an estimate.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: volumes here are simulated.</div>}
          </>
        }
      >
          <select className={cx(input, 'max-w-full sm:max-w-[420px]')} aria-label="Lane" value={lane} onChange={(e) => setSel(e.target.value)}>
            {shown.map((l) => (
              <option key={l.key} value={l.key}>
                {laneLabel(l.key)} ({l.n} in 8 weeks{allocations.some((a) => a.laneKey === l.key) ? ', space held' : ''})
              </option>
            ))}
          </select>
      </PageHead>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={lanes.length} shown={shown.length} groupLabel="Forecast lane queue" countTestId="alloc-queue-count" className="px-5 pt-2" />
      {!shown.length && <p className="px-5 py-2 text-[12.5px] text-muted">No lanes in this queue.</p>}
      <div className="border-b border-line px-5 pb-3 pt-2">
        <p className="mt-1 text-[12.5px]" data-testid="alloc-summary">
          {bt.weeks ? `Checked against the last ${bt.weeks} weeks on this lane, the forecast’s range held ${bt.inside} times, missing by ${bt.meanMiss.toFixed(1)} shipments on average.` : 'Too little history on this lane to check the forecast yet.'}{' '}
          {allocations.some((a) => a.minPerWeek) && <>Penalties incurred over the last 8 weeks, all lanes: <span className={pen.inr > 0 ? 'text-red' : 'text-ok'}>{inr(pen.inr)}</span> for {pen.shipments} shipments short (measured).</>}
        </p>
        {demand && (
          <p className="mt-1 text-[12.5px]" data-testid="alloc-demand">
            Demand at {LOC[lane.split('|')[1]]?.name ?? lane.split('|')[1]} this week, from {planSource(demand)}: {Math.round(demand.mid * 100)}% of its average week over the last 8 ({Math.round(demand.lo * 100)}% to {Math.round(demand.hi * 100)}%), over {demand.series} series. An estimate, shown beside the lane forecast and not added to it.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1 px-5 pt-2">
        {(
          [
            ['attention', 'Needs attention', 'Queue: lane weeks needing a look'],
            ['space', 'Forecast above space', 'Queue: lane weeks forecast beyond what is held'],
            ['minimum', 'Minimum at risk', 'Queue: lane weeks whose minimum is at risk or short'],
            ['past', 'Past weeks', 'Queue: lane weeks already finished'],
            ['coming', 'Coming weeks', 'Queue: lane weeks from this week on'],
            ['all', 'All weeks', 'Queue: every week shown for this lane'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={weekQueue === v} onClick={() => setWeekQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', weekQueue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted" data-testid="alloc-week-queue-count">
          {shownWeeks.length} of {weeks.length} shown
        </span>
      </div>
      {!shownWeeks.length && <p className="px-5 py-2 text-[12.5px] text-muted">No weeks in this queue.</p>}
      <div className="max-lg:overflow-x-auto">
      <table className="w-full text-[12.5px]" aria-label="Weeks on the lane">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="px-5 py-1 font-normal">Week of</th>
            <th className="text-right font-normal">Shipped or booked (measured)</th>
            <th className="text-right font-normal">Forecast (estimate)</th>
            <th className="text-right font-normal">Space held</th>
            <th className="pl-4 font-normal">By carrier: used of held, minimum</th>
            <th className="pl-4 font-normal">What to watch</th>
          </tr>
        </thead>
        <tbody>
          {shownWeeks.map((w) => {
            const ag = agreed.get(`${w.laneKey}|${w.week}`);
            const suggested = w.carriers.filter((c) => c.suggested > 0);
            return (
              <tr key={w.week} className={cx('tnum border-b border-line2 align-top [&>td]:py-1.5', w.week === thisWeek && 'bg-sel')}>
                <td className="px-5 py-1.5">
                  {wk(w.week)} {w.week === thisWeek && <span className="text-[11px] text-muted">this week</span>}
                </td>
                <td className="text-right">{w.booked}</td>
                <td className="text-right">{w.forecast ? <>{w.forecast.mean.toFixed(1)} <span className="text-[11px] text-muted">({w.forecast.lo.toFixed(0)}–{w.forecast.hi.toFixed(0)})</span></> : <span className="text-muted">—</span>}</td>
                <td className="text-right">{w.carriers.length ? w.held : <span className="text-muted">none</span>}</td>
                <td className="pl-4">
                  {w.carriers.map((c) => (
                    <div key={c.allocationId}>
                      {PARTY[c.partyId]?.name ?? c.partyId}: {c.used} of {c.held}
                      {c.used > c.held && <span className="ml-1 text-amber">{c.used - c.held} over the space held</span>}
                      {c.min > 0 && <span className={cx('ml-1', c.short > 0 ? 'text-red' : c.needs > 0 ? 'text-amber' : 'text-muted')}>min {c.min}{c.short > 0 ? `, ${c.short} short: ${inr(c.shortInr)}` : c.needs > 0 ? `, needs ${c.needs} more` : ''}</span>}
                    </div>
                  ))}
                </td>
                <td className="pl-4 pr-4">
                  {w.spaceShort > 0 && <div className="text-amber">Forecast is {w.spaceShort} above the space held.</div>}
                  {w.minAtRisk > 0 && <div className="text-red">Minimums cannot be met from the forecast: {w.minAtRisk} short, about {inr(w.minAtRiskInr)} (estimate).</div>}
                  {!w.past && suggested.length > 0 && (
                    <div>
                      {ag ? <span className="text-ok">Split agreed by {k.nameOf(ag.by)}: </span> : 'Suggested for the unbooked: '}
                      {(ag ? ag.split.map((x) => `${PARTY[x.partyId]?.name ?? x.partyId} ${x.shipments}`) : suggested.map((c) => `${PARTY[c.partyId]?.name ?? c.partyId} ${c.suggested}`)).join(', ')}
                      {w.unallocated > 0 && !ag ? `, ${w.unallocated} with no space held` : ''}
                      {!ag && (
                        <button className="ml-2 text-ink underline disabled:opacity-40" disabled={!k.canWrite} onClick={() => k.record({ type: 'ALLOCATION_SPLIT_AGREED', laneKey: w.laneKey, week: w.week, split: suggested.map((c) => ({ partyId: c.partyId, shipments: c.suggested })) }, 'alloc', `split:${w.laneKey}:${w.week}:${Date.now()}`)}>
                          Agree this split
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <section className="space-y-2 px-5 py-3 text-[12.5px]" aria-label="Allocations on the lane">
        <h2 className="text-section font-semibold">Allocations on this lane</h2>
        {mine.length === 0 && <p className="text-muted">No space is held on this lane yet.</p>}
        {mine.map((a) => (
          <div key={a.id}>
            {PARTY[a.partyId]?.name ?? a.partyId}: {a.perWeek} a week from {wk(a.from)} to {wk(a.to)}
            {a.minPerWeek ? `, minimum ${a.minPerWeek} a week, ${inr(a.penaltyInr ?? 0)} per shipment short` : ', no minimum'}
            {a.note ? ` · ${a.note}` : ''} <span className="text-muted">· set by {k.nameOf(a.by)}</span>
            {admin && (
              <button className="ml-2 text-muted hover:text-ink" onClick={() => k.record({ type: 'ALLOCATION_REMOVED', allocationId: a.id }, 'alloc', `rm:${a.id}:${Date.now()}`)}>
                remove
              </button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <select className={input} aria-label="Carrier" value={f.partyId || carriers[0]?.id} onChange={(e) => setF({ ...f, partyId: e.target.value })}>
            {carriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input className={cx(input, 'w-[120px]')} aria-label="Space a week" placeholder="Space a week" value={f.perWeek} onChange={(e) => setF({ ...f, perWeek: e.target.value })} />
          <input className={cx(input, 'w-[130px]')} aria-label="Minimum a week" placeholder="Minimum a week" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
          <input className={cx(input, 'w-[170px]')} aria-label="Penalty per shipment short" placeholder="Penalty ₹ per shipment short" value={f.penalty} onChange={(e) => setF({ ...f, penalty: e.target.value })} />
          <Btn kind="line" disabled={!admin} onClick={add} title={admin ? undefined : 'Recording what was agreed with a carrier needs admin access'}>
            Record the allocation
          </Btn>
          {k.canSimulate && (
            <Btn kind="line" disabled={!admin} onClick={samples}>
              Add practice allocations
            </Btn>
          )}
        </div>
      </section>
    </div>
  );
}
