import { useEffect, useRef, useState } from 'react';
import type { AutoOptions } from '@/kernel/flowsim';
import { partName } from '@/kernel/flowsim';
import { UNIT, WHATIF_RUNS, applyAutoWhatIf, machines, rankOutages, type AutoWhatIf, type WhatIfResult, type WorstOutage, type WorstSearch } from '@/kernel/flowwhatif';
import { runTask } from '@/kernel/workers';
import { Btn, cx } from './bits';

const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]';
const num = (unit: string, v: number) => (unit === '%' ? `${Math.round(v)}%` : unit === 's' ? `${Math.round(v)} s` : `${Math.round(v).toLocaleString('en-IN')} ${Math.abs(Math.round(v)) === 1 ? unit.replace(/s$/, '') : unit}`);
const signed = (unit: string, v: number) => (Math.round(v) > 0 ? '+' : '') + (unit === '%' ? `${Math.round(v)} points` : num(unit, v));

/** What-ifs and the worst outage on the automated warehouse (#280), each against the same seeds as the baseline. */
export function AutoWhatIfPanel({ o }: { o: AutoOptions }) {
  const [peak, setPeak] = useState(1);
  const [stations, setStations] = useState(0);
  const [levels, setLevels] = useState(0);
  const [down, setDown] = useState('');
  const [from, setFrom] = useState(10);
  const [mins, setMins] = useState(30);
  const [res, setRes] = useState<WhatIfResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [worst, setWorst] = useState<WorstSearch | null>(null);
  const stop = useRef(false);
  const w: AutoWhatIf = { peak, stations, levels, outages: down ? [{ target: down, at: from * 60, duration: mins * 60 }] : [] };
  useEffect(() => {
    setRes(null);
    setWorst(null);
    stop.current = true;
  }, [o]);
  const run = () => {
    setBusy(true);
    runTask('automatedWhatIf', o, w)
      .then(setRes)
      .finally(() => setBusy(false));
  };
  // the baseline once, then every machine out in background workers, several at a time
  const search = async () => {
    stop.current = false;
    const base = { peak, stations, levels };
    const at = from * 60,
      duration = mins * 60;
    const list = machines(applyAutoWhatIf(o, base).options);
    setWorst({ tried: 0, of: list.length, found: [], done: false });
    const runs = await runTask('outageBase', o, base, 3);
    if (stop.current) return;
    const found: WorstOutage[] = [];
    await Promise.all(
      list.map((target) =>
        runTask('outageOne', o, base, { target, at, duration }, runs).then((f) => {
          if (stop.current) return;
          found.push(f);
          setWorst({ tried: found.length, of: list.length, found: rankOutages(found), done: found.length === list.length });
        }),
      ),
    );
  };
  const changed = peak !== 1 || stations !== 0 || levels !== 0 || !!down;
  return (
    <div className="mt-4" aria-label="Automated what-if">
      <h3 className="text-[13px] font-semibold">What if</h3>
      <p className="text-[11.5px] text-muted">Each what-if runs on the same {WHATIF_RUNS} seeds as the baseline, so the change seed by seed is the effect of the change. A change is called clear only when every seed moves the same way.</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5">
          orders
          <select className={sel} value={peak} onChange={(e) => setPeak(Number(e.target.value))} aria-label="Order rate">
            {[1, 1.25, 1.5, 2, 3].map((x) => (
              <option key={x} value={x}>
                {x === 1 ? 'as now' : `×${x} (a peak)`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          pick stations
          <select className={sel} value={stations} onChange={(e) => setStations(Number(e.target.value))} aria-label="Pick stations change">
            {[-2, -1, 0, 1, 2, 4].map((x) => (
              <option key={x} value={x}>
                {x === 0 ? 'as now' : `${x > 0 ? '+' : ''}${x}`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          storage levels and shuttles
          <select className={sel} value={levels} onChange={(e) => setLevels(Number(e.target.value))} aria-label="Storage levels change">
            {[-2, 0, 2, 4].map((x) => (
              <option key={x} value={x}>
                {x === 0 ? 'as now' : `${x > 0 ? '+' : ''}${x}`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          take out
          <select className={sel} value={down} onChange={(e) => setDown(e.target.value)} aria-label="Machine out">
            <option value="">nothing</option>
            {machines(o).map((m) => (
              <option key={m} value={m}>
                {partName(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          from minute
          <select className={sel} value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label="Out from minute">
            {[0, 10, 20, 30].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          for
          <select className={sel} value={mins} onChange={(e) => setMins(Number(e.target.value))} aria-label="Out for minutes">
            {[10, 20, 30, 45].map((x) => (
              <option key={x} value={x}>
                {x} min
              </option>
            ))}
          </select>
        </label>
        <Btn busy={!!busy} disabled={busy || !changed} onClick={run}>
          {busy ? 'Running…' : 'Run against the baseline'}
        </Btn>
      </div>
      {res && (
        <div className="mt-2" data-testid="auto-whatif">
          <div className="text-[12px]">
            <span className="font-semibold">{res.what}</span> <span className="text-muted">· seeds {res.seed} to {res.seed + res.runs - 1} · simulated</span>
          </div>
          <table className="tnum mt-1 w-full max-w-[860px]" aria-label="What-if against the baseline">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Figure</th>
                <th className="text-right font-medium">Baseline</th>
                <th className="text-right font-medium">What-if</th>
                <th className="text-right font-medium">Change (range over seeds)</th>
                <th className="pl-3 font-medium">Reading</th>
              </tr>
            </thead>
            <tbody>
              {res.rows.map((r) => {
                const u = UNIT[r.name];
                return (
                  <tr key={r.name} className="border-b border-line2">
                    <td className="py-1.5">{r.name}</td>
                    <td className="text-right">{num(u, r.base.mid)}</td>
                    <td className="text-right">{num(u, r.alt.mid)}</td>
                    <td className="text-right">
                      {signed(u, r.change.mid)} <span className="text-muted">({signed(u, r.change.lo)} to {signed(u, r.change.hi)})</span>
                    </td>
                    <td className={cx('pl-3', r.better === true && 'text-ok', r.better === false && 'text-red')}>{r.follows ? 'follows the orders' : r.better == null ? 'no clear change' : r.better ? 'clearly better' : 'clearly worse'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-[11.5px] text-muted">More lines picked is better; for the other figures, less is better.</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h3 className="text-[13px] font-semibold">The worst outage</h3>
        <Btn kind="line" disabled={!!worst && !worst.done} onClick={search}>
          {worst && !worst.done ? `Trying ${worst.tried} of ${worst.of}…` : 'Find the machine that hurts most'}
        </Btn>
        <span className="text-[11.5px] text-muted">
          Takes each machine out in turn from minute {from} for {mins} min (with the orders, stations and levels above) and ranks by the order lines left waiting.
        </span>
      </div>
      {worst && worst.found.length > 0 && (
        <table className="tnum mt-1 w-full max-w-[760px]" aria-label="Worst outages">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">Machine out</th>
              <th className="text-right font-medium">Extra lines left waiting</th>
              <th className="text-right font-medium">Lines lost per hour</th>
              <th className="pl-3 font-medium">Reading</th>
            </tr>
          </thead>
          <tbody>
            {worst.found.map((f) => (
              <tr key={f.outage.target} className="border-b border-line2">
                <td className="py-1.5">{f.name}</td>
                <td className="text-right">
                  {Math.round(f.waiting.mid)} <span className="text-muted">({Math.round(f.waiting.lo)} to {Math.round(f.waiting.hi)})</span>
                </td>
                <td className="text-right">
                  {Math.round(f.linesLost.mid)} <span className="text-muted">({Math.round(f.linesLost.lo)} to {Math.round(f.linesLost.hi)})</span>
                </td>
                <td className="pl-3">{f.clear ? 'hurts on every seed' : 'not clear'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {worst?.done && <p className="mt-1 text-[11.5px] text-muted" data-testid="auto-worst-done">Tried all {worst.of} machines on 3 seeds each. Simulated outages, not a record of real ones.</p>}
    </div>
  );
}
