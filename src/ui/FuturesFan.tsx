// Twin → What if: one shipment's simulated futures as a fan (#834), with a lever slider. The fan as things stand is
// the twin run already on screen; moving the slider reruns that shipment's futures with the levers in a background
// worker (work/tasks.ts `twinShip`), on the same draws, so the change is the lever alone. Simulated throughout.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Incident } from '@/kernel/radar';
import type { Quant, StepModel, TwinResult } from '@/kernel/twin';
import type { ShipmentState } from '@/kernel/types';
import { candidatesFor } from '@/kernel/mitigate';
import { daysIn, fanChange, fanOf, fanSpan, leverSteps, shownPaths, standsAtH, type Fan } from '@/kernel/futuresfan';
import { CLIENT_SLA, shipSla } from '@/kernel/sla';
import { runTask } from '@/kernel/workers';
import { CLIENT } from '@/kernel/ref';
import { day } from './format';
import { VizFrame } from './viz3d/VizFrame';
import { tokenColor, useTokenColors } from './pagecolour';
import type { FanData } from './viz3d/fanScene';

const D = 864e5;
export interface TwinSnap {
  model: StepModel;
  own: ShipmentState[];
  incidents: Incident[];
  /** live shipment ids in the order the run drew them */
  order: string[];
}
const pct = (p: number) => `${Math.round(p * 100)}%`;
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const hrs = (h: number) => (h >= 0 ? `${Math.round(h)} h late against plan` : `${Math.round(-h)} h early`);
const loadFan = () => import('./viz3d/fanScene').then((m) => m.mountFan);

export function FuturesFan({ res, snap, onOpen }: { res: TwinResult; snap: TwinSnap; onOpen: (id: string) => void }) {
  const choices = useMemo(() => [...res.ships].sort((a, b) => (res.scenario ? b.scen.pLate - a.scen.pLate : b.base.pLate - a.base.pLate)).slice(0, 40), [res]);
  const [sid, setSid] = useState<string>(() => choices[0]?.sid ?? '');
  useEffect(() => {
    if (!choices.some((c) => c.sid === sid)) setSid(choices[0]?.sid ?? '');
  }, [choices, sid]);
  const ts = res.ships.find((x) => x.sid === sid);
  const ship = snap.own.find((s) => s.id === sid);
  const steps = useMemo(() => (ship ? leverSteps(candidatesFor(ship)) : []), [ship]);
  const [step, setStep] = useState(0);
  const [lever, setLever] = useState<{ key: string; q: Quant | null } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setStep(0);
    setLever(null);
  }, [sid, res]);

  const base = useMemo(() => (ts && ship ? { now: res.at, plannedEta: ts.plannedEta, startH: standsAtH(ship), lateH: shipSla(ship).etaDriftH } : null), [ts, ship, res.at]);
  const ref: Fan | null = useMemo(() => (ts && base ? fanOf(res.scenario ? ts.scen : ts.base, base) : null), [ts, base, res.scenario]);
  const leverKey = `${sid}|${step}|${res.at}`;
  const leverFan: Fan | null = useMemo(() => (base && step > 0 && lever?.key === leverKey && lever.q ? fanOf(lever.q, base) : null), [base, step, lever, leverKey]);

  // rerun with the levers in a worker, a moment after the slider stops
  const seq = useRef(0);
  useEffect(() => {
    if (!ship || step === 0 || !steps[step]) return;
    const my = ++seq.current;
    setBusy(true);
    const t = setTimeout(() => {
      const light = { ...ship, events: [] };
      runTask('twinShip', snap.model, light, res.at, res.scenario, snap.incidents, res.n, steps[step].levers, Math.max(0, snap.order.indexOf(ship.id)), CLIENT_SLA[ship.plan.clientId])
        .then((q) => {
          if (my === seq.current) setLever({ key: leverKey, q });
        })
        .catch(() => {
          if (my === seq.current) setLever({ key: leverKey, q: null });
        })
        .finally(() => {
          if (my === seq.current) setBusy(false);
        });
    }, 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leverKey]);

  const refLabel = res.scenario ? 'With the event' : 'As things stand';
  const leverLabel = steps[step] ? `With ${step === 1 ? 'the lever' : `${step} levers`}` : '';
  const colors = useTokenColors(() => ({ s1: tokenColor('--s1', '#257de0'), s2: tokenColor('--s2', '#f47230'), red: tokenColor('--red', '#bf2f1c'), muted: tokenColor('--muted', '#60646b'), grid: tokenColor('--grid', '#e7e4dc') }));
  const data: FanData | null = useMemo(() => (ref ? { ref, lever: leverFan, colors, fmt: { day, when }, refLabel, leverLabel } : null), [ref, leverFan, colors, refLabel, leverLabel]);

  if (!choices.length) return null;
  const ch = ref && leverFan ? fanChange(ref, leverFan) : null;
  return (
    <section className="border-t border-line bg-bg px-5 py-4" aria-label="Futures fan">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-[13px] font-semibold">Futures fan: one shipment’s {res.n} simulated futures</h3>
        <span className="rounded-[3px] bg-amber/15 px-1.5 text-[11px] text-amber">Simulated</span>
        <label className="flex items-center gap-1.5 text-[12px] text-muted">
          Shipment
          <select className="h-7 max-w-[260px] rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink" value={sid} onChange={(e) => setSid(e.target.value)} aria-label="Shipment for the futures fan">
            {choices.map((c) => (
              <option key={c.sid} value={c.sid}>
                {c.ref} · {CLIENT[c.clientId]?.short ?? c.clientId} · {pct(res.scenario ? c.scen.pLate : c.base.pLate)} late
              </option>
            ))}
          </select>
        </label>
        {ts && (
          <button className="text-[12px] text-ai underline" onClick={() => onOpen(ts.sid)}>
            Open the shipment
          </button>
        )}
      </div>
      <p className="mt-1 max-w-[92ch] text-[12px] text-muted">
        Each line is one twentieth of the futures, from where the shipment stands now to when it is delivered; the band holds 80% of them and the bright line is the median. Lines run straight: the twin reports each future’s delivery, not the steps between. The earliest and latest 5% are left off the picture; the table counts them.
      </p>

      {steps.length > 1 ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <label htmlFor="fan-lever" className="font-medium">
            Pull a lever
          </label>
          <input id="fan-lever" type="range" min={0} max={steps.length - 1} step={1} value={step} onChange={(e) => setStep(Number(e.target.value))} className="w-[180px] accent-[var(--s2)]" aria-valuetext={steps[step]?.label} />
          <span data-testid="fan-lever-label">{steps[step]?.label}</span>
          {step > 0 && <span className="text-muted">cost {inr(steps[step].costInr)} (assumed, as in the ops room)</span>}
          {busy && (
            <span className="text-muted" role="status">
              Rerunning {res.n} futures in the background…
            </span>
          )}
        </div>
      ) : (
        <p className="mt-2 text-[12.5px] text-muted">No lever is still open on this shipment (priority customs, priority discharge or an express final leg), so the fan shows it as things stand.</p>
      )}

      {ref && data && (
        <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
          <VizFrame label="Futures fan" testId="futures-fan" load={loadFan} data={data} height={330} flat={<FlatFan ref_={ref} lever={leverFan} refLabel={refLabel} leverLabel={leverLabel} />} />
          <div className="text-[12.5px]">
            <p data-testid="fan-summary">
              {refLabel}: delivered {day(ref.median.at)} at the median ({hrs(ref.median.delayH)}); 80% of futures between {day(ref.lo.at)} and {day(ref.hi.at)}. Chance of a late delivery {pct(ref.pLate)}.
              {leverFan && ch && (
                <>
                  {' '}
                  {leverLabel}: median {day(leverFan.median.at)}, 80% between {day(leverFan.lo.at)} and {day(leverFan.hi.at)}, chance late <b>{pct(leverFan.pLate)}</b> ({ch.pLate <= 0 ? '' : '+'}
                  {Math.round(ch.pLate * 100)} points), median {ch.medianH <= 0 ? `${Math.round(-ch.medianH)} h earlier` : `${Math.round(ch.medianH)} h later`}.
                </>
              )}
            </p>
            <table className="tnum mt-2 w-full text-left text-[12px]" aria-label="Futures fan as a table">
              <thead>
                <tr className="text-[11.5px] text-muted">
                  <th className="py-0.5 pr-2 font-medium">Share of futures delivered by</th>
                  <th className="py-0.5 pr-2 font-medium">{refLabel.toLowerCase()}</th>
                  {leverFan && <th className="py-0.5 font-medium">{leverLabel.toLowerCase()}</th>}
                </tr>
              </thead>
              <tbody>
                {[0.1, 0.25, 0.5, 0.75, 0.9].map((qq) => {
                  const i = Math.round(qq * 20);
                  return (
                    <tr key={qq} className="border-t border-line2">
                      <td className="py-0.5 pr-2">{pct(qq)}</td>
                      <td className={`py-0.5 pr-2 ${ref.paths[i].late ? 'text-red' : ''}`}>{when(ref.paths[i].at)}</td>
                      {leverFan && <td className={`py-0.5 ${leverFan.paths[i].late ? 'text-red' : ''}`}>{when(leverFan.paths[i].at)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-1 text-[11.5px] text-muted">Red: past the shipment’s late allowance ({Math.round(ref.lateH)} h). The twin learns delays from reported milestones; lever strengths and costs are the stated assumptions of the ops room.</p>
          </div>
        </div>
      )}
    </section>
  );
}

/** The same fan in SVG: time across, delay against plan up. */
function FlatFan({ ref_: ref, lever, refLabel, leverLabel }: { ref_: Fan; lever: Fan | null; refLabel: string; leverLabel: string }) {
  const box = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(640);
  const [hv, setHv] = useState<string | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(() => box.current && setW(Math.max(280, box.current.clientWidth)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const fans = [ref, lever].filter((f): f is Fan => !!f);
  const span = fanSpan(...fans);
  const hs = fans.flatMap((f) => [f.startH, f.lateH, ...shownPaths(f).map((p) => p.delayH)]);
  const hmin = Math.min(0, ...hs),
    hmax = Math.max(...hs) + 4;
  const hgt = 300,
    p = { l: 44, r: 12, t: 14, b: 58 };
  const X = (t: number) => p.l + ((w - p.l - p.r) * (t - span.from)) / Math.max(1, span.to - span.from);
  const Y = (h: number) => p.t + (1 - (h - hmin) / Math.max(1, hmax - hmin)) * (hgt - p.t - p.b - 40);
  const floor = hgt - p.b;
  const days: number[] = [];
  const every = Math.max(1, Math.ceil((span.to - span.from) / D / Math.max(3, Math.floor((w - p.l - p.r) / 70))));
  for (let t = Math.ceil(span.from / D) * D, i = 0; t <= span.to; t += D, i++) if (i % every === 0) days.push(t);
  const ticks = [hmin, (hmin + hmax) / 2, hmax].map((x) => Math.round(x));
  const draw = (f: Fan, col: string, faded: boolean, name: string) => {
    const sx = X(f.now),
      sy = Y(f.startH);
    const band = [`${sx},${sy}`, ...f.paths.slice(f.paths.indexOf(f.lo), f.paths.indexOf(f.hi) + 1).map((x) => `${X(x.at)},${Y(x.delayH)}`)].join(' ');
    const inSpan = daysIn(f, span).days;
    const maxShare = Math.max(0.05, ...inSpan.map((x) => x.share));
    const bw = Math.max(2, ((w - p.l - p.r) * D) / Math.max(1, span.to - span.from) - 3);
    return (
      <g key={name} opacity={faded ? 0.3 : 1}>
        <polygon points={band} fill={col} opacity={0.14} />
        {shownPaths(f).map((x) => (
          <line key={x.q} x1={sx} y1={sy} x2={X(x.at)} y2={Y(x.delayH)} stroke={col} strokeWidth={x === f.median ? 2.5 : 1} opacity={x === f.median ? 1 : x === f.lo || x === f.hi ? 0.75 : 0.4} onMouseEnter={() => setHv(`${name}: ${pct(x.q)} of futures delivered by ${when(x.at)}, ${hrs(x.delayH)}`)} />
        ))}
        {!faded &&
          inSpan.map((x) => (
            <rect key={x.day} x={X(x.day) + 1.5} width={bw} y={floor + 34 - (x.share / maxShare) * 30} height={(x.share / maxShare) * 30} fill={col} rx={2} onMouseEnter={() => setHv(`${name}: ${pct(x.share)} of futures delivered on ${day(x.day)}`)} />
          ))}
      </g>
    );
  };
  return (
    <div>
      <svg ref={box} width="100%" height={hgt} role="img" aria-label="Futures fan, flat view" onMouseLeave={() => setHv(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={p.l} x2={w - p.r} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" />
            <text x={p.l - 5} y={Y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted)">
              {t} h
            </text>
          </g>
        ))}
        <line x1={p.l} x2={w - p.r} y1={Y(ref.lateH)} y2={Y(ref.lateH)} stroke="var(--red)" strokeDasharray="4 3" />
        <text x={w - p.r} y={Y(ref.lateH) - 4} textAnchor="end" fontSize="10.5" fill="var(--red)">
          late beyond {Math.round(ref.lateH)} h
        </text>
        <line x1={X(ref.plannedEta)} x2={X(ref.plannedEta)} y1={p.t} y2={floor} stroke="var(--muted)" strokeDasharray="2 3" />
        <text x={X(ref.plannedEta) + 4} y={p.t + 9} fontSize="10.5" fill="var(--muted)">
          planned
        </text>
        {lever ? [draw(ref, 'var(--s1)', true, refLabel), draw(lever, 'var(--s2)', false, leverLabel)] : draw(ref, 'var(--s1)', false, refLabel)}
        {days.map((t) => (
          <text key={t} x={X(t)} y={hgt - 6} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
            {day(t)}
          </text>
        ))}
        {hv && (
          <text x={p.l + 4} y={p.t} fontSize="11.5" fill="var(--ink)" dominantBaseline="hanging">
            {hv}
          </text>
        )}
      </svg>
      <div className="flex flex-wrap gap-3 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s1)' }} /> {refLabel.toLowerCase()}
        </span>
        {lever && (
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s2)' }} /> {leverLabel.toLowerCase()}
          </span>
        )}
        <span>up: delay against plan · bars: share of futures delivered each day{daysIn(lever ?? ref, span).after >= 0.005 ? ` (${pct(daysIn(lever ?? ref, span).after)} after ${day(span.to)})` : ''}</span>
      </div>
    </div>
  );
}
