// Orders → Loading: the 3D loading plan (#178). Packs the same orders as the column plan in three dimensions with
// the handling rules (kernel/pack3d.ts), compares the two, and shows the 3D plan as a view the planner can turn and
// step through by loading order, with a loading sheet to print. Writes nothing; securing stays on the column plan.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Equipment, OrderState } from '@/kernel/orders';
import { choosePlan, onwardLoads, type Placed, type PlanChoice, type Unit3D } from '@/kernel/pack3d';
import { LOC } from '@/kernel/ref';
import { LoadScene } from './load3d/scene';
import { tokenColor, useTokenColors } from './pagecolour';
import { cx } from './bits';
import { useProductMaster } from './usePacks';

const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const m = (v: number) => `${v.toFixed(2)} m`;
/** Series colours (status colours stay for status). */
const SERIES = ['#257de0', '#f47230', '#7b61c9', '#2aa7a0', '#9a8f3a', '#c2477e'];

export function Load3DPanel({ orders, equipment, stopOrder }: { orders: OrderState[]; equipment: Equipment; stopOrder?: string[] }) {
  const master = useProductMaster();
  const choice = useMemo(() => choosePlan(orders, equipment, stopOrder, master), [orders, equipment, stopOrder, master]);
  const d3 = choice.d3;
  const [unitIx, setUnitIx] = useState(0);
  const u = d3.units[Math.min(unitIx, d3.units.length - 1)];
  if (!d3.units.length)
    return (
      <section aria-label="3D loading plan" className="mt-3 rounded-[5px] border border-line bg-raise p-3 text-[12.5px]">
        <h3 className="text-[13px] font-semibold">3D loading plan</h3>
        <p className="mt-1 text-muted">{choice.why}</p>
      </section>
    );
  return (
    <section aria-label="3D loading plan" data-testid="load-3d" className="mt-3 space-y-2 rounded-[5px] border border-line bg-raise p-3 text-[12.5px]">
      <h3 className="text-[13px] font-semibold">3D loading plan</h3>
      <Compare c={choice} />
      {d3.checks.some((c) => c.level !== 'ok') && (
        <ul className="space-y-0.5" aria-label="Warnings on the 3D plan">
          {d3.checks
            .filter((c) => c.level !== 'ok')
            .map((c, i) => (
              <li key={i} className={c.level === 'stop' ? 'text-red' : 'text-amber'}>
                {c.level === 'warn' ? '!' : '✕'} {c.text}
              </li>
            ))}
        </ul>
      )}
      {d3.units.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Unit to show">
          {d3.units.map((x, i) => (
            <button key={x.index} onClick={() => setUnitIx(i)} aria-pressed={u === x} className={cx('rounded-[4px] border border-line px-2 py-0.5', u === x ? 'bg-sel' : 'hover:bg-hover')}>
              {x.spec.type} {x.index}
            </button>
          ))}
        </div>
      )}
      {u && <UnitView key={`${u.spec.type}-${u.index}-${u.boxes.length}`} u={u} c={choice} />}
      <p className="text-[11.5px] text-faint">
        Handling rules for the demo SKUs (this side up, fragile, no stacking) are sample figures, like the package sizes. {stopOrder?.length ? 'Delivery stops follow the approved trip.' : 'Delivery stops are taken in order of the earliest required date.'} Securing below follows the column plan.
      </p>
    </section>
  );
}

function Compare({ c }: { c: PlanChoice }) {
  const units = (n: number) => `${n} unit${n === 1 ? '' : 's'}`;
  return (
    <div>
      <table className="tnum text-[12.5px]" aria-label="3D plan against the column plan">
        <thead>
          <tr className="text-left text-muted">
            <th className="pr-4 font-normal">Plan</th>
            <th className="pr-4 font-normal">Units</th>
            <th className="pr-4 font-normal">Volume used</th>
            <th className="pr-4 font-normal">Floor used</th>
          </tr>
        </thead>
        <tbody>
          <tr className={cx(c.use === '3d' && 'font-medium')}>
            <td className="pr-4">3D, with handling rules</td>
            <td className="pr-4">{units(c.d3.units.length)}</td>
            <td className="pr-4">{pct(c.fill3d)}</td>
            <td className="pr-4">{c.floor3d.toFixed(1)} m</td>
          </tr>
          <tr className={cx(c.use === 'columns' && 'font-medium')}>
            <td className="pr-4">Columns</td>
            <td className="pr-4">{units(c.columns.units.length)}</td>
            <td className="pr-4">{pct(c.fillColumns)}</td>
            <td className="pr-4">{c.floorColumns.toFixed(1)} m</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-1" data-testid="load-3d-choice">
        {c.use === '3d' ? 'Load by the 3D plan. ' : 'Load by the column plan. '}
        <span className="text-muted">{c.why}</span>
      </p>
    </div>
  );
}

function colourOf(c: PlanChoice, orderIds: string[]) {
  const byStop = c.d3.stops.length > 1;
  return (p: Placed) => SERIES[((byStop ? p.box.stop - 1 : orderIds.indexOf(p.box.orderId)) + SERIES.length) % SERIES.length];
}

function UnitView({ u, c }: { u: Unit3D; c: PlanChoice }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LoadScene | null>(null);
  const legs = useMemo(() => onwardLoads(u), [u]);
  const [step, setStep] = useState(u.boxes.length);
  const [noGl, setNoGl] = useState(false);
  const orderIds = useMemo(() => [...new Set(c.d3.units.flatMap((x) => x.boxes.map((p) => p.box.orderId)))], [c]);
  const colour = colourOf(c, orderIds);
  const byStop = c.d3.stops.length > 1;
  // what the scene draws: the same plan worked out again must not undo the angle the planner turned it to
  const drawn = JSON.stringify([u.spec, u.boxes.map((p) => [p.x, p.y, p.z, p.l, p.w, p.h, p.box.pack.kind, colour(p)])]);
  const lines = useTokenColors(() => ({ line: tokenColor('--line', '#999999'), ink: tokenColor('--ink', '#222222') }));

  useEffect(() => {
    if (!host.current) return;
    try {
      scene.current = new LoadScene(host.current);
      scene.current.setUnit(u, u.boxes.map(colour), lines);
      scene.current.setStep(u.boxes.length);
    } catch {
      setNoGl(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
    // Refresh coordinates even when a revised plan has the same package count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn]);
  useEffect(() => scene.current?.setStep(step), [step, drawn]);
  useEffect(() => scene.current?.setLines(lines), [lines]);

  const cur = u.boxes[step - 1];
  const legend = byStop
    ? c.d3.stops.map((s) => ({ colour: SERIES[(s.n - 1) % SERIES.length], text: `Stop ${s.n}: ${LOC[s.destination]?.name ?? s.destination ?? '–'}` }))
    : orderIds.map((id, i) => ({ colour: SERIES[i % SERIES.length], text: c.d3.units.flatMap((x) => x.boxes).find((p) => p.box.orderId === id)?.box.ref ?? id }));

  const print = () => {
    document.body.classList.add('print-sheet');
    const done = () => {
      document.body.classList.remove('print-sheet');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    try {
      window.print();
    } catch {
      done();
    }
  };

  return (
    <div className="space-y-2">
      <div className="tnum text-muted">
        {legs.length > 0 && <strong>At departure · </strong>}{u.spec.type} {u.index}: {u.boxes.length.toLocaleString('en-IN')} packages · {Math.round(u.kg).toLocaleString('en-IN')} kg · volume {pct(u.fillVol)} · floor {u.floorM.toFixed(1)} of {u.spec.l} m
        {u.checks.map((k, i) => (
          <span key={i} className={cx('ml-3', k.level === 'stop' ? 'text-red' : k.level === 'warn' ? 'text-amber' : '')}>
            {k.text}
          </span>
        ))}
      </div>
      <p className="text-muted">Simulated loading view. Pallet contents are illustrative.</p>
      {noGl ? (
        <p className="text-muted" data-testid="load-3d-nogl">
          This browser cannot draw the 3D view. The loading sheet below lists every package and where it goes.
        </p>
      ) : (
        <div ref={host} className="h-[320px] w-full max-w-[760px] cursor-grab overflow-hidden rounded-[4px] border border-line2" role="img" aria-label={`3D view of ${u.spec.type} ${u.index}: front wall shaded, drag to turn, scroll to zoom`} data-testid="load-3d-view" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          Loading step
          <input type="range" min={1} max={u.boxes.length} value={step} onChange={(e) => setStep(Number(e.target.value))} aria-label="Loading step" className="w-[220px]" />
        </label>
        <span className="tnum" data-testid="load-3d-step">
          {step} of {u.boxes.length}
        </span>
        <button className="rounded-[4px] border border-line px-2 py-0.5 hover:bg-hover" onClick={() => setStep(Math.max(1, step - 1))} disabled={step <= 1}>
          Back
        </button>
        <button className="rounded-[4px] border border-line px-2 py-0.5 hover:bg-hover" onClick={() => setStep(Math.min(u.boxes.length, step + 1))} disabled={step >= u.boxes.length}>
          Next
        </button>
        <button className="rounded-[4px] border border-line px-2 py-0.5 hover:bg-hover" onClick={print}>
          Print loading sheet
        </button>
      </div>
      {cur && (
        <p data-testid="load-3d-current">
          Step {cur.step}: {cur.box.description} ({cur.box.ref}), {cur.turned}, {m(cur.x)} from the front, {m(cur.y)} from the left, {cur.z > 0.005 ? `on top at ${m(cur.z)}` : 'on the floor'}
          {cur.box.handling.fragile ? ', fragile' : ''}
          {cur.box.handling.noStack ? ', nothing on top' : ''}.
        </p>
      )}
      <div className="flex flex-wrap gap-3 text-[12px] text-muted">
        {legend.map((l) => (
          <span key={l.text} className="flex items-center gap-1">
            <svg width="10" height="10" aria-hidden>
              <rect width="10" height="10" fill={l.colour} />
            </svg>
            {l.text}
          </span>
        ))}
      </div>
      {legs.length > 0 && (
        <section aria-label="Balance after deliveries" className="space-y-2 rounded border border-line p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-medium">Balance after deliveries</h4>
            <button className="rounded border border-line px-2 py-1 hover:bg-hover" onClick={() => setStep(u.boxes.length)}>
              Show full load
            </button>
          </div>
          <p className="text-muted">Simulated in planned stop order. Packages stay in place. Check actual limits and securing before moving.</p>
          {legs.map(leg => (
            <div key={leg.stop} className="border-t border-line2 pt-2">
              <button
                className={cx('rounded border border-line px-2 py-1', step === leg.step ? 'bg-sel' : 'hover:bg-hover')}
                aria-pressed={step === leg.step}
                onClick={() => setStep(leg.step)}
              >
                After stop {leg.stop} · show {leg.step} {leg.step === 1 ? 'package' : 'packages'} remaining
              </button>
              <span className="ml-2">Next stop {leg.next} · centre of gravity {m(leg.cogX)} from the front, {m(leg.cogY)} from the left</span>
              <ul className="mt-1">
                {leg.checks.map((check, i) => (
                  <li key={i} className={check.level === 'stop' ? 'text-red' : check.level === 'warn' ? 'text-amber' : ''}>
                    {check.level === 'stop' ? 'Over limit · ' : check.level === 'warn' ? 'Review · ' : ''}{check.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      <Sheet u={u} step={step} byStop={byStop} c={c} />
    </div>
  );
}

function Sheet({ u, step, byStop, c }: { u: Unit3D; step: number; byStop: boolean; c: PlanChoice }) {
  return (
    <div data-print-sheet className="max-h-[320px] overflow-auto rounded-[4px] border border-line2" data-testid="loading-sheet">
      <div className="hidden px-2 pt-2 text-[13px] font-semibold print:block">
        Loading sheet: {u.spec.type} {u.index}, {u.boxes.length} packages, {Math.round(u.kg).toLocaleString('en-IN')} kg. Front wall first. {u.shiftM > 0 ? `Start ${u.shiftM.toFixed(1)} m from the front and brace the gap.` : ''} Sample package sizes and handling rules.
      </div>
      <table className="tnum w-full text-[12px]" aria-label="Loading sheet">
        <thead className="sticky top-0 bg-raise text-left text-muted">
          <tr>
            <th className="px-2 py-1 font-normal">Step</th>
            {byStop && <th className="px-2 py-1 font-normal">Stop</th>}
            <th className="px-2 py-1 font-normal">Order</th>
            <th className="px-2 py-1 font-normal">Package</th>
            <th className="px-2 py-1 font-normal">Turn</th>
            <th className="px-2 py-1 font-normal">From front</th>
            <th className="px-2 py-1 font-normal">From left</th>
            <th className="px-2 py-1 font-normal">Height</th>
            <th className="px-2 py-1 font-normal">Handling</th>
          </tr>
        </thead>
        <tbody>
          {u.boxes.map((p) => (
            <tr key={p.box.id} className={cx('border-t border-line2', p.step === step && 'bg-sel', p.step > step && 'text-faint')}>
              <td className="px-2 py-0.5">{p.step}</td>
              {byStop && <td className="px-2 py-0.5">{p.box.stop}: {LOC[c.d3.stops[p.box.stop - 1]?.destination]?.name ?? '–'}</td>}
              <td className="px-2 py-0.5">{p.box.ref}</td>
              <td className="px-2 py-0.5">
                {p.box.description} <span className="text-muted">({p.box.pack.kind}, {Math.round(p.box.kg)} kg)</span>
              </td>
              <td className="px-2 py-0.5">{p.turned}</td>
              <td className="px-2 py-0.5">{m(p.x)}</td>
              <td className="px-2 py-0.5">{m(p.y)}</td>
              <td className="px-2 py-0.5">{p.z > 0.005 ? m(p.z) : 'floor'}</td>
              <td className="px-2 py-0.5">{[p.box.handling.thisSideUp && 'this side up', p.box.handling.fragile && 'fragile', p.box.handling.noStack && 'nothing on top'].filter(Boolean).join(', ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
