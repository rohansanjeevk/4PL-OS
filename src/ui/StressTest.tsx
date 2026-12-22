import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTIES } from '@/kernel/ref';
import { sources } from '@/kernel/sources';
import { DEFAULT_COST, type StepModel } from '@/kernel/twin';
import { searchSteps, DAYS } from '@/kernel/worstcase';
import { weatherDef, weatherView } from '@/kernel/weather';
import { fromFeed } from '@/kernel/openmeteo';
import { WeatherCredit } from './WeatherFeed';
import { withLearnedDelays } from '@/kernel/learndisruption';
import { useDisruptionHistory } from './LearnedDelay';
import { newsDef, projectReviews } from '@/kernel/worldnews';
import { LOC } from '@/kernel/ref';
import { STRESS_LIBRARY, busiestCarrier, replaysFromRadar, replaysFromWorld, runStress, type Group, type StressDef, type StressResult } from '@/kernel/stress';
import { fmtKg } from '@/kernel/carbon';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Intro, PageHead } from './bits';

const D = 864e5;
const RUNS = 400;
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} crore` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const START = [
  { d: 0, l: 'now' },
  { d: 3, l: 'in 3 days' },
  { d: 7, l: 'in 7 days' },
];

/** Named shocks run through the twin against the shipments in flight now. */
export function StressTest({ model, own }: { model: StepModel | null; own: ShipmentState[] }) {
  const k = useKernel();
  const [startD, setStartD] = useState(0);
  const [party, setParty] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, StressResult>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const cancel = useRef(false);
  const liveN = own.filter((s) => !s.actualDelivery).length;
  const replays = useMemo(() => {
    const out: StressDef[] = replaysFromRadar(k.radar?.incidents ?? []);
    // the simulated world's own past: an answer key that exists only in the sandbox
    if (k.canSimulate && sources.truth) out.push(...replaysFromWorld(sources.truth.shocks(Date.now() - 90 * D, Date.now())));
    return out;
  }, [k.radar, k.canSimulate]);
  const [worst, setWorst] = useState<{ defs: StressDef[]; evaluated: number; candidates: number } | null>(null);
  const [searching, setSearching] = useState(false);
  // disruption delays learned from history (#464): the library and weather scenarios state their delay basis,
  // and use a learned delay an admin adopted for that kind, place and month instead of the fixed assumption.
  // A port strike learns from port congestion recorded at that port (no strike is recorded on a leg); the
  // monsoon and weather warnings learn from weather recorded on past legs.
  const { history: delayHistory, adopted: adoptedDelays } = useDisruptionHistory();
  const library = useMemo(
    () => STRESS_LIBRARY.map((d) => withLearnedDelays(d, delayHistory, adoptedDelays, { portKind: d.id === 'monsoon' ? 'WEATHER' : 'PORT_CONGESTION', sampleStart: Date.now() + startD * D })),
    [delayHistory, adoptedDelays, startD],
  );
  // weather warned ahead (#418): each warning on our lanes, on its own dates, with its delay assumption stated
  const weather = useMemo(
    () =>
      weatherView(k.weatherWarnings, sources.lanes.all(), own, Date.now())
        .map((v) => weatherDef(v, own))
        .filter((d): d is StressDef => !!d)
        .map((d) => withLearnedDelays(d, delayHistory, adoptedDelays, { portKind: 'WEATHER' })),
    [k.weatherWarnings, own, delayHistory, adoptedDelays],
  );
  const feedWx = useMemo(() => k.weatherWarnings.some((w) => fromFeed(w) && weather.some((d) => d.id === `weather:${w.id}`)), [k.weatherWarnings, weather]);
  // news a person confirmed on the radar (#538): on its own dates, with the delay they assumed
  const news = useMemo(() => [...projectReviews(k.events).values()].map((r) => newsDef(r, (id) => LOC[id])).filter((d): d is StressDef => !!d), [k.events]);
  const all = useMemo(() => [...(worst?.defs ?? []), ...library, ...replays, ...weather, ...news], [worst, library, replays, weather, news]);
  const partyFor = (d: StressDef) => (d.needsParty ? party[d.id] ?? busiestCarrier(own, d.needsParty) : undefined);
  const inputFor = (d: StressDef) => ({ start: Date.now() + startD * D, party: partyFor(d) });

  const run = (defs: StressDef[]) => {
    if (!model || !defs.length) return;
    cancel.current = false;
    const queue = [...defs];
    const step = () => {
      const d = queue.shift();
      if (!d || cancel.current) return setBusy(null);
      setBusy(d.id);
      setTimeout(() => {
        try {
          const r = runStress(model, own, Date.now(), d, inputFor(d), k.radar?.incidents ?? [], RUNS, k.lateCost);
          setResults((x) => ({ ...x, [d.id]: r }));
        } finally {
          step();
        }
      }, 20);
    };
    step();
  };
  // the worst-case search (#248): the disruption that would hurt most, found through the twin, then run in full beside the library
  const [progress, setProgress] = useState(0);
  const findWorst = () => {
    if (!model) return;
    setSearching(true);
    cancel.current = false;
    const g = searchSteps(model, own, Date.now(), k.radar?.incidents ?? [], k.lateCost);
    const tick = () => {
      if (cancel.current) return setSearching(false);
      const t0 = performance.now();
      let r = g.next();
      while (!r.done && performance.now() - t0 < 40) r = g.next(); // about 40 ms of work per frame
      if (!r.done) {
        setProgress(r.value);
        return void setTimeout(tick, 0);
      }
      const out = r.value;
      const defs = out.found.slice(0, 3).map((f) => f.def);
      setWorst({ defs, evaluated: out.evaluated, candidates: out.candidates });
      setSearching(false);
      run([...defs, ...library.filter((d) => !d.needsParty && !results[d.id])]);
      if (defs[0]) setSel(defs[0].id);
    };
    setTimeout(tick, 30);
  };
  const worstPreset = STRESS_LIBRARY.map((d) => results[d.id]).filter((r): r is StressResult => !!r).sort((a, b) => b.extraLate - a.extraLate)[0];
  const worstFound = worst?.defs.map((d) => results[d.id]).filter((r): r is StressResult => !!r).sort((a, b) => b.extraLate - a.extraLate)[0];
  // a result belongs to the start date and carrier it was run with
  const stale = (r: StressResult | undefined, d: StressDef) => !!r && (Math.abs(r.input.start - (Date.now() + startD * D)) > 2 * 3600_000 || r.input.party !== partyFor(d));
  const shown = sel ? results[sel] : undefined;
  const selDef = all.find((d) => d.id === sel);
  const head = 'border-b border-line px-3 first:pl-5 last:pr-5 py-1.5 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line2 px-3 first:pl-5 last:pr-5 py-1.5';

  if (!model)
    return (
      <div className="px-5 py-6 text-[13px] text-muted">The twin needs at least 20 shipments in the log to learn from before it can run a stress test.</div>
    );
  if (!liveN) return <div className="px-5 py-6 text-[13px] text-muted">Nothing in flight to stress. A stress test runs against the shipments moving now.</div>;

  const row = (d: StressDef) => {
    const r = results[d.id];
    const old = stale(r, d);
    return (
      <tr key={d.id} className={cx('cursor-pointer hover:bg-hover', sel === d.id && 'bg-sel', old && 'opacity-60')} onClick={() => setSel(sel === d.id ? null : d.id)} aria-selected={sel === d.id}>
        <td className={cell}>
          <div className="font-medium">{d.name}</div>
          <div className="text-[11.5px] text-muted">{d.shape}</div>
        </td>
        {r ? (
          <>
            <td className={cx(cell, 'tnum text-right')}>
              <span className={cx(r.extraLate >= 1 && 'font-medium')}>+{r.extraLate.toFixed(1)}</span> <span className="text-[11.5px] text-muted">({r.extraLateRange[0]} to {r.extraLateRange[1]})</span>
            </td>
            <td className={cx(cell, 'tnum text-right')}>+{r.extraDays.toFixed(0)}</td>
            <td className={cx(cell, 'tnum text-right')}>{inr(r.exposureInr)}</td>
            <td className={cx(cell, 'tnum text-right')}>{r.extraFreightInr ? inr(r.extraFreightInr) : '—'}</td>
            <td className={cx(cell, 'tnum text-right')}>{r.co2ExtraKg ? `+${fmtKg(r.co2ExtraKg)}` : '—'}</td>
            <td className={cx(cell, 'tnum text-right')}>{pct(r.resilience)}</td>
          </>
        ) : (
          <td colSpan={6} className={cx(cell, 'text-[12px] text-muted')}>
            {busy === d.id ? 'Running…' : 'Not run yet'}
          </td>
        )}
        <td className={cx(cell, 'text-right')} onClick={(e) => e.stopPropagation()}>
          <Btn kind="line" disabled={!!busy} onClick={() => (run([d]), setSel(d.id))}>
            {r ? (old ? 'Run again' : 'Rerun') : 'Run'}
          </Btn>
        </td>
      </tr>
    );
  };

  return (
    <div>
      <PageHead
        title="Stress test"
        sub={
          <Intro
            className="text-amber"
            more={
              <>
                Both sides use the same random draws, so the difference is the scenario’s doing. Lateness is costed at each shipment’s own cost of lateness (Sim & data); the daily figures above apply where nothing is set.
              </>
            }
          >
            Every figure on this page is simulated: the twin’s {RUNS} futures of the {liveN} shipments in flight now, with and without the scenario. Nothing here has happened. Assumed cost of a late day: {inr(DEFAULT_COST.standard)} for a standard client, {inr(DEFAULT_COST.premium)} for a premium one. Each scenario lists what else it assumes.
          </Intro>
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2.5">
        <span className="text-body text-muted">Each scenario starts</span>
        <select className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={startD} onChange={(e) => setStartD(Number(e.target.value))} aria-label="Scenarios start">
          {START.map((s) => (
            <option key={s.d} value={s.d}>
              {s.l}
            </option>
          ))}
        </select>
        <Btn kind="solid" disabled={!!busy} onClick={() => run(all)}>
          {busy ? `Running ${all.findIndex((d) => d.id === busy) + 1} of ${all.length}…` : `Run all ${all.length} scenarios`}
        </Btn>
        {busy && (
          <Btn onClick={() => (cancel.current = true)}>Stop</Btn>
        )}
        <span className="ml-auto text-[12px] text-muted">Select a row for its parameters and who it hits.</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2.5 text-[12.5px]" aria-label="Worst-case search">
        <span className="font-semibold">Worst case</span>
        <span className="text-muted">Search the places and carriers the shipments in flight use for the combination of up to 3 disruptions, of {DAYS} days each, that would add the most late deliveries.</span>
        <Btn className="ml-auto" disabled={searching || !!busy} onClick={findWorst}>
          {searching ? `Searching the twin… ${progress} runs` : worst ? 'Search again' : 'Find the worst case'}
        </Btn>
        {worst && (
          <div className="w-full text-[12px]" data-testid="worst-summary">
            {worst.defs.length ? (
              <>
                Checked {worst.evaluated} combinations of {worst.candidates} candidate disruptions.{' '}
                {worstFound && worstPreset ? (
                  <b className={cx(worstFound.extraLate > worstPreset.extraLate ? 'text-red' : '')}>
                    Worst found: +{worstFound.extraLate.toFixed(1)} late deliveries ({worstFound.extraLateRange[0]} to {worstFound.extraLateRange[1]}), against +{worstPreset.extraLate.toFixed(1)} for the worst scenario in the library.
                  </b>
                ) : (
                  'Running the results in full…'
                )}
              </>
            ) : (
              'No candidate disruption touches the shipments in flight.'
            )}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th className={cx(head, 'text-left')}>Scenario</th>
              <th className={cx(head, 'text-right')}>Extra late deliveries</th>
              <th className={cx(head, 'text-right')}>Extra days late</th>
              <th className={cx(head, 'text-right')}>Cost of the delay</th>
              <th className={cx(head, 'text-right')}>Extra freight</th>
              <th className={cx(head, 'text-right')}>Extra CO2e</th>
              <th className={cx(head, 'text-right')} title="Of the shipments on time as things stand, the share still on time under the scenario">
                Resilience
              </th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {worst && worst.defs.length > 0 && (
              <tr>
                <td colSpan={8} className="border-b border-line bg-panel px-3 pb-1 pt-3 text-[12px] font-semibold">
                  Found by the worst-case search <span className="font-normal text-muted">run in full on the same draws as the library below</span>
                </td>
              </tr>
            )}
            {worst?.defs.map(row)}
            {worst && worst.defs.length > 0 && (
              <tr>
                <td colSpan={8} className="border-b border-line bg-panel px-3 pb-1 pt-3 text-[12px] font-semibold">
                  The library <span className="font-normal text-muted">fixed delay assumptions, or a learned delay an admin adopted for that kind, place and month — select a scenario for its delay basis</span>
                </td>
              </tr>
            )}
            {library.map(row)}
            {replays.length > 0 && (
              <tr>
                <td colSpan={8} className="border-b border-line bg-panel px-3 pb-1 pt-3 text-[12px] font-semibold">
                  Replay a shock seen before{' '}
                  <span className="font-normal text-muted">{k.canSimulate ? 'by the radar, or in the simulated world over the last 90 days' : 'by the radar'}, as if it started on the date chosen above</span>
                </td>
              </tr>
            )}
            {replays.map(row)}
            {weather.length > 0 && (
              <tr>
                <td colSpan={8} className="border-b border-line bg-panel px-3 pb-1 pt-3 text-[12px] font-semibold">
                  Weather warned ahead <span className="font-normal text-muted">from the warnings on the radar screen, on their own dates; the delay is an assumption by kind and level, or a learned delay an admin adopted — each scenario states which</span>
                  {feedWx && (
                    <span className="font-normal text-muted">
                      {' '}
                      · some are forecasts, not official warnings: <WeatherCredit />
                    </span>
                  )}
                </td>
              </tr>
            )}
            {weather.map(row)}
            {news.length > 0 && (
              <tr>
                <td colSpan={8} className="border-b border-line bg-panel px-3 pb-1 pt-3 text-[12px] font-semibold">
                  From the news <span className="font-normal text-muted">stories from GDELT a person confirmed on the radar, on their own dates; the delay is their assumption, not measured</span>
                </td>
              </tr>
            )}
            {news.map(row)}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-1.5 text-[12px] text-muted">
        The range is the 10th to 90th percentile across futures. Cost of the delay and extra freight are separate estimates on separate assumptions and are not added together. Resilience: of the shipments that would be on time as things stand, the share still on time under the scenario.
      </p>

      {selDef && (
        <Detail
          def={selDef}
          r={shown}
          stale={stale(shown, selDef)}
          party={partyFor(selDef)}
          setParty={(p) => setParty({ ...party, [selDef.id]: p })}
          input={inputFor(selDef)}
          onRun={() => run([selDef])}
          busy={!!busy}
        />
      )}
    </div>
  );
}

function Detail({ def, r, stale, party, setParty, input, onRun, busy }: { def: StressDef; r?: StressResult; stale: boolean; party?: string; setParty: (p: string) => void; input: { start: number; party?: string }; onRun: () => void; busy: boolean }) {
  const params = def.params(input);
  return (
    <section className="border-t-2 border-ink bg-panel px-5 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-[16px] font-semibold">{def.name}</h2>
        <span className="text-[12.5px] text-muted">{def.shape}</span>
      </div>
      {r && !stale ? (
        <p className="mt-1 max-w-[110ch] text-[14px] leading-[1.5]">
          {r.extraLate < 0.3
            ? `Across ${r.n} shipments in flight, this would barely show: about ${r.extraLate.toFixed(1)} more late deliveries.`
            : `About ${r.extraLate.toFixed(1)} more of the ${r.n} shipments in flight would be delivered late (between ${r.extraLateRange[0]} and ${r.extraLateRange[1]} in most futures), adding ${r.extraDays.toFixed(0)} days late, costed at about ${inr(r.exposureInr)}.`}
          {r.extraFreightInr > 0 && ` ${r.affectedLegs} leg${r.affectedLegs === 1 ? '' : 's'} would pay about ${inr(r.extraFreightInr)} in extra freight.`}
          {r.co2ExtraKg > 0 && ` The longer route adds about ${fmtKg(r.co2ExtraKg)} CO2e, ${((r.co2ExtraKg / r.co2BaseKg) * 100).toFixed(1)}% on the ${fmtKg(r.co2BaseKg)} of the book in flight.`}
          {r.weakest.length > 0 && ` Weakest: ${r.weakest.map((g) => `${g.label} (${pct(g.resilience)} still on time)`).join('; ')}.`}
        </p>
      ) : (
        <p className="mt-1 text-[13px] text-muted">{r ? 'The start date or carrier has changed since this ran.' : 'Not run yet.'}</p>
      )}
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div>
          <h3 className="mb-1 text-[12.5px] font-semibold">What is simulated</h3>
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
            {params.map((p) => (
              <div key={p.label} className="contents">
                <dt className="text-muted">{p.label}</dt>
                <dd>{p.value}</dd>
              </div>
            ))}
          </dl>
          {def.needsParty && (
            <label className="mt-2 flex items-center gap-2 text-[12.5px]">
              <span className="text-muted">Carrier that stops</span>
              <select className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={party ?? ''} onChange={(e) => setParty(e.target.value)} aria-label="Carrier that stops">
                {PARTIES.filter((p) => p.kind === def.needsParty).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <h3 className="mb-1 mt-3 text-[12.5px] font-semibold">What it assumes</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-[12.5px]">
            {def.assumes.map((a) => (
              <li key={a}>{a}</li>
            ))}
            <li>Delays elsewhere behave as the twin learned them from the event log; the scenario adds to them, it does not replace them.</li>
          </ul>
          {(stale || !r) && (
            <Btn kind="solid" className="mt-3" disabled={busy} onClick={onRun}>
              Run this scenario
            </Btn>
          )}
        </div>
        {r && !stale && (
          <div className="space-y-4">
            <Groups title="By client" groups={r.byClient} />
            <Groups title="By lane" groups={r.byLane} limit={8} />
          </div>
        )}
      </div>
    </section>
  );
}

function Groups({ title, groups, limit }: { title: string; groups: Group[]; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all || !limit ? groups : groups.slice(0, limit);
  const head = 'border-b border-line px-2 py-1 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line2 px-2 py-1';
  return (
    <div>
      <h3 className="mb-1 text-[12.5px] font-semibold">{title}</h3>
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr>
            <th className={cx(head, 'text-left')}>{title.replace('By ', '').replace(/^./, (c) => c.toUpperCase())}</th>
            <th className={cx(head, 'text-right')}>In flight</th>
            <th className={cx(head, 'text-right')}>Late as things stand</th>
            <th className={cx(head, 'text-right')}>Late under the scenario</th>
            <th className={cx(head, 'text-right')}>Extra days</th>
            <th className={cx(head, 'w-[170px] text-left')}>Still on time</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((g) => (
            <tr key={g.key}>
              <td className={cell}>{g.label}</td>
              <td className={cx(cell, 'tnum text-right')}>{g.n}</td>
              <td className={cx(cell, 'tnum text-right')}>{g.lateBase.toFixed(1)}</td>
              <td className={cx(cell, 'tnum text-right', g.extraLate >= 0.5 && 'font-medium')}>{g.lateScen.toFixed(1)}</td>
              <td className={cx(cell, 'tnum text-right')}>{g.extraDays >= 0.05 ? `+${g.extraDays.toFixed(1)}` : '—'}</td>
              <td className={cell}>
                {g.resilience == null ? (
                  <span className="text-muted">late either way</span>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="relative h-[12px] min-w-0 flex-1">
                      <div className="absolute inset-y-[2px] left-0" style={{ width: `${Math.max(0.6, g.resilience * 100)}%`, background: 'var(--s1)', borderRadius: '0 4px 4px 0', opacity: g.n < 3 ? 0.45 : 1 }} />
                    </div>
                    <span className="tnum w-[38px] text-right">{pct(g.resilience)}</span>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {limit && groups.length > limit && (
        <Btn className="mt-1" onClick={() => setAll((v) => !v)}>
          {all ? `Show the top ${limit}` : `Show all ${groups.length}`}
        </Btn>
      )}
    </div>
  );
}
