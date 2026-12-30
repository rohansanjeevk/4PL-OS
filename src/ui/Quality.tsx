import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { COVERAGE, rangeFor } from '@/kernel/conformal';
import { useArrival } from './useArrival';
import { predictedEtaAsOf } from '@/kernel/projector';
import type { ShipmentState } from '@/kernel/types';
import type { Filter } from '@/kernel/analytics';
import { carrierErrors, carrierLabel, group, LEAD_MIN_H, MIN_N, osErrors, WITHIN_H, type Row } from '@/kernel/quality';
import type { PromiseCheck } from '@/kernel/promise';
import { lastPromiseCheck, runPromiseCheck, DAYS_BACK } from './twinModel';
import { Btn, cx, Empty, Intro, PageHead, Waiting } from './bits';
import { LearnedEta } from './LearnedEta';

// what the app said against what happened (#1404), in its own file
const PredScore = lazy(async () => ({ default: (await import('./PredScore')).PredScore }));

const sh = (h: number) => (!Number.isFinite(h) ? '—' : Math.abs(h) >= 48 ? `${h > 0 ? '+' : '−'}${(Math.abs(h) / 24).toFixed(1)} d` : Math.round(Math.abs(h)) === 0 ? '0 h' : `${h > 0 ? '+' : '−'}${Math.round(Math.abs(h))} h`);
const ah = (h: number) => (!Number.isFinite(h) ? '—' : h >= 48 ? `${(h / 24).toFixed(1)} d` : `${Math.round(h)} h`);
const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
const VERDICT: Record<Row['verdict'], string> = { optimistic: 'Routinely optimistic: steps happen later than estimated', pessimistic: 'Routinely pessimistic: steps happen earlier', 'about right': 'No steady lean either way', 'too few': `Fewer than ${MIN_N} estimates: nothing claimed` };

/** Prediction quality: carriers' estimates and the OS's own predicted delivery, scored the same way. */
export function QualityView({ f }: { f: Filter }) {
  const k = useKernel();
  const ships = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    return all.filter((s) => (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode)));
  }, [k.archived, k.shipments, f.client, f.mode]);
  const carr = useMemo(() => {
    const byId = new Map(ships.map((s) => [s.id, s]));
    return carrierErrors(ships).filter((e) => {
      const s = byId.get(e.sid);
      const t = s?.actualDelivery ?? s?.lastEventAt ?? 0;
      return t >= f.from && t < f.to;
    });
  }, [ships, f.from, f.to]);
  const os = useMemo(() => {
    const delivered = ships.filter((s) => s.actualDelivery != null && s.actualDelivery >= f.from && s.actualDelivery < f.to);
    // osErrors reads only predictedEta and actualDelivery from the replay, so the light
    // replay that works out just those two stands in for a whole folded state (#1472)
    return osErrors(delivered, (evs, asOf) => predictedEtaAsOf(evs, k.now, asOf) as ShipmentState | undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ships, f.from, f.to]);
  const rows = useMemo(() => {
    const byCarrier = group(carr, (e) => e.who, carrierLabel);
    const byOs = group(os, (e) => `OS ${e.leadH}`, (key) => `This OS, ${key.split(' ')[1] === '72' ? '3 days' : '1 day'} ahead`);
    return [...byOs, ...byCarrier];
  }, [carr, os]);
  const lanes = useMemo(() => group(carr, (e) => e.lane, (x) => x).filter((r) => r.verdict !== 'too few').slice(0, 8), [carr]);
  const osLanes = useMemo(() => group(os.filter((e) => e.leadH === 72), (e) => e.lane, (x) => x).filter((r) => r.verdict !== 'too few').slice(0, 8), [os]);
  const [check, setCheck] = useState<PromiseCheck | null>(() => lastPromiseCheck(k));
  const [busy, setBusy] = useState(false);
  const said = (
    <Suspense fallback={<div className="border-b border-line p-5"><Waiting>Reading the event log</Waiting></div>}>
      <PredScore f={f} />
    </Suspense>
  );
  if (!carr.length && !os.length)
    return (
      <div className="scroll-y h-full">
        {said}
        <Empty title="No arrival estimates to compare yet">Estimates are scored once the steps they were about have happened. Widen the date range{k.canSimulate ? ', or let the simulator run' : ''}.</Empty>
      </div>
    );
  const os3 = rows.find((r) => r.key === 'OS 72');
  const optimistic = rows.filter((r) => r.verdict === 'optimistic' && !r.key.startsWith('OS'));
  return (
    <div className="scroll-y h-full">
      <PageHead
        title="How good the estimates have been"
        sub={
          <Intro className="" more={<>Carriers&apos; estimates sent at least {LEAD_MIN_H} h before a step are set against when it happened, and this OS&apos;s predicted delivery as it stood 3 days and 1 day before the planned delivery is replayed from the log, then set against when it actually delivered. Error is estimate minus actual, so negative means it happened later than said.</>}>
            {os3 && os3.verdict !== 'too few' ? `This OS, 3 days ahead: typically off by ${ah(os3.st.maeH)}, leaning ${sh(os3.st.biasH)}, within ${WITHIN_H} h ${pct(os3.st.within)} of the time (${os3.st.n} deliveries). ` : 'Too few deliveries to score this OS yet. '}
            {optimistic.length ? `Routinely optimistic: ${optimistic.map((r) => `${r.label} (median ${sh(r.st.biasH)})`).join(', ')}.` : 'No carrier is routinely optimistic in this range.'}
            {k.workspace === 'sandbox' && ' Practice data.'}
          </Intro>
        }
      />
      {said}
      <p className="border-b border-line bg-bg px-5 py-2 text-[12px] text-muted">Past check: the arrival-range coverage and learned-model scores below are replayed from deliveries that have already happened, not read from predictions kept as they were said.</p>
      <ArrivalRanges />
      <LearnedEta />
      <section className="bg-bg p-5">
        <h2 className="text-section font-semibold">Error by source</h2>
        <p className="mb-2 mt-0.5 text-[12px] text-muted">Dot: median error. Bar: the middle half of errors. A bias is called only when the whole middle half sits on one side of zero.</p>
        <ErrorChart rows={rows} />
        <table className="mt-3 w-full text-[12.5px]" aria-label="Estimate quality by source">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">Source</th>
              <th className="text-right font-normal">Estimates</th>
              <th className="text-right font-normal">Median error</th>
              <th className="text-right font-normal">Middle half</th>
              <th className="text-right font-normal">Typical miss</th>
              <th className="text-right font-normal">Within {WITHIN_H} h</th>
              <th className="pl-3 font-normal">Reading</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={cx('tnum border-b border-line', r.key.startsWith('OS') && 'font-medium')}>
                <td className="py-1">{r.label}</td>
                <td className="text-right">{r.st.n}</td>
                <td className="text-right">{sh(r.st.biasH)}</td>
                <td className="text-right">
                  {sh(r.st.q1)} to {sh(r.st.q3)}
                </td>
                <td className="text-right">{ah(r.st.maeH)}</td>
                <td className="text-right">{pct(r.st.within)}</td>
                <td className={cx('pl-3 font-normal', r.verdict === 'too few' ? 'text-faint' : 'text-muted')}>{VERDICT[r.verdict]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="grid gap-px border-t border-line bg-line lg:grid-cols-2">
        <LaneTable title="Carrier estimates by lane" rows={lanes} />
        <LaneTable title="This OS by lane, 3 days before planned delivery" rows={osLanes} />
      </div>
      <section className="border-t border-line bg-bg p-5">
        <h2 className="text-section font-semibold">Do the twin&apos;s ranges hold?</h2>
        <p className="mb-2 mt-0.5 text-[12px] text-muted">Replays the twin as it stood {DAYS_BACK} days ago and checks how often deliveries came by the dates it would have quoted at each likelihood. A 90% date should be met about 90% of the time.</p>
        {check ? (
          <table className="w-full max-w-[560px] text-[12.5px]" aria-label="Twin range check">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Date quoted as</th>
                <th className="text-right font-normal">Met</th>
                <th className="text-right font-normal">Likely range</th>
                <th className="text-right font-normal">Shipments</th>
              </tr>
            </thead>
            <tbody>
              {[...check.held, check.range80].map((h, i) => (
                <tr key={i} className="tnum border-b border-line">
                  <td className="py-1">{i === check.held.length ? 'Inside the 80% range' : `${Math.round(h.p * 100)}% likely by`}</td>
                  <td className="text-right">{pct(h.rate)}</td>
                  <td className="text-right">
                    {pct(h.lo)} to {pct(h.hi)}
                  </td>
                  <td className="text-right">{h.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Btn busy={!!busy}
            kind="line"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setTimeout(() => {
                try {
                  setCheck(runPromiseCheck(k));
                } finally {
                  setBusy(false);
                }
              }, 30);
            }}
          >
            {busy ? 'Replaying the twin…' : 'Check the twin’s ranges'}
          </Btn>
        )}
        <p className="mt-2 text-[11.5px] text-muted">Known limit: the twin is pessimistic in the middle of its range, so its even-chance dates tend to be met more often than half the time.</p>
      </section>
    </div>
  );
}
function LaneTable({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="bg-bg p-5">
      <h2 className="text-section font-semibold">{title}</h2>
      {!rows.length ? (
        <p className="mt-1 text-[12.5px] text-muted">No lane has {MIN_N} or more estimates in this range.</p>
      ) : (
        <table className="mt-2 w-full text-[12.5px]">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">Lane</th>
              <th className="text-right font-normal">n</th>
              <th className="text-right font-normal">Median error</th>
              <th className="text-right font-normal">Typical miss</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="tnum border-b border-line">
                <td className="py-1">{r.label}</td>
                <td className="text-right">{r.st.n}</td>
                <td className="text-right">{sh(r.st.biasH)}</td>
                <td className="text-right">{ah(r.st.maeH)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Median error with its middle half, per source, on one hours axis around zero. */
function ErrorChart({ rows }: { rows: Row[] }) {
  const shown = rows.filter((r) => r.verdict !== 'too few');
  const [hov, setHov] = useState<string | null>(null);
  if (!shown.length) return null;
  const lo = Math.min(0, ...shown.map((r) => r.st.q1));
  const hi = Math.max(0, ...shown.map((r) => r.st.q3));
  const span = Math.max(12, hi - lo);
  const pad = span * 0.08;
  const a = lo - pad,
    b = hi + pad;
  const W = 640,
    labelW = 230,
    rowH = 26,
    top = 18;
  const X = (v: number) => labelW + ((v - a) / (b - a)) * (W - labelW - 16);
  const step = span > 240 ? 72 : span > 96 ? 24 : span > 36 ? 12 : 6;
  const ticks: number[] = [];
  for (let t = Math.ceil(a / step) * step; t <= b; t += step) ticks.push(t);
  const h = top + shown.length * rowH + 8;
  const hr = shown.find((r) => r.key === hov);
  return (
    <div className="relative max-w-[720px]">
      <div className="mb-1 flex gap-4 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--s1)]" /> Carriers
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--s2)]" /> This OS
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${h}`} width="100%" role="img" aria-label="Median estimate error by source, with the middle half of errors">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1={top - 4} y2={h - 6} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} />
            <text x={X(t)} y={11} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
              {t === 0 ? 'on time' : sh(t)}
            </text>
          </g>
        ))}
        {shown.map((r, i) => {
          const y = top + i * rowH + rowH / 2;
          const col = r.key.startsWith('OS') ? 'var(--s2)' : 'var(--s1)';
          return (
            <g key={r.key} onPointerEnter={() => setHov(r.key)} onPointerLeave={() => setHov(null)}>
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill={hov === r.key ? 'var(--hover)' : 'transparent'} />
              <text x={labelW - 10} y={y + 4} textAnchor="end" fontSize="11.5" fill="var(--ink)">
                {r.label.length > 32 ? `${r.label.slice(0, 31)}…` : r.label}
              </text>
              <line x1={X(r.st.q1)} x2={X(r.st.q3)} y1={y} y2={y} stroke={col} strokeWidth="4" strokeLinecap="round" opacity="0.35" />
              <circle cx={X(r.st.biasH)} cy={y} r={hov === r.key ? 6 : 5} fill={col} stroke="var(--bg)" strokeWidth="2" />
            </g>
          );
        })}
      </svg>
      {hr && (
        <div className="pointer-events-none absolute right-0 top-6 w-[220px] rounded-[4px] border border-line bg-raise px-2.5 py-1.5 text-[12px] shadow-md">
          <div className="font-semibold">{hr.label}</div>
          <div className="tnum">
            median {sh(hr.st.biasH)} · middle half {sh(hr.st.q1)} to {sh(hr.st.q3)}
          </div>
          <div className="tnum text-muted">
            typical miss {ah(hr.st.maeH)} · {hr.st.n} estimates
          </div>
        </div>
      )}
    </div>
  );
}

/** Arrival ranges with a stated coverage (#245): what the conformal ranges promise, and how often they held. */
function ArrivalRanges() {
  const k = useKernel();
  const { cal, check, errs, adaptive } = useArrival();
  // ranges move by the hour, not every clock tick (#1472): memo the in-transit sweep
  const slot = Math.floor(k.now / 3600_000);
  const { inTransit, ranged } = useMemo(() => {
    const live = [...k.shipments.values()].filter((s) => s.actualDelivery == null);
    return { inTransit: live, ranged: live.map((s) => rangeFor(s, cal, k.now)).filter((x): x is NonNullable<typeof x> => !!x) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.shipments, cal, slot]);
  const c = Math.round(COVERAGE * 100);
  const width = (r: { lo: number; hi: number }) => (r.hi - r.lo) / 3600_000;
  const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
  return (
    <section className="border-b border-line bg-bg p-5" aria-label="Arrival ranges">
      <h2 className="text-section font-semibold">Arrival ranges with a stated coverage</h2>
      <Intro className="mt-0.5 max-w-[900px] text-[12px] text-muted" more={<>Each shipment in transit gets an {c}% range around its predicted delivery, built by adaptive conformal prediction from this OS&apos;s own recent errors for the same mode and about as far ahead ({errs.length} replayed predictions). Walking the deliveries in time order, each prediction got a range from earlier errors only, and the level was nudged after every outcome, so the share inside stays near {c}% even when the network drifts.</>}>
        Each shipment in transit gets an {c}% range around its predicted delivery, from this OS&apos;s own recent errors. A fixed range built once is shown for comparison.{k.workspace === 'sandbox' ? ' Practice data.' : ''}
      </Intro>
      <div className="tnum mt-2 flex flex-wrap gap-x-8 gap-y-2 text-[12.5px]" data-testid="coverage">
        <div>
          <div className="text-[11.5px] text-muted">Arrivals inside their range</div>
          <div className="text-[16px] font-semibold">{adaptive.overall ? `${Math.round(adaptive.overall.rate * 100)}%` : '—'}</div>
          <div className="text-[11.5px] text-muted">{adaptive.overall ? `${Math.round(adaptive.overall.lo * 100)}% to ${Math.round(adaptive.overall.hi * 100)}%, ${adaptive.overall.n} predictions; aimed at ${c}%` : 'too few deliveries to check yet'}</div>
        </div>
        <div>
          <div className="text-[11.5px] text-muted">A fixed range built once</div>
          <div className="text-[16px] font-semibold text-muted">{check.overall ? `${Math.round(check.overall.rate * 100)}%` : '—'}</div>
          <div className="text-[11.5px] text-muted">{check.overall ? `on the latest third of deliveries, ${check.overall.n} predictions` : 'too few deliveries'}</div>
        </div>
        <div>
          <div className="text-[11.5px] text-muted">Shipments in transit with a range</div>
          <div className="text-[16px] font-semibold">
            {ranged.length} of {inTransit.length}
          </div>
          <div className="text-[11.5px] text-muted">{ranged.length ? `typical width ${Math.round(med(ranged.map(width))!)} h` : 'not enough past errors for their mode yet'}</div>
        </div>
        {adaptive.byMode.map((m) => (
          <div key={m.mode}>
            <div className="text-[11.5px] text-muted">{m.mode[0].toUpperCase() + m.mode.slice(1)}</div>
            <div className="text-[16px] font-semibold">{Math.round(m.rate * 100)}%</div>
            <div className="text-[11.5px] text-muted">
              {Math.round(m.lo * 100)}% to {Math.round(m.hi * 100)}%, {m.n} predictions
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
