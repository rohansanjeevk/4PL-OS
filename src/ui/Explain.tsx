import { useMemo, useState } from 'react';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { DIMENSION, DIMENSIONS, MEASURE, MEASURES, VERDICT_TEXT, buildRows, previous } from '@/kernel/metrics';
import { clearest, explain, filterDrivers, sentence, stageStats, type Driver, type DriverQueue, type Explanation } from '@/kernel/explain';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Empty, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { Def, fmtDelta } from './Explore';

const UP = '#257de0'; // raised the figure
const DOWN = '#f47230'; // lowered the figure
const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
const hrs = (v: number) => (Math.abs(v) >= 48 ? `${(v / 24).toFixed(1)} d` : `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)} h`);
const signedHrs = (v: number) => (Math.abs(v) < 0.05 ? 'on plan' : `${v > 0 ? '+' : '−'}${hrs(Math.abs(v))}`);

/** Why a figure moved between two periods, and where the hours go on a lane. */
export function Explain({ f, ships, measureId, setMeasureId }: { f: Filter; ships: Map<string, ShipmentState>; measureId: string; setMeasureId: (id: string) => void }) {
  const k = useKernel();
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const recoveredOf = useMemo(() => (s: ShipmentState) => k.billRow(s).recoveredInr ?? 0, [k.billRow]);
  const [dimId, setDimId] = useState('auto');
  const [anyway, setAnyway] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [lane, setLane] = useState<string | null>(null);

  const pf = useMemo(() => previous(f), [f]);
  const rows = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf), [revenueOf, f, ships, k.exceptions, k.contractFor, k.orders, k.loads]);
  const before = useMemo(() => buildRows(pf, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf), [revenueOf, pf, ships, k.exceptions, k.contractFor, k.orders, k.loads]);
  const m = (measureShown(k.teamKind, measureId) && MEASURE[measureId]) || MEASURE.onTime; // a shipper team never opens revenue or margin (#494)
  const e = useMemo(() => (dimId === 'auto' ? clearest(m, rows, before, DIMENSIONS) : explain(m, rows, before, DIMENSION[dimId])), [m, rows, before, dimId]);

  const lanes = useMemo(() => {
    const by = new Map<string, number>();
    for (const r of rows) by.set(DIMENSION.lane.key(r), (by.get(DIMENSION.lane.key(r)) ?? 0) + 1);
    return [...by.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const laneKey = lane ?? lanes[0]?.[0] ?? '';
  const stages = useMemo(() => {
    const pick = (rs: typeof rows) => (laneKey === '*' ? rs : rs.filter((r) => DIMENSION.lane.key(r) === laneKey));
    return stageStats(pick(rows), pick(before));
  }, [rows, before, laneKey]);

  if (!rows.length)
    return (
      <Empty title="Nothing delivered in this range yet">
        Explanations compare delivered shipments in this period with the period before it. Widen the date range, or clear the client and mode filters above.
      </Empty>
    );
  const days = Math.round((f.to - f.from) / 864e5);
  const noise = e != null && (e.verdict.verdict === 'unclear' || e.verdict.verdict === 'few');
  const show = e != null && (!noise || anyway);

  return (
    <div className="h-full overflow-y-auto">
      <PageHead
        title="Why did it move?"
        sub={
          <>
            {day(f.from)} to {day(f.to)} ({rows.length} delivered) against the {days} days before ({before.length} delivered)
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      >
        <select className={sel} value={m.id} onChange={(ev) => (setMeasureId(ev.target.value), setAnyway(false))} aria-label="Figure to explain">
          {MEASURES.filter((x) => measureShown(k.teamKind, x.id)).map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[12.5px]">
          <span className="text-muted">split by</span>
          <select className={sel} value={dimId} onChange={(ev) => setDimId(ev.target.value)} aria-label="Split by">
            <option value="auto">the clearest grouping</option>
            {DIMENSIONS.filter((d) => !d.ordered).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
      </PageHead>
      <section className="border-b border-line px-5 py-4">
        {!before.length || !e ? (
          <p className="max-w-[90ch] text-[13px] text-muted">There is nothing in the period before to compare with{before.length ? ', or this figure could not be worked out for one of the two periods' : ''}. Choose a shorter range so the period before it has deliveries.</p>
        ) : (
          <>
            <p className="max-w-[110ch] text-[14px] leading-[1.5]">{noise && !anyway ? `${m.name}: ${m.format(e.before)} before, ${m.format(e.now)} now.` : sentence(e)}</p>
            {e.verdict.verdict !== 'untested' && (
              <p className={cx('mt-1.5 max-w-[110ch] rounded-[4px] px-3 py-2 text-[12.5px]', noise ? 'bg-amberbg text-amber' : 'bg-raise')}>
                {noise ? (
                  <>
                    <b>{e.verdict.verdict === 'few' ? 'Too few shipments to say whether this is a real change.' : 'No clear change.'}</b> A movement this size is what chance alone produces on this many shipments, so there is nothing here to explain or act on.{' '}
                    {!anyway && (
                      <button className="underline" onClick={() => setAnyway(true)}>
                        Show the split anyway
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    This is <b>{VERDICT_TEXT[e.verdict.verdict]}</b>: chance alone would produce a movement this large less than 1 time in 20.
                  </>
                )}
              </p>
            )}
            {e.proxy && show && (
              <p className="mt-1.5 max-w-[110ch] text-[12px] text-muted">
                The headline figure is a median ({MEASURE.delay.format(e.proxy.before)} before, {MEASURE.delay.format(e.proxy.now)} now), and a median cannot be split into parts. The split below is of the average hours against plan, with the most extreme 5% at each end capped so a few very late shipments do not dominate.
              </p>
            )}
            {show && <Waterfall e={e} hover={hover} setHover={setHover} />}
            {show && <DriverTable e={e} hover={hover} setHover={setHover} />}
          </>
        )}
      </section>

      <section className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-section font-semibold">Where the hours go</h2>
          <select className={sel} value={laneKey} onChange={(ev) => setLane(ev.target.value)} aria-label="Lane">
            {lanes.map(([key, n]) => (
              <option key={key} value={key}>
                {DIMENSION.lane.label(key)} ({n})
              </option>
            ))}
            <option value="*">All lanes together ({rows.length})</option>
          </select>
          <span className="text-[12px] text-muted">Each stage of the journey, from reported milestones: the middle shipment’s hours against the plan.</span>
        </div>
        <Stages stages={stages} compare={before.length > 0} />
      </section>
    </div>
  );
}

function Waterfall({ e, hover, setHover }: { e: Explanation; hover: string | null; setHover: (k: string | null) => void }) {
  const m = e.measure;
  const top = e.drivers.filter((d) => Math.abs(d.total) > 1e-12).slice(0, 8);
  const rest = e.drivers.filter((d) => !top.includes(d));
  const restTotal = rest.reduce((a, d) => a + d.total, 0);
  const steps: { key: string; label: string; from: number; to: number; d?: Driver; n?: number }[] = [];
  let cum = e.before;
  for (const d of top) steps.push({ key: d.key, label: d.label, from: cum, to: (cum += d.total), d });
  if (rest.length && Math.abs(restTotal) > 1e-12) steps.push({ key: '_rest', label: `${rest.length} others together`, from: cum, to: (cum += restTotal), n: rest.length });
  const all = [e.before, e.now, ...steps.flatMap((s) => [s.from, s.to])];
  const lo = Math.min(...all),
    hi = Math.max(...all);
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1;
  const x = (v: number) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  const val = (v: number) => (m.id === 'delay' ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} h` : m.format(v));
  const Marker = ({ label, v }: { label: string; v: number }) => (
    <div className="flex items-center gap-2 py-[3px]">
      <div className="w-[110px] shrink-0 sm:w-[220px] text-right text-[12px] font-semibold">{label}</div>
      <div className="relative h-[16px] min-w-0 flex-1">
        <div className="absolute inset-y-0 w-[3px] rounded-[1px] bg-ink" style={{ left: `calc(${x(v)}% - 1.5px)` }} />
      </div>
      <div className="tnum w-[84px] shrink-0 sm:w-[150px] text-[12px] font-semibold">{val(v)}</div>
    </div>
  );
  const h = hover ? steps.find((s) => s.key === hover) : null;
  return (
    <div className="mt-4 max-w-[1100px]">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span className="font-medium text-ink">
          From before to now, by {e.dim.name.toLowerCase()}
          <Def name={m.name} text={m.definition} />
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px]" style={{ background: UP }} /> raised the figure
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px]" style={{ background: DOWN }} /> lowered it
        </span>
        <span className="ml-auto min-h-[18px]">
          {h?.d
            ? `${h.d.label}: ${h.d.valueBefore == null ? 'not present' : val(h.d.valueBefore)} on ${h.d.nBefore} before, ${h.d.valueNow == null ? 'not present' : val(h.d.valueNow)} on ${h.d.nNow} now; effect ${fmtDelta(m, h.d.total)}`
            : h
              ? `${h.label}: effect ${fmtDelta(m, h.to - h.from)}`
              : 'Each bar starts where the one above ended. Hover a bar for its numbers.'}
        </span>
      </div>
      <div role="img" aria-label={`How ${m.name} moved from ${val(e.before)} to ${val(e.now)}, by ${e.dim.name}`}>
        <Marker label="Before" v={e.before} />
        {steps.map((s) => {
          const up = s.to >= s.from;
          const a = Math.min(x(s.from), x(s.to)),
            w = Math.abs(x(s.to) - x(s.from));
          return (
            <div key={s.key} className={cx('flex items-center gap-2 py-[3px]', hover === s.key && 'bg-hover')} onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)}>
              <div className="w-[110px] shrink-0 sm:w-[220px] truncate text-right text-[12px]" title={s.label}>
                {s.label}
              </div>
              <div className="relative h-[16px] min-w-0 flex-1">
                <div className="absolute inset-y-[-3px] w-px bg-line" style={{ left: `${x(s.from)}%` }} />
                <div className="absolute inset-y-[2px] rounded-[3px]" style={{ left: `${a}%`, width: `${Math.max(w, 0.35)}%`, background: up ? UP : DOWN }} />
              </div>
              <div className="tnum w-[84px] shrink-0 sm:w-[150px] text-[12px]">{fmtDelta(m, s.to - s.from)}</div>
            </div>
          );
        })}
        <Marker label="Now" v={e.now} />
      </div>
    </div>
  );
}

function DriverTable({ e, hover, setHover }: { e: Explanation; hover: string | null; setHover: (k: string | null) => void }) {
  const m = e.measure;
  const [all, setAll] = useState(false);
  const [queue, setQueue] = useState<DriverQueue>('all');
  const queueOptions: readonly QueueOption<DriverQueue>[] = [
    ['raised', 'Raised it', 'Queue: groups that raised the figure', filterDrivers(e.drivers, 'raised').length],
    ['lowered', 'Lowered it', 'Queue: groups that lowered the figure', filterDrivers(e.drivers, 'lowered').length],
    ['none', 'No effect', 'Queue: groups with no effect on the figure', filterDrivers(e.drivers, 'none').length],
    ['new', 'New', 'Queue: groups new since the period before', filterDrivers(e.drivers, 'new').length],
    ['gone', 'Gone', 'Queue: groups gone since the period before', filterDrivers(e.drivers, 'gone').length],
    ['all', 'All groups', 'Queue: every group in the split', filterDrivers(e.drivers, 'all').length],
  ];
  const shown = queueShown(e.drivers, filterDrivers(e.drivers, queue), queueOptions.map((o) => o[3]));
  const rows = all ? shown : shown.slice(0, 8);
  const head = 'border-b border-line px-3 py-1.5 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line px-3 py-1.5 tnum';
  const val = (v: number | null) => (v == null ? '—' : m.id === 'delay' ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} h` : m.format(v));
  const eff = (v: number) => (Math.abs(v) < 1e-12 ? '·' : fmtDelta(m, v));
  return (
    <div className="mt-4 max-w-[1100px]">
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={e.drivers.length} shown={shown.length} groupLabel="Driver groups queue" className="mb-2" />
      {!shown.length && <p className="mb-2 text-[12.5px] text-muted">No groups in this queue.</p>}
      <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr>
            <th className={cx(head, 'text-left')}>{e.dim.name}</th>
            <th className={cx(head, 'text-right')}>Before</th>
            <th className={cx(head, 'text-right')}>Now</th>
            {e.basis === 'split' && (
              <>
                <th className={cx(head, 'text-right')}>
                  Its own performance
                  <Def name="Performance effect" text="How much the overall figure moved because this group itself did better or worse, holding its share of the book at the average of the two periods." align="right" />
                </th>
                <th className={cx(head, 'text-right')}>
                  Change in mix
                  <Def name="Mix effect" text="How much the overall figure moved because this group became a larger or smaller share of the book. A group that runs below the overall figure pulls it down by growing, even if its own performance is unchanged." align="right" />
                </th>
              </>
            )}
            <th className={cx(head, 'text-right')}>Effect on the figure</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.key} className={cx(hover === d.key && 'bg-hover')} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)}>
              <td className="border-b border-line px-3 py-1.5">{d.label}</td>
              <td className={cx(cell, 'text-right')}>
                {val(d.valueBefore)} <span className="text-faint">· {d.nBefore}</span>
              </td>
              <td className={cx(cell, 'text-right')}>
                {val(d.valueNow)} <span className="text-faint">· {d.nNow}</span>
              </td>
              {e.basis === 'split' && (
                <>
                  <td className={cx(cell, 'text-right')}>{eff(d.performance)}</td>
                  <td className={cx(cell, 'text-right')}>{eff(d.mix)}</td>
                </>
              )}
              <td className={cx(cell, 'text-right font-medium')}>{eff(d.total)}</td>
            </tr>
          ))}
          <tr className="bg-raise font-medium">
            <td className="border-b border-line px-3 py-1.5">All together</td>
            <td className={cx(cell, 'text-right')}>{val(e.before)}</td>
            <td className={cx(cell, 'text-right')}>{val(e.now)}</td>
            {e.basis === 'split' && (
              <>
                <td className={cx(cell, 'text-right')}>{eff(e.performance)}</td>
                <td className={cx(cell, 'text-right')}>{eff(e.mix)}</td>
              </>
            )}
            <td className={cx(cell, 'text-right')}>{eff(e.delta)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-1.5 flex items-center gap-3 text-[12px] text-muted">
        <span>The small number beside each figure is the shipments it rests on. The effects add up exactly to the total.</span>
        {shown.length > 8 && <Btn onClick={() => setAll((v) => !v)}>{all ? 'Show the top 8' : `Show all ${shown.length}`}</Btn>}
      </div>
      </div>
    </div>
  );
}

function Stages({ stages, compare }: { stages: ReturnType<typeof stageStats>; compare: boolean }) {
  const [hover, setHover] = useState<string | null>(null);
  if (!stages.length) return <p className="mt-3 text-[12.5px] text-muted">No stages could be worked out for these shipments.</p>;
  const max = Math.max(...stages.flatMap((s) => [s.plannedH, s.p75 ?? 0, s.actualH ?? 0])) * 1.04 || 1;
  const x = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));
  const worst = [...stages].filter((s) => s.overH != null && s.reported >= 6).sort((a, b) => b.overH! - a.overH!)[0];
  const growing = stages.filter((s) => s.trend?.verdict === 'longer').sort((a, b) => b.trend!.deltaH - a.trend!.deltaH)[0];
  const gaps = stages.filter((s) => s.reported < s.n);
  const h = hover ? stages.find((s) => s.stage === hover) : null;
  return (
    <div className="mt-3 max-w-[1100px]">
      <p className="max-w-[110ch] text-[14px] leading-[1.5]">
        {worst && worst.overH! > 0.5 ? `The largest overrun against plan is ${worst.name.toLowerCase()}: ${hrs(worst.overH!)} over on the middle shipment.` : 'No stage is running meaningfully over its plan.'}
        {growing ? ` Against the period before, ${growing.name.toLowerCase()} is running longer (${signedHrs(growing.trend!.deltaH)} against plan, a real change).` : compare ? ' No stage shows a real change against the period before.' : ''}
      </p>
      <div className="mb-1.5 mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px]" style={{ background: UP }} /> actual, middle shipment
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3.5 w-[3px] rounded-[1px] bg-ink" /> planned
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-px w-4 bg-ink" /> middle half of shipments
        </span>
        <span className="ml-auto min-h-[18px]">
          {h ? `${h.name}: ${h.what} ${h.actualH == null ? 'Never reported at both ends.' : `Actual ${hrs(h.actualH)} (middle half ${hrs(h.p25!)} to ${hrs(h.p75!)}), planned ${hrs(h.plannedH)}.`}` : 'Hover a stage for what it covers.'}
        </span>
      </div>
      <div className={cx('scroll-x', compare ? '[&>*]:min-w-[820px]' : '[&>*]:min-w-[600px]')} role="img" aria-label="Hours by stage of the journey, actual against planned">
        {stages.map((s) => (
          <div key={s.stage} className={cx('flex items-center gap-2 py-[4px]', hover === s.stage && 'bg-hover')} onMouseEnter={() => setHover(s.stage)} onMouseLeave={() => setHover(null)}>
            <div className="w-[190px] shrink-0 text-right text-[12px]">{s.name}</div>
            <div className="relative h-[16px] min-w-0 flex-1">
              {s.actualH != null ? (
                <>
                  <div className="absolute inset-y-[2px] left-0" style={{ width: `${Math.max(x(s.actualH), 0.3)}%`, background: UP, borderRadius: '0 4px 4px 0', opacity: s.reported < 6 ? 0.45 : 1 }} />
                  <div className="absolute top-1/2 h-px -translate-y-1/2 bg-ink" style={{ left: `${x(s.p25!)}%`, width: `${Math.max(0, x(s.p75!) - x(s.p25!))}%` }} />
                </>
              ) : (
                <div className="absolute inset-y-[2px] left-0 flex items-center pl-1 text-[11px] text-muted">not reported</div>
              )}
              <div className="absolute inset-y-[-1px] w-[3px] rounded-[1px] bg-ink" style={{ left: `calc(${x(s.plannedH)}% - 1.5px)`, boxShadow: '0 0 0 1.5px var(--bg)' }} />
            </div>
            <div className="tnum w-[64px] shrink-0 text-right text-[12px]">{s.actualH == null ? '—' : hrs(s.actualH)}</div>
            <div className={cx('tnum w-[84px] shrink-0 text-right text-[12px]', s.overH != null && s.overH > 0.5 ? 'font-medium' : 'text-muted')}>{s.overH == null ? '—' : signedHrs(s.overH)}</div>
            <div className="tnum w-[92px] shrink-0 text-right text-[11.5px] text-muted">
              {s.reported} of {s.n}
            </div>
            {compare && (
              <div className={cx('w-[200px] shrink-0 text-[11.5px]', s.trend?.verdict === 'longer' ? 'font-medium text-red' : s.trend?.verdict === 'shorter' ? 'font-medium text-ok' : 'text-muted')}>
                {!s.trend ? 'not in the period before' : s.trend.verdict === 'few' ? 'too few to compare' : s.trend.verdict === 'unclear' ? 'no clear change' : `${signedHrs(s.trend.deltaH)}, ${s.trend.verdict === 'longer' ? 'really longer' : 'really shorter'}`}
              </div>
            )}
          </div>
        ))}
        <div className="mt-1 flex gap-2 text-[11px] text-faint">
          <div className="w-[190px] shrink-0" />
          <div className="min-w-0 flex-1">0 to {hrs(max)}</div>
          <div className="w-[64px] shrink-0 text-right">actual</div>
          <div className="w-[84px] shrink-0 text-right">against plan</div>
          <div className="w-[92px] shrink-0 text-right">reported</div>
          {compare && <div className="w-[200px] shrink-0">against the period before</div>}
        </div>
      </div>
      {gaps.length > 0 && (
        <p className="mt-2 max-w-[110ch] text-[12px] text-muted">
          A stage counts only when the milestones at both its ends were reported. {gaps.map((g) => `${g.name}: ${g.n - g.reported} of ${g.n} not reported`).join('; ')}. Those shipments are left out of that stage, never counted as zero hours.
        </p>
      )}
    </div>
  );
}
