import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { tzOffset, type DockState } from '@/kernel/docks';
import {
  BT_DAYS,
  BT_MIN_DAYS,
  BT_MIN_TRUCKS,
  MIN_RECORDS,
  PEAK_FILL,
  backtest,
  fromRecords,
  okYard,
  peakTrucks,
  projectYard,
  simulate,
  typicalYard,
  type YardResult,
  type YardSetup,
  type YardWhatIf,
} from '@/kernel/yard';
import type { Band } from '@/kernel/whtwin';
import { Btn, cx } from './bits';
import { Def } from './Explore';

const place = (id: string) => LOC[id]?.name ?? id;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const mins = (v: number) => (v < 60 ? `${Math.round(v)} min` : `${(v / 60).toFixed(1)} h`);
const range = (b: Band, f: (v: number) => string) => (f(b.lo) === f(b.hi) ? f(b.mid) : `${f(b.mid)} (${f(b.lo)} to ${f(b.hi)})`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const hrs = (v: number) => `${v.toFixed(1)} h`;
const n0 = (v: number) => String(Math.round(v));
const gapMin = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${mins(Math.abs(v))}`;
const gapH = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${hrs(Math.abs(v))}`;
const dayOf = (site: string, t: number) => new Date(t + 12 * 36e5 + tzOffset(t, LOC[site]?.tz)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Network → Docks → Yard twin (#177): a peak day at one site's gate, yard and doors, simulated, with what-ifs. */
export function YardView({ st, site, sites, setSite }: { st: DockState; site: string; sites: string[]; setSite: (s: string) => void }) {
  const k = useKernel();
  const dock = st.setup.get(site)!;
  const yards = useMemo(() => projectYard(k.events), [k.events]);
  const own = yards.get(site);
  const yard: YardSetup = own ?? typicalYard(site, dock.docks);
  const rec = useMemo(() => fromRecords(st, site, k.now), [st, site, k.now]);
  const peak = peakTrucks(dock, rec);
  const [trucksIn, setTrucks] = useState<Record<string, string>>({});
  const trucks = Math.max(1, Math.min(500, Math.round(Number(trucksIn[site] ?? peak.trucks)) || peak.trucks));
  const [edit, setEdit] = useState<YardSetup | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const cases = useMemo(() => {
    const x = { dock, yard, arrive: rec.arrive, handle: rec.handle, trucks };
    const list: { label: string; w: YardWhatIf }[] = [
      { label: 'As set up', w: {} },
      { label: 'Another door', w: { doors: 1 } },
      { label: 'Two more receiving hours', w: { hours: 2 } },
      ...[30, 60, 120]
        .filter((m) => m !== dock.slotMin)
        .map((m) => ({
          label: `${m === 120 ? '2-hour' : `${m}-minute`} slots`,
          w: { slotMin: m },
        })),
      {
        label: 'Tighter arrival windows (half the spread)',
        w: { window: 0.5 },
      },
    ];
    return list.map((c) => ({ ...c, r: simulate(x, c.w) }));
  }, [dock, yard, rec, trucks]);
  const base = cases[0].r;
  const bt = useMemo(() => backtest(st, site, k.now, yard, rec), [st, site, k.now, yard, rec]);
  const practice = k.workspace === 'sandbox';
  const save = async () => {
    if (!edit) return;
    if (!okYard(edit))
      return setMsg({
        ok: false,
        t: 'Give at least one gate lane, and a yard mover if moves take any time.',
      });
    await k.record({ type: 'YARD_SETUP_SET', setup: edit }, 'yard', `setup:${edit.site}:${Date.now()}`);
    setEdit(null);
    setMsg({ ok: true, t: `Yard set up at ${place(edit.site)}.` });
  };
  const field = (key: keyof Omit<YardSetup, 'site'>, label: string) => (
    <label className="flex items-center gap-1">
      <input className={cx(input, 'w-[56px]')} inputMode="numeric" value={String(edit![key])} onChange={(e) => setEdit({ ...edit!, [key]: Number(e.target.value) })} aria-label={label} /> {label}
    </label>
  );
  return (
    <div className="mt-3" aria-label="Yard twin">
      <div className="flex flex-wrap items-center gap-2">
        <select className={input} value={site} onChange={(e) => setSite(e.target.value)} aria-label="Site">
          {sites.map((s) => (
            <option key={s} value={s}>
              {place(s)}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          <input className={cx(input, 'w-[64px]')} inputMode="numeric" value={trucksIn[site] ?? String(peak.trucks)} onChange={(e) => setTrucks({ ...trucksIn, [site]: e.target.value })} aria-label="Trucks on the day" />{' '}
          trucks on the day
        </label>
        <span className="text-muted" data-testid="yard-basis">
          {peak.basis === 'busiest day'
            ? `A peak day: the busiest of the last 30 days had ${rec.busiest} appointments, plus a quarter is ${peak.trucks}.`
            : `A peak day: ${Math.round(PEAK_FILL * 10)} in 10 of the day’s slots booked (${peak.trucks}), as no appointments are recorded here.`}
        </span>
      </div>
      <h3 className="mt-3 text-[13px] font-semibold">
        Peak day at {place(site)}: the gate, the yard and the doors
        <Def name={OTHER_DEFINITIONS.yardTwin.name} text={OTHER_DEFINITIONS.yardTwin.definition} />
      </h3>
      <p className="mt-1 max-w-[980px] text-muted">
        Each figure is the middle of {base.runs} runs with the 10% to 90% range. Arrival spread:{' '}
        {rec.arriveOwn ? `from ${rec.nArrive} recorded gate arrivals` : `typical offsets (${rec.nArrive} recorded here, ${MIN_RECORDS} needed)`}. Time on the door:{' '}
        {rec.handleOwn ? `from ${rec.nHandle} recorded gate times` : `typical times (${rec.nHandle} recorded here, ${MIN_RECORDS} needed)`}. Yard: {yard.spots} spots, {yard.gates} gate lane
        {yard.gates === 1 ? '' : 's'} at {yard.gateMin} min a truck, {yard.movers} yard mover{yard.movers === 1 ? '' : 's'} at {yard.moveMin} min a move{own ? '' : ' (typical until the site’s own are entered)'}.
        Simulated, never measured; the measured waiting and detention are under Appointments and are not added to these.
      </p>
      <div className="tnum mt-2 flex flex-wrap gap-x-6 gap-y-1" data-testid="yard-summary">
        <span>
          Waiting per truck <b>{range(base.waitMin, mins)}</b>
        </span>
        <span className={cx(base.detentionH.mid > 0 && 'text-amber')}>
          Detention <b>{range(base.detentionH, hrs)}</b> on {range(base.detained, n0)} trucks
        </span>
        <span>
          Queue at the gate, worst minute <b>{range(base.gateQueuePeak, n0)}</b> trucks
        </span>
        <span>
          Door use <b>{range(base.doorUse, pct)}</b>
        </span>
        {base.unbooked > 0 && <span className="text-red">{base.unbooked} trucks do not fit the slots</span>}
      </div>
      <table className="mt-3 w-full max-w-[1150px]" aria-label="Yard what-ifs">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1 font-medium">What if</th>
            <th className="text-right font-medium">Booked</th>
            <th className="text-right font-medium">Waiting per truck</th>
            <th className="text-right font-medium">Detention</th>
            <th className="text-right font-medium">Queue at the gate</th>
            <th className="text-right font-medium">Yard at its fullest</th>
            <th className="text-right font-medium">Door use</th>
            <th className="text-right font-medium">Past closing</th>
          </tr>
        </thead>
        <tbody>
          {cases.map(({ label, r }: { label: string; r: YardResult }, i) => (
            <tr key={label} className={cx('tnum border-b border-line2', i === 0 && 'font-medium')}>
              <td className="py-1.5">
                {label}
                <span className="text-[11.5px] text-muted">
                  {' '}
                  {r.dock.docks} doors, {r.dock.slotMin}-min slots, {r.dock.openFrom}:00 to {r.dock.openTo}:00
                </span>
              </td>
              <td className={cx('text-right', r.unbooked > 0 && 'text-red')}>
                {r.booked}
                {r.unbooked > 0 ? ` (${r.unbooked} not)` : ''}
              </td>
              <td className={cx('text-right', i > 0 && r.waitMin.mid < base.waitMin.mid && 'text-ok')}>{range(r.waitMin, mins)}</td>
              <td className={cx('text-right', i > 0 && r.detentionH.mid < base.detentionH.mid && 'text-ok')}>{range(r.detentionH, hrs)}</td>
              <td className="text-right">{range(r.gateQueuePeak, n0)}</td>
              <td className="text-right">
                {range(r.yardPeak, n0)} of {yard.spots}
              </td>
              <td className="text-right">{range(r.doorUse, pct)}</td>
              <td className="text-right">{range(r.afterCloseMin, mins)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[12px] text-muted">Every figure here is simulated. Past closing is how long the doors work after the receiving hours end to finish the trucks on site.</p>

      <h3 className="mt-5 text-[13px] font-semibold">
        Checked against recorded days at {place(site)}
        <Def name={OTHER_DEFINITIONS.yardBacktest.name} text={OTHER_DEFINITIONS.yardBacktest.definition} />
      </h3>
      <div aria-label="Twin against recorded days">
        <p className="mt-1 max-w-[980px] text-muted">
          The twin replays each of the last {BT_DAYS} days with at least {BT_MIN_TRUCKS} trucks fully recorded at the gate, with that day’s own appointments, beside what the gate measured. Simulated and measured are
          shown side by side, never added.
          {practice ? ' Practice data: these recorded days are simulated or sample gate times, not real ones.' : ''}
        </p>
        {!bt.enough ? (
          <p className="mt-1" data-testid="yard-bt-summary">
            Not enough recorded days: {bt.days.length} day{bt.days.length === 1 ? '' : 's'} with gate times for at least {BT_MIN_TRUCKS} trucks, {BT_MIN_DAYS} needed.
          </p>
        ) : (
          <div className="tnum mt-2 flex flex-wrap gap-x-6 gap-y-1" data-testid="yard-bt-summary">
            <span>
              Waiting inside the twin’s range on{' '}
              <b>
                {bt.waitAgree.k} of {bt.waitAgree.n} days
              </b>{' '}
              ({pct(bt.waitAgree.lo)} to {pct(bt.waitAgree.hi)})
            </span>
            <span>
              Detention inside on{' '}
              <b>
                {bt.detentionAgree.k} of {bt.detentionAgree.n} days
              </b>{' '}
              ({pct(bt.detentionAgree.lo)} to {pct(bt.detentionAgree.hi)})
            </span>
            <span>
              Twin less measured: waiting <b>{range(bt.waitGapMin!, gapMin)}</b>, detention <b>{range(bt.detentionGapH!, gapH)}</b> a day
            </span>
          </div>
        )}
        {bt.days.length > 0 && (
          <table className="mt-2 w-full max-w-[1000px]" aria-label="Recorded days">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Day</th>
                <th className="text-right font-medium">Trucks</th>
                <th className="text-right font-medium">Waiting measured</th>
                <th className="text-right font-medium">Waiting simulated</th>
                <th className="text-right font-medium">Detention measured</th>
                <th className="text-right font-medium">Detention simulated</th>
              </tr>
            </thead>
            <tbody>
              {bt.days.map((d) => (
                <tr key={d.day0} className="tnum border-b border-line2">
                  <td className="py-1">{dayOf(site, d.day0)}</td>
                  <td className="text-right">{d.trucks}</td>
                  <td className="text-right">{mins(d.measuredWaitMin)}</td>
                  <td className={cx('text-right', !d.waitInside && 'text-amber')}>{range(d.simWaitMin, mins)}</td>
                  <td className="text-right">{hrs(d.measuredDetentionH)}</td>
                  <td className={cx('text-right', !d.detentionInside && 'text-amber')}>{range(d.simDetentionH, hrs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {bt.days.length > 0 && <p className="mt-1 text-[12px] text-muted">Amber: the measured figure is outside the twin’s 10% to 90% range that day.{practice ? ' Measured here means the practice gate times.' : ''}</p>}
      </div>

      <h3 className="mt-5 text-[13px] font-semibold">The yard at {place(site)}</h3>
      {msg && <div className={cx('mt-1', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {edit ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {field('spots', 'yard spots')}
          {field('gates', 'gate lanes')}
          {field('gateMin', 'min to check in')}
          {field('movers', 'yard movers')}
          {field('moveMin', 'min a move')}
          <Btn kind="solid" disabled={!k.canWrite} onClick={save}>
            Save
          </Btn>
          <Btn onClick={() => setEdit(null)}>Cancel</Btn>
        </div>
      ) : (
        <div className="mt-1">
          <Btn kind="line" disabled={!k.canWrite} onClick={() => (setMsg(null), setEdit({ ...yard, site }))}>
            Edit the yard
          </Btn>
        </div>
      )}
    </div>
  );
}
