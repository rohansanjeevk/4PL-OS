import { useEffect, useMemo, useRef, useState } from 'react';
import { FlowView } from 'openflow3d/three';
import { useKernel } from '@/kernel/kernel';
import type { WhSetup } from '@/kernel/whtwin';
import { ENGINE, RUNS, goodsToPersonSpec, liveSim, optionsFrom, runAutomated, type AutoOptions, type AutoResult } from '@/kernel/flowsim';
import { Btn, cx } from './bits';
// Loaded statically so openflow3d's optional dynamic imports resolve inside the one-file artifact (see src/stubs/unused.ts).
import * as optionalLoaders from '../stubs/unused';
void optionalLoaders;

const input = 'h-7 w-[64px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const VIEWS = [
  ['orbit', 'Orbit'],
  ['plan', 'Plan'],
  ['walk', 'Walk the floor'],
] as const;

/** Network → Warehouse twin → Automated (3D) (#278): the site as a goods-to-person automated system, live in 3D. */
export function AutomatedView({ setup, lines, items }: { setup: WhSetup; lines: number; items: number }) {
  const k = useKernel();
  const base = useMemo(() => optionsFrom(setup, { lines }, items), [setup, lines, items]);
  const [o, setO] = useState<AutoOptions>(base);
  useEffect(() => setO(base), [base]);
  const spec = useMemo(() => goodsToPersonSpec(o, `${setup.site} automated`), [o, setup.site]);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<FlowView | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const [speed, setSpeed] = useState(10);
  const [mode, setMode] = useState<(typeof VIEWS)[number][0]>('orbit');
  const [res, setRes] = useState<AutoResult | null>(null);
  const [busy, setBusy] = useState(false);
  // the live view: rebuilt whenever the layout changes
  useEffect(() => {
    if (!host.current) return;
    let v: FlowView | null = null;
    try {
      v = new FlowView({ container: host.current, source: liveSim(spec), speed });
      view.current = v;
      setFail(null);
    } catch (e) {
      setFail(`The 3D view could not start in this browser (${(e as Error).message}). The figures below still run.`);
    }
    return () => {
      v?.dispose();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);
  useEffect(() => {
    if (view.current) view.current.speed = speed;
  }, [speed]);
  useEffect(() => {
    view.current?.setView(mode);
  }, [mode]);
  useEffect(() => setRes(null), [spec]);
  const run = () => {
    setBusy(true);
    setTimeout(() => {
      try {
        setRes(runAutomated(spec));
      } finally {
        setBusy(false);
      }
    }, 20);
  };
  const fmt = (name: string, v: number) => (/busy/.test(name) ? `${Math.round(v * 100)}%` : /time \(s\)/.test(name) ? `${Math.round(v)} s` : Math.round(v).toLocaleString('en-IN'));
  const label = (name: string) => name.replace(/^pick(\d+) busy$/, 'Pick station $1 busy').replace(' (s)', '');
  return (
    <div className="mt-3 text-[12.5px]" aria-label="Automated warehouse">
      <div className="text-[12px] text-amber">Simulated: an automated goods-to-person layout sized from this site, not the site as it is. Material-flow model by {ENGINE.name} ({ENGINE.licence}).</div>
      <p className="mt-1 max-w-[1000px] text-muted">
        A shuttle storage aisle with two lifts sends totes along a conveyor to pick stations on their own spurs; picked totes ride a return line back into storage. Orders arrive through the hour and their lines are released to the stations. Pick stations come from the people picking on the busiest shift, storage from the site’s bays, the order rate from the day’s {lines.toLocaleString('en-IN')} lines over the shift hours.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Automated layout">
        <label className="flex items-center gap-1.5">
          pick stations
          <input className={input} inputMode="numeric" value={o.stations} onChange={(e) => setO({ ...o, stations: Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 1))) })} aria-label="Pick stations" />
        </label>
        <label className="flex items-center gap-1.5">
          orders per hour
          <input className={input} inputMode="numeric" value={o.ordersPerHour} onChange={(e) => setO({ ...o, ordersPerHour: Math.max(1, Math.min(5000, Math.round(Number(e.target.value) || 1))) })} aria-label="Orders per hour" />
        </label>
        <label className="flex items-center gap-1.5">
          storage bays
          <input className={input} inputMode="numeric" value={o.bays} onChange={(e) => setO({ ...o, bays: Math.max(10, Math.min(60, Math.round(Number(e.target.value) || 10))) })} aria-label="Storage bays" />
        </label>
        <span className="text-muted">{o.skus.toLocaleString('en-IN')} items stored</span>
        <Btn kind="line" onClick={() => setO(base)}>
          Back to the site’s figures
        </Btn>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {VIEWS.map(([m, l]) => (
          <button key={m} className={cx('h-7 rounded-[4px] px-2.5', mode === m ? 'bg-ink text-bg' : 'hover:bg-hover')} onClick={() => setMode(m)}>
            {l}
          </button>
        ))}
        <span className="ml-3 text-muted">speed</span>
        {[1, 10, 60].map((s) => (
          <button key={s} className={cx('h-7 rounded-[4px] px-2', speed === s ? 'bg-ink text-bg' : 'hover:bg-hover')} onClick={() => setSpeed(s)}>
            {s}×
          </button>
        ))}
        <span className="text-[11.5px] text-muted">Drag to turn, scroll to zoom, click a tote to follow it.</span>
      </div>
      {fail ? <div className="mt-2 rounded-[4px] border border-line p-4 text-muted">{fail}</div> : <div ref={host} className="mt-2 h-[420px] w-full overflow-hidden rounded-[6px] border border-line bg-[#0b1220]" aria-label="Automated warehouse in 3D" />}
      <div className="mt-3 flex items-center gap-3">
        <h3 className="text-[13px] font-semibold">An hour of operation</h3>
        <Btn disabled={busy} onClick={run}>
          {busy ? 'Running…' : `Run ${RUNS} seeded hours`}
        </Btn>
        <span className="text-[11.5px] text-muted">The same seeds give the same figures, so a change is compared on the same draws.</span>
      </div>
      {res && (
        <table className="tnum mt-2 w-full max-w-[640px]" aria-label="Automated figures">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">Figure</th>
              <th className="text-right font-medium">Middle run</th>
              <th className="text-right font-medium">Range over {res.runs} runs</th>
            </tr>
          </thead>
          <tbody>
            {res.figures.map((f) => (
              <tr key={f.name} className="border-b border-line2">
                <td className="py-1.5">{label(f.name)}</td>
                <td className="text-right">{fmt(f.name, f.mid)}</td>
                <td className="text-right text-muted">
                  {fmt(f.name, f.lo)} to {fmt(f.name, f.hi)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-[11.5px] text-muted">{k.workspace === 'sandbox' ? 'Practice data. ' : ''}Flow logic, not physics: totes follow conveyor paths and equipment rules. Engine: {ENGINE.name} {ENGINE.version}, {ENGINE.licence}.</p>
    </div>
  );
}
