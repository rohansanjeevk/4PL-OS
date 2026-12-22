// A recovery plan's options as a decision (#1080): each path is a set of moves the trade-off picked (kernel/frontier.ts)
// and ran through the twin. Its total cost is a range on one axis, beside the chance of arriving on time; moving an
// assumption moves every path at once and says where the answer would change. Choosing a path only records a revised
// plan (#244): approving it is the plan's own step, as before.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { PlanState } from '@/kernel/ops';
import { fitSteps, runTwin, type Mods } from '@/kernel/twin';
import { frontier, revisedPlan, type FrontierPoint } from '@/kernel/frontier';
import { AS_PRICED, cheapestPath, flips, LIMITS, mainPaths, pathView, type Assumptions } from '@/kernel/planpaths';
import { LEVER } from '@/kernel/mitigate';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Btn, cx } from './bits';

const H_MS = 3600_000;
const inr = (v: number) => (Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (p: number) => `${Math.round(p * 100)}%`;
const times = (v: number) => `${v.toFixed(1)}×`;
const ASK: { key: keyof Assumptions; label: string; show: (v: number) => string; what: string }[] = [
  { key: 'late', label: 'What lateness costs', show: times, what: 'the terms and flat figures used' },
  { key: 'moves', label: 'What the moves cost', show: times, what: 'the assumed prices' },
  { key: 'works', label: 'Chance the moves come off', show: pct, what: 'if not, they are paid for and change nothing' },
];

export function OpsPaths({ plan }: { plan: PlanState }) {
  const k = useKernel();
  const [pts, setPts] = useState<FrontierPoint[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const [a, setA] = useState<Assumptions>(AS_PRICED);
  const [all, setAll] = useState(false);
  const [asTable, setAsTable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const build = () => {
    setBusy(true);
    setMsg(null);
    timer.current = setTimeout(() => {
      try {
        const net = k.radarSource === 'network' && k.panel ? k.panel.ships : [];
        const now = Date.now();
        const model = fitSteps([...net, ...k.shipments.values(), ...k.archived.values()], now);
        const ships = plan.perShip.map((x) => k.shipments.get(x.sid)).filter((x): x is NonNullable<typeof x> => !!x);
        const byId = new Map((plan.candidates ?? []).map((c) => [c.id, c]));
        const incidents = k.radar?.incidents ?? [];
        const run = (ids: string[]) => {
          const mods: Mods = new Map();
          for (const id of ids) {
            const m = byId.get(id);
            if (m) mods.set(m.sid, [...(mods.get(m.sid) ?? []), { kind: m.kind, legSeq: m.legSeq }]);
          }
          const fc = runTwin(model, ships, now, null, incidents, 200, k.lateCost, mods, plan.weather?.effects);
          return {
            late: fc.expScen,
            exposure: fc.costScen,
            runs: { late: fc.lateScen, cost: fc.costScenRuns },
            perShip: fc.ships.map((x) => ({ sid: x.sid, ref: x.ref, clientId: x.clientId, plannedEta: x.plannedEta, pBase: +x.base.pLate.toFixed(3), pPlan: +x.scen.pLate.toFixed(3), etaPlan: Math.round(x.plannedEta + x.scen.p50 * H_MS) })),
          };
        };
        const out = frontier(plan, run);
        setPts(out);
        setPick(out.findIndex((p) => p.chosen));
      } catch (e) {
        setMsg((e as Error).message);
      } finally {
        setBusy(false);
      }
    }, 20);
  };

  // a plan still to be decided is compared at once; one already decided only when asked
  useEffect(() => {
    if (!plan.decided) build();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ships = pts?.[0]?.perShip?.length ?? plan.forecast.ships;
  const shown = useMemo(() => (pts ? (all ? pts : mainPaths(pts)) : []), [pts, all]);
  const views = useMemo(() => new Map((pts ?? []).map((p) => [p, { now: pathView(p, pts![0], ships, a), was: pathView(p, pts![0], ships, AS_PRICED) }])), [pts, ships, a]);
  const best = useMemo(() => (shown.length ? cheapestPath(shown, a) : null), [shown, a]);
  const moved = ASK.some((q) => a[q.key] !== AS_PRICED[q.key]);
  const max = Math.max(1, ...shown.map((p) => views.get(p)!.now.hi), ...shown.map((p) => views.get(p)!.was.hi));
  const x = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const sel = pts && pick != null && pick >= 0 ? pts[pick] : null;
  const names = useMemo(() => new Map((pts ?? []).map((p) => [p, nameOf(p, pts!)])), [pts]);
  const cand = useMemo(() => new Map((plan.candidates ?? plan.actions).map((c) => [c.id, c])), [plan]);
  const move = (id: string) => {
    const c = cand.get(id);
    return c ? `${LEVER[c.kind].label} for ${c.ref}` : id;
  };

  const own = pts?.find((p) => p.chosen);
  const gap = best && own?.within ? views.get(own)!.now.mid - views.get(best)!.now.mid : 0;
  const on = moved ? ' on these assumptions' : '';
  // a gap this small would not change a decision, so the headline does not make one of it
  const level = !!best && best !== own && !!own?.within && gap < 0.03 * views.get(best)!.now.mid;
  const next = Math.min(...shown.filter((p) => p !== best && p.within).map((p) => views.get(p)!.now.mid));
  const lead = best && Number.isFinite(next) ? `, by ${inr(next - views.get(best)!.now.mid)}${moved ? ',' : ''}` : '';
  const headline = !best ? 'Which path to take' : level ? `The room’s plan is within ${inr(Math.ceil(gap / 100) * 100)} of the lowest cost${on}` : `${best === own && best.ids.length ? 'The room’s plan' : best.ids.length ? `The ${names.get(best)}` : 'Doing nothing'} costs least${lead}${on}`;

  const use = async () => {
    if (!sel) return;
    setSaving(true);
    try {
      const r = revisedPlan(plan, sel, k.me, Date.now());
      await k.savePlan(r);
      setMsg(`Recorded as ${r.ref}. Approve it in the plan list as usual.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-card border border-line bg-raise p-4 shadow-rest" aria-label="Trade-off">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-section font-semibold">{headline}</h3>
          <p className="mt-0.5 text-small text-muted" title={OTHER_DEFINITIONS.planPaths.definition}>
            {pts ? 'Moves plus the cost of lateness: the mean, and where 8 in 10 of 200 simulated futures land. Estimates.' : 'Compares doing nothing, this plan and other budgets: total cost with its range, and the chance of arriving on time.'}
          </p>
        </div>
        {!pts && (
          <Btn busy={!!busy} kind="line" disabled={busy} onClick={build}>
            {busy ? 'Running the twin…' : 'Show the trade-off'}
          </Btn>
        )}
      </div>

      {pts && !asTable && (
        <div className="mt-3" role="radiogroup" aria-label="Paths by total cost and chance of arriving on time" onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const i = shown.findIndex((p) => p === sel);
          const to = (i + step + shown.length) % shown.length;
          setPick(pts.indexOf(shown[to]));
          (e.currentTarget.querySelectorAll('[role="radio"]')[to] as HTMLElement)?.focus();
        }}>
          {shown.map((p, i) => {
            const v = views.get(p)!;
            const on = p === sel;
            return (
              <button
                key={p.ids.join() || 'none'}
                role="radio"
                aria-checked={on}
                tabIndex={on || (!shown.includes(sel!) && i === 0) ? 0 : -1}
                onClick={() => setPick(pts.indexOf(p))}
                aria-label={`${names.get(p)}: total ${inr(v.now.mid)}, range ${inr(v.now.lo)} to ${inr(v.now.hi)}, ${pct(v.now.onTime)} on time${p.within ? '' : ', over the budget'}`}
                className={cx('-mx-2 block w-[calc(100%+16px)] rounded-control px-2 py-2 text-left', on ? 'bg-sel' : 'hover:bg-hover')}
              >
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 truncate text-body font-medium">{names.get(p)}</span>
                  {p === best && <span className="whitespace-nowrap text-label font-medium text-ok">lowest cost</span>}
                  {!p.within && <span className="whitespace-nowrap text-label font-medium text-amber">over budget</span>}
                  <span className="tnum ml-auto whitespace-nowrap text-body font-semibold">
                    {pct(v.now.onTime)} <span className="text-small font-normal text-muted">on time</span>
                  </span>
                </span>
                <span className="relative mt-1.5 block h-[14px]" aria-hidden="true">
                  <i className="absolute inset-x-0 top-[6.5px] h-px bg-line" />
                  <i className={cx('absolute top-[3px] h-2 rounded-full transition-[left,width] duration-300', p.within ? 'opacity-35' : 'opacity-20')} style={{ left: x(v.now.lo), width: `calc(${x(v.now.hi)} - ${x(v.now.lo)})`, minWidth: 3, background: 'var(--s1)' }} />
                  {v.now.moves > 0 && <i className="absolute left-0 top-[5px] h-1 transition-[width] duration-300" style={{ width: x(v.now.moves), background: 'var(--s2)' }} />}
                  {moved && <i className="absolute top-0 h-[14px] w-px" style={{ left: x(v.was.mid), background: 'var(--muted)' }} />}
                  <i className="absolute top-[1px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-raise transition-[left] duration-300" style={{ left: x(v.now.mid), background: 'var(--s1)' }} />
                </span>
                <span className="tnum mt-0.5 flex gap-2 text-small text-muted">
                  <span>
                    {inr(v.now.mid)}, likely {inr(v.now.lo)} to {inr(v.now.hi)}
                  </span>
                </span>
              </button>
            );
          })}
          <div className="tnum flex justify-between text-small text-muted" aria-hidden="true">
            <span>₹0</span>
            <span>{inr(max)}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-full" style={{ background: 'var(--s1)' }} /> total, with its range
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-1 w-3" style={{ background: 'var(--s2)' }} /> of it, the moves
            </span>
            {moved && (
              <span className="flex items-center gap-1.5">
                <i className="h-3 w-px bg-muted" /> as priced
              </span>
            )}
          </div>
        </div>
      )}

      {pts && asTable && (
        <div className="mt-3 overflow-x-auto">
          <table className="tnum w-full text-small" aria-label="Paths, the same figures in rows">
            <thead className="text-muted">
              <tr>
                <th className="py-1 text-left">Path</th>
                <th className="text-right">Moves cost</th>
                <th className="text-right">Total, range</th>
                <th className="text-right">On time</th>
                <th className="text-right">Late of {ships}</th>
              </tr>
            </thead>
            <tbody>
              {pts.map((p) => {
                const v = views.get(p)!.now;
                return (
                  <tr key={p.ids.join() || 'none'} className="border-t border-line2 align-top">
                    <td className="py-1">
                      {names.get(p)}
                      {!p.within && <span className="block text-label text-amber">over budget</span>}
                    </td>
                    <td className="text-right">{inr(v.moves)}</td>
                    <td className="text-right">
                      {inr(v.mid)}
                      <span className="block text-label text-muted">
                        {inr(v.lo)} to {inr(v.hi)}
                      </span>
                    </td>
                    <td className="text-right">{pct(v.onTime)}</td>
                    <td className="text-right">
                      {v.late.toFixed(1)}
                      <span className="block text-label text-muted">
                        {v.lateLo} to {v.lateHi}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pts && (
        <div className="mt-1.5 flex gap-4 text-small">
          {!asTable && pts.length > mainPaths(pts).length && (
            <button className="text-ink underline" onClick={() => setAll((v) => !v)}>
              {all ? 'Show the main paths' : `Show all ${pts.length} paths`}
            </button>
          )}
          <button className="text-ink underline" onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'Show the chart' : 'Show as a table'}
          </button>
        </div>
      )}

      {sel && (
        <div className="tnum mt-3 border-t border-line2 pt-3 text-small" data-testid="frontier-pick">
          <div className="text-body">
            <b>
              {sel.ids.length} {sel.ids.length === 1 ? 'move' : 'moves'} for {inr(views.get(sel)!.now.moves)}
            </b>
            : late deliveries {views.get(pts![0])!.now.late.toFixed(1)} → {views.get(sel)!.now.late.toFixed(1)} of {ships}
            {sel.chosen ? ' · this is the room’s plan' : ''}
          </div>
          {!sel.chosen && <Difference sel={sel} own={pts!.find((p) => p.chosen)} move={move} />}
          {!sel.within && <div className="mt-1 text-amber">Over this incident’s budget of {inr(plan.budgetInr)}: raise the budget under Autonomy and convene again to use it.</div>}
          {sel.within && !sel.chosen && !plan.decided && (
            <div className="mt-2">
              <Btn kind="line" disabled={!k.canWrite || saving} onClick={use}>
                Use this plan instead
              </Btn>
            </div>
          )}
        </div>
      )}

      {pts && (
        <div className="mt-3 border-t border-line2 pt-3" role="group" aria-label="What if an assumption is wrong">
          <div className="flex items-baseline">
            <h4 className="text-body font-semibold">If an assumption is wrong</h4>
            {moved && (
              <button className="ml-auto text-small text-ink underline" onClick={() => setA(AS_PRICED)}>
                Back to as priced
              </button>
            )}
          </div>
          <div className="mt-2 space-y-3">
            {ASK.map((q) => (
              <Assume key={q.key} q={q} a={a} set={(v) => setA((o) => ({ ...o, [q.key]: v }))} pts={shown} names={names} />
            ))}
          </div>
          <p className="mt-3 text-small text-muted">The same futures are rescaled, so the moves in each path stay as they are. Lowest cost is among the paths shown that are within the budget.</p>
        </div>
      )}
      {msg && (
        <div className="mt-2 text-small text-ai" role="status">
          {msg}
        </div>
      )}
    </section>
  );
}

function nameOf(p: FrontierPoint, pts: FrontierPoint[]): string {
  if (!p.ids.length) return p.chosen ? 'Do nothing (the room’s plan)' : 'Do nothing';
  if (p.chosen) return 'The room’s plan';
  const same = pts.filter((q) => q.ids.length === p.ids.length && !q.chosen).length > 1;
  return `${p.ids.length}-move path${same ? ` at ${inr(p.cost)}` : ''}`;
}

/** What this path does that the room's plan does not, and the other way round. */
function Difference({ sel, own, move }: { sel: FrontierPoint; own?: FrontierPoint; move: (id: string) => string }) {
  if (!own) return null;
  const adds = sel.ids.filter((id) => !own.ids.includes(id));
  const drops = own.ids.filter((id) => !sel.ids.includes(id));
  const list = (ids: string[]) => ids.slice(0, 4).map(move).join('; ') + (ids.length > 4 ? ` and ${ids.length - 4} more` : '');
  return (
    <div className="mt-1 space-y-0.5 text-muted">
      {adds.length > 0 && <div>Adds to the room’s plan: {list(adds)}</div>}
      {drops.length > 0 && <div>Leaves out: {list(drops)}</div>}
    </div>
  );
}

/** One assumption: a slider whose track marks where the lowest-cost path would change, and the nearest change in words. */
function Assume({ q, a, set, pts, names }: { q: (typeof ASK)[number]; a: Assumptions; set: (v: number) => void; pts: FrontierPoint[]; names: Map<FrontierPoint, string> }) {
  const { min, max, step } = LIMITS[q.key];
  const v = a[q.key];
  const fl = useMemo(() => flips(pts, a, q.key), [pts, a, q.key]);
  const near = fl.length ? fl.reduce((b, f) => (Math.abs(f.at - v) < Math.abs(b.at - v) ? f : b)) : null;
  const say = (p: FrontierPoint) => (p.ids.length ? (p.chosen ? 'the room’s plan' : `the ${names.get(p)}`) : 'doing nothing');
  return (
    <label className="block text-small">
      <span className="flex items-baseline gap-2">
        <span>{q.label}</span>
        <span className="tnum ml-auto text-body font-semibold">{q.show(v)}</span>
      </span>
      <span className="relative mt-1 block h-5">
        {fl.map((f) => (
          <i key={f.at} className="absolute top-0 h-5 w-px bg-ink" style={{ left: `calc(8px + (100% - 16px) * ${(f.at - min) / (max - min)})` }} aria-hidden="true" />
        ))}
        <input type="range" className="absolute inset-0 m-0 h-5 w-full cursor-pointer" style={{ accentColor: 'var(--s1)' }} min={min} max={max} step={step} value={v} onChange={(e) => set(Number(e.target.value))} aria-valuetext={`${q.show(v)}, ${q.what}`} />
      </span>
      <span className="block text-muted">
        {near ? `Below ${q.show(near.at)} ${say(near.below)} costs least; above it, ${say(near.above)}.` : 'The lowest-cost path stays the same anywhere on this scale.'}
      </span>
    </label>
  );
}
