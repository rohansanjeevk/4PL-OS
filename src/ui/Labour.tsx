import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { STEPS, STEP_LABEL, type Day, type Step, type WhSetup } from '@/kernel/whtwin';
import { HORIZON_DAYS, ON_TASK, TYPICAL_RATES, filterShifts, forecastIndex, plan, projectLabour, weekdayProfile, type Index, type LabourQueue } from '@/kernel/labour';
import { planSource, projectDemand, siteIndex, weekOf } from '@/kernel/demand';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Network → Warehouse twin → Labour plan (#176): people needed per shift for two weeks against people planned. */
export function LabourView({ setup, day }: { setup: WhSetup; day: Day }) {
  const k = useKernel();
  const st = useMemo(() => projectLabour(k.events), [k.events]);
  // the consensus demand plan (#712) where it covers this site this week; else the lanes ending at the site
  const demand = useMemo(() => siteIndex(projectDemand(k.events), setup.site, weekOf(k.now), k.now), [k.events, setup.site, k.now]);
  const index = useMemo<Index | null>(() => {
    const ships = [...k.archived.values(), ...k.shipments.values()];
    return demand ? { mid: demand.mid, lo: demand.lo, hi: demand.hi, lanes: 0, weekday: weekdayProfile(setup.site, ships, k.now) } : forecastIndex(setup.site, ships, k.now);
  }, [demand, setup.site, k.archived, k.shipments, k.now]);
  const rows = useMemo(() => plan(setup, day, index, st, k.now), [setup, day, index, st, k.now]);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<Step, number> | null>(null);
  const [rates, setRates] = useState<{ overtime: string; agency: string } | null>(null);
  const own = st.rates.get(setup.site);
  const r = own ?? TYPICAL_RATES;
  const [queue, setQueue] = useState<LabourQueue>('all');
  const short = filterShifts(rows, 'short');
  const sure = filterShifts(rows, 'sure short');
  const queueOptions: readonly QueueOption<LabourQueue>[] = [
    ['short', 'Short', 'Queue: shifts short', filterShifts(rows, 'short').length],
    ['sure short', 'Short even at the low end', 'Queue: shifts short even at the low end', filterShifts(rows, 'sure short').length],
    ['covered', 'Covered', 'Queue: shifts covered', filterShifts(rows, 'covered').length],
    ['all', 'All shifts', 'Queue: every shift', rows.length],
  ];
  const shown = queueShown(rows, filterShifts(rows, queue), queueOptions.map((o) => o[3]));
  return (
    <div className="mt-3" aria-label="Labour plan">
      <h3 className="text-[13px] font-semibold">
        People needed per shift, next {HORIZON_DAYS} days
        <Def name={OTHER_DEFINITIONS.labourNeed.name} text={OTHER_DEFINITIONS.labourNeed.definition} />
      </h3>
      <p className="mt-1 max-w-[980px] text-muted">
        The day’s work as the twin counts it, at {Math.round(ON_TASK * 100)}% of each shift on task, against the people planned.{' '}
        {demand && index ? <span data-testid="labour-source">{`Volume follows ${planSource(demand)}: ${demand.series} series at this site, ${Math.round(index.mid * 100)}% of their average week over the last 8 (${Math.round(index.lo * 100)}% to ${Math.round(index.hi * 100)}%)${index.weekday.some((w) => Math.abs(w - 1) > 1e-9) ? ', shaped by each weekday’s share of recent arrivals' : ''}.`}</span> : index ? `Volume follows the forecast for the ${index.lanes} lane${index.lanes === 1 ? '' : 's'} ending at this site: ${Math.round(index.mid * 100)}% of the recent average (${Math.round(index.lo * 100)}% to ${Math.round(index.hi * 100)}%)${index.weekday.some((w) => Math.abs(w - 1) > 1e-9) ? ', shaped by each weekday’s share of recent arrivals' : ''}.` : 'No volume forecast for lanes ending at this site, so each day is the twin’s day as it is, with no range.'} An estimate.
      </p>
      <div className="tnum mt-2 flex flex-wrap gap-x-6 gap-y-1" data-testid="labour-summary">
        <span className={cx(short.length > 0 && 'text-amber')}>
          <b>{short.length}</b> of {rows.length} shifts short at the middle volume
        </span>
        <span className={cx(sure.length > 0 && 'text-red')}>
          <b>{sure.length}</b> short even at the low end
        </span>
        <span className="text-muted">
          Cost to close every gap: overtime {inr(short.reduce((a, x) => a + x.closeInr.overtime, 0))} or agency {inr(short.reduce((a, x) => a + x.closeInr.agency, 0))} ({own ? 'the site’s rates' : 'typical rates until the site’s are entered'}, internal)
        </span>
      </div>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={rows.length} shown={shown.length} groupLabel="Shift queue" countTestId="labour-queue-count" />
      {!shown.length && <p className="mt-2 text-muted">No shifts in this queue.</p>}
      <div className="max-lg:overflow-x-auto">
      <table className="mt-2 w-full max-w-[1100px]" aria-label="Shifts">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1 font-medium">Day</th>
            <th className="font-medium">Shift</th>
            <th className="text-right font-medium">Needed</th>
            <th className="text-right font-medium">Planned</th>
            <th className="text-right font-medium">Gap</th>
            <th className="pl-4 font-medium">Short on</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((x) => {
            const key = `${x.day}|${x.shift}`;
            return (
              <Fragment key={key}>
                <tr className={cx('tnum border-b border-line2', x.state === 'sure short' ? 'bg-red/5' : x.state === 'short' ? 'bg-amber/10' : '')}>
                  <td className="py-1">{dayLabel(x.day)}</td>
                  <td>{x.shift}</td>
                  <td className="text-right">
                    {x.total.needed}
                    {x.total.lo !== x.total.hi ? <span className="text-muted"> ({x.total.lo} to {x.total.hi})</span> : ''}
                  </td>
                  <td className="text-right">
                    <button className="hover:underline" onClick={() => (setOpen(open === key ? null : key), setDraft({ ...x.planned }))} aria-expanded={open === key}>
                      {x.total.planned}
                    </button>
                    <span className="text-[11.5px] text-muted"> {x.plannedBy === 'roster' ? 'roster' : 'entered'}</span>
                  </td>
                  <td className={cx('text-right', x.total.gap < 0 && 'text-red')}>{x.total.gap > 0 ? `+${x.total.gap}` : x.total.gap}</td>
                  <td className="pl-4">
                    {STEPS.filter((s) => x.gap[s] < 0)
                      .map((s) => `${STEP_LABEL[s]} ${x.gap[s]}`)
                      .join(', ') || <span className="text-muted">—</span>}
                    {x.state !== 'covered' && <span className="text-[11.5px] text-muted"> · overtime {inr(x.closeInr.overtime)}, agency {inr(x.closeInr.agency)}</span>}
                  </td>
                </tr>
                {open === key && draft && (
                  <tr>
                    <td colSpan={6} className="border-b border-line2 bg-raise px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">People planned for {x.shift.toLowerCase()} on {dayLabel(x.day)}:</span>
                        {STEPS.map((s) => (
                          <label key={s} className="flex items-center gap-1">
                            {STEP_LABEL[s]}
                            <input className={cx(input, 'w-[50px]')} inputMode="numeric" value={draft[s]} onChange={(e) => setDraft({ ...draft, [s]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} aria-label={`Planned on ${STEP_LABEL[s]}`} />
                            <span className="text-[11.5px] text-muted">needs {x.needed.mid[s]}</span>
                          </label>
                        ))}
                        <Btn
                          kind="solid"
                          disabled={!k.canWrite}
                          onClick={async () => {
                            await k.record({ type: 'LABOUR_PLANNED', site: setup.site, day: x.day, shift: x.shift, people: draft }, 'labour', `${setup.site}:${key}:${Date.now()}`);
                            setOpen(null);
                          }}
                        >
                          Save
                        </Btn>
                        <Btn onClick={() => setDraft({ ...x.needed.mid })}>Set to needed</Btn>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="text-muted">
          Hourly cost per person: overtime {inr(r.overtime)}, agency {inr(r.agency)} {own ? '' : '(typical, an assumption)'}
        </span>
        {rates ? (
          <>
            <input className={cx(input, 'w-[80px]')} inputMode="numeric" value={rates.overtime} onChange={(e) => setRates({ ...rates, overtime: e.target.value })} aria-label="Overtime per hour" />
            <input className={cx(input, 'w-[80px]')} inputMode="numeric" value={rates.agency} onChange={(e) => setRates({ ...rates, agency: e.target.value })} aria-label="Agency per hour" />
            <Btn
              kind="line"
              disabled={!k.can('LABOUR_RATES_SET') || !(Number(rates.overtime) > 0) || !(Number(rates.agency) > 0)}
              onClick={async () => {
                await k.record({ type: 'LABOUR_RATES_SET', site: setup.site, overtime: Number(rates.overtime), agency: Number(rates.agency) }, 'labour', `rates:${setup.site}:${Date.now()}`);
                setRates(null);
              }}
            >
              Save rates
            </Btn>
          </>
        ) : (
          <Btn disabled={!k.can('LABOUR_RATES_SET')} title={k.can('LABOUR_RATES_SET') ? undefined : 'Only an admin can set rates'} onClick={() => setRates({ overtime: String(r.overtime), agency: String(r.agency) })}>
            Set the site’s rates
          </Btn>
        )}
      </div>
    </div>
  );
}
