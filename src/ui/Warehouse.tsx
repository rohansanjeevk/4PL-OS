import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { ordersByShipment } from '@/kernel/stock';
import { projectInventory } from '@/kernel/inventory';
import {
  PACE_GAP_MIN,
  PACE_MIN_CASES,
  STEPS,
  STEP_LABEL,
  STEP_UNIT,
  TYPICAL_DAY,
  TYPICAL_PACE,
  UNITS_PER_LINE,
  UNITS_PER_PALLET,
  adoptMeasuredPace,
  okSetup,
  projectWh,
  sampleDay,
  sampleSetup,
  sitePace,
  volumeFrom,
  type Band,
  type Step,
  type TwinResult,
  type WhatIf,
  type WhSetup,
} from '@/kernel/whtwin';
import { Btn, cx, Empty, Intro, PageHead, Waiting } from './bits';
import { Def } from './Explore';
import { SlottingView } from './Slotting';
import { AutomatedView } from './Automated';
import { runTask } from '@/kernel/workers';
import { LabourView } from './Labour';

const place = (id: string) => LOC[id]?.name ?? id;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const pct = (v: number) => `${Math.round(v * 100)}%`;
const pb = (b: Band) => `${pct(b.mid)} (${pct(b.lo)} to ${pct(b.hi)})`;
const hb = (b: Band) => `${b.mid.toFixed(1)} h (${b.lo.toFixed(1)} to ${b.hi.toFixed(1)})`;
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const mins = (v: number) => `${Math.round(v * 100) / 100} min`;

/** Hourly units for one step as small bars; one series, one colour, the value on hover. */
function Bars({ v, max }: { v: number[]; max: number }) {
  const w = 6;
  return (
    <svg width={v.length * w} height={28} className="block" aria-hidden>
      {v.map((x, i) => (
        <rect key={i} x={i * w} y={28 - (max ? (x / max) * 26 : 0)} width={w - 1.5} height={max ? (x / max) * 26 : 0} rx={1} fill="#257de0">
          <title>
            {clock(i * 60)} to {clock(i * 60 + 60)}: {x}
          </title>
        </rect>
      ))}
    </svg>
  );
}

/** Network → Warehouse (#174): one day at a site, simulated, with what-ifs. */
export function WarehouseView() {
  const k = useKernel();
  const wh = useMemo(() => projectWh(k.events), [k.events]);
  const sites = [...wh.setups.keys()].sort();
  const [siteSel, setSite] = useState('');
  const site = wh.setups.has(siteSel) ? siteSel : (sites[0] ?? '');
  // the setup and the day change only when their figures do: every clock tick and new event re-projects them as new
  // objects, and treating that as a change cleared a what-if within 20 seconds of running it (#299)
  const setupNow = wh.setups.get(site);
  const setupKey = setupNow ? JSON.stringify(setupNow) : '';
  const setup = useMemo(() => setupNow, [setupKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const byShip = useMemo(() => ordersByShipment(k.orders), [k.orders]);
  const inv = useMemo(() => projectInventory(k.events, k.shipments.values(), k.now, undefined, byShip), [k.events, k.shipments, k.now, byShip]);
  const vol = useMemo(() => volumeFrom(inv.positions, site), [inv.positions, site]);
  const pace = useMemo(() => sitePace(k.events, site), [k.events, site]);
  const day = useMemo(() => sampleDay(vol.lines, vol.pallets, 1, vol.fastShare, vol.basis), [vol.lines, vol.pallets, vol.fastShare, vol.basis]);
  const [w, setW] = useState<WhatIf>({});
  const [base, setBase] = useState<TwinResult | null>(null);
  const [alt, setAlt] = useState<{ w: WhatIf; r: TwinResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<WhSetup | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [mode, setMode] = useState<'day' | 'slotting' | 'labour' | 'auto'>('day');
  useEffect(() => {
    setAlt(null);
    if (!setup) return setBase(null);
    let live = true;
    runTask('twin', setup, day).then((r) => live && setBase(r));
    return () => {
      live = false;
    };
  }, [setup, day]);
  const runWhatIf = () => {
    if (!setup) return;
    setBusy(true);
    runTask('twin', setup, day, w)
      .then((r) => setAlt({ w, r }))
      .finally(() => setBusy(false));
  };
  const useSample = async () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    const ids = [...new Set(inv.positions.map((p) => p.site))].filter((x) => LOC[x] && (LOC[x].kind === 'dc' || LOC[x].kind === 'plant'));
    const targets = (ids.length ? ids : LOCATIONS.filter((l) => l.kind === 'dc').map((l) => l.id)).slice(0, 6).sort();
    for (const [i, s] of targets.entries()) {
      const v = volumeFrom(inv.positions, s);
      await k.record({ type: 'WH_SETUP_SET', setup: sampleSetup(s, v.lines, v.pallets, i), sample: true }, 'wh', `sample:${s}:${t}`);
    }
  };
  const save = async () => {
    if (!edit) return;
    if (!okSetup(edit)) return setMsg({ ok: false, t: 'Check the figures: at least one dock and one aisle, shifts of up to 12 hours, and paces above zero.' });
    await k.record({ type: 'WH_SETUP_SET', setup: edit }, 'wh', `setup:${edit.site}:${Date.now()}`);
    setSite(edit.site);
    setEdit(null);
    setMsg({ ok: true, t: `Layout and roster saved for ${place(edit.site)}.` });
  };
  const recordScan = async (step: Step) => {
    const at = Date.now();
    await k.record({ type: 'WH_SCAN', site, step, at }, 'wh', `scan:${site}:${step}:${at}:${Math.floor(Math.random() * 1e9)}`);
    setMsg({ ok: true, t: `Scan recorded: one ${STEP_UNIT[step].replace(/s$/, '')} on ${STEP_LABEL[step].toLowerCase()} at ${place(site)}.` });
  };
  const adoptPace = async () => {
    if (!setup) return;
    const a = adoptMeasuredPace(setup, pace);
    if (!a.adopted.length || !okSetup(a.setup)) return setMsg({ ok: false, t: 'No step has enough scans to adopt yet.' });
    await k.record({ type: 'WH_SETUP_SET', setup: a.setup }, 'wh', `pace:${site}:${Date.now()}`);
    setMsg({ ok: true, t: `Measured pace adopted for ${a.adopted.map((s) => STEP_LABEL[s].toLowerCase()).join(', ')}; the twin now uses it. Steps with too few scans keep the pace in use.` });
  };
  const whatIfText = (x: WhatIf) =>
    [x.extraShift && 'another shift', ...STEPS.filter((s) => x.more?.[s]).map((s) => `${x.more![s]! > 0 ? '+' : ''}${x.more![s]} on ${STEP_LABEL[s].toLowerCase()}`), x.nearDock && 'fast movers near the dock', x.volume && x.volume !== 1 && `volume ${pct(x.volume)}`].filter(Boolean).join(', ') || 'no change';
  const max = (r: TwinResult) => Math.max(1, ...STEPS.flatMap((s) => r.throughput[s]));
  return (
    <div className="scroll-y h-full text-body" aria-label="Warehouse twin">
      <PageHead
        title={
          <>
            Warehouse twin
            <Def name={OTHER_DEFINITIONS.warehouseTwin.name} text={OTHER_DEFINITIONS.warehouseTwin.definition} />
          </>
        }
        sub={
          <>
            <Intro className="" more={<>Trucks are unloaded at docks, pallets put away, order lines picked, and orders packed and loaded by their cut-off. Each figure is the middle of {base?.runs ?? 30} runs with the range across them.</>}>
              One day at a site, minute by minute: where people, docks or staging run out, and what a change would do.
            </Intro>
            <div className="text-small text-amber">Simulated: every figure here comes from a model of the site, not from what happened{wh.hasSample ? ', and the layouts and rosters are sample records' : ''}.</div>
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {sites.length === 0 && !edit ? (
        <div className="mt-3">
          <Empty title="No site has a layout yet">{k.canSimulate ? 'Use sample layouts to practise, or set one up for a site.' : 'Set up a site: its docks, staging space, aisles and who works each shift.'}</Empty>
          <div className="mt-2 flex gap-2">
            {k.canSimulate && (
              <Btn kind="solid" disabled={!k.canWrite} title={k.canWrite ? undefined : 'Your role can read this, not change it'} onClick={useSample}>
                Use sample layouts
              </Btn>
            )}
            <Btn kind="line" disabled={!k.canWrite} onClick={() => setEdit({ ...sampleSetup('', TYPICAL_DAY.lines, TYPICAL_DAY.pallets), site: '' })}>
              Set up a site
            </Btn>
          </div>
        </div>
      ) : (
        !edit &&
        setup && (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select className={input} value={site} onChange={(e) => setSite(e.target.value)} aria-label="Site">
                {sites.map((s) => (
                  <option key={s} value={s}>
                    {place(s)}
                  </option>
                ))}
              </select>
              <span className="text-muted" data-testid="wh-day">
                {day.orders.length} orders ({day.orders.reduce((a, o) => a + o.lines, 0).toLocaleString('en-IN')} lines) and {day.trucks.length} inbound trucks ({day.trucks.reduce((a, t) => a + t.pallets, 0)} pallets), from {day.basis === 'site records' ? `the site’s stock records at ${UNITS_PER_LINE} units a line and ${UNITS_PER_PALLET} a pallet` : 'typical volumes, as the site’s stock records are too few to size a working day'}
              </span>
              <span className="flex flex-wrap gap-2 sm:ml-auto">
                <Btn kind="line" disabled={!k.canWrite} onClick={() => setEdit(JSON.parse(JSON.stringify(setup)))}>
                  Edit layout and roster
                </Btn>
                <Btn disabled={!k.canWrite} onClick={() => setEdit({ ...sampleSetup('', TYPICAL_DAY.lines, TYPICAL_DAY.pallets), site: '' })}>
                  Set up another site
                </Btn>
              </span>
            </div>
            <div className="mt-1 text-[12px] text-muted">
              {setup.layout.docks} docks, staging for {setup.layout.staging} pallets, {setup.layout.aisles} aisles of {setup.layout.bays} bays · {setup.shifts.map((s) => `${s.label} ${s.from}:00–${s.to % 24}:00`).join(', ')} · {setup.paceOwn ? 'the site’s own pace' : 'typical pace (the site’s own not entered)'}
            </div>
            <div className="mt-3 max-w-[980px] rounded-[4px] border border-line bg-raise p-3" aria-label="Pace from scans">
              <div className="font-medium">
                Pace at this site, measured from scans
                <Def name={OTHER_DEFINITIONS.sitePace.name} text={OTHER_DEFINITIONS.sitePace.definition} />
              </div>
              <p className="mt-1 text-[12px] text-muted">
                One scan is one unit done. The measured pace is the median time between one person’s consecutive scans on a step, with its range; gaps over {PACE_GAP_MIN} minutes are breaks and are ignored. It is shown beside the typical pace, never added to it, and the twin keeps the pace in use until an admin adopts the measured one.
              </p>
              <table className="mt-2 w-full" aria-label="Measured pace">
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th className="py-1 font-medium">Step</th>
                    <th className="text-right font-medium">Typical</th>
                    <th className="text-right font-medium">In use</th>
                    <th className="pl-4 font-medium">Measured at this site</th>
                    <th className="text-right font-medium">Cases</th>
                  </tr>
                </thead>
                <tbody>
                  {STEPS.map((s) => {
                    const p = pace[s];
                    return (
                      <tr key={s} className="tnum border-b border-line2">
                        <td className="py-1.5">
                          {STEP_LABEL[s]} <span className="text-muted">per {STEP_UNIT[s].replace(/s$/, '')}</span>
                        </td>
                        <td className="text-right">{mins(TYPICAL_PACE[s])}</td>
                        <td className="text-right">{mins(setup.pace[s])}</td>
                        <td className="pl-4">
                          {p.enough && p.median != null ? (
                            <>
                              <b>{mins(p.median)}</b> <span className="text-muted">({mins(p.lo!)} to {mins(p.hi!)})</span>
                            </>
                          ) : (
                            <span className="text-muted">
                              not enough scans yet ({p.cases} of {PACE_MIN_CASES} gaps), so {setup.paceOwn ? 'the pace in use' : 'the typical pace'} stays
                            </span>
                          )}
                        </td>
                        <td className="text-right text-muted">
                          {p.cases} gaps · {p.scans} scans{p.people ? ` · ${p.people} ${p.people === 1 ? 'person' : 'people'}` : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-muted">Record a scan, one unit done:</span>
                {STEPS.map((s) => (
                  <Btn key={s} disabled={!k.canWrite} onClick={() => void recordScan(s)}>
                    {STEP_LABEL[s]}
                  </Btn>
                ))}
                <span className="ml-auto">
                  <Btn kind="solid" disabled={!k.canWrite || !k.isAdmin || !STEPS.some((s) => pace[s].enough)} title={k.isAdmin ? undefined : 'Only an admin can adopt the measured pace'} onClick={() => void adoptPace()}>
                    Adopt measured pace for the twin
                  </Btn>
                </span>
              </div>
              {!k.isAdmin && STEPS.some((s) => pace[s].enough) && <p className="mt-1 text-[12px] text-muted">Only an admin can adopt the measured pace.</p>}
            </div>
            <div className="mt-3 flex flex-wrap gap-1" role="tablist">
              {(
                [
                  ['day', 'A day'],
                  ['slotting', 'Slotting'],
                  ['labour', 'Labour plan'],
                  ['auto', 'Automated (3D)'],
                ] as const
              ).map(([m, label]) => (
                <button key={m} role="tab" aria-selected={mode === m} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', mode === m ? 'bg-ink text-bg' : 'hover:bg-hover')} onClick={() => setMode(m)}>
                  {label}
                </button>
              ))}
            </div>
            {mode === 'slotting' ? (
              <SlottingView site={site} setup={setup} positions={inv.positions} day={day} />
            ) : mode === 'labour' ? (
              <LabourView setup={setup} day={day} />
            ) : mode === 'auto' ? (
              <AutomatedView setup={setup} staffed={base} lines={vol.lines} items={inv.positions.filter((p) => p.site === site).length} />
            ) : (
              <>

            <h2 className="mt-4 text-section font-semibold">What if</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="What if">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={!!w.extraShift} onChange={(e) => setW({ ...w, extraShift: e.target.checked })} /> another shift after the last
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={!!w.nearDock} onChange={(e) => setW({ ...w, nearDock: e.target.checked })} /> fast movers near the dock
              </label>
              <label className="flex items-center gap-1.5">
                volume
                <input className={cx(input, 'w-[64px]')} inputMode="numeric" value={Math.round((w.volume ?? 1) * 100)} onChange={(e) => setW({ ...w, volume: Math.max(10, Math.min(400, Number(e.target.value) || 100)) / 100 })} aria-label="Volume percent" />%
              </label>
              <Btn onClick={() => setW({ ...w, volume: 1.4 })}>Peak day (140%)</Btn>
              <span className="flex flex-wrap items-center gap-2">
                people added per shift:
                {STEPS.map((s) => (
                  <label key={s} className="flex items-center gap-1">
                    {STEP_LABEL[s]}
                    <input className={cx(input, 'w-[46px]')} inputMode="numeric" value={w.more?.[s] ?? 0} onChange={(e) => setW({ ...w, more: { ...w.more, [s]: Math.round(Number(e.target.value) || 0) } })} aria-label={`People added on ${STEP_LABEL[s]}`} />
                  </label>
                ))}
              </span>
              <Btn busy={!!busy} kind="solid" disabled={busy || !base} onClick={runWhatIf}>
                {busy ? 'Running…' : 'Run the what-if'}
              </Btn>
            </div>

            {!base ? (
              <Waiting className="mt-3">Running {30} days…</Waiting>
            ) : (
              <>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {[{ title: 'As planned', r: base }, ...(alt ? [{ title: `What if: ${whatIfText(alt.w)}`, r: alt.r }] : [])].map(({ title, r }) => (
                    <div key={title} className="rounded-[4px] border border-line bg-raise p-3" data-testid={title === 'As planned' ? 'wh-base' : 'wh-alt'}>
                      <div className="font-medium">{title}</div>
                      <div className="tnum mt-1.5 space-y-0.5">
                        <div>
                          Orders loaded by their cut-off: <b>{pb(r.onTime)}</b> of {r.orders}
                        </div>
                        <div>
                          Busiest step: <b>{STEP_LABEL[r.bottleneck.step]}</b> in {r.bottleneck.runs} of {r.runs} runs
                          {r.overHourAt != null ? `, over an hour of work waiting from about ${clock(r.overHourAt)}` : ', never more than an hour of work waiting'}
                        </div>
                        <div>Docks in use: {pb(r.dockBusy)} · trucks waited {r.truckWaitMin.mid} min for a dock (median)</div>
                        <div className={cx(r.stagingFullMin.mid > 0 && 'text-amber')}>
                          Staging at its fullest: {r.stagingPeak.mid} of {setup.layout.staging} pallets{r.stagingFullMin.mid > 0 ? ` · unloading stopped ${r.stagingFullMin.mid} min for lack of space` : ''}
                        </div>
                        <div className="text-muted">Average walk to a pick: {Math.round(r.pickDistanceM)} m from the dock</div>
                      </div>
                    </div>
                  ))}
                </div>
                <table className="mt-3 w-full max-w-[1100px]" aria-label="Steps">
                  <thead>
                    <tr className="border-b border-line text-left text-muted">
                      <th className="py-1 font-medium">Step</th>
                      <th className="text-right font-medium">People per shift</th>
                      <th className="text-right font-medium">Busy</th>
                      <th className="text-right font-medium">Most work waiting</th>
                      {alt && <th className="text-right font-medium">Busy, what-if</th>}
                      {alt && <th className="text-right font-medium">Waiting, what-if</th>}
                      <th className="pl-4 font-medium">Done per hour, as planned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {STEPS.map((s: Step) => (
                      <tr key={s} className={cx('tnum border-b border-line2', s === base.bottleneck.step && 'bg-amber/10')}>
                        <td className="py-1.5">
                          {STEP_LABEL[s]} <span className="text-muted">({STEP_UNIT[s]})</span>
                        </td>
                        <td className="text-right">{setup.shifts.map((x) => x.people[s]).join(' / ')}</td>
                        <td className="text-right">{pb(base.busy[s])}</td>
                        <td className="text-right">{hb(base.peakQueueH[s])}</td>
                        {alt && <td className="text-right">{pb(alt.r.busy[s])}</td>}
                        {alt && <td className="text-right">{hb(alt.r.peakQueueH[s])}</td>}
                        <td className="pl-4">
                          <Bars v={base.throughput[s]} max={max(base)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-[12px] text-muted">Work waiting is in hours of that step’s work at the people rostered. The bars run from midnight, one per hour; hover for the count.</p>
              </>
            )}
              </>
            )}
          </>
        )
      )}

      {edit && (
        <div className="mt-4 max-w-[1100px] rounded-[4px] border border-line p-3" aria-label="Layout and roster">
          <div className="font-medium">Layout and roster</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select className={input} value={edit.site} onChange={(e) => setEdit({ ...edit, site: e.target.value })} aria-label="Site to set up">
              <option value="">Site…</option>
              {LOCATIONS.filter((l) => l.kind === 'dc' || l.kind === 'plant').map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            {(
              [
                ['docks', 'docks'],
                ['staging', 'pallets of staging'],
                ['aisles', 'aisles'],
                ['bays', 'bays per aisle'],
                ['aisleM', 'm between aisles'],
                ['bayM', 'm per bay'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-1">
                <input className={cx(input, 'w-[64px]')} inputMode="decimal" value={edit.layout[key]} onChange={(e) => setEdit({ ...edit, layout: { ...edit.layout, [key]: Number(e.target.value) } })} aria-label={label} /> {label}
              </label>
            ))}
          </div>
          <div className="mt-3 font-medium">
            Minutes per unit <span className="font-normal text-muted">({edit.paceOwn ? 'the site’s own' : 'typical figures until you enter the site’s own'})</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {STEPS.map((s) => (
              <label key={s} className="flex items-center gap-1">
                {STEP_LABEL[s]}
                <input className={cx(input, 'w-[56px]')} inputMode="decimal" value={edit.pace[s]} onChange={(e) => setEdit({ ...edit, paceOwn: true, pace: { ...edit.pace, [s]: Number(e.target.value) } })} aria-label={`Minutes per unit to ${STEP_LABEL[s]}`} />
                <span className="text-muted">per {STEP_UNIT[s].replace(/s$/, '')}</span>
              </label>
            ))}
            <Btn onClick={() => setEdit({ ...edit, pace: { ...TYPICAL_PACE }, paceOwn: false })}>Use typical figures</Btn>
          </div>
          <div className="mt-3 font-medium">People per shift</div>
          <table className="mt-1">
            <thead>
              <tr className="text-left text-muted">
                <th className="pr-3 font-medium">Shift</th>
                <th className="pr-3 font-medium">Hours</th>
                {STEPS.map((s) => (
                  <th key={s} className="pr-2 font-medium">
                    {STEP_LABEL[s]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {edit.shifts.map((x, i) => (
                <tr key={i}>
                  <td className="pr-3">{x.label}</td>
                  <td className="pr-3">
                    <input className={cx(input, 'w-[44px]')} inputMode="numeric" value={x.from} onChange={(e) => setEdit({ ...edit, shifts: edit.shifts.map((y, j) => (j === i ? { ...y, from: Number(e.target.value) } : y)) })} aria-label={`${x.label} starts`} /> to{' '}
                    <input className={cx(input, 'w-[44px]')} inputMode="numeric" value={x.to} onChange={(e) => setEdit({ ...edit, shifts: edit.shifts.map((y, j) => (j === i ? { ...y, to: Number(e.target.value) } : y)) })} aria-label={`${x.label} ends`} />
                  </td>
                  {STEPS.map((s) => (
                    <td key={s} className="pr-2">
                      <input className={cx(input, 'w-[50px]')} inputMode="numeric" value={x.people[s]} onChange={(e) => setEdit({ ...edit, shifts: edit.shifts.map((y, j) => (j === i ? { ...y, people: { ...y.people, [s]: Number(e.target.value) } } : y)) })} aria-label={`${x.label} people on ${STEP_LABEL[s]}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[12px] text-muted">Hours of the site’s day; a night shift can end after 24 (22 to 30 is 22:00 to 06:00).</p>
          <div className="mt-3 flex gap-2">
            <Btn kind="solid" disabled={!k.canWrite || !edit.site} onClick={save}>
              Save
            </Btn>
            <Btn kind="line" onClick={() => setEdit(null)}>
              Cancel
            </Btn>
          </div>
        </div>
      )}
      {!edit && sites.length > 0 && <p className="mt-3 text-[12px] text-muted">The day’s orders and trucks are drawn for the simulation at the volume stated above; they are not today’s shipments.</p>}
      </div>
    </div>
  );
}
