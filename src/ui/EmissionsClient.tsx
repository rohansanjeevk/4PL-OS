// One client's emissions report, their target and the trend against it, and what moving part of a lane to another
// mode would save (#134), and a pathway of levers to the target (#183). Shown in Analytics → Emissions when a client
// is chosen in the filter. Cost here is internal: this screen is for staff, and the report pack drops it.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import { fmtKg } from '@/kernel/carbon';
import { BASELINE_DAYS, MIN_BASELINE, clientReport, draftTarget, modalShift, projectEmissionTargets, targetStatus, trend, type EmissionsTarget, type Est, type EstParts, type TrendMonth } from '@/kernel/carbonreport';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { DEFAULT_PATH_SETTINGS, LEVERS, LEVER_LABEL, PATH_ASSUMPTIONS, pathway, type LeverId, type PathMonth } from '@/kernel/carbonpath';
import { money } from '@/kernel/audit';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { day } from './format';
import { Def } from './Explore';
import { ElectricPlanner } from './ElectricPlanner';
import { sources } from '@/kernel/sources';
import { electricDefaults, electricModel, savedElectric, type ElectricPlan } from '@/kernel/electric';
import { DEFAULT_TRUCK } from '@/kernel/shouldcost';
import { BrsrExport } from './BrsrExport';
import { useCostInputs } from './costinputs';

const D = 864e5;
const range = (e: Est, unit = '') => `${fmtKg(e.lo)} to ${fmtKg(e.hi)}${unit}`;
const g = (e: Est) => `${e.kg} g (${e.lo} to ${e.hi} g)`;
const month = (t: number) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(t);
const place = (id: string) => LOC[id]?.name ?? id;
const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10);
const defOf = (id: string) => OTHER_DEFINITIONS[id];

function Head({ title, def, note }: { title: string; def?: string; note?: string }) {
  const d = def ? defOf(def) : undefined;
  return (
    <div className="mb-2">
      <h3 className="text-section font-semibold">
        {title}
        {d && <Def name={d.name} text={d.definition} />}
      </h3>
      {note && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
    </div>
  );
}

function Table({ head, rows, label }: { head: string[]; rows: (string | number)[][]; label: string }) {
  return (
    <table className="w-full text-[12.5px]" aria-label={label}>
      <thead>
        <tr className="text-left text-[11.5px] text-muted">
          {head.map((h, i) => (
            <th key={h} className={cx('pb-1 font-normal', i > 0 && 'text-right')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, j) => (
          <tr key={j} className="border-t border-line">
            {r.map((c, i) => (
              <td key={i} className={cx('py-1', i > 0 && 'tnum text-right')}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Intensity month by month as bars with their range, the straight path to the target as a line. */
function TrendChart({ months }: { months: TrendMonth[] }) {
  const W = 520,
    H = 150,
    L = 44,
    B = 22;
  const max = Math.max(1, ...months.map((m) => Math.max(m.intensity.hi, m.path ?? 0))) * 1.08;
  const bw = (W - L) / months.length;
  const y = (v: number) => H - B - (v / max) * (H - B - 6);
  const path = months.map((m, i) => (m.path == null ? null : ([L + bw * i + bw / 2, y(m.path)] as const))).filter((p): p is readonly [number, number] => !!p);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[560px]" role="img" aria-label="Emissions intensity by month against the target path">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="var(--grid)" />
          <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">
            {Math.round(max * f)}
          </text>
        </g>
      ))}
      {months.map((m, i) => {
        const x = L + bw * i + bw * 0.2;
        return (
          <g key={m.month}>
            {m.shipments > 0 && (
              <>
                <rect x={x} width={bw * 0.6} y={y(m.intensity.kg)} height={H - B - y(m.intensity.kg)} fill="var(--s1)" opacity={m.partial ? 0.45 : 1}>
                  <title>{`${month(m.month)}: ${g(m.intensity)} per tonne-km, ${m.shipments} shipments${m.partial ? ', month still running' : ''}`}</title>
                </rect>
                <line x1={x + bw * 0.3} x2={x + bw * 0.3} y1={y(m.intensity.lo)} y2={y(m.intensity.hi)} stroke="var(--ink)" strokeWidth="1" />
              </>
            )}
            <text x={L + bw * i + bw / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
              {month(m.month)}
            </text>
          </g>
        );
      })}
      {path.length > 1 && <polyline points={path.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--s2)" strokeWidth="2" strokeDasharray="5 3" />}
      {path.length === 1 && <circle cx={path[0][0]} cy={path[0][1]} r="3" fill="var(--s2)" />}
    </svg>
  );
}

/** The pathway: projected intensity with its range as a band, the straight path to the target dashed, the goal as a line. */
function PathChart({ months, current, goal }: { months: PathMonth[]; current: number; goal: number | null }) {
  const W = 520,
    H = 160,
    L = 44,
    B = 22;
  const max = Math.max(1, current, ...months.map((m) => Math.max(m.projected.hi, m.path ?? 0))) * 1.08;
  const step = (W - L - 10) / Math.max(1, months.length);
  const x = (i: number) => L + step * (i + 0.5);
  const y = (v: number) => H - B - (v / max) * (H - B - 6);
  const band = [...months.map((m, i) => `${x(i)},${y(m.projected.hi)}`), ...months.map((m, i) => `${x(i)},${y(m.projected.lo)}`).reverse()].join(' ');
  const line = [`${L},${y(current)}`, ...months.map((m, i) => `${x(i)},${y(m.projected.kg)}`)].join(' ');
  const path = months.filter((m) => m.path != null).map((m) => `${x(months.indexOf(m))},${y(m.path!)}`).join(' ');
  const every = Math.ceil(months.length / 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[560px]" role="img" aria-label="Pathway: projected emissions intensity, month by month, against the target path">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="var(--grid)" />
          <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">
            {Math.round(max * f)}
          </text>
        </g>
      ))}
      <polygon points={band} fill="var(--s1)" opacity="0.18" />
      <polyline points={line} fill="none" stroke="var(--s1)" strokeWidth="2" />
      {path && <polyline points={path} fill="none" stroke="var(--s2)" strokeWidth="2" strokeDasharray="5 3" />}
      {goal != null && <line x1={L} x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--s2)" strokeWidth="1" opacity="0.6" />}
      {months.map((m, i) => (
        <g key={m.month}>
          <circle cx={x(i)} cy={y(m.projected.kg)} r="5" fill="transparent">
            <title>{`${month(m.month)}: ${g(m.projected)} per tonne-km projected${m.path != null ? `, path ${m.path} g` : ''}`}</title>
          </circle>
          {i % every === 0 && (
            <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
              {month(m.month)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

const costText = (v: number | null) => (v == null ? 'no rate' : v < 0 ? `saves ${money(Math.abs(v), 'INR')}` : `${v > 0 ? '+' : ''}${money(v, 'INR')}`);

export function ClientEmissions({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const clientId = f.client;
  const list = useMemo(() => [...ships.values()], [ships, k.events]);
  const targets = useMemo(() => projectEmissionTargets(k.events), [k.events]);
  const [cut, setCut] = useState('20');
  const [by, setBy] = useState(() => isoDate(k.now + 365 * D));
  const [share, setShare] = useState(0.5);
  const [allShifts, setAllShifts] = useState(false);
  const [msg, setMsg] = useState('');
  const [levers, setLevers] = useState<LeverId[]>(DEFAULT_PATH_SETTINGS.levers);
  const [fill, setFill] = useState(DEFAULT_PATH_SETTINGS.fillTarget);
  const r = useMemo(() => (clientId ? clientReport(list, clientId, f.from, f.to) : null), [list, clientId, f.from, f.to]);
  const target = clientId ? (targets.get(clientId) ?? null) : null;
  const months = useMemo(() => (clientId ? trend(list, clientId, k.now, target) : []), [list, clientId, k.now, target]);
  const shifts = useMemo(() => (clientId ? modalShift(list, clientId, f.from, f.to, share, k.now - 180 * D, k.rateCards, k.loads) : []), [list, clientId, f.from, f.to, share, k.now, k.rateCards, k.loads]);
  const shiftRows = useMemo(
    () =>
      shifts.flatMap((s) =>
        s.options.slice(0, 3).map((o) => [
          `${MODE_LABEL[s.base.option.mode]}: ${place(s.base.option.from)} to ${place(s.base.option.to)} (${s.perMonth} a month)`,
          `${MODE_LABEL[o.alt.option.mode]}: ${place(o.alt.option.from)} to ${place(o.alt.option.to)}`,
          `${o.savedKgMonth.kg >= 0 ? '' : 'adds '}${fmtKg(Math.abs(o.savedKgMonth.kg))} CO2e`,
          `${fmtKg(o.savedKgMonth.lo)} to ${fmtKg(o.savedKgMonth.hi)}`,
          o.transitDelta == null ? 'no history' : `${o.transitDelta > 0 ? '+' : ''}${o.transitDelta} days`,
          s.base.costInr != null && o.alt.costInr != null ? `${money(Math.round(s.base.costInr), 'INR')} → ${money(Math.round(o.alt.costInr), 'INR')}` : 'no rate',
        ]),
      ),
    [shifts],
  );
  const [draftPlan, setDraftPlan] = useState<{ key: string; plan: ElectricPlan } | null>(null);
  const planKey = k.workspace + ':' + clientId;
  const preview = draftPlan?.key === planKey ? draftPlan.plan : null;
  const saved = useMemo(() => clientId ? savedElectric(k.events, clientId) : null, [clientId, k.events]);
  const costInputs = useCostInputs();
  const electric = useMemo(() => clientId ? electricModel(preview ?? saved ?? electricDefaults(DEFAULT_TRUCK), costInputs, k.now, sources.lanes.all(), clientId, list, k.now - PATH_ASSUMPTIONS.windowDays * D) : undefined,
    [preview, saved, costInputs, k.now, clientId, list]);
  const path = useMemo(() => (clientId ? pathway(list, clientId, k.now, target, { levers, shiftShare: share, fillTarget: fill }, k.rateCards, k.loads, electric) : null), [list, clientId, k.now, target, levers, share, fill, k.rateCards, k.loads, electric]);

  if (!clientId || !r)
    return (
      <>
        <div className="border-t border-line bg-bg px-4 py-4 text-[12.5px] text-muted" data-testid="client-emissions">
          Choose a client in the filter above for their emissions report, a reduction target and what moving freight to another mode would save.
        </div>
        <BrsrExport clientId="" ships={list} />
      </>
    );
  // two bases, two sets of columns: the measured ones appear once a carrier figure or an entered default covers a leg
  const both = r.measured.kg > 0;
  const measuredHead = both ? ['Measured', 'Likely range, measured'] : [];
  const measuredCells = (x: EstParts) => (both ? (x.measured.kg > 0 ? [fmtKg(x.measured.kg), range(x.measured)] : ['none', '–']) : []);
  const name = CLIENT[clientId]?.name ?? clientId;
  const status = target ? targetStatus(months, target) : null;
  const byDate = Date.parse(by);
  const draft = draftTarget(list, clientId, k.now, Number(cut), byDate);
  const admin = k.can('EMISSIONS_TARGET_SET');
  const save = async (t: EmissionsTarget | null) => {
    await k.record({ type: 'EMISSIONS_TARGET_SET', clientId, target: t ? { baseFrom: t.baseFrom, baseTo: t.baseTo, baseIntensity: t.baseIntensity, cutPct: t.cutPct, byDate: t.byDate } : null }, 'co2target', `${clientId}:${Date.now()}`);
    setMsg(t ? 'Target saved.' : 'Target removed.');
  };

  return (
    <div className="border-t border-line bg-bg" data-testid="client-emissions">
      <BrsrExport clientId={clientId} ships={list} />
      <div className="px-4 pt-4">
        <h2 className="text-[14px] font-semibold">
          Emissions report for {name}
          <Def name={defOf('emissionsReport').name} text={defOf('emissionsReport').definition} />
        </h2>
        <p className="mt-0.5 text-[12px] text-muted">
          Delivered {day(f.from)} to {day(f.to)}. Estimated with an assumed range for transport factors. {r.methods.join(' · ')}
          {k.canSimulate && <span className="ml-1 rounded bg-panel px-1.5 py-[1px] text-ink">Simulated shipments in the sandbox, not real figures.</span>}
        </p>
      </div>
      {!r.shipments ? (
        <p className="px-4 py-4 text-[12.5px] text-muted">{name} had no deliveries in this period.</p>
      ) : (
        <div className="grid gap-x-8 gap-y-5 px-4 py-4 lg:grid-cols-2">
          <div>
            <Head title={both ? 'Emissions and intensity' : 'Total and intensity'} note={`${r.shipments} shipments, ${Math.round(r.tkm).toLocaleString('en-IN')} tonne-km`} />
            <div data-testid="client-co2-total">
              <p className="text-figure font-semibold">
                {fmtKg(r.estimated.kg)} CO2e{both && <span className="text-body font-normal text-muted"> estimated</span>}
              </p>
              <p className="text-small text-muted">likely {range(r.estimated, ' CO2e')}</p>
              {both && (
                <>
                  <p className="mt-1.5 text-figure font-semibold">
                    {fmtKg(r.measured.kg)} CO2e<span className="text-body font-normal text-muted"> measured</span>
                  </p>
                  <p className="text-small text-muted">likely {range(r.measured, ' CO2e')}, on a carrier figure or an entered GLEC default. Never added to the estimate.</p>
                </>
              )}
            </div>
            <p className="mt-2 text-[12.5px]">{g(r.intensity)} CO2e per tonne-km</p>
          </div>
          <div>
            <Head title="By mode" note="ISO 14083 structure: moving the goods, and handling at hubs" />
            <Table
              label="Emissions by mode"
              head={['Mode', 'Tonne-km', 'Estimated', 'Of it, hubs', 'Likely range', ...measuredHead]}
              rows={r.byMode.map((m) => [MODE_LABEL[m.mode], Math.round(m.tkm).toLocaleString('en-IN'), fmtKg(m.estimated.kg), fmtKg(m.hubs), range(m.estimated), ...measuredCells(m)])}
            />
          </div>
          <div>
            <Head title="By lane" />
            <Table label="Emissions by lane" head={['Lane', 'Legs', 'Estimated', 'Likely range', ...measuredHead]} rows={r.byLane.slice(0, 8).map((l) => [`${MODE_LABEL[l.mode]}: ${place(l.from)} to ${place(l.to)}`, l.legs, fmtKg(l.estimated.kg), range(l.estimated), ...measuredCells(l)])} />
          </div>
          <div>
            <Head title="By carrier" note="The simulated index applies only to placeholder estimates" />
            <Table label="Emissions by carrier" head={['Carrier', 'Estimated', ...(both ? ['Measured'] : []), 'g per tonne-km', 'Index']} rows={r.byCarrier.slice(0, 8).map((c) => [c.name, fmtKg(c.estimated.kg), ...(both ? [c.measured.kg > 0 ? fmtKg(c.measured.kg) : 'none'] : []), c.intensity, c.index.toFixed(2)])} />
          </div>
        </div>
      )}

      <div className="border-t border-line px-4 py-4">
        <Head title="Target and trend" def="emissionsTarget" note="Intensity in g CO2e per tonne-km. Bars are months with their range; the dashed line is the straight path from the baseline to the target." />
        {target ? (
          <div className="mb-3 text-[12.5px]" data-testid="co2-target">
            <p>
              Cut intensity by {target.cutPct}% by {day(target.byDate)} {new Date(target.byDate).getUTCFullYear()}: from {target.baseIntensity} g (delivered {day(target.baseFrom)} to {day(target.baseTo)}) to {status?.goal} g.
            </p>
            <p className="mt-1">
              {status?.month ? (
                <span className={status.onPath ? 'font-medium' : 'font-medium text-[var(--amber)]'}>
                  {status.onPath ? 'On the path' : 'Above the path'} in {month(status.month.month)}: {status.month.intensity.kg} g against {status.month.path} g.
                </span>
              ) : (
                <span className="text-muted">No complete month since the target was set yet.</span>
              )}
            </p>
            {admin && (
              <button className="mt-1 text-[12px] text-muted underline" onClick={() => save(null)}>
                Remove target
              </button>
            )}
          </div>
        ) : (
          <p className="mb-3 text-[12.5px] text-muted">No target set for {name}.</p>
        )}
        <TrendChart months={months} />
        <form
          className="mt-3 flex flex-wrap items-end gap-3 text-[12.5px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.target) save(draft.target);
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-muted">Cut intensity by (%)</span>
            <input aria-label="Cut intensity by" type="number" min={1} max={99} value={cut} onChange={(e) => setCut(e.target.value)} className="w-[90px] rounded border border-line bg-bg px-2 py-1" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted">By</span>
            <input aria-label="Target date" type="date" value={by} onChange={(e) => setBy(e.target.value)} className="rounded border border-line bg-bg px-2 py-1" />
          </label>
          <Btn kind="solid" type="submit" disabled={!admin || !draft.target || !(Number(cut) > 0 && Number(cut) < 100) || !(byDate > k.now)} title={admin ? undefined : 'Setting a target needs admin access'}>
            {target ? 'Replace target' : 'Set target'}
          </Btn>
          <span className="text-muted">
            {draft.target ? `Baseline: ${draft.target.baseIntensity} g per tonne-km over the last ${BASELINE_DAYS} days (${draft.shipments} shipments).` : `A baseline needs at least ${MIN_BASELINE} deliveries in the last ${BASELINE_DAYS} days; there were ${draft.shipments}.`}
          </span>
          {msg && <span role="status">{msg}</span>}
        </form>
      </div>

      <div className="border-t border-line px-4 py-4">
        <Head title="Moving freight to another mode" def="modalShift" note="Other modes running between the same regions in the network, at this client's volume and typical weight. Cost is internal and never added to emissions." />
        <div className="mb-3 flex items-center gap-2 text-[12.5px]" role="group" aria-label="Share of the lane to move">
          <span className="text-muted">Move</span>
          {[0.25, 0.5, 1].map((s) => (
            <Btn key={s} kind={share === s ? 'solid' : undefined} onClick={() => setShare(s)}>
              {s * 100}%
            </Btn>
          ))}
          <span className="text-muted">of each lane</span>
        </div>
        {!shifts.length ? (
          <p className="text-[12.5px] text-muted">No other mode runs between the same regions as this client's lanes in the period.</p>
        ) : (
          <>
            <Table label="Modal shift options" head={['Now', 'Move to', 'Saved a month', 'Likely range', 'Transit change', 'Cost a leg (internal)']} rows={allShifts ? shiftRows : shiftRows.slice(0, 50)} />
            {shiftRows.length > 50 && (
              <div className="flex items-center gap-3 py-1.5 text-[12px] text-muted">
                <span>{allShifts ? `All ${shiftRows.length} options.` : `The first 50 of ${shiftRows.length} options.`}</span>
                <Btn onClick={() => setAllShifts((x) => !x)}>{allShifts ? 'Show fewer' : `Show all ${shiftRows.length}`}</Btn>
              </div>
            )}
          </>
        )}
      </div>

      <div className="border-t border-line px-4 py-4" data-testid="carbon-pathway">
        <Head
          title="Pathway to the target"
          def="carbonPathway"
          note={`Levers applied in order, each on what the ones before leave, from the last ${PATH_ASSUMPTIONS.windowDays} days with volume held. The mode shift share is the one chosen above. Cost is internal and never added to emissions; the client's report pack leaves it out.`}
        />
        {electric && <ElectricPlanner key={planKey} clientId={clientId} model={electric} cost={costInputs} saved={!!saved} changed={!!preview}
          preview={plan => setDraftPlan(plan ? { key: planKey, plan } : null)} />}
        {!path || !path.shipments ? (
          <p className="text-[12.5px] text-muted">{name} had no deliveries in the last {PATH_ASSUMPTIONS.windowDays} days, so there is nothing to build a pathway from.</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Levers in the pathway">
                {LEVERS.map((id) => (
                  <label key={id} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={levers.includes(id)} onChange={(e) => setLevers((xs) => LEVERS.filter((x) => (x === id ? e.target.checked : xs.includes(x))))} />
                    {LEVER_LABEL[id]}
                  </label>
                ))}
              </div>
              <div className="flex items-center gap-2" role="group" aria-label="Road fill to reach">
                <span className="text-muted">Fill trucks to</span>
                {[0.75, 0.85, 0.95].map((v) => (
                  <Btn key={v} kind={fill === v ? 'solid' : undefined} onClick={() => setFill(v)}>
                    {Math.round(v * 100)}% full
                  </Btn>
                ))}
              </div>
            </div>
            <p className="mb-2 text-[12.5px]" data-testid="pathway-summary">
              {path.goal != null && path.months.length ? (
                <>
                  By {month(path.months[path.months.length - 1].month)} intensity would be {g(path.months[path.months.length - 1].projected)} per tonne-km against a goal of {path.goal} g:{' '}
                  <span className={path.meets ? 'font-medium' : 'font-medium text-[var(--amber)]'}>
                    {path.meets ? `meets the target${path.reachesGoal ? `, from ${month(path.reachesGoal)}` : ''}` : `short by ${+(path.months[path.months.length - 1].projected.kg - path.goal).toFixed(1)} g`}
                  </span>
                  . Now {path.current.kg} g.
                </>
              ) : (
                <>
                  No target set for {name}, so the pathway runs {path.months.length} months. Intensity would go from {path.current.kg} g to {g(path.months[path.months.length - 1]?.projected ?? path.current)} per tonne-km.
                </>
              )}
            </p>
            <PathChart months={path.months} current={path.current.kg} goal={path.goal} />
            <div className="mt-3">
              <Table
                label="Levers in the pathway"
                head={['Lever', 'Saved a month', 'Likely range', 'g per tonne-km', 'Full effect after', 'Transit change', 'Cost a month (internal)']}
                rows={path.levers.map((l) => [
                  `${l.on ? '' : 'Not chosen: '}${l.label} (${l.scope})`,
                  `${l.on ? '' : 'would add '}${fmtKg(l.savedKgMonth.kg)} CO2e`,
                  `${fmtKg(l.savedKgMonth.lo)} to ${fmtKg(l.savedKgMonth.hi)}`,
                  `${l.gPerTkm.kg} (${l.gPerTkm.lo} to ${l.gPerTkm.hi})`,
                  `${l.rampMonths} ${l.rampMonths === 1 ? 'month' : 'months'}`,
                  l.transitDays == null ? 'not measured' : `${l.transitDays > 0 ? '+' : ''}${l.transitDays} days`,
                  costText(l.costInrMonth),
                ])}
              />
            </div>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[12px] text-muted" aria-label="Pathway assumptions">
              {path.levers.map((l) => (
                <li key={l.id}>
                  <span className="text-ink">{l.label}.</span> {l.assumption} Transit: {l.transitNote.charAt(0).toLowerCase() + l.transitNote.slice(1)}. Cost: {l.costNote.charAt(0).toLowerCase() + l.costNote.slice(1)}.
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
