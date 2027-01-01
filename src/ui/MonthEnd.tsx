import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { runTwin } from '@/kernel/twin';
import { filterKeptForecasts, monthEnd, monthOf, sameScope, score, type Band, type KeptForecastQueue, type MonthEnd as ME } from '@/kernel/monthend';
import { buildRows, contractCostInr, OTHER_DEFINITIONS } from '@/kernel/metrics';
import type { Filter } from '@/kernel/analytics';
import { CLIENT } from '@/kernel/ref';
import type { ExceptionState, Mode, ShipmentState } from '@/kernel/types';
import { useTwinModel } from './twinModel';
import { Def } from './Explore';
import { Btn, Empty, PageHead } from './bits';
import { abs, day } from './format';

const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
const inr = (v: number) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const bandText = (b: Band, f: (v: number) => string) => (b.p10 === b.p90 ? f(b.p50) : `${f(b.p10)} to ${f(b.p90)}`);

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Month-end forecast: measured so far, the twin's forecast for the rest, and past forecasts kept for scoring. */
export function MonthEndView({ f }: { f: Filter }) {
  const k = useKernel();
  const model = useTwinModel();
  const scope = { client: f.client, mode: f.mode };
  const now = k.now;
  const { from, to, month } = monthOf(now);
  const inScopeOpen = useMemo(() => k.list.filter((s) => !s.actualDelivery && (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode))), [k.list, f.client, f.mode]);
  const grids = useMemo(() => {
    if (!model || !inScopeOpen.length) return new Map<string, number[]>();
    return new Map(runTwin(model, inScopeOpen, now, null, k.radar?.incidents ?? [], 300).ships.map((t) => [t.sid, t.base.grid]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, inScopeOpen.length, f.client, f.mode]);
  const all = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const m = useMemo(() => {
    const rows = buildRows({ from, to, client: f.client, mode: f.mode }, all, k.exceptions, k.contractFor, k.orders, k.loads);
    const onTime = new Map(rows.map((r) => [r.id, r.onTime]));
    return monthEnd({ ships: all, exceptions: k.exceptions, grids, costOf: (s) => contractCostInr(s, k.contractFor), onTimeOf: (s) => onTime.get(s.id) ?? false, f: scope, now });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, k.exceptions, grids, k.contractFor, k.orders, k.loads, f.client, f.mode, from, to]);
  const kept = k.keptForecasts.filter((x) => sameScope(x.scope, scope));
  const [queue, setQueue] = useState<KeptForecastQueue>('all');
  const keptRows = kept.map((x) => {
    const over = x.month < month;
    const s = over ? score(x, finalFor(x.month, all, k.exceptions, scope, k)) : null;
    return { x, s, month: x.month, inside: s ? [s.onTime, s.delivered, s.exceptions].filter(Boolean).length : null };
  });
  const shown = filterKeptForecasts(keptRows, queue, month);
  const sim = k.workspace === 'sandbox';
  if (!m.delivered && !m.open) return <Empty title="Nothing this month">No shipment in scope delivers or is in flight this month.</Empty>;
  return (
    <div className="scroll-y h-full">
      <PageHead
        title={
          <>
          {new Date(from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: where the month is landing
          <Def name={OTHER_DEFINITIONS.monthEnd.name} text={OTHER_DEFINITIONS.monthEnd.definition} />
          </>
        }
        sub={
          <>
          Made {abs(m.madeAt)} · {f.client ? CLIENT[f.client]?.short : 'all clients'}
          {f.mode ? ` · ${f.mode}` : ''} · the page&apos;s date range does not apply here{sim ? ' · practice data' : ''}
          </>
        }
      >
        {k.canWrite && (
          <Btn kind="line" onClick={() => k.keepForecast(m, scope)}>
            Keep this forecast
          </Btn>
        )}
      </PageHead>
      <div className="stat-row border-b border-line bg-bg">
        <Tile label="On-time rate, landing at" value={pct(m.onTimeBand.p50)} sub={`likely ${bandText(m.onTimeBand, pct)} · so far ${pct(m.onTimeSoFar)} of ${m.delivered} (${pct(m.onTimeSoFarRange[0])}–${pct(m.onTimeSoFarRange[1])})`} />
        <Tile label="Deliveries, landing at" value={String(m.deliveredBand.p50)} sub={`likely ${bandText(m.deliveredBand, String)} · ${m.delivered} so far, ${m.open} in flight`} />
        <Tile label="Exceptions opened, landing at" value={String(m.excBand.p50)} sub={`likely ${bandText(m.excBand, String)} · ${m.excSoFar} so far; the rest at the last 28 days' rate`} />
        <Tile label="Freight cost (internal)" value={m.costSoFarInr != null ? inr(m.costSoFarInr) : '—'} sub={m.costSoFarInr == null && !m.costDueInr ? 'no contract rates loaded in Freight audit yet' : `measured so far${m.costDueInr ? ` · plus an estimated ${bandText(m.costDueInr, inr)} still due, not added` : ''}`} />
      </div>
      <section className="bg-bg p-5">
        <h2 className="text-section font-semibold">Deliveries this month, cumulative</h2>
        <p className="mb-2 mt-0.5 text-[12px] text-muted">
          Measured to today; from today, the range in which 80% of {m.runs.toLocaleString('en-IN')} simulated futures land, with the middle one dashed. {m.forecastable < m.open && `${m.open - m.forecastable} shipment${m.open - m.forecastable === 1 ? '' : 's'} in flight had no twin forecast and are left out.`}
        </p>
        <CumChart m={m} now={now} />
        <p className="mt-2 text-[11.5px] text-muted">
          Known limits: the twin is pessimistic in the middle of its range, so the middle line is likely on the late side; shipments are drawn independently, so a disruption that hits many at once would land outside the range.
        </p>
      </section>
      <section className="border-t border-line bg-bg p-5">
        <h2 className="text-section font-semibold">Forecasts kept</h2>
        {!kept.length ? (
          <p className="mt-1 text-[12.5px] text-muted">None kept for this scope yet. Keep one now and again later in the month; once the month is over, each is scored on whether the actual landed inside its range.</p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Kept forecasts queue">
              {([
                ['missed', 'Missed a range', 'Queue: scored forecasts that missed a range'],
                ['inside', 'Inside every range', 'Queue: scored forecasts inside every range'],
                ['waiting', 'Month not over', 'Queue: forecasts whose month is still running'],
                ['all', 'All kept', 'Queue: every kept forecast'],
              ] as [KeptForecastQueue, string, string][]).map(([val, label, aria]) => (
                <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={`min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px] ${queue === val ? 'bg-ink text-bg' : 'hover:bg-hover'}`}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted" data-testid="kept-forecast-queue-count">
                {shown.length} of {kept.length} shown
              </span>
            </div>
            {shown.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No kept forecasts in this queue.</p>}
            {shown.length > 0 && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-[12.5px]" aria-label="Forecasts kept">
                  <thead className="text-left text-[11.5px] text-muted">
                    <tr className="border-b border-line">
                      <th className="py-1 font-normal">Month</th>
                      <th className="font-normal">Made</th>
                      <th className="font-normal">On time</th>
                      <th className="font-normal">Deliveries</th>
                      <th className="font-normal">Exceptions</th>
                      <th className="font-normal">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(({ x, inside }, i) => (
                      <tr key={i} className="tnum border-b border-line">
                        <td className="py-1">{x.month}</td>
                        <td>
                          {abs(x.madeAt)} · {k.nameOf(x.by)}
                        </td>
                        <td>{bandText(x.onTime, pct)}</td>
                        <td>{bandText(x.delivered, String)}</td>
                        <td>{bandText(x.exceptions, String)}</td>
                        <td className="text-muted">{inside != null ? `inside the range on ${inside} of 3` : 'month not over'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** The actual figures of a finished month, for scoring a kept forecast. */
function finalFor(month: string, all: ShipmentState[], exceptions: ExceptionState[], scope: { client?: string; mode?: string }, k: ReturnType<typeof useKernel>) {
  const [y, mo] = month.split('-').map(Number);
  const from = Date.UTC(y, mo - 1, 1),
    to = Date.UTC(y, mo, 1);
  const rows = buildRows({ from, to, client: scope.client, mode: scope.mode as Filter['mode'] }, all, exceptions, k.contractFor, k.orders, k.loads);
  const ids = new Set(all.filter((s) => (!scope.client || s.plan.clientId === scope.client) && (!scope.mode || s.modes.includes(scope.mode as Mode))).map((s) => s.id));
  const excN = exceptions.filter((x) => x.openedAt >= from && x.openedAt < to && ids.has(x.shipmentId)).length;
  return { onTime: rows.length ? rows.filter((r) => r.onTime).length / rows.length : NaN, delivered: rows.length, exceptions: excN };
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="border-r border-line px-4 py-3 last:border-r-0">
      <div className="text-[11.5px] text-muted">{label}</div>
      <div className="mt-0.5 text-[24px] font-semibold leading-none tnum">{value}</div>
      <div className="mt-1 text-[11.5px] text-muted">{sub}</div>
    </div>
  );
}

function CumChart({ m, now }: { m: ME; now: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const h = 200,
    padL = 38,
    padR = 16,
    padT = 10,
    padB = 22;
  const n = m.daily.length;
  const X = (i: number) => padL + (i * (w - padL - padR)) / Math.max(1, n - 1);
  const top = Math.max(1, ...m.daily.map((d) => Math.max(d.actual ?? 0, d.band?.p90 ?? 0)));
  const step = top <= 10 ? 2 : top <= 50 ? 10 : top <= 200 ? 50 : 100;
  const yMax = Math.ceil(top / step) * step;
  const Y = (v: number) => padT + (1 - v / yMax) * (h - padT - padB);
  const ticks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);
  const actual = m.daily.map((d, i) => (d.actual == null ? '' : `${i && m.daily[i - 1].actual != null ? 'L' : 'M'}${X(i)} ${Y(d.actual)}`)).join('');
  const bi = m.daily.map((d, i) => (d.band ? i : -1)).filter((i) => i >= 0);
  const area = bi.length ? `M${bi.map((i) => `${X(i)} ${Y(m.daily[i].band!.p90)}`).join('L')}L${[...bi].reverse().map((i) => `${X(i)} ${Y(m.daily[i].band!.p10)}`).join('L')}Z` : '';
  const mid = bi.length ? `M${bi.map((i) => `${X(i)} ${Y(m.daily[i].band!.p50)}`).join('L')}` : '';
  const todayI = Math.min(n - 1, Math.floor((now - m.from) / 86400_000));
  const hp = hov != null ? m.daily[hov] : null;
  return (
    <div ref={ref} className="relative">
      <div className="mb-1 flex gap-4 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[2px] w-4 bg-[var(--s1)]" /> Delivered (measured)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px] bg-[var(--s1)] opacity-20" /> Forecast range (80%)
        </span>
      </div>
      <svg
        width={w}
        height={h}
        role="img"
        aria-label="Cumulative deliveries this month with forecast range"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = e.clientX - r.left;
          setHov(Math.max(0, Math.min(n - 1, Math.round(((x - padL) / (w - padL - padR)) * (n - 1)))));
        }}
        onPointerLeave={() => setHov(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={w - padR} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" />
            <text x={padL - 6} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tnum">
              {t}
            </text>
          </g>
        ))}
        {m.daily.map((d, i) =>
          (i % 7 === 0 && n - 1 - i > 3) || i === n - 1 ? (
            <text key={d.day} x={X(i)} y={h - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
              {day(d.day)}
            </text>
          ) : null,
        )}
        <line x1={X(todayI)} x2={X(todayI)} y1={padT} y2={h - padB} stroke="var(--axis)" strokeDasharray="2 3" />
        <text x={X(todayI) + 4} y={padT + 10} fontSize="11" fill="var(--muted)">
          today
        </text>
        {area && <path d={area} fill="var(--s1)" opacity="0.16" />}
        {mid && <path d={mid} fill="none" stroke="var(--s1)" strokeWidth="1.5" strokeDasharray="4 3" />}
        <path d={actual} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hov != null && <line x1={X(hov)} x2={X(hov)} y1={padT} y2={h - padB} stroke="var(--axis)" />}
      </svg>
      {hp && (
        <div className="pointer-events-none absolute z-10 w-[190px] rounded-[4px] border border-line bg-raise px-2.5 py-1.5 text-[12px] shadow-md" style={{ left: Math.min(Math.max(0, X(hov!) + 12), w - 200), top: 24 }}>
          <div className="font-semibold">{day(hp.day)}</div>
          {hp.actual != null && <div className="tnum">{hp.actual} delivered so far</div>}
          {hp.band && (
            <div className="tnum text-muted">
              forecast {hp.band.p10} to {hp.band.p90} (middle {hp.band.p50})
            </div>
          )}
        </div>
      )}
    </div>
  );
}
