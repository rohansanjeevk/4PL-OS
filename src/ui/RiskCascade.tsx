// Risk & resilience → stress test: the risk cascade (#834). Choose a node to lose; the sites, carriers and lanes that
// share its shipments in flight and the clients behind them turn amber as they draw on cover and red when their time
// to survive runs out before the time to recover, day by day on a scrubber. The figures are the stress test's own
// (TTR, TTS, counted cover or the assumed cover), so the picture and the table above always agree.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NodeResult } from '@/kernel/risk';
import { RISK_SCOPE_LABEL } from '@/kernel/risk';
import type { ShipmentState } from '@/kernel/types';
import { cascade, keyDays, outAt, statusAt, STATUS_LABEL, type Cascade, type NodeStatus } from '@/kernel/cascade';
import { CLIENT } from '@/kernel/ref';
import { cx } from './bits';
import { VizFrame, tokenColor, useReducedMotion } from './viz3d/VizFrame';
import type { CascadeData } from './viz3d/cascadeScene';
import { placeName, type Box } from './viz3d/names';

const loadCascade = () => import('./viz3d/cascadeScene').then((m) => m.mountCascade);
const toneCls: Record<NodeStatus, string> = { lost: 'text-red', out: 'text-red', drawing: 'text-amber', recovering: 'text-amber', recovered: 'text-ok' };
const toneVar = (s: NodeStatus) => (s === 'lost' || s === 'out' ? 'var(--red)' : s === 'recovered' ? 'var(--ok)' : 'var(--amber)');

export function RiskCascade({ results, ships, shockDays, recoveryDays, nameOf }: { results: NodeResult[]; ships: () => Iterable<ShipmentState>; shockDays: number; recoveryDays: number; nameOf: (scope: NodeResult['node']['scope'], subject: string) => string }) {
  const ttr = shockDays + recoveryDays;
  const options = useMemo(() => results.filter((r) => r.node.shipments > 0).slice(0, 80), [results]);
  const [failed, setFailed] = useState(() => options[0]?.node.key ?? '');
  useEffect(() => {
    if (!options.some((o) => o.node.key === failed)) setFailed(options[0]?.node.key ?? '');
  }, [options, failed]);
  const c: Cascade | null = useMemo(() => (failed ? cascade(failed, ships(), results, { shockDays, ttrDays: ttr }) : null), [failed, results, shockDays, ttr]); // eslint-disable-line react-hooks/exhaustive-deps
  const [day, setDay] = useState(0);
  const [play, setPlay] = useState(false);
  const reduced = useReducedMotion();
  const maxDay = ttr + 2;
  useEffect(() => setDay((d) => Math.min(d, maxDay)), [maxDay]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!play || reduced) return;
    timer.current = setInterval(() => {
      setDay((d) => {
        if (d + 0.5 > maxDay) {
          setPlay(false);
          return maxDay;
        }
        return d + 0.5;
      });
    }, 260);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [play, reduced, maxDay]);

  const names = useMemo(() => {
    const m: Record<string, string> = {};
    for (const n of c?.nodes ?? []) m[n.key] = n.scope === 'client' ? `Client: ${CLIENT[n.subject]?.short ?? n.subject}` : `${RISK_SCOPE_LABEL[n.scope]}: ${nameOf(n.scope, n.subject)}`;
    return m;
  }, [c, nameOf]);
  const colors = useMemo(() => ({ red: tokenColor('--red', '#bf2f1c'), amber: tokenColor('--amber', '#a8660a'), ok: tokenColor('--ok', '#2b7a4b'), line: tokenColor('--line', '#dedbd3'), muted: tokenColor('--muted', '#60646b'), ink: tokenColor('--ink', '#17191c') }), []);
  const data: CascadeData | null = useMemo(() => (c ? { c, day, names, colors } : null), [c, day, names, colors]);
  if (!options.length) return null;
  const out = c ? outAt(c, day) : [];
  const stops = c ? keyDays(c) : [];
  const failedName = c ? names[c.failed.key] : '';

  return (
    <section className="mt-4" aria-label="Risk cascade">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-[13px] font-semibold">Risk cascade: what one loss touches, day by day</h3>
        <label className="flex items-center gap-1.5 text-muted">
          Node lost
          <select aria-label="Node lost in the cascade" className="h-7 max-w-[280px] rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink" value={failed} onChange={(e) => { setFailed(e.target.value); setDay(0); }}>
            {options.map((r) => (
              <option key={r.node.key} value={r.node.key}>
                {RISK_SCOPE_LABEL[r.node.scope]}: {nameOf(r.node.scope, r.node.subject)} ({r.node.shipments} shipments)
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-1 max-w-[980px] text-muted">
        The nodes that share shipments in flight with the lost one, and the clients of those shipments. Each draws on its own cover from day 0 (amber) and turns red when its time to survive runs out before the time to recover ({ttr} days); green once flow is back. The same arithmetic as the table above, on its assumptions: not a simulation.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {!reduced && (
          <button type="button" className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px] hover:bg-hover" onClick={() => { if (day >= maxDay) setDay(0); setPlay(!play); }}>
            {play ? 'Pause' : 'Play'}
          </button>
        )}
        <label htmlFor="cascade-day" className="text-muted">
          Day
        </label>
        <input id="cascade-day" type="range" min={0} max={maxDay} step={0.5} value={day} onChange={(e) => { setPlay(false); setDay(Number(e.target.value)); }} className="w-[220px]" aria-valuetext={`day ${day}`} />
        <span className="tnum" data-testid="cascade-day">
          day {day} of {ttr}
        </span>
        <span className="flex flex-wrap gap-1 text-[11.5px]">
          {stops.map((d) => (
            <button key={d} type="button" className={cx('rounded-[3px] border border-line px-1', d === day ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')} onClick={() => { setPlay(false); setDay(d); }}>
              {d === 0 ? 'loss' : d === shockDays ? `day ${d}: shock ends` : d === ttr ? `day ${d}: recovered` : `day ${+d.toFixed(1)}`}
            </button>
          ))}
        </span>
      </div>
      {c && data && (
        <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
          <VizFrame label="Risk cascade" testId="risk-cascade" load={loadCascade} data={data} height={380} onPick={(k) => { setFailed(k); setDay(0); }} flat={<FlatCascade c={c} day={day} names={names} />} />
          <div>
            <p data-testid="cascade-summary" role="status">
              Day {day}: {failedName} {statusAt(c, c.failed, day) === 'lost' ? 'is lost' : statusAt(c, c.failed, day) === 'recovering' ? 'is recovering' : 'is back to normal'}; {c.shipments} shipments in flight pass through it.{' '}
              {out.length ? `${out.length} of ${c.nodes.length - 1} exposed nodes and clients have run out.` : `None of the ${c.nodes.length - 1} exposed nodes and clients has run out.`}
              {c.hidden > 0 && ` ${c.hidden} smaller nodes are left off the picture.`}
            </p>
            <h4 className="mt-2 text-[12px] font-semibold">Run out by day {day}</h4>
            {out.length ? (
              <ul className="mt-1 max-h-[300px] space-y-0.5 overflow-y-auto" aria-label="Nodes run out">
                {out.map((n) => (
                  <li key={n.key} className="flex gap-2">
                    <span className="text-red">●</span>
                    <span className="min-w-0 flex-1">{names[n.key]}</span>
                    <span className="tnum text-muted">{n.runsOutDay != null ? `day ${n.runsOutDay.toFixed(1)}` : 'via a node'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-muted">Nothing yet.</p>
            )}
          </div>
        </div>
      )}
      {c && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">The cascade as a table</summary>
          <table className="tnum mt-1 w-full text-left" aria-label="Risk cascade as a table">
            <thead className="text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Node</th>
                <th className="font-normal">Shipments shared</th>
                <th className="font-normal">TTS (days)</th>
                <th className="font-normal">Runs out</th>
                <th className="font-normal">Day {day}</th>
              </tr>
            </thead>
            <tbody>
              {c.nodes.map((n) => {
                const s = statusAt(c, n, day);
                return (
                  <tr key={n.key} className="border-b border-line2">
                    <td className="py-0.5">{names[n.key]}{n.hop === 0 ? ' (lost)' : ''}</td>
                    <td>{n.shared}</td>
                    <td>{n.ttsDays != null ? `${n.ttsDays.toFixed(1)} (${n.coverBasis})` : 'follows its nodes'}</td>
                    <td>{n.hop === 0 ? `back on day ${c.ttrDays}` : n.runsOutDay != null ? `day ${n.runsOutDay.toFixed(1)}` : n.hop === 2 ? '' : 'lasts'}</td>
                    <td className={toneCls[s]}>{STATUS_LABEL[s]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

/** The same rings drawn flat, seen from above. */
function FlatCascade({ c, day, names }: { c: Cascade; day: number; names: Record<string, string> }) {
  const [hv, setHv] = useState<string | null>(null);
  const S = 360;
  const pos = new Map<string, [number, number]>();
  const hop1 = c.nodes.filter((n) => n.hop === 1),
    hop2 = c.nodes.filter((n) => n.hop === 2);
  pos.set(c.failed.key, [0, 0]);
  hop1.forEach((n, i) => {
    const a = (i / Math.max(1, hop1.length)) * Math.PI * 2;
    pos.set(n.key, [Math.cos(a) * 95, Math.sin(a) * 95]);
  });
  hop2.forEach((n, i) => {
    const a = ((i + 0.5) / Math.max(1, hop2.length)) * Math.PI * 2;
    pos.set(n.key, [Math.cos(a) * 160, Math.sin(a) * 160]);
  });
  const maxShared = Math.max(1, ...c.nodes.filter((n) => n.hop > 0).map((n) => n.shared));
  const frac = Math.min(1, day / Math.max(0.5, c.ttrDays));
  const taken: Box[] = [];
  return (
    <svg viewBox={`${-S / 2 - 40} ${-S / 2 - 10} ${S + 80} ${S + 20}`} width="100%" height={380} role="img" aria-label="Risk cascade, flat view" onMouseLeave={() => setHv(null)}>
      <circle r={95} fill="none" stroke="var(--line)" />
      <circle r={160} fill="none" stroke="var(--line)" />
      {day < c.ttrDays && <circle r={10 + 150 * frac} fill="none" stroke="var(--amber)" strokeOpacity={0.45} strokeWidth={2} />}
      {c.edges.map((e, i) => {
        const a = pos.get(e.from)!,
          b = pos.get(e.to)!;
        return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--muted)" strokeOpacity={0.35} />;
      })}
      {c.nodes.map((n) => {
        const [x, y] = pos.get(n.key)!;
        const s = statusAt(c, n, day);
        const r = n.hop === 0 ? 14 : 4 + 8 * Math.sqrt(n.shared / maxShared);
        // a name near the edge slides in rather than being cut off; about 5 units a letter at this size
        const room = Math.max(0, S / 2 + 36 - names[n.key].length * 2.5);
        const nameX = Math.max(-room, Math.min(room, x));
        const nameY = n.hop !== 1 || n.shared >= maxShared * 0.5 ? placeName(taken, nameX, y - r - 3, names[n.key].length * 5.4, 12) : null;
        return (
          <g key={n.key} onMouseEnter={() => setHv(`${names[n.key]}: ${STATUS_LABEL[s]}${n.runsOutDay != null ? `, runs out on day ${n.runsOutDay.toFixed(1)}` : ''}`)}>
            {n.scope === 'client' ? <rect x={x - r} y={y - r} width={r * 2} height={r * 2} transform={`rotate(45 ${x} ${y})`} fill={toneVar(s)} /> : <circle cx={x} cy={y} r={r} fill={toneVar(s)} />}
            {nameY != null && (
              <text x={nameX} y={nameY} textAnchor="middle" fontSize="9.5" fill="var(--ink)">
                {names[n.key]}
              </text>
            )}
          </g>
        );
      })}
      {hv && (
        <text x={-S / 2 - 36} y={-S / 2 + 2} fontSize="11" fill="var(--ink)" dominantBaseline="hanging">
          {hv}
        </text>
      )}
    </svg>
  );
}
