import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import type { Filter } from '@/kernel/analytics';
import { carrierErrors, carrierLabel, group, LEAD_MIN_H, MIN_N, osErrors, WITHIN_H, type Row } from '@/kernel/quality';
import type { PromiseCheck } from '@/kernel/promise';
import { lastPromiseCheck, runPromiseCheck, DAYS_BACK } from './twinModel';
import { Btn, cx, Empty } from './bits';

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
    return osErrors(delivered, (evs, asOf) => [...project(evs, k.now, asOf).values()][0]);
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
  if (!carr.length && !os.length) return <Empty title="Nothing to score yet">Estimates are scored once the steps they were about have happened. Widen the date range, or let the simulator run.</Empty>;
  const os3 = rows.find((r) => r.key === 'OS 72');
  const optimistic = rows.filter((r) => r.verdict === 'optimistic' && !r.key.startsWith('OS'));
  return (
    <div className="scroll-y h-full">
      <div className="border-b border-line bg-panel px-5 py-3 text-[12.5px]">
        <h2 className="text-[14px] font-semibold">How good the estimates have been</h2>
        <p className="mt-0.5 text-muted">
          Carriers&apos; estimates sent at least {LEAD_MIN_H} h before a step, against when it happened; and this OS&apos;s predicted delivery as it stood 3 days and 1 day before each delivery, replayed from the log. Error is estimate minus actual, so negative means it happened later than said. {k.workspace === 'sandbox' && 'Practice data.'}
        </p>
        <p className="mt-1.5">
          {os3 && os3.verdict !== 'too few' ? `This OS, 3 days ahead: typically off by ${ah(os3.st.maeH)}, leaning ${sh(os3.st.biasH)}, within ${WITHIN_H} h ${pct(os3.st.within)} of the time (${os3.st.n} deliveries). ` : 'Too few deliveries to score this OS yet. '}
          {optimistic.length ? `Routinely optimistic: ${optimistic.map((r) => `${r.label} (median ${sh(r.st.biasH)})`).join(', ')}.` : 'No carrier is routinely optimistic in this range.'}
        </p>
      </div>
      <section className="bg-bg p-5">
        <h3 className="text-[13px] font-semibold">Error by source</h3>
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
        <LaneTable title="This OS by lane, 3 days ahead" rows={osLanes} />
      </div>
      <section className="border-t border-line bg-bg p-5">
        <h3 className="text-[13px] font-semibold">Do the twin&apos;s ranges hold?</h3>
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
          <Btn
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
      <h3 className="text-[13px] font-semibold">{title}</h3>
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
