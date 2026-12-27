import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { lateCostOf } from '@/kernel/lateness';
import { calibrate, DEFAULT_COST, fitSteps, runTwin, type Calibration, type CostModel, type Scenario, type TwinResult } from '@/kernel/twin';
import { computeRadar, ObsIndex } from '@/kernel/radar';
import { sources } from '@/kernel/sources';
import { CLIENT, LOC } from '@/kernel/ref';
import type { Shock } from '@/kernel/world';
import { Btn, cx, rowOpen, Spin } from './bits';
import { openTab, TabRow } from './paths';
import { day } from './format';
import { useDemoCmd } from './demoBus';
import { StressTest } from './StressTest';
import { NetChange } from './NetChange';
import { NetDesign } from './NetDesign';
import { ScenarioRoom } from './ScenarioRoom';
import { FuturesFan, type TwinSnap } from './FuturesFan';

const D = 864e5,
  H = 36e5;
const RUNS = 400;

interface Form {
  kind: Shock['kind'];
  loc: string;
  startD: number;
  days: number;
  sev: 0 | 1 | 2;
}
const KINDS: { kind: Shock['kind']; label: string; places: string[]; mag: [number, number, number] }[] = [
  { kind: 'Port strike', label: 'Port strike', places: ['NLRTM', 'INNSA', 'INMUN', 'INMAA'], mag: [60, 110, 160] },
  { kind: 'Typhoon / storm', label: 'Storm closes a port', places: ['INNSA', 'INMAA', 'INMUN', 'NLRTM'], mag: [35, 60, 90] },
  { kind: 'Customs system outage', label: 'Customs system outage', places: ['INNSA', 'NLRTM', 'FRA', 'JFK', 'INMUN', 'INMAA'], mag: [35, 60, 90] },
  { kind: 'Airport capacity crunch', label: 'Air capacity crunch', places: ['MAA', 'BOM'], mag: [1, 1, 1] },
];
const PRESETS: { label: string; f: Form }[] = [
  { label: 'Rotterdam strike, 5 days from now', f: { kind: 'Port strike', loc: 'NLRTM', startD: 5, days: 5, sev: 1 } },
  { label: 'Nhava Sheva strike, starting now', f: { kind: 'Port strike', loc: 'INNSA', startD: 0, days: 5, sev: 1 } },
  { label: 'Customs outage at Nhava Sheva', f: { kind: 'Customs system outage', loc: 'INNSA', startD: 2, days: 3, sev: 1 } },
  { label: 'Air capacity crunch at Chennai', f: { kind: 'Airport capacity crunch', loc: 'MAA', startD: 0, days: 5, sev: 1 } },
];
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} crore` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (p: number) => `${Math.round(p * 100)}%`;
const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

export function Twin() {
  const k = useKernel();
  const ui = useUi();
  const [form, setForm] = useState<Form>(PRESETS[0].f);
  const [cost, setCost] = useState<CostModel>(DEFAULT_COST);
  const [res, setRes] = useState<TwinResult | null>(null);
  const [snap, setSnap] = useState<TwinSnap | null>(null);
  const [view, setView] = useState<'whatif' | 'stress' | 'scenario' | 'network' | 'design'>('whatif');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(false);
  const own = useMemo(() => [...k.shipments.values()], [k.shipments]);
  const liveN = own.filter((s) => !s.actualDelivery).length;
  const model = useMemo(() => {
    const net = k.radarSource === 'network' && k.panel ? k.panel.ships : [];
    if (!net.length && own.length < 20) return null;
    return fitSteps([...net, ...own, ...k.archived.values()], Date.now());
    // refit when the network picture or the event log changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.panel, k.events.length, k.radarSource]);
  const K = KINDS.find((x) => x.kind === form.kind)!;
  const toScenario = (f: Form): Scenario => {
    const start = Date.now() + f.startD * D;
    return { kind: f.kind, loc: f.loc, start, end: start + f.days * D, magnitudeH: KINDS.find((x) => x.kind === f.kind)!.mag[f.sev] };
  };
  const run = (f: Form | null) => {
    if (!model) return;
    setBusy(true);
    setMade(false);
    setTimeout(() => {
      try {
        const incidents = k.radar?.incidents ?? [];
        setRes(runTwin(model, own, Date.now(), f ? toScenario(f) : null, incidents, RUNS, { ...cost, of: (s) => lateCostOf(s, k.lateness, cost, k.nameOf) }));
        // what the futures fan (#834) needs to rerun one shipment on the same draws
        setSnap({ model, own, incidents, order: own.filter((s) => !s.actualDelivery).map((s) => s.id) });
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  // the guided demo asks for a scenario; run it as soon as the model is ready
  const [auto, setAuto] = useState<Form | null>(null);
  const asked = useRef(false);
  useDemoCmd<Form>('twin-run', (f) => {
    asked.current = true;
    setForm(f);
    setAuto(f);
  });
  // otherwise the outlook with no scenario, as soon as there is a model
  const first = useRef(false);
  useEffect(() => {
    if (model && !first.current && liveN && !asked.current) {
      first.current = true;
      run(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, liveN]);
  useEffect(() => {
    if (auto && model && liveN) {
      first.current = true;
      run(auto);
      setAuto(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, model, liveN]);

  const sc = res?.scenario ?? null;
  const dLate = res ? res.expScen - res.expBase : 0;
  const hitN = res?.ships.filter((s) => s.hit).length ?? 0;
  const worst = res && sc ? res.byClient.filter((c) => c.scen - c.base > 0.25)[0] : null;
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink';

  const tabs = (
    <TabRow
      name="Twin views"
      tablist
      open={view}
      onTab={setView}
      tabs={[
        ['whatif', 'What if'],
        ['stress', 'Stress test'],
        ['scenario', 'Scenario room'],
        ['network', 'Network change'],
        ['design', 'Network design'],
      ]}
    />
  );
  if (view === 'design')
    return (
      <div className="scroll-y h-full">
        {tabs}
        <NetDesign />
      </div>
    );
  if (view === 'network')
    return (
      <div className="scroll-y h-full">
        {tabs}
        <NetChange />
      </div>
    );
  if (view === 'scenario')
    return (
      <div className="scroll-y h-full">
        {tabs}
        <ScenarioRoom model={model} own={own} />
      </div>
    );
  if (view === 'stress')
    return (
      <div className="scroll-y h-full">
        {tabs}
        <StressTest model={model} own={own} />
      </div>
    );
  return (
    <div className="scroll-y h-full">
      {tabs}
      {/* headline */}
      <div className="border-b border-line bg-panel px-5 py-4">
        <div className="text-[12px] text-muted">
          Digital twin · {res ? `${res.n} simulated futures of ${res.ships.length} shipments in ${res.ms} ms` : model ? 'ready' : 'learning from the event log…'}
          {model && ` · learned from ${model.observations.toLocaleString('en-IN')} reported milestones`}
        </div>
        {!liveN ? (
          <h1 className="mt-1 text-page font-semibold">
            Nothing in flight to simulate.{' '}
            {k.canSimulate ? (
              <>
                <button className="text-ai underline" onClick={() => ui.go('data')}>
                  Generate shipments
                </button>{' '}
                first.
              </>
            ) : (
              <>
                <button className="text-ai underline" onClick={() => (openTab('intake', 'connect'), ui.go('intake'))}>
                  Bring in shipments
                </button>{' '}
                first.
              </>
            )}
          </h1>
        ) : !res ? (
          <h1 className="mt-1 flex items-center gap-3 text-page font-semibold">
            <Spin className="h-4 w-4" />
            {model ? 'Simulating the next few weeks…' : 'Waiting for the network picture…'}
          </h1>
        ) : sc ? (
          <h1 className="mt-1 max-w-[80ch] text-page font-semibold">
            A {sc.kind.toLowerCase().replace('typhoon / storm', 'storm')} at {LOC[sc.loc]?.name}, {day(sc.start)} to {day(sc.end)},{' '}
            {dLate < 0.3 ? (
              <>would barely touch your freight: {hitN ? `${hitN} shipments pass through it, with slack to spare` : 'none of your shipments pass through it while it lasts'}.</>
            ) : (
              <>
                would make about <span className="text-red">{dLate.toFixed(1)} more deliveries late</span> ({res.expBase.toFixed(0)} → {res.expScen.toFixed(0)} of {res.ships.length}), adding {(res.lateDaysScen - res.lateDaysBase).toFixed(0)} late-days and about {inr(res.costScen - res.costBase)} of exposure
                {worst ? `. ${CLIENT[worst.clientId]?.short} is hit hardest` : ''}.
              </>
            )}
          </h1>
        ) : (
          <h1 className="mt-1 max-w-[80ch] text-page font-semibold">
            As things stand, about {res.expBase.toFixed(0)} of {res.ships.length} shipments in flight will be delivered late (somewhere between {q(res.lateBase, 0.1)} and {q(res.lateBase, 0.9)}), with about {inr(res.costBase)} of exposure.
          </h1>
        )}
      </div>

      {/* scenario builder */}
      <div className="space-y-2 border-b border-line bg-bg px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold">What if</span>
          <select
            className={sel}
            value={form.kind}
            aria-label="Event"
            onChange={(e) => {
              const kd = KINDS.find((x) => x.kind === e.target.value)!;
              setForm({ ...form, kind: kd.kind, loc: kd.places[0] });
            }}
          >
            {KINDS.map((x) => (
              <option key={x.kind} value={x.kind}>
                {x.label}
              </option>
            ))}
          </select>
          <span className="text-muted">at</span>
          <select className={sel} value={form.loc} onChange={(e) => setForm({ ...form, loc: e.target.value })} aria-label="Place">
            {K.places.map((p) => (
              <option key={p} value={p}>
                {LOC[p]?.name ?? p}
              </option>
            ))}
          </select>
          <span className="text-muted">starting</span>
          <select className={sel} value={form.startD} onChange={(e) => setForm({ ...form, startD: Number(e.target.value) })} aria-label="Starts">
            {[0, 2, 5, 10].map((d) => (
              <option key={d} value={d}>
                {d === 0 ? 'now' : `in ${d} days`}
              </option>
            ))}
          </select>
          <span className="text-muted">for</span>
          <select className={sel} value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })} aria-label="Duration">
            {[2, 3, 5, 8].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
          {form.kind !== 'Airport capacity crunch' && (
            <select className={sel} value={form.sev} onChange={(e) => setForm({ ...form, sev: Number(e.target.value) as 0 | 1 | 2 })} aria-label="Severity">
              {(['Moderate', 'Severe', 'Extreme'] as const).map((l, i) => (
                <option key={l} value={i}>
                  {l} (+{K.mag[i]} h at peak)
                </option>
              ))}
            </select>
          )}
          <Btn busy={!!busy} kind="solid" disabled={busy || !model || !liveN} onClick={() => run(form)}>
            {busy ? 'Simulating…' : `Simulate ${RUNS} futures`}
          </Btn>
          {sc && (
            <Btn kind="ghost" disabled={busy} onClick={() => run(null)}>
              Clear the scenario
            </Btn>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <span className="text-muted">Try:</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              className="text-ai underline disabled:opacity-40"
              disabled={busy || !model || !liveN}
              onClick={() => {
                setForm(p.f);
                run(p.f);
              }}
            >
              {p.label}
            </button>
          ))}
          <span className="flex flex-wrap items-center gap-1.5 text-muted md:ml-auto">
            Where nothing is set for the client or site, a day late costs
            <input type="number" className={cx(sel, 'w-[84px]')} value={cost.standard} min={0} step={1000} onChange={(e) => setCost({ ...cost, standard: Math.max(0, Number(e.target.value) || 0) })} aria-label="Cost per late day, standard clients, rupees" />
            standard,
            <input type="number" className={cx(sel, 'w-[84px]')} value={cost.premium} min={0} step={1000} onChange={(e) => setCost({ ...cost, premium: Math.max(0, Number(e.target.value) || 0) })} aria-label="Cost per late day, premium clients, rupees" />
            premium (₹, your assumption)
          </span>
        </div>
        {sc && sc.start <= Date.now() + H && k.canWrite && (
          <div className="flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-panel px-3 py-2 text-[12.5px]">
            {made ? (
              <span>
                Triggered in the simulator. Nothing has told the radar:{' '}
                <button className="text-ai underline" onClick={() => ui.go('radar')}>
                  watch it find it
                </button>
                , then come back and compare what happened with this forecast.
              </span>
            ) : (
              <>
                <span className="text-muted">{k.canSimulate ? 'This one starts now, so you can test the forecast against the simulated world.' : 'A what-if only: nothing is changed.'}</span>
                <Btn
                  kind="line"
                  disabled={!k.canSimulate}
                  title={k.canSimulate ? undefined : 'Only the sandbox has a simulated world to change'}
                  onClick={async () => {
                    await k.triggerWorldEvent(sc.kind, sc.loc, Math.round((sc.end - sc.start) / D), sc.magnitudeH);
                    setMade(true);
                  }}
                >
                  Make it happen in the simulator
                </Btn>
              </>
            )}
          </div>
        )}
      </div>

      {res && res.ships.length > 0 && (
        <>
          <div className="grid gap-px bg-line lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
            <section className="bg-bg px-5 py-4">
              <Futures res={res} />
            </section>
            <section className="bg-bg px-5 py-4">
              <Clients res={res} />
            </section>
          </div>
          <section className="border-t border-line bg-bg px-5 py-4">
            <Ships res={res} onPick={(id) => ui.select(id)} />
          </section>
          {snap && <FuturesFan res={res} snap={snap} onOpen={(id) => ui.select(id)} />}
        </>
      )}
      <Check />
    </div>
  );
}

/** how many deliveries end up late, across all the simulated futures */
function Futures({ res }: { res: TwinResult }) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(640);
  const [hv, setHv] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(() => ref.current && setW(Math.max(200, ref.current.clientWidth)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const two = !!res.scenario;
  const lo = Math.min(...res.lateBase, ...(two ? res.lateScen : [])),
    hi = Math.max(...res.lateBase, ...(two ? res.lateScen : []));
  const step = Math.max(1, Math.ceil((hi - lo + 1) / 28));
  const bins = Math.ceil((hi - lo + 1) / step);
  const count = (a: number[]) => {
    const c = new Array<number>(bins).fill(0);
    for (const v of a) c[Math.floor((v - lo) / step)]++;
    return c.map((x) => x / a.length);
  };
  const cb = count(res.lateBase),
    cs = two ? count(res.lateScen) : [];
  const max = Math.max(...cb, ...cs, 0.05);
  const hgt = 210,
    p = { l: 40, r: 10, t: 12, b: 34 };
  const bw = (w - p.l - p.r) / bins;
  const Y = (v: number) => p.t + (1 - v / max) * (hgt - p.t - p.b);
  const label = (i: number) => (step === 1 ? String(lo + i) : `${lo + i * step}–${lo + (i + 1) * step - 1}`);
  const every = Math.max(1, Math.ceil(bins / Math.max(4, Math.floor((w - p.l - p.r) / 46))));
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-[13px] font-semibold">How many deliveries end up late</h3>
        <span className="text-[12px] text-muted">share of the {res.n} simulated futures</span>
        <span className="ml-auto flex items-center gap-3 text-[12px] text-muted">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s1)' }} /> as things stand (average {res.expBase.toFixed(1)})
          </span>
          {two && (
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s2)' }} /> with the event (average {res.expScen.toFixed(1)})
            </span>
          )}
        </span>
      </div>
      <svg ref={ref} width="100%" height={hgt} role="img" aria-label="Distribution of late deliveries across simulated futures" onMouseLeave={() => setHv(null)}>
        {[0, max / 2, max].map((v, i) => (
          <g key={i}>
            <line x1={p.l} x2={w - p.r} y1={Y(v)} y2={Y(v)} stroke="var(--grid)" />
            <text x={p.l - 6} y={Y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted)">
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        {cb.map((v, i) => {
          const x = p.l + i * bw;
          const half = two ? (bw - 4) / 2 : bw - 2;
          return (
            <g key={i} onMouseEnter={() => setHv(i)}>
              <rect x={x} y={p.t} width={bw} height={hgt - p.t - p.b} fill="transparent" />
              {v > 0 && <rect x={x + 1} y={Y(v)} width={Math.max(1, half)} height={Y(0) - Y(v)} rx={Math.min(3, half / 2)} fill="var(--s1)" />}
              {two && cs[i] > 0 && <rect x={x + 3 + half} y={Y(cs[i])} width={Math.max(1, half)} height={Y(0) - Y(cs[i])} rx={Math.min(3, half / 2)} fill="var(--s2)" />}
              {i % every === 0 && (
                <text x={x + bw / 2} y={hgt - p.b + 13} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
                  {label(i)}
                </text>
              )}
            </g>
          );
        })}
        <text x={(w + p.l - p.r) / 2} y={hgt - 4} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
          deliveries late in that future
        </text>
        {hv != null && (
          <text x={Math.min(w - 210, Math.max(p.l, p.l + hv * bw))} y={p.t + 2} fontSize="11.5" fill="var(--ink)" dominantBaseline="hanging">
            {label(hv)} late: {Math.round(cb[hv] * 100)}% of futures{two ? ` as things stand, ${Math.round((cs[hv] ?? 0) * 100)}% with the event` : ''}
          </text>
        )}
      </svg>
    </div>
  );
}

function Clients({ res }: { res: TwinResult }) {
  const two = !!res.scenario;
  const rows = [...res.byClient].sort((a, b) => b.scen - a.scen);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.base, r.scen)));
  return (
    <div>
      <h3 className="text-[13px] font-semibold">Expected late deliveries by client</h3>
      <div className="mt-3 space-y-3">
        {rows.map((r) => (
          <div key={r.clientId} className="text-[12.5px]">
            <div className="flex items-baseline gap-2">
              <span className="font-medium">{CLIENT[r.clientId]?.short ?? r.clientId}</span>
              <span className="text-[11.5px] text-muted">
                {r.ships} in flight{CLIENT[r.clientId]?.sla === 'premium' ? ' · premium SLA' : ''}
              </span>
              <span className="tnum ml-auto">
                {r.base.toFixed(1)}
                {two && (
                  <>
                    {' '}
                    → <b className={r.scen - r.base >= 0.5 ? 'text-red' : ''}>{r.scen.toFixed(1)}</b>
                  </>
                )}
              </span>
            </div>
            <div className="mt-1 space-y-[2px]" title={`${CLIENT[r.clientId]?.short}: ${r.base.toFixed(1)} expected late as things stand${two ? `, ${r.scen.toFixed(1)} with the event` : ''}`}>
              <div className="h-[9px] rounded-r-[4px]" style={{ width: `${Math.max(0.5, (r.base / max) * 100)}%`, background: 'var(--s1)' }} />
              {two && <div className="h-[9px] rounded-r-[4px]" style={{ width: `${Math.max(0.5, (r.scen / max) * 100)}%`, background: 'var(--s2)' }} />}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s1)' }} /> as things stand
        </span>
        {two && (
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s2)' }} /> with the event
          </span>
        )}
      </div>
    </div>
  );
}

function Ships({ res, onPick }: { res: TwinResult; onPick: (id: string) => void }) {
  const two = !!res.scenario;
  const rows = useMemo(
    () =>
      (two ? res.ships.filter((x) => x.scen.pLate - x.base.pLate >= 0.02 || x.scen.p50 - x.base.p50 >= 6) : res.ships)
        .sort((a, b) => (two ? b.scen.pLate - b.base.pLate - (a.scen.pLate - a.base.pLate) || b.scen.p50 - b.base.p50 - (a.scen.p50 - a.base.p50) : b.base.pLate - a.base.pLate))
        .slice(0, 14),
    [res, two],
  );
  if (two && !rows.length) return <div className="text-[12.5px] text-muted">No shipment’s delivery moves meaningfully under this scenario.</div>;
  const Bar = ({ p, col }: { p: number; col: string }) => (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-[8px] w-[64px] overflow-hidden rounded-[4px] bg-hover">
        <span className="block h-full" style={{ width: `${Math.round(p * 100)}%`, background: col }} />
      </span>
      <span className="tnum w-[34px]">{pct(p)}</span>
    </span>
  );
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <h3 className="text-[13px] font-semibold">{two ? 'Shipments the event hurts most' : 'Shipments most likely to be late'}</h3>
        <span className="text-[12px] text-muted">chance of a late delivery, and when it most likely lands; click to open</span>
      </div>
      <div className="scroll-x">
        <table className="mt-1 w-full min-w-[720px] text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 pr-2 font-medium">Shipment</th>
              <th className="py-1 pr-2 font-medium">Client</th>
              <th className="py-1 pr-2 font-medium">Planned</th>
              <th className="py-1 pr-2 font-medium">Late chance as things stand</th>
              {two && <th className="py-1 pr-2 font-medium">With the event</th>}
              <th className="py-1 pr-2 font-medium">Most likely delivery</th>
              <th className="py-1 font-medium">Could slip to (1 in 10)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const x = two ? s.scen : s.base;
              return (
                <tr key={s.sid} className="cursor-pointer border-t border-line2 hover:bg-hover" {...rowOpen(() => onPick(s.sid))}>
                  <td className="mono py-1 pr-2">{s.ref}</td>
                  <td className="py-1 pr-2">
                    {CLIENT[s.clientId]?.short}
                    {s.premium && <span className="ml-1 rounded-[3px] bg-aibg px-1 text-[10.5px] text-ai">premium</span>}
                  </td>
                  <td className="tnum py-1 pr-2">{day(s.plannedEta)}</td>
                  <td className="py-1 pr-2">
                    <Bar p={s.base.pLate} col="var(--s1)" />
                  </td>
                  {two && (
                    <td className="py-1 pr-2">
                      <Bar p={s.scen.pLate} col="var(--s2)" />
                    </td>
                  )}
                  <td className="tnum py-1 pr-2">{day(s.plannedEta + x.p50 * H)}</td>
                  <td className="tnum py-1">{day(s.plannedEta + x.p90 * H)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function verdict(c: Calibration): string {
  const mid = c.buckets.filter((b) => b.lo >= 0.1 && b.hi <= 0.9 && b.n >= 5);
  const n = mid.reduce((a, b) => a + b.n, 0);
  if (!n) return '';
  const gap = mid.reduce((a, b) => a + (b.predicted - b.actual) * b.n, 0) / n;
  if (gap > 0.12) return `Read it as: trustworthy at the extremes, about ${Math.round(gap * 100)} points too pessimistic in the middle.`;
  if (gap < -0.12) return `Read it as: trustworthy at the extremes, about ${Math.round(-gap * 100)} points too optimistic in the middle.`;
  return 'Read it as: its percentages can be taken roughly at face value.';
}

/** the twin scored against what later happened */
function Check() {
  const k = useKernel();
  const [cal, setCal] = useState<Calibration[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!k.panel) return;
    setBusy(true);
    try {
      const now = k.panel.builtAt;
      const nowById = new Map(k.panel.ships.map((s) => [s.id, s]));
      const out: Calibration[] = [];
      for (const back of [10, 21]) {
        const t0 = now - back * D;
        const then = (await sources.network.load(t0)).ships;
        const inc = computeRadar(new ObsIndex(then), [], t0, false).incidents;
        await new Promise((r) => setTimeout(r, 0));
        out.push(calibrate(then, nowById, t0, inc, back));
      }
      setCal(out);
    } finally {
      setBusy(false);
    }
  };
  if (!k.canSimulate && !k.panel) return null; // it is scored on the wider network's journeys, and Live has none
  return (
    <div className="border-t border-line bg-panel px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">Is the twin any good? Score it against what happened</div>
          <div className="max-w-[92ch] text-[12.5px] text-muted">
            The twin knows nothing about the simulator’s rules. It learns from reported milestones only: how much delay each place and step adds, each carrier’s habits, Sunday and month-end effects, how far carriers’ estimates miss, and how much slack handovers absorb. This reruns it as of 10 and 21 days ago on the
            wider network’s journeys that were still on time then, and compares its forecasts with how they turned out. The same check works on real data.
          </div>
        </div>
        <Btn busy={!!busy} kind="line" disabled={busy || !k.panel} onClick={run}>
          {busy ? 'Scoring…' : cal ? 'Score again' : 'Score the twin'}
        </Btn>
      </div>
      {cal && (
        <div className="mt-3 grid gap-5 lg:grid-cols-2">
          {cal.map((c) => (
            <div key={c.asOfDaysAgo}>
              <div className="text-[12.5px] font-medium">
                Forecasts made {c.asOfDaysAgo} days ago, {c.n} shipments, {pct(c.baseRate)} of them ended up late
              </div>
              <div className="mt-1 grid grid-cols-3 gap-3 text-[12px]">
                <div>
                  <div className="text-muted">Better than guessing the average</div>
                  <div className={cx('tnum text-[18px] font-semibold', c.skill < 0.05 && 'text-amber')}>{c.skill >= 0 ? `${Math.round(c.skill * 100)}%` : 'No'}</div>
                </div>
                <div>
                  <div className="text-muted">Delivery estimate off by (median)</div>
                  <div className="tnum text-[18px] font-semibold">{c.etaErrH.toFixed(1)} h</div>
                  <div className={cx('text-[11.5px]', c.etaErrH <= c.etaErrBuiltinH ? 'text-ok' : 'text-amber')}>built-in ETA: {c.etaErrBuiltinH.toFixed(1)} h</div>
                </div>
                <div>
                  <div className="text-muted">Landed by the “1 in 10” date</div>
                  <div className="tnum text-[18px] font-semibold">{pct(c.coverage90)}</div>
                  <div className="text-[11.5px] text-muted">should be 90%</div>
                </div>
              </div>
              <table className="mt-2 w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-muted">
                    <th className="py-0.5 pr-2 font-medium">Twin said the chance of late was</th>
                    <th className="py-0.5 pr-2 font-medium">Shipments</th>
                    <th className="py-0.5 font-medium">Actually late</th>
                  </tr>
                </thead>
                <tbody>
                  {c.buckets
                    .filter((b) => b.n > 0)
                    .map((b) => (
                      <tr key={b.lo} className="tnum border-t border-line2">
                        <td className="py-0.5 pr-2">
                          {Math.round(b.lo * 100)}–{Math.round(b.hi * 100)}%
                        </td>
                        <td className="py-0.5 pr-2">{b.n}</td>
                        <td className="py-0.5">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="relative inline-block h-[8px] w-[120px] rounded-[4px] bg-hover">
                              <span className="absolute left-0 top-0 block h-full rounded-[4px]" style={{ width: `${Math.round(b.actual * 100)}%`, background: 'var(--s1)' }} />
                              <span className="absolute top-[-2px] block h-[12px] w-[2px] bg-ink" style={{ left: `${Math.round(b.predicted * 100)}%` }} />
                            </span>
                            {pct(b.actual)}
                          </span>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <div className="mt-1 text-[11.5px] text-muted">
                The tick is what the twin predicted on average for that group; the bar is what happened. {verdict(c)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
