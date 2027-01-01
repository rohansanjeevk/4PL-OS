import { useEffect, useMemo, useRef, useState } from 'react';
import { FlowView } from 'openflow3d/three';
import { useKernel } from '@/kernel/kernel';
import { STEP_LABEL, type TwinResult, type WhSetup } from '@/kernel/whtwin';
import { ENGINE, RUNS, goodsToPersonSpec, liveSim, optionsFrom, partName, replaySim, type AutoOptions, type AutoResult, type Figure } from '@/kernel/flowsim';
import { sources } from '@/kernel/sources';
import type { Recording, RobotObservations } from '@/kernel/robotreplay';
import { Btn, cx } from './bits';
import { runTask } from '@/kernel/workers';
import { AutoWhatIfPanel } from './AutomatedWhatIf';
import { RecordedRobotOrders } from './RecordedRobotOrders';

const input = 'h-7 w-[64px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const VIEWS = [
  ['orbit', 'Orbit'],
  ['plan', 'Plan'],
  ['walk', 'Walk the floor'],
] as const;

/** Network → Warehouse twin → Automated (3D) (#278): the site as a goods-to-person automated system, live in 3D. */
export function AutomatedView({ setup, staffed, lines, items }: { setup: WhSetup; staffed: TwinResult | null; lines: number; items: number }) {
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
  // recorded robot messages replayed on top of the layout (#281), sandbox only
  const [rec, setRec] = useState<Recording | null>(null);
  const [recNote, setRecNote] = useState<string | null>(null);
  const [recErr, setRecErr] = useState<string | null>(null);
  useEffect(() => {
    if (k.workspace !== 'sandbox') setRec(null);
  }, [k.workspace]);
  // the live view: rebuilt whenever the layout or the replayed recording changes
  useEffect(() => {
    if (!host.current) return;
    let v: FlowView | null = null;
    try {
      let source = liveSim(spec);
      if (rec) {
        const r = replaySim(spec, rec);
        source = r.sim;
        setRecNote(r.skipped ? `${r.skipped.toLocaleString('en-IN')} messages had no usable position and are not drawn.` : null);
      } else setRecNote(null);
      v = new FlowView({ container: host.current, source, speed });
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
  }, [spec, rec]);
  useEffect(() => {
    if (view.current) view.current.speed = speed;
  }, [speed]);
  useEffect(() => {
    view.current?.setView(mode);
  }, [mode]);
  useEffect(() => setRes(null), [spec]);
  const run = () => {
    setBusy(true);
    runTask('automated', spec)
      .then(setRes)
      .finally(() => setBusy(false));
  };
  const fmt = (name: string, v: number): string => (/busy/.test(name) ? `${Math.round(v * 100)}%` : /time \(s\)/.test(name) ? `${Math.round(v)} s` : Math.round(v).toLocaleString('en-IN'));
  const label = (name: string) => name.replace(' (s)', '');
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
      {k.workspace === 'sandbox' && <RecordedRobots rec={rec} note={recNote} err={recErr} onRec={(r) => (setRec(r), setRecErr(null))} onErr={setRecErr} />}
      {fail ? <div className="mt-2 rounded-[4px] border border-line p-4 text-muted">{fail}</div> : <div ref={host} className="mt-2 h-[420px] w-full overflow-hidden rounded-[6px] border border-line bg-[#0b1220]" aria-label="Automated warehouse in 3D" />}
      <div className="mt-3 flex items-center gap-3">
        <h3 className="text-[13px] font-semibold">An hour of operation</h3>
        <Btn busy={!!busy} disabled={busy} onClick={run}>
          {busy ? 'Running…' : `Run ${RUNS} seeded hours`}
        </Btn>
        <span className="text-[11.5px] text-muted">The same seeds give the same figures, so a change is compared on the same draws.</span>
      </div>
      {res && <Results res={res} staffed={staffed} fmt={fmt} label={label} />}
      <AutoWhatIfPanel o={o} />
      <p className="mt-2 text-[11.5px] text-muted">{k.workspace === 'sandbox' ? 'Practice data. ' : ''}Flow logic, not physics: totes follow conveyor paths and equipment rules. Engine: {ENGINE.name} {ENGINE.version}, {ENGINE.licence}.</p>
    </div>
  );
}

/** Recorded VDA 5050 robot messages replayed in the 3D view (#281): the sample, or a file the team exported. */
function RecordedRobots({ rec, note, err, onRec, onErr }: { rec: Recording | null; note: string | null; err: string | null; onRec: (r: Recording | null) => void; onErr: (e: string | null) => void }) {
  const [loading, setLoading] = useState(false);
  const [observed, setObserved] = useState<RobotObservations | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let cancelled = false;
    setObserved(null);
    if (rec) sources.practiceRobots.observe('sandbox', rec).then(r => { if (!cancelled) setObserved(r); }).catch(() => { if (!cancelled) onErr('Could not summarise the recorded positions.'); });
    return () => { cancelled = true; };
  }, [rec, onErr]);
  const load = (p: Promise<Recording>) => {
    setLoading(true);
    onErr(null);
    p.then(onRec)
      .catch((e) => onErr((e as Error).message))
      .finally(() => setLoading(false));
  };
  const rejected = rec ? Object.entries(rec.rejected) : [];
  const mins = rec ? Math.max(1, Math.round(rec.spanS / 60)) : 0;
  return (
    <div className="mt-3 rounded-[4px] border border-line p-3" aria-label="Recorded robots" data-testid="recorded-robots">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold">Recorded robots</h3>
        <Btn kind="line" disabled={loading} onClick={() => load(sources.practiceRobots.sample('sandbox'))}>
          Replay the sample recording
        </Btn>
        <Btn kind="line" disabled={loading} onClick={() => file.current?.click()}>
          Replay a recorded file
        </Btn>
        <input
          ref={file}
          type="file"
          accept=".jsonl,.json,.txt,application/json"
          className="hidden"
          aria-label="Recorded robot messages file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) load(f.text().then((t) => sources.practiceRobots.read('sandbox', f.name, t)));
          }}
        />
        {rec && (
          <Btn kind="line" onClick={() => onRec(null)}>
            Stop the replay
          </Btn>
        )}
      </div>
      <p className="mt-1 text-[11.5px] text-muted">
        VDA 5050 state messages your robots sent, one JSON message a line (or an MQTT dump with topic and payload), replayed at the time each was recorded. Sandbox only: a recording is past data, so it moves robots in this view and writes nothing.
      </p>
      {rec && <RecordedRobotOrders rec={rec} />}
      {loading && <p className="mt-1 text-[12px] text-muted">Reading the recording…</p>}
      {err && (
        <p className="mt-1 text-[12px] text-red" role="alert">
          {err}
        </p>
      )}
      {rec && (
        <p className="mt-1 text-[12px]" data-testid="recorded-robots-summary">
          <span className="text-amber">{rec.sample ? 'Sample recording, made up for practice. ' : 'Recorded messages, not live. '}</span>
          Replaying {rec.messages.length.toLocaleString('en-IN')} messages from {rec.vehicles.length} {rec.vehicles.length === 1 ? 'robot' : 'robots'} ({rec.vehicles.slice(0, 6).join(', ')}
          {rec.vehicles.length > 6 ? ', …' : ''}), {mins} {mins === 1 ? 'minute' : 'minutes'} from {rec.name}.
          {rejected.length ? ` Left out: ${rejected.map(([why, n]) => `${n.toLocaleString('en-IN')} ${why}`).join(', ')}.` : ''} {note}
        </p>
      )}
      {rec && observed && <section className="mt-3 border-t border-line pt-2" aria-label="Recorded movement observations">
        <h4 className="font-medium">Movement observations {observed.sample ? '(simulated sample)' : '(recorded positions)'}</h4>
        <p className="text-[11.5px] text-muted">Estimated straight-line displacement rates, calculated as displacement divided by time using pairs at most {observed.maxGapS} seconds apart on the same named map where both readings say the robot is driving. If positions are accurate this is a lower bound on average path speed; routes and position errors are unknown. Quartiles describe these intervals only, not the simulation or a forecast. No model setting changes.</p>
        <ul className="mt-1 space-y-1 text-[12px]">
          {observed.robots.map(r => <li key={r.vehicle}><strong>{r.vehicle}</strong>: {r.intervals} usable interval{r.intervals === 1 ? '' : 's'} · {r.speed ? `${r.speed.median.toFixed(2)} m/s median, middle half ${r.speed.low.toFixed(2)}–${r.speed.high.toFixed(2)} m/s` : 'at least 3 intervals are needed for quartiles'}. Excluded: {r.excluded.time} invalid time, {r.excluded.gap} long gap, {r.excluded.map} missing or changed map, {r.excluded.driving} not marked driving at both ends, {r.excluded.displacement} invalid displacement. Health recorded: {r.health.battery ? `battery ${r.health.battery.first}% first, ${r.health.battery.last}% last, ${r.health.battery.lowest}% lowest (${r.health.battery.readings} readings)` : 'no valid battery readings'}; {r.health.chargingMessages} charging and {r.health.pausedMessages} paused messages; {r.health.warningEpisodes} warning and {r.health.fatalEpisodes} fatal error episodes (consecutive repeats count once). Recorded order IDs: {r.orders.distinct} distinct across {r.orders.messages} messages{r.orders.examples.length ? `; first seen: ${r.orders.examples.join(', ')}${r.orders.distinct > r.orders.examples.length ? ', …' : ''}` : ''}.</li>)}
        </ul>
        <p className="mt-1 text-[11.5px] text-muted">Order IDs are observations in this recording, not completed jobs or live assignments. IDs are read up to 80 characters.</p>
      </section>}
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
function Rows({ label, rows, show, high }: { label: string; rows: Figure[]; show: (f: Figure, v: number) => string; high?: (f: Figure) => boolean }) {
  return (
    <table className="tnum mt-1 w-full max-w-[640px]" aria-label={label}>
      <thead>
        <tr className="border-b border-line text-left text-muted">
          <th className="py-1 font-medium">{label}</th>
          <th className="text-right font-medium">Middle run</th>
          <th className="text-right font-medium">Range over the runs</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => (
          <tr key={f.name} className={cx('border-b border-line2', high?.(f) && 'font-semibold')}>
            <td className="py-1.5">{f.name}</td>
            <td className="text-right">{show(f, f.mid)}</td>
            <td className="text-right text-muted">
              {show(f, f.lo)} to {show(f, f.hi)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
/** The measures from the seeded hours (#279): throughput, each machine's busy share, the shifting bottleneck and what is left waiting. */
function Results({ res, staffed, fmt, label }: { res: AutoResult; staffed: TwinResult | null; fmt: (n: string, v: number) => string; label: (n: string) => string }) {
  const through = res.figures.filter((f) => !/busy$/.test(f.name)).map((f) => ({ ...f, name: label(f.name), key: f.name }));
  const equipment = res.equipment.map((f) => ({ ...f, name: partName(f.name) }));
  const usual = res.usualBottleneck;
  const lph = res.figures.find((f) => f.name === 'Lines picked per hour');
  const top = res.equipment[0];
  // the staffed twin: pick lines per working hour (the hours with picking), and the pickers' busy share
  const pickHours = staffed ? staffed.throughput.pick.filter((x) => x > 0) : [];
  const staffedLph = pickHours.length ? Math.round(pickHours.reduce((a, x) => a + x, 0) / pickHours.length) : null;
  return (
    <div className="mt-2 grid gap-4" aria-label="Automated measures">
      <div>
        <h4 className="text-[12.5px] font-semibold">Throughput and time in the system</h4>
        <Rows label="Figure" rows={through} show={(f, v) => fmt((f as any).key, v)} />
      </div>
      <div>
        <h4 className="text-[12.5px] font-semibold">How busy each machine is</h4>
        <p className="text-[11.5px] text-muted">Share of the hour each pick station, lift and shuttle level was working. Above 85% leaves little room for a peak.</p>
        <Rows label="Equipment" rows={equipment} show={(_, v) => pct(v)} high={(f) => f.mid >= 0.85} />
      </div>
      <div>
        <h4 className="text-[12.5px] font-semibold">Where the flow is held up</h4>
        {res.bottleneck.length ? (
          <>
            <p className="text-[11.5px] text-muted">
              {usual ? `${partName(usual.id)} was the bottleneck longest in ${usual.runs} of ${res.runs} runs. ` : ''}A part is the bottleneck while it works without a break for longer than any other; where one hands over to another, both count. Shown as the share of the hour.
            </p>
            <Rows label="Bottleneck" rows={res.bottleneck.slice(0, 6).map((f) => ({ ...f, name: partName(f.name) }))} show={(_, v) => pct(v)} />
          </>
        ) : (
          <p className="text-muted" data-testid="auto-no-bottleneck">
            Nothing worked without a break long enough to hold up the flow at this order rate: the layout has room to spare.
          </p>
        )}
      </div>
      <div>
        <h4 className="text-[12.5px] font-semibold">What is left waiting at the end of the hour</h4>
        <Rows label="Waiting" rows={res.queues} show={(_, v) => Math.round(v).toLocaleString('en-IN')} />
      </div>
      {staffed && lph && (
        <div data-testid="auto-beside">
          <h4 className="text-[12.5px] font-semibold">Beside the staffed site</h4>
          <table className="tnum mt-1 w-full max-w-[640px]" aria-label="Staffed and automated">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium" />
                <th className="text-right font-medium">Staffed site (the day)</th>
                <th className="text-right font-medium">Automated (one hour)</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line2">
                <td className="py-1.5">Lines picked per hour</td>
                <td className="text-right">{staffedLph == null ? '–' : `${staffedLph.toLocaleString('en-IN')} lines`}</td>
                <td className="text-right">
                  {Math.round(lph.mid).toLocaleString('en-IN')} lines <span className="text-muted">({Math.round(lph.lo)} to {Math.round(lph.hi)})</span>
                </td>
              </tr>
              <tr className="border-b border-line2">
                <td className="py-1.5">Busiest resource</td>
                <td className="text-right">
                  {STEP_LABEL[staffed.bottleneck.step]}, {pct(staffed.busy[staffed.bottleneck.step].mid)} busy
                </td>
                <td className="text-right">{top ? `${partName(top.name)}, ${pct(top.mid)} busy` : '–'}</td>
              </tr>
              <tr className="border-b border-line2">
                <td className="py-1.5">Pickers or pick stations busy</td>
                <td className="text-right">
                  {pct(staffed.busy.pick.mid)} <span className="text-muted">({pct(staffed.busy.pick.lo)} to {pct(staffed.busy.pick.hi)})</span>
                </td>
                <td className="text-right">
                  {(() => {
                    const st = res.equipment.filter((e) => /^pick\d+$/.test(e.name));
                    return st.length ? `${pct(st.reduce((a, e) => a + e.mid, 0) / st.length)} on average` : '–';
                  })()}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="mt-1 text-[11.5px] text-muted">Both are simulated. The staffed figures are over the day’s working hours with its {staffed.runs} runs; the automated ones are one hour at the day’s average order rate. They are compared side by side, never added. The automated layout picks what arrives, so at this rate its lines per hour show demand, not its ceiling: raise orders per hour until a machine passes 85% or work is left waiting to find that.</p>
        </div>
      )}
      <p className="text-[11.5px] text-muted" data-testid="auto-seed">
        Seeds {res.seed} to {res.seed + res.runs - 1}, one per run, so every figure here reproduces exactly.
      </p>
    </div>
  );
}
