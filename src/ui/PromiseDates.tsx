import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { runTwin } from '@/kernel/twin';
import { forecastOf, roadEstimateForShipment, tighter, type Forecast, type Option } from '@/kernel/promise';
import { roadTransitOf } from '@/kernel/roadtransit';
import { LOC } from '@/kernel/ref';
import type { ShipmentState } from '@/kernel/types';
import { LEVER } from '@/kernel/mitigate';
import { useTwinModel, lastPromiseCheck, runPromiseCheck, DAYS_BACK } from './twinModel';
import { Btn } from './bits';

const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const dayOnly = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** On the shipment: delivery dates at a stated likelihood, an earlier date's price, and how such dates have held. */
export function PromiseDates({ s }: { s: ShipmentState }) {
  const k = useKernel();
  const model = useTwinModel();
  const [opts, setOpts] = useState<Option[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [, force] = useState(0);
  const f: Forecast | null = useMemo(() => {
    if (!model || s.actualDelivery) return null;
    const r = runTwin(model, [s], Date.now(), null, k.radar?.incidents ?? [], 400);
    return r.ships[0] ? forecastOf(r.ships[0]) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, s.id, s.lastEventAt, s.actualDelivery]);
  const road = useMemo(() => (s.actualDelivery ? null : roadEstimateForShipment(s, roadTransitOf(k.events), k.now)), [s, k.events, k.now]);
  if (s.actualDelivery) return null;
  const check = lastPromiseCheck(k);
  return (
    <section className="border-t border-line px-4 py-3" aria-label="Delivery forecast">
      <div className="flex items-baseline gap-2">
        <h3 className="text-[12.5px] font-semibold">Delivery forecast</h3>
        <span className="text-[11.5px] text-muted">a forecast from the twin, not a commitment</span>
      </div>
      {!f ? (
        <p className="mt-1 text-[12.5px] text-muted">{model ? 'Nothing left to forecast on this shipment.' : 'The twin needs at least 20 shipments in the log to learn from before it can quote dates.'}</p>
      ) : (
        <>
          <Band f={f} />
          <dl className="mt-1.5 grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12.5px]">
            <dt className="text-muted">Even chance by</dt>
            <dd className="tnum">{when(f.by[0.5])}</dd>
            <dt className="text-muted">80% likely between</dt>
            <dd className="tnum">
              {when(f.range80[0])} and {when(f.range80[1])}
            </dd>
            <dt className="text-muted">90% likely by</dt>
            <dd className="tnum font-medium">{when(f.by[0.9])}</dd>
            <dt className="text-muted">95% likely by</dt>
            <dd className="tnum">{when(f.by[0.95])}</dd>
            <dt className="text-muted">By the planned date</dt>
            <dd className="tnum">
              {pct(f.chanceByPlan)} likely ({when(f.plannedEta)})
            </dd>
          </dl>
          <div className="mt-2">
            {!opts ? (
              <Btn
                kind="line"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setTimeout(() => {
                    try {
                      setOpts(tighter(model!, s, Date.now(), 0.9, k.radar?.incidents ?? [], 400)); // the same number of futures as the dates above, so doing nothing gives the same date
                    } finally {
                      setBusy(false);
                    }
                  }, 20);
                }}
              >
                {busy ? 'Working it out…' : 'What would an earlier 90% date cost?'}
              </Btn>
            ) : opts.length <= 1 ? (
              <p className="text-[12.5px] text-muted">No lever still open on this shipment buys an earlier 90% date.</p>
            ) : (
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="text-[11.5px] text-muted">
                    <th className="border-b border-line px-1.5 py-1 text-left font-medium">With</th>
                    <th className="border-b border-line px-1.5 py-1 text-right font-medium">Cost</th>
                    <th className="border-b border-line px-1.5 py-1 text-right font-medium">90% likely by</th>
                  </tr>
                </thead>
                <tbody>
                  {opts.map((o, i) => (
                    <tr key={i}>
                      <td className="border-b border-line2 px-1.5 py-1">{o.levers.length ? o.levers.map((c) => `${LEVER[c.kind].label} (${c.where})`).join(' + ') : 'Nothing extra'}</td>
                      <td className="tnum border-b border-line2 px-1.5 py-1 text-right">{o.costInr ? inr(o.costInr) : '—'}</td>
                      <td className="tnum border-b border-line2 px-1.5 py-1 text-right">
                        {when(o.by)}
                        {i > 0 && <span className="text-muted"> · {Math.round((opts[0].by - o.by) / 36e5)} h earlier</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {opts && opts.length > 1 && <p className="mt-1 text-[11.5px] text-muted">Each lever is ordered through the ops room and needs a person's approval. Costs are the levers' assumed prices.</p>}
          </div>
          <div className="mt-2 text-[12px] text-muted">
            {check ? (
              check.n ? (
                <>
                  How such dates have held: of {check.n} shipments forecast {DAYS_BACK} days ago, the 90% date was met by {check.held[2].met} ({pct(check.held[2].rate)}, range {pct(check.held[2].lo)} to {pct(check.held[2].hi)}) and delivery fell inside the 80% range for {check.range80.met} ({pct(check.range80.rate)})
                  {check.held[2].hi < 0.9 ? '. The 90% date has been met less often than 90%: read it as optimistic.' : ''}
                  {check.range80.hi < 0.8 ? ' The 80% range has held less often than it claims: it is too narrow.' : ''}
                  {check.held[2].hi >= 0.9 && check.range80.hi >= 0.8 ? ' These are about as reliable as they claim.' : ''}
                </>
              ) : (
                `Not enough shipments forecast ${DAYS_BACK} days ago have an outcome yet to score these dates.`
              )
            ) : (
              <button
                className="text-ai hover:underline"
                onClick={() => {
                  runPromiseCheck(k);
                  force((x) => x + 1);
                }}
              >
                How have dates like these held? Check against what was delivered
              </button>
            )}
          </div>
        </>
      )}
      {road && (
        <div className="mt-2 text-[12px] text-muted" data-testid="road-transit-estimate">
          Road transit estimate for the road leg{road.legs.length === 1 ? '' : 's'} still to run (an estimate in parts, shown beside the twin's forecast and not added to it):{' '}
          {road.legs.map((l, i) => (
            <span key={i}>
              {i > 0 ? '; ' : ''}
              {LOC[l.from]?.name ?? l.from} to {LOC[l.to]?.name ?? l.to}: driving {Math.round(l.estimate.drivingH * 10) / 10} h, stops {Math.round(l.estimate.stopH * 10) / 10} h, night rest{' '}
              {Math.round(l.estimate.nightRestH * 10) / 10} h
              {l.estimate.waitH > 0 ? `, waiting ${Math.round(l.estimate.waitH * 10) / 10} h for the entry window at ${LOC[l.to]?.name ?? l.to} (reaches ${when(l.estimate.reachAt)})` : ', no entry-window wait on record'}, arriving{' '}
              {when(l.estimate.arriveAt)} (range {when(l.estimate.rangeArriveAt[0])} to {when(l.estimate.rangeArriveAt[1])})
            </span>
          ))}
          . {road.legs[0].estimate.assumptions[0]} {road.legs[road.legs.length - 1].estimate.assumptions[2]}
        </div>
      )}
    </section>
  );
}

/** The 80% range as a band, with the even-chance and 90% dates marked against the planned date. */
function Band({ f }: { f: Forecast }) {
  const lo = Math.min(f.plannedEta, f.range80[0]),
    hi = Math.max(f.plannedEta, f.by[0.95]);
  const span = Math.max(hi - lo, 36e5);
  const x = (t: number) => `${((t - lo) / span) * 100}%`;
  return (
    <div className="mt-2">
      <div className="relative mx-1 h-[22px]" role="img" aria-label={`80% likely between ${when(f.range80[0])} and ${when(f.range80[1])}; 90% likely by ${when(f.by[0.9])}; planned ${when(f.plannedEta)}`}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <div className="absolute top-[6px] h-[10px] rounded-[3px]" style={{ left: x(f.range80[0]), width: `calc(${x(f.range80[1])} - ${x(f.range80[0])})`, background: 'var(--q2)' }} title="80% likely between these" />
        <div className="absolute top-[3px] h-[16px] w-[2px] bg-ink" style={{ left: x(f.by[0.5]) }} title={`Even chance by ${when(f.by[0.5])}`} />
        <div className="absolute top-[3px] h-[16px] w-[2px] bg-ink opacity-50" style={{ left: x(f.by[0.95]) }} title={`95% likely by ${when(f.by[0.95])}`} />
        <div className="absolute top-0 h-full w-0 border-l border-dashed border-muted" style={{ left: x(f.plannedEta) }} title={`Planned ${when(f.plannedEta)}`} />
      </div>
      <div className="mx-1 mt-0.5 flex justify-between text-[11px] text-muted">
        <span>{dayOnly(lo)}</span>
        <span>
          band: 80% range · bar: even chance · faint bar: 95% · dashed: planned
        </span>
        <span>{dayOnly(hi)}</span>
      </div>
    </div>
  );
}
