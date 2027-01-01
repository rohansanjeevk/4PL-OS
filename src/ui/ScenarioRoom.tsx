import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError, getSample } from '@/kernel/ai';
import { scenarioFromText } from '@/kernel/aitasks';
import { CLIENT, LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { fmtKg } from '@/kernel/carbon';
import type { StepModel } from '@/kernel/twin';
import type { ShipmentState } from '@/kernel/types';
import {
  KIND_LABEL,
  SCENARIO_KINDS,
  carriersFor,
  checkSettings,
  countryName,
  defFromSettings,
  describe,
  filterSavedScenarios,
  placesFor,
  projectScenarios,
  readScenario,
  runScenario,
  usesHours,
  type Reading,
  type SavedScenarioQueue,
  type ScenarioKind,
  type ScenarioSettings,
  type ScenarioSummary,
} from '@/kernel/scenario';
import { learnedDisruptionDelay, monthOf } from '@/kernel/learndisruption';
import { LearnedDelayLine, useDisruptionHistory } from './LearnedDelay';
import { Btn, cx, PageHead } from './bits';

const RUNS = 400;
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} crore` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const dateIn = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fromDateIn = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getTime();
};
const EXAMPLES = ['Nhava Sheva closed for 10 days from next Monday', 'Roads in India 40% slower for a week', 'Maersk goes bust', 'Customs system down at Chennai for 3 days'];
const COUNTRIES = [...new Set(LOCATIONS.map((l) => l.country))];

/** Describe a what-if in words, check the settings, run it through the twin, and keep the runs to compare. */
export function ScenarioRoom({ model, own }: { model: StepModel | null; own: ShipmentState[] }) {
  const k = useKernel();
  const [text, setText] = useState('');
  const [reading, setReading] = useState<(Reading & { by: 'claude' | 'rules'; why?: string }) | null>(null);
  const [form, setForm] = useState<ScenarioSettings | null>(null);
  const [busy, setBusy] = useState<'reading' | 'running' | null>(null);
  const [run, setRun] = useState<{ settings: ScenarioSettings; summary: ScenarioSummary; text: string } | null>(null);
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const liveN = own.filter((s) => !s.actualDelivery).length;
  const history = useMemo(() => projectScenarios(k.events), [k.events]);
  const [queue, setQueue] = useState<SavedScenarioQueue>('all');
  const shownHistory = filterSavedScenarios(history, queue);
  const { history: delayHistory, adopted: adoptedDelays } = useDisruptionHistory();
  const problems = form ? checkSettings(form, Date.now()) : [];
  const head = 'border-b border-line px-2 py-1 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line2 px-2 py-1';
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink';

  const read = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy('reading');
    setSaved(null);
    const now = Date.now();
    try {
      if (!(await getSample())) throw new AiError('unavailable', '');
      const r = await scenarioFromText(t, now);
      setReading({ ...r, by: 'claude' });
      setForm(r.settings);
    } catch (e) {
      const r = readScenario(t, now);
      setReading({ ...r, by: 'rules', why: e instanceof AiError && e.code === 'unavailable' ? 'No AI in this environment, so the words were read by keyword.' : 'Claude could not read it just now, so the words were read by keyword.' });
      setForm(r.settings);
    } finally {
      setBusy(null);
    }
  };
  const go = () => {
    if (!model || !form || problems.length) return;
    setBusy('running');
    setSaved(null);
    const settings = form;
    setTimeout(() => {
      try {
        const r = runScenario(model, own, Date.now(), settings, k.radar?.incidents ?? [], k.lateCost, { runs: RUNS });
        setRun({ settings, summary: r.summary, text: text.trim() });
        setName(describe(settings));
      } finally {
        setBusy(null);
      }
    }, 30);
  };
  const save = async () => {
    if (!run) return;
    const scenarioId = `sc-${run.summary.ranAt.toString(36)}`;
    await k.record({ type: 'SCENARIO_SAVED', scenarioId, name: name.trim().slice(0, 120) || describe(run.settings), text: run.text.slice(0, 2000), settings: run.settings, summary: run.summary }, 'scenario', scenarioId);
    setSaved(scenarioId);
  };
  const remove = (id: string) => k.record({ type: 'SCENARIO_REMOVED', scenarioId: id }, 'scenario', `${id}:removed:${Date.now()}`);
  const set = (p: Partial<ScenarioSettings>) => form && setForm({ ...form, ...p });
  const setKind = (kind: ScenarioKind) => {
    if (!form) return;
    const fit = form.locs.filter((l) => placesFor(kind).some((p) => p.id === l));
    setForm({ ...form, kind, locs: fit, country: kind === 'road' ? form.country ?? 'IN' : form.country, hours: usesHours(kind) ? form.hours || (kind === 'canal' ? 288 : 60) : form.hours });
  };

  if (!model) return <div className="px-5 py-6 text-[13px] text-muted">The twin needs at least 20 shipments in the log to learn from before it can run a scenario.</div>;
  if (!liveN) return <div className="px-5 py-6 text-[13px] text-muted">Nothing in flight. A scenario runs against the shipments moving now.</div>;

  return (
    <div data-testid="scenario-room">
      <PageHead
        title="Scenario room"
        sub={
          <>
            <div>Describe a disruption in your own words. It is turned into settings you can check and correct before anything runs.</div>
            <div className="max-w-[90ch] text-small text-amber">
              Every figure here is simulated: the twin’s {RUNS} futures of the {liveN} shipments in flight now{k.canSimulate ? ' (simulated shipments, in the sandbox)' : ''}, with and without the scenario, on the same random draws. Nothing here has happened.
            </div>
          </>
        }
      />
      <section className="border-b border-line px-5 py-3">
        <form
          className="mt-2 flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            read();
          }}
        >
          <textarea className="min-h-[52px] w-[min(640px,100%)] rounded-[4px] border border-line bg-raise px-2 py-1.5 text-[13px]" value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe the scenario" placeholder="For example: Nhava Sheva closed for 10 days from next Monday" maxLength={2000} />
          <Btn busy={!!(busy === 'reading')} kind="solid" type="submit" disabled={!text.trim() || !!busy}>
            {busy === 'reading' ? 'Reading…' : 'Read it'}
          </Btn>
        </form>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="text-muted">Try:</span>
          {EXAMPLES.map((x) => (
            <button key={x} type="button" className="rounded-[4px] border border-line px-1.5 py-0.5 hover:bg-hover" onClick={() => setText(x)}>
              {x}
            </button>
          ))}
        </div>
      </section>

      {reading && form && (
        <section className="border-b border-line px-5 py-3" aria-label="Scenario settings">
          <h3 className="text-[12.5px] font-semibold">Check the settings</h3>
          <p className="text-[12px] text-muted" data-testid="scenario-read-by">
            {reading.by === 'claude' ? 'Read by Claude, checked against the places and carriers the OS knows.' : reading.why}
          </p>
          {(reading.read.length > 0 || reading.notes.length > 0) && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px]" aria-label="What was read">
              {reading.read.map((r) => (
                <li key={r}>{r}</li>
              ))}
              {reading.notes.map((n) => (
                <li key={n} className="text-amber">
                  {n}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 grid max-w-[760px] grid-cols-[150px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-[12.5px]">
            <label htmlFor="sc-kind" className="text-muted">
              What happens
            </label>
            <select id="sc-kind" className={sel} value={form.kind} onChange={(e) => setKind(e.target.value as ScenarioKind)}>
              {SCENARIO_KINDS.map((x) => (
                <option key={x} value={x}>
                  {KIND_LABEL[x]}
                </option>
              ))}
            </select>
            {(form.kind === 'port' || form.kind === 'customs' || form.kind === 'aircap') && (
              <>
                <span className="text-muted">Where</span>
                <div className="flex flex-wrap gap-x-3 gap-y-1" role="group" aria-label="Where">
                  {placesFor(form.kind).map((p) => (
                    <label key={p.id} className="flex items-center gap-1">
                      <input type="checkbox" checked={form.locs.includes(p.id)} onChange={(e) => set({ locs: e.target.checked ? [...form.locs, p.id] : form.locs.filter((l) => l !== p.id) })} />
                      {p.name}
                    </label>
                  ))}
                </div>
              </>
            )}
            {form.kind === 'road' && (
              <>
                <label htmlFor="sc-country" className="text-muted">
                  Country
                </label>
                <select id="sc-country" className={sel} value={form.country ?? ''} onChange={(e) => set({ country: e.target.value })}>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {countryName(c)}
                    </option>
                  ))}
                </select>
              </>
            )}
            {form.kind === 'carrier' && (
              <>
                <label htmlFor="sc-party" className="text-muted">
                  Carrier that stops
                </label>
                <select id="sc-party" className={sel} value={form.party ?? ''} onChange={(e) => set({ party: e.target.value || undefined })}>
                  <option value="">Choose a carrier</option>
                  {carriersFor().map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.kind})
                    </option>
                  ))}
                </select>
              </>
            )}
            <label htmlFor="sc-start" className="text-muted">
              Starts
            </label>
            <input id="sc-start" type="date" className={cx(sel, 'w-[150px]')} value={dateIn(form.start)} onChange={(e) => e.target.value && set({ start: fromDateIn(e.target.value) })} />
            <label htmlFor="sc-days" className="text-muted">
              Lasts (days)
            </label>
            <input id="sc-days" type="number" min={1} max={60} className={cx(sel, 'w-[90px]')} value={form.days} onChange={(e) => set({ days: Number(e.target.value) })} />
            {usesHours(form.kind) && (
              <>
                <label htmlFor="sc-hours" className="text-muted">
                  Delay at the peak (hours)
                </label>
                <input id="sc-hours" type="number" min={6} max={480} className={cx(sel, 'w-[90px]')} value={form.hours} onChange={(e) => set({ hours: Number(e.target.value) })} />
              </>
            )}
            {form.kind === 'road' && (
              <>
                <label htmlFor="sc-factor" className="text-muted">
                  Road legs take longer by (%)
                </label>
                <input id="sc-factor" type="number" min={5} max={100} className={cx(sel, 'w-[90px]')} value={Math.round(form.factor * 100)} onChange={(e) => set({ factor: Number(e.target.value) / 100 })} />
              </>
            )}
          </div>
          {problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[12.5px] text-red" aria-label="Settings to fix">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {problems.length === 0 && (
            <div className="mt-3">
              <h4 className="mb-1 text-[12px] font-semibold">What will be simulated</h4>
              <dl className="grid max-w-[760px] grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12.5px]">
                {defFromSettings(form)
                  .params({ start: form.start, party: form.party })
                  .map((p) => (
                    <div key={p.label} className="contents">
                      <dt className="text-muted">{p.label}</dt>
                      <dd>{p.value}</dd>
                    </div>
                  ))}
              </dl>
              {(form.kind === 'port' || form.kind === 'customs') && form.locs.length > 0 && (
                <div className="mt-3 max-w-[760px] space-y-1.5" aria-label="Delay learned from history, or the assumption">
                  <h4 className="text-[12px] font-semibold">Delay learned from history, beside the hours entered</h4>
                  <p className="text-[12px] text-muted">
                    This run uses the hours entered above, whatever they are. A learned delay an admin adopts applies to the library and weather scenarios in the stress test for that kind, place and month.
                    {form.kind === 'port' ? ' No strike is recorded on a leg, so a port stoppage learns from port congestion recorded at that port.' : ''}
                  </p>
                  {form.locs.map((loc) => (
                    <LearnedDelayLine
                      key={loc}
                      l={learnedDisruptionDelay(
                        delayHistory,
                        form.kind === 'port'
                          ? { kind: 'PORT_CONGESTION', place: loc, mode: 'ocean', month: monthOf(form.start), assumedH: form.hours, assumedText: `${form.hours} h at the peak at ${LOC[loc]?.name ?? loc}, as entered above` }
                          : { kind: 'CUSTOMS_HOLD', place: loc, month: monthOf(form.start), assumedH: form.hours, assumedText: `${form.hours} h at the peak at ${LOC[loc]?.name ?? loc}, as entered above` },
                        adoptedDelays,
                      )}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          <Btn busy={!!(busy === 'running')} kind="solid" className="mt-3" disabled={!!busy || problems.length > 0} onClick={go}>
            {busy === 'running' ? 'Running…' : 'Run this scenario'}
          </Btn>
        </section>
      )}

      {run && <Result run={run} name={name} setName={setName} onSave={save} saved={!!saved} />}

      <section className="px-5 py-3" aria-label="Saved scenarios">
        <h3 className="text-[12.5px] font-semibold">Saved scenarios</h3>
        {history.length === 0 ? (
          <p className="text-[12.5px] text-muted">None saved yet. Run a scenario and save it to compare it with others.</p>
        ) : (
          <>
            <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="Saved scenarios queue">
              {(
                [
                  ['late', 'Makes deliveries late', 'Queue: saved runs that add late deliveries'],
                  ['no-late', 'No extra late', 'Queue: saved runs that add no late deliveries'],
                  ['moves', 'With moves', 'Queue: saved runs with recovery moves'],
                  ['no-moves', 'No moves', 'Queue: saved runs with no recovery moves'],
                  ['all', 'All saved', 'Queue: every saved run'],
                ] as [SavedScenarioQueue, string, string][]
              ).map(([val, label, aria]) => (
                <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-2 text-[12px] text-muted" data-testid="saved-scenario-queue-count">
                {shownHistory.length} of {history.length} shown
              </span>
            </div>
            {shownHistory.length === 0 ? (
              <p className="mt-1 text-[12.5px] text-muted">No saved scenario in this queue.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="mt-1 w-full min-w-[720px] border-collapse text-[12.5px]" aria-label="Saved scenarios to compare">
            <thead>
              <tr>
                <th className={cx(head, 'text-left')}>Scenario</th>
                <th className={cx(head, 'text-left')}>Run</th>
                <th className={cx(head, 'text-right')}>Extra late deliveries</th>
                <th className={cx(head, 'text-right')}>Cost of the delay</th>
                <th className={cx(head, 'text-right')}>Moves (cost)</th>
                <th className={head} />
              </tr>
            </thead>
            <tbody>
                  {shownHistory.map((h) => (
                <tr key={h.scenarioId}>
                  <td className={cell}>
                    <div className="font-medium">{h.name}</div>
                    <div className="text-[11.5px] text-muted">{describe(h.settings)}, {h.settings.days} days from {new Date(h.settings.start).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</div>
                  </td>
                  <td className={cx(cell, 'text-muted')}>
                    {new Date(h.summary.ranAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}, {h.summary.n} in flight
                  </td>
                  <td className={cx(cell, 'tnum text-right')}>
                    +{h.summary.extraLate.toFixed(1)} <span className="text-[11.5px] text-muted">({h.summary.extraLateRange[0]} to {h.summary.extraLateRange[1]})</span>
                  </td>
                  <td className={cx(cell, 'tnum text-right')}>
                    {inr(h.summary.exposureInr)} <span className="text-[11.5px] text-muted">({inr(h.summary.exposureRange[0])} to {inr(h.summary.exposureRange[1])})</span>
                  </td>
                  <td className={cx(cell, 'tnum text-right')}>{h.summary.moves.length ? `${h.summary.moves.length} (${inr(h.summary.movesCostInr)})` : 'none'}</td>
                  <td className={cx(cell, 'whitespace-nowrap text-right')}>
                    <Btn
                      kind="line"
                      onClick={() => {
                        setText(h.text);
                        setForm(h.settings);
                        setReading({ settings: h.settings, read: [], notes: [], complete: true, by: 'rules', why: `Loaded from “${h.name}”. Run it again to see it against today's shipments.` });
                      }}
                    >
                      Load
                    </Btn>{' '}
                    <Btn onClick={() => remove(h.scenarioId)} title={`Remove ${h.name}`}>
                      Remove
                    </Btn>
                  </td>
                </tr>
              ))}
                    </tbody>
                </table>
              </div>
            )}
          </>
        )}
        <p className="mt-1.5 text-[12px] text-muted">Each saved run is against the shipments in flight on the day it ran, so runs from different days are not like for like. {OTHER_DEFINITIONS.scenarioImpact.definition}</p>
      </section>
    </div>
  );
}

function Result({ run, name, setName, onSave, saved }: { run: { settings: ScenarioSettings; summary: ScenarioSummary }; name: string; setName: (v: string) => void; onSave: () => void; saved: boolean }) {
  const s = run.summary;
  const head = 'border-b border-line px-2 py-1 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line2 px-2 py-1';
  return (
    <section className="border-b border-line bg-panel px-5 py-3" data-testid="scenario-result" aria-label="Scenario result">
      <h3 className="text-[15px] font-semibold">{describe(run.settings)}</h3>
      <p className="mt-1 max-w-[110ch] text-[13.5px] leading-[1.5]" data-testid="scenario-summary">
        {s.hit === 0
          ? `None of the ${s.n} shipments in flight would be touched by this in any simulated future.`
          : `${s.hit} of the ${s.n} shipments in flight are in its path. About ${s.extraLate.toFixed(1)} more would deliver late (between ${s.extraLateRange[0]} and ${s.extraLateRange[1]} in most futures), adding ${s.extraDays.toFixed(0)} days late, costed at about ${inr(s.exposureInr)} (${inr(s.exposureRange[0])} to ${inr(s.exposureRange[1])}).`}
        {s.extraFreightInr > 0 && ` Separately, about ${inr(s.extraFreightInr)} in extra freight, an estimate not added to the cost of the delay.`}
        {s.co2ExtraKg > 0 && ` The longer route adds about ${fmtKg(s.co2ExtraKg)} CO2e.`}
      </p>
      <div className="mt-2 grid gap-4 lg:grid-cols-2">
        <div className="text-[12.5px]">
          {s.clients.length > 0 && (
            <p>
              <span className="text-muted">Hardest hit: </span>
              {s.clients.map((c) => `${CLIENT[c.clientId]?.short ?? c.clientId} (+${c.extraLate.toFixed(1)} late)`).join(', ')}
            </p>
          )}
          {s.weakest.length > 0 && (
            <p className="mt-1">
              <span className="text-muted">Weakest lanes: </span>
              {s.weakest.map((w) => `${w.label} (${pct(w.resilience)} still on time)`).join('; ')}
            </p>
          )}
          <p className="mt-1">
            <span className="text-muted">Resilience: </span>
            {pct(s.resilience)} of the shipments on time as things stand would still be on time.
          </p>
        </div>
        <div>
          <h4 className="mb-1 text-[12.5px] font-semibold">What the ops room would do</h4>
          {s.moves.length === 0 ? (
            <p className="text-[12.5px] text-muted" data-testid="scenario-no-moves">
              {s.hit === 0
                ? 'Nothing to do: nothing is in its path.'
                : `No move pays for itself here. The ${s.considered} hardest-hit shipments were priced with every lever still open; none avoids more cost of lateness than it costs, or cuts a premium client's late chance by 20 points. Nobody can end the disruption itself, so the next step is telling the clients affected.`}
            </p>
          ) : (
            <>
              <table className="w-full border-collapse text-[12.5px]" aria-label="Recovery moves under the scenario">
                <thead>
                  <tr>
                    <th className={cx(head, 'text-left')}>Shipment</th>
                    <th className={cx(head, 'text-left')}>Move</th>
                    <th className={cx(head, 'text-right')}>Cost</th>
                    <th className={cx(head, 'text-right')}>Avoids</th>
                    <th className={cx(head, 'text-right')}>Late chance</th>
                  </tr>
                </thead>
                <tbody>
                  {s.moves.map((m) => (
                    <tr key={m.id}>
                      <td className={cell}>
                        {m.ref || m.sid} <span className="text-muted">{CLIENT[m.clientId]?.short ?? m.clientId}</span>
                      </td>
                      <td className={cell}>
                        {m.label} <span className="text-muted">at {m.where}</span>
                        {m.onTop && <div className="text-small text-muted">On top of the move above, it adds {inr(m.avoidedInr)}. Alone it would avoid {inr(m.onTop.aloneInr)}.</div>}
                      </td>
                      <td className={cx(cell, 'tnum text-right')}>{inr(m.costInr)}</td>
                      <td className={cx(cell, 'tnum text-right')}>{inr(m.avoidedInr)}</td>
                      <td className={cx(cell, 'tnum text-right')}>
                        {pct(m.pBase)} → {pct(m.pPlan)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-[12px] text-muted">
                {s.moves.length} move{s.moves.length === 1 ? '' : 's'} for {inr(s.movesCostInr)} of the {inr(s.budgetInr)} incident budget{s.provenBest ? ', the best set within the budget and capacity' : ', the best set found before the search stopped'}. A plan only: nothing is booked from here; the ops room asks a person before anything is spent.
              </p>
            </>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input className="h-7 w-[min(360px,100%)] rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name for this scenario" maxLength={120} />
        <Btn kind="line" disabled={saved} onClick={onSave}>
          {saved ? 'Saved' : 'Save scenario'}
        </Btn>
      </div>
    </section>
  );
}
