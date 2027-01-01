// Twin → Network design (#181): the layout of gateways and DCs, and the route each flow takes, with the lowest
// yearly cost within service and carbon limits, beside today's. Reads kernel/netdesign.ts; writes nothing and
// changes nothing in the live network. Cost is internal.
import { useProductMaster } from './usePacks';
import { densityOf } from '@/kernel/product';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { buildProblem, filterFlows, FIXED_INR, search, type FlowQueue, type Layout } from '@/kernel/netdesign';
import { Def } from './Explore';
import { Btn, cx, Empty, PageHead } from './bits';
import { FirstData } from './FirstData';
import { runTask } from '@/kernel/workers';
import { SOLVER, type NetworkOptimum } from '@/kernel/optimise';

const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const tonnes = (kg: number) => `${(kg / 1000).toLocaleString('en-IN', { maximumFractionDigits: 0 })} t`;
const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink';

export function NetDesign() {
  const k = useKernel();
  const [windowD, setWindowD] = useState(56);
  const [minOnTime, setMinOnTime] = useState(0.85);
  const [allow, setAllow] = useState<number | null>(0.05);
  const master = useProductMaster();
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const live = useMemo(
    () =>
      buildProblem(ships, Date.now(), {
        windowD,
        minOnTime,
        co2Allowance: allow,
        densityOf: (s) => densityOf(master, s.plan.lines),
      }),
    [ships, windowD, minOnTime, allow, master],
  );
  // The exact optimum (#313), solved with HiGHS in a background worker when asked for. A proof is about one problem, and
  // `live` is rebuilt at every shipment event, so the problem is held from the click until a setting changes: the
  // proof stays on screen, and the figures beside it are the ones it was proven for (#879).
  const settings = `${k.workspace}|${windowD}|${minOnTime}|${allow}`;
  const [held, setHeld] = useState<{ settings: string; built: typeof live; at: number; exact: NetworkOptimum | null } | null>(null);
  const [solveErr, setSolveErr] = useState<string | null>(null);
  useEffect(() => {
    setHeld(null);
    setSolveErr(null);
  }, [settings]);
  const hold = held?.settings === settings ? held : null;
  const built = hold?.built ?? live;
  const exact = hold?.exact ?? null;
  const solving = !!hold && !hold.exact;
  const res = useMemo(() => search(built.problem, 3), [built]);
  const [pick, setPick] = useState(0);
  const [queue, setQueue] = useState<FlowQueue>('all');
  const current = useRef<typeof live | null>(null);
  current.current = hold?.built ?? null;
  const prove = () => {
    const best = (built === live ? res : search(live.problem, 3)).best[0]?.costInr ?? null;
    setSolveErr(null);
    setHeld({ settings, built: live, at: Date.now(), exact: null });
    // an answer for a problem no longer held (a setting changed meanwhile) is dropped
    runTask('optimiseNetwork', live.problem, best)
      .then((r) => setHeld((h) => (h?.built === live ? { ...h, exact: r } : h)))
      .catch((e) => {
        if (current.current !== live) return;
        setHeld(null);
        setSolveErr(`The solver could not run here (${(e as Error).message}); the search's options stand.`);
      });
  };
  const p = built.problem;
  const dc = OTHER_DEFINITIONS.designCost;
  const dt = OTHER_DEFINITIONS.designOnTime;
  const dco = OTHER_DEFINITIONS.designCo2;
  const opt = exact?.exact.layout;
  const sameAsOption = (l: Layout) => !!opt && Math.abs(l.costInr - opt.costInr) <= 1;
  const cols: { name: string; l: Layout }[] = [
    { name: 'Today', l: res.current },
    ...res.best.filter((l) => !(l.key === res.current.key && l.moved.length === 0)).map((l, i) => ({ name: `Option ${i + 1}${sameAsOption(l) && exact?.exact.status === 'optimal' ? ' (proven cheapest)' : ''}`, l })),
  ];
  if (opt && !cols.some((c) => sameAsOption(c.l))) cols.push({ name: exact!.exact.status === 'optimal' ? 'Optimum (HiGHS)' : 'Solver’s best (HiGHS)', l: opt });
  const chosen = cols[Math.min(pick, cols.length - 1)];
  const shownFlows = filterFlows(p.flows, chosen.l.choice, queue);
  const fac = (id: string) => p.facilities.find((f) => f.id === id)?.name ?? id;
  const closed = (l: Layout) => res.current.open.filter((x) => !l.open.includes(x));
  const opened = (l: Layout) => l.open.filter((x) => !res.current.open.includes(x));
  return (
    <div className="text-body" aria-label="Network design" data-testid="netdesign">
      <PageHead
        title="Network design"
        sub={
          <>
            <div className="max-w-[90ch]">
              The layout of gateways and DCs, and the route each flow takes, with the lowest yearly cost within the service and carbon limits. Costs are estimates from the sample rate catalogue and sample fixed costs, for internal use only. Nothing here changes the live network: a person compares and decides.
            </div>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the flows and transit times behind these figures are simulated.</div>}
          </>
        }
      />
      <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-3 text-muted">
        <label className="flex items-center gap-1.5">
          Flows from
          <select className={sel} aria-label="Window" value={windowD} onChange={(e) => setWindowD(Number(e.target.value))}>
            {[28, 56, 91, 182].map((d) => (
              <option key={d} value={d}>
                last {d} days
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Each flow on time at least
          <select className={sel} aria-label="Service limit" value={minOnTime} onChange={(e) => setMinOnTime(Number(e.target.value))}>
            {[0.8, 0.85, 0.9, 0.95].map((v) => (
              <option key={v} value={v}>
                {pct(v)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Carbon
          <select className={sel} aria-label="Carbon limit" value={allow == null ? 'none' : String(allow)} onChange={(e) => setAllow(e.target.value === 'none' ? null : Number(e.target.value))}>
            <option value="0">no more than today</option>
            <option value="0.05">up to 5% over today</option>
            <option value="0.1">up to 10% over today</option>
            <option value="none">no limit</option>
          </select>
        </label>
      </div>
      {!p.flows.length ? (
        <Empty title="No shipments in this window">Network design works from the flows shipped in the window. <FirstData practice="Widen the window, or let the simulator run." widen="Widen the window" /></Empty>
      ) : (
        <>
          <p className={cx(res.better ? 'text-ok' : 'text-muted')} data-testid="netdesign-verdict">
            {res.better
              ? `A cheaper layout exists: ${inr(res.current.costInr - res.best[0].costInr)} a year less than today, within the limits.`
              : res.current.feasible
                ? 'Today’s layout is the cheapest found within these limits.'
                : res.best.length
                  ? 'Today’s layout breaks the carbon limit; the options below keep to it.'
                  : 'No layout keeps to these limits.'}{' '}
            {res.evaluated} layouts tried.
          </p>
          <div className="flex flex-wrap items-center gap-3" aria-label="Exact optimum">
            <Btn busy={!!solving} disabled={solving} onClick={prove}>
              {solving ? 'Solving…' : 'Prove the cheapest layout'}
            </Btn>
            <span className="text-[11.5px] text-muted">
              Solves the same choice exactly with the {SOLVER.name} solver ({SOLVER.licence}): every layout and route under the same limits, so the answer is the cheapest there is, not only the best found.
            </span>
          </div>
          {solveErr && <p className="text-red">{solveErr}</p>}
          {exact && (
            <div className="space-y-1" data-testid="netdesign-exact">
              <p className={cx(exact.exact.status === 'optimal' ? 'text-ink' : 'text-amber')}>
                {exact.exact.status === 'infeasible'
                  ? 'The solver confirms no layout keeps to these limits.'
                  : exact.exact.status === 'optimal'
                    ? exact.gap != null && exact.gap > 0.0005
                      ? `The cheapest layout is ${inr(exact.exact.layout!.costInr)} a year: the search's best was ${(exact.gap * 100).toFixed(1)}% above it.`
                      : `Proven: the search's best is the cheapest layout there is (${inr(exact.exact.layout!.costInr)} a year).`
                    : (exact.exact.note ?? 'The solver stopped without an answer.')}{' '}
                <span className="text-muted">
                  Solved in {exact.exact.seconds.toFixed(1)} s. Shipments as of {new Date(hold!.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}; prove again to use newer ones.
                </span>
              </p>
              {exact.relaxations.length > 0 && exact.exact.layout && (
                <table className="tnum" aria-label="What each limit costs">
                  <thead className="text-left text-[11.5px] text-muted">
                    <tr className="border-b border-line">
                      <th className="py-1 pr-6 font-normal">If the limit were relaxed</th>
                      <th className="pr-6 text-right font-normal">Cheapest layout</th>
                      <th className="text-right font-normal">Saving a year</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exact.relaxations.map((r) => (
                      <tr key={r.what} className="border-b border-line2">
                        <td className="py-1 pr-6">{r.what}</td>
                        <td className="pr-6 text-right">{r.costInr == null ? 'no answer' : inr(r.costInr)}</td>
                        <td className="text-right">{r.savingInr == null ? '—' : r.savingInr < 1 ? 'none: this limit is not what holds the cost up' : inr(r.savingInr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="border-collapse" aria-label="Layouts side by side">
              <thead className="text-left text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-1 pr-6 font-normal" />
                  {cols.map((c, i) => (
                    <th key={c.name} className="pr-6 text-right font-normal">
                      <button className={cx('underline-offset-2', i === pick ? 'font-medium text-ink underline' : 'hover:underline')} aria-pressed={i === pick} onClick={() => setPick(i)}>
                        {c.name}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      Yearly cost (internal) <Def name={dc.name} text={dc.definition} />
                    </span>
                  }
                  cells={cols.map((c) => `${inr(c.l.costInr)} (${inr(c.l.costLo)} to ${inr(c.l.costHi)})`)}
                />
                <Row label="Fixed, facilities (sample)" cells={cols.map((c) => inr(c.l.fixedInr))} muted />
                <Row label="Freight" cells={cols.map((c) => inr(c.l.transportInr))} muted />
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      On time, estimate <Def name={dt.name} text={dt.definition} />
                    </span>
                  }
                  cells={cols.map((c) => pct(c.l.onTime))}
                />
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      CO2e a year, estimate <Def name={dco.name} text={dco.definition} />
                    </span>
                  }
                  cells={cols.map((c) => tonnes(c.l.co2Kg))}
                />
                <Row label="Closed against today" cells={cols.map((c) => closed(c.l).map(fac).join(', ') || '—')} muted />
                <Row label="Opened against today" cells={cols.map((c) => opened(c.l).map(fac).join(', ') || '—')} muted />
                <Row label="Flows on a new route" cells={cols.map((c) => String(c.l.moved.length))} muted />
              </tbody>
            </table>
          </div>
          <section aria-label="Routes in the chosen layout">
            <h3 className="mb-1 font-medium">{chosen.name}: route of each flow</h3>
            <div className="mb-1 flex flex-wrap items-center gap-1">
              {(
                [
                  ['moved', 'New route', 'Queue: flows on a new route in the chosen layout'],
                  ['same', 'Same route', 'Queue: flows keeping today’s route in the chosen layout'],
                  ['planned', 'Planned leg', 'Queue: flows with a leg planned from distance'],
                  ['all', 'All flows', 'Queue: every flow in the chosen layout'],
                ] as const
              ).map(([v, label, aria]) => (
                <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted">
                {shownFlows.length} of {p.flows.length} shown
              </span>
            </div>
            {shownFlows.length === 0 && <p className="mb-1 text-muted">No flow in this queue.</p>}
            <div className="overflow-x-auto">
              <table className="w-full max-w-[1200px] border-collapse" aria-label="Flows and routes">
                <thead className="text-left text-[11.5px] text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1 pr-4 font-normal">Flow</th>
                    <th className="pr-4 text-right font-normal">Shipments a year</th>
                    <th className="pr-4 font-normal">Route</th>
                    <th className="pr-4 text-right font-normal">Cost a shipment</th>
                    <th className="pr-4 text-right font-normal">Transit, median (10th–90th)</th>
                    <th className="pr-4 text-right font-normal">Target</th>
                  </tr>
                </thead>
                <tbody>
                  {shownFlows.map((f) => {
                    const r = f.routes.find((x) => x.id === chosen.l.choice[f.id]);
                    const moved = r && r.id !== f.current;
                    return (
                      <tr key={f.id} className="border-b border-line2 align-top">
                        <td className="py-1 pr-4">{f.label}</td>
                        <td className="tnum pr-4 text-right">
                          {Math.round(f.perYear)}{' '}
                          <span className="text-muted">
                            ({Math.round(f.perYearLo)}–{Math.round(f.perYearHi)})
                          </span>
                        </td>
                        <td className={cx('pr-4', moved && 'font-medium')}>
                          {r ? r.label : '—'}
                          {moved && <span className="ml-1.5 rounded-[3px] bg-amberbg px-1 text-[11px]">new route</span>}
                          {r?.legs.some((l) => l.basis === 'planned') && <span className="block text-[11.5px] text-muted">A leg with no delivered history: transit planned from distance</span>}
                        </td>
                        <td className="tnum pr-4 text-right">{r ? inr(r.costInr) : '—'}</td>
                        <td className="tnum pr-4 text-right">{r ? `${r.p50.toFixed(1)} d (${r.p10.toFixed(1)}–${r.p90.toFixed(1)})` : '—'}</td>
                        <td className="tnum whitespace-nowrap pr-4 text-right">{f.targetDays.toFixed(1)} d</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <ul className="list-disc pl-4 text-[12px] text-muted" aria-label="Assumptions">
            <li>
              Candidates are India’s sea ports, airports and DCs on file. Fixed cost of keeping one open a year (sample figures): port {inr(FIXED_INR.port)}, airport {inr(FIXED_INR.airport)}, DC {inr(FIXED_INR.dc)}.
            </li>
            <li>Shipments a year are the window’s count scaled to a year; the range is the 10th to 90th percentile of its weeks.</li>
            <li>Each leg is priced at the cheapest carrier in the sample rate catalogue for a typical shipment of the flow, at 250 kg a cbm where no volume is on file.</li>
            <li>Transit comes from delivered legs, the same evidence the twin learns from. A route adds its legs’ percentiles and half a day per handover, which widens the range on purpose.</li>
            <li>A flow’s target is today’s route’s 90th percentile transit, so today’s route is on time 90% of the time by definition.</li>
            {built.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      )}
      </div>
    </div>
  );
}

function Row({ label, cells, muted }: { label: React.ReactNode; cells: string[]; muted?: boolean }) {
  return (
    <tr className="border-b border-line2 align-top">
      <td className={cx('py-1 pr-6', muted && 'text-muted')}>{label}</td>
      {cells.map((c, i) => (
        <td key={i} className={cx('tnum max-w-[240px] pr-6 text-right', muted && 'text-muted')}>
          {c}
        </td>
      ))}
    </tr>
  );
}
