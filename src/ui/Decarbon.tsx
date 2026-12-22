// Decarbonisation programme (#726), in Analytics → Emissions: a science-based target per client or for
// the team, its pathway, the levers on a marginal abatement cost curve, and progress against the pathway
// with measured and estimated kept apart. Cost is internal: this screen is for staff only.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS } from '@/kernel/ref';
import { money } from '@/kernel/audit';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import {
  TEAM_SCOPE,
  checkScienceTarget,
  decarbonProgramme,
  exampleTarget,
  projectDecarbon,
  splitEmissions,
  type MaccLever,
  type ScienceTarget,
} from '@/kernel/decarbon';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { Def } from './Explore';

const D = 864e5;
const t = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: 1 })} t`;
const perTonne = (l: MaccLever) =>
  l.inrPerTonne == null ? 'no rate' : l.inrPerTonne < 0 ? `saves ${money(Math.abs(l.inrPerTonne), 'INR')} a tonne` : `${money(l.inrPerTonne, 'INR')} a tonne`;

/** The pathway: allowed tonnes a year, measured and estimated as two lines, never stacked. */
function PathwayChart({ years }: { years: { year: number; measuredTonnes: number; estimatedTonnes: number }[] }) {
  if (!years.length) return null;
  const W = 560,
    H = 170,
    L = 52,
    B = 24,
    T = 10;
  const max = Math.max(1, ...years.flatMap((y) => [y.measuredTonnes, y.estimatedTonnes])) * 1.1;
  const x = (i: number) => L + (years.length > 1 ? (i * (W - L - 12)) / (years.length - 1) : 0);
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  const line = (pick: (p: (typeof years)[number]) => number) => years.map((p, i) => `${x(i)},${y(pick(p))}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[640px]" role="img" aria-label="Pathway: allowed tonnes a year, measured and estimated apart">
      <line x1={L} y1={H - B} x2={W - 8} y2={H - B} stroke="var(--line)" />
      <polyline points={line((p) => p.estimatedTonnes)} fill="none" stroke="var(--s1)" strokeWidth="2" />
      <polyline points={line((p) => p.measuredTonnes)} fill="none" stroke="var(--s2, var(--amber))" strokeWidth="2" strokeDasharray="5 3" />
      {years.map((p, i) =>
        i % Math.ceil(years.length / 6) === 0 || i === years.length - 1 ? (
          <text key={p.year} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--muted)">
            {p.year}
          </text>
        ) : null,
      )}
      <text x={L} y={T + 2} fontSize="10" fill="var(--muted)">
        {t(Math.round(max / 1.1))} CO2e a year
      </text>
    </svg>
  );
}

/** The cost curve: one bar per lever, width its tonnes a year, cheapest tonne first. */
function CurveChart({ curve }: { curve: MaccLever[] }) {
  const rows = curve.filter((l) => l.tonnesPerYear.kg > 0);
  if (!rows.length) return <p className="text-[12.5px] text-muted">No lever saves anything yet: the curve needs deliveries in the last 90 days.</p>;
  const max = Math.max(...rows.map((l) => l.tonnesPerYear.hi), 0.1);
  return (
    <div className="space-y-[5px]" role="img" aria-label="Marginal abatement cost curve: levers cheapest first, bar width tonnes saved a year">
      {rows.map((l) => (
        <div key={l.id} className="grid grid-cols-[minmax(0,190px)_minmax(0,1fr)_minmax(0,210px)] items-center gap-3 text-[12.5px]" title={`${l.label}: ${t(l.tonnesPerYear.kg)} a year (${t(l.tonnesPerYear.lo)} to ${t(l.tonnesPerYear.hi)}), ${perTonne(l)}, cumulative ${t(l.cumulativeTonnes)}`}>
          <span className="truncate">{l.label}</span>
          <span className="relative block h-[14px]">
            <span className="absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: `${Math.max(0.5, (l.tonnesPerYear.hi / max) * 100)}%`, background: 'var(--panel)' }} />
            <span className="absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: `${Math.max(0.5, (l.tonnesPerYear.kg / max) * 100)}%`, background: l.chosen ? 'var(--s1)' : 'var(--muted)' }} />
          </span>
          <span className="tnum truncate text-right">
            {t(l.tonnesPerYear.kg)}/yr · {perTonne(l)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DecarbonProgramme({ ships }: { ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const list = useMemo(() => [...ships.values()], [ships, k.events]);
  const state = useMemo(() => projectDecarbon(k.events), [k.events]);
  const [scope, setScope] = useState<string>(TEAM_SCOPE);
  const recorded = state.targets.get(scope) ?? null;
  const example = !recorded && k.canSimulate ? exampleTarget(list, scope, k.now) : null;
  const target: ScienceTarget | null = recorded ?? example;
  const prog = useMemo(
    () =>
      decarbonProgramme({
        ships: list,
        scope,
        clientIds: CLIENTS.map((c) => c.id),
        now: k.now,
        cards: k.rateCards,
        loads: k.loads,
        target,
        example: !!example,
        chosen: state.chosen.get(scope) ?? new Set(),
      }),
    [list, scope, k.now, k.rateCards, k.loads, target, example, state],
  );
  const admin = k.can('DECARBON_TARGET_SET');
  const canChoose = k.can('DECARBON_LEVER_SET');
  const [msg, setMsg] = useState('');
  const trailing = useMemo(() => splitEmissions(list, scope, k.now - 365 * D, k.now), [list, scope, k.now]);
  const thisYear = new Date(k.now).getUTCFullYear();
  const [form, setForm] = useState({ baseYear: String(thisYear - 1), targetYear: String(thisYear + 9), cutPct: '42', measured: '', estimated: '' });
  const draft: ScienceTarget = {
    baseYear: Number(form.baseYear),
    targetYear: Number(form.targetYear),
    cutPct: Number(form.cutPct),
    baseMeasuredTonnes: Number(form.measured || 0),
    baseEstimatedTonnes: Number(form.estimated || 0),
  };
  const problems = checkScienceTarget(draft);
  const scopeName = scope === TEAM_SCOPE ? 'the whole team' : (CLIENT[scope]?.name ?? scope);
  const def = OTHER_DEFINITIONS.decarbonProgramme;
  const input = 'w-[110px] rounded border border-line bg-bg px-2 py-1';

  return (
    <section className="border-t border-line bg-bg px-4 py-4" data-testid="decarbon-programme" aria-label="Decarbonisation programme">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h3 className="text-[13.5px] font-semibold">
          Decarbonisation programme
          <Def name={def.name} text={def.definition} />
        </h3>
        <label className="flex items-center gap-2 text-[12.5px]">
          <span className="text-muted">Target for</span>
          <select aria-label="Decarbonisation scope" value={scope} onChange={(e) => setScope(e.target.value)} className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]">
            <option value={TEAM_SCOPE}>Whole team</option>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.short}
              </option>
            ))}
          </select>
        </label>
        {example && <span className="rounded bg-panel px-1.5 py-[1px] text-[12px]">Simulated example target — not a recorded commitment</span>}
      </div>

      {target ? (
        <div data-testid="decarbon-target" className="text-[12.5px]">
          <p>
            Cut absolute emissions by {target.cutPct}% from {target.baseYear} to {target.targetYear} for {scopeName}: base year {t(target.baseMeasuredTonnes)} measured and {t(target.baseEstimatedTonnes)} estimated, kept
            apart and never added together. That is {prog.annualRatePct}% of the base year, every year. {prog.paceNote}
            {target.note ? ` ${target.note}` : ''}
          </p>
          <div className="mt-2 grid gap-x-8 gap-y-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-1 text-[12.5px] font-semibold">Pathway</h4>
              <PathwayChart years={prog.pathway} />
              <p className="text-[12px] text-muted">
                Allowed tonnes a year. Solid: estimated series. Dashed: measured series (a carrier figure or a team-entered GLEC default). The two are never stacked or added.
              </p>
              <table className="mt-2 w-full text-[12.5px]" aria-label="Pathway by year">
                <thead>
                  <tr className="text-left text-[11.5px] text-muted">
                    <th className="pb-1 font-normal">Year</th>
                    <th className="pb-1 text-right font-normal">Measured allowed</th>
                    <th className="pb-1 text-right font-normal">Estimated allowed</th>
                  </tr>
                </thead>
                <tbody>
                  {prog.pathway
                    .filter((_, i) => i === 0 || i === prog.pathway.length - 1 || prog.pathway[i].year === thisYear)
                    .map((p) => (
                      <tr key={p.year} className="border-t border-line">
                        <td className="py-1">{p.year}</td>
                        <td className="tnum py-1 text-right">{t(p.measuredTonnes)}</td>
                        <td className="tnum py-1 text-right">{t(p.estimatedTonnes)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div data-testid="decarbon-progress">
              <h4 className="mb-1 text-[12.5px] font-semibold">Progress against the pathway</h4>
              {prog.progress && (
                <>
                  <p className="text-[12px] text-muted">Trailing twelve months ({prog.progress.shipmentsTrailingYear} delivered shipments), each series against its own pathway.</p>
                  <table className="mt-1 w-full text-[12.5px]" aria-label="Progress by series">
                    <thead>
                      <tr className="text-left text-[11.5px] text-muted">
                        <th className="pb-1 font-normal">Series</th>
                        <th className="pb-1 text-right font-normal">Now, a year</th>
                        <th className="pb-1 text-right font-normal">Pathway now</th>
                        <th className="pb-1 text-right font-normal">Against base</th>
                        <th className="pb-1 text-right font-normal">Standing</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[prog.progress.measured, prog.progress.estimated].map((s) => (
                        <tr key={s.series} className="border-t border-line">
                          <td className="py-1">{s.series === 'estimated' ? 'Estimated' : 'Measured'}</td>
                          <td className="tnum py-1 text-right">{t(s.tonnesPerYear)}</td>
                          <td className="tnum py-1 text-right">{t(s.allowedTonnes)}</td>
                          <td className="tnum py-1 text-right">{s.vsBasePct == null ? 'no base' : `${s.vsBasePct > 0 ? '+' : ''}${s.vsBasePct}%`}</td>
                          <td className={cx('py-1 text-right font-medium', s.onPath === false && 'text-[var(--amber)]')}>
                            {s.onPath == null ? 'no pathway for this series' : s.onPath ? 'On the pathway' : `${t(s.gapTonnes)} over`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <table className="mt-2 w-full text-[12.5px]" aria-label="Emissions by calendar year">
                    <thead>
                      <tr className="text-left text-[11.5px] text-muted">
                        <th className="pb-1 font-normal">Calendar year</th>
                        <th className="pb-1 text-right font-normal">Measured</th>
                        <th className="pb-1 text-right font-normal">Estimated</th>
                        <th className="pb-1 text-right font-normal">Shipments</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prog.progress.years.map((y) => (
                        <tr key={y.year} className="border-t border-line">
                          <td className="py-1">
                            {y.year}
                            {y.partial ? ' (so far)' : ''}
                          </td>
                          <td className="tnum py-1 text-right">{t(y.measuredTonnes)}</td>
                          <td className="tnum py-1 text-right">{t(y.estimatedTonnes)}</td>
                          <td className="tnum py-1 text-right">{y.shipments}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[12.5px] text-muted">
          No science-based target recorded for {scopeName}
          {k.canSimulate ? ', and too few sandbox deliveries in the last twelve months to draw a simulated example.' : '.'} An admin can set one below; the levers and their cost curve are worked out either way.
        </p>
      )}

      <div className="mt-4" data-testid="decarbon-curve">
        <h4 className="mb-1 text-[13px] font-semibold">Levers on the cost curve</h4>
        <p className="mb-2 text-[12px] text-muted">
          Marginal abatement cost curve: estimated tonnes saved a year at full effect, cheapest tonne first; the pale bar is the likely range. Levers apply in pathway order, each on what the earlier ones leave, so no
          tonne is counted twice. Cost is internal and never added to emissions. Choosing a lever records a plan; it spends nothing.
        </p>
        <CurveChart curve={prog.curve} />
        <table className="mt-3 w-full text-[12.5px]" aria-label="Levers by cost per tonne">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="pb-1 font-normal">Chosen</th>
              <th className="pb-1 font-normal">Lever</th>
              <th className="pb-1 text-right font-normal">Saved a year</th>
              <th className="pb-1 text-right font-normal">Likely range</th>
              <th className="pb-1 text-right font-normal">Cost a tonne (internal)</th>
              <th className="pb-1 text-right font-normal">Cumulative</th>
              <th className="pb-1 text-right font-normal">Full effect after</th>
            </tr>
          </thead>
          <tbody>
            {prog.curve.map((l) => (
              <tr key={l.id} className="border-t border-line">
                <td className="py-1">
                  <input
                    type="checkbox"
                    aria-label={`Choose ${l.label}`}
                    checked={l.chosen}
                    disabled={!canChoose}
                    title={canChoose ? undefined : 'Choosing a lever needs contributor access'}
                    onChange={async (e) => {
                      await k.record({ type: 'DECARBON_LEVER_SET', scope, lever: l.id, chosen: e.target.checked }, 'decarbon', `${scope}:${l.id}:${Date.now()}`);
                      setMsg(e.target.checked ? `${l.label} chosen for ${scopeName}.` : `${l.label} no longer chosen for ${scopeName}.`);
                    }}
                  />
                </td>
                <td className="py-1">
                  {l.label} <span className="text-muted">({l.scope})</span>
                </td>
                <td className="tnum py-1 text-right">{t(l.tonnesPerYear.kg)}</td>
                <td className="tnum py-1 text-right">
                  {t(l.tonnesPerYear.lo)} to {t(l.tonnesPerYear.hi)}
                </td>
                <td className="tnum py-1 text-right">{perTonne(l)}</td>
                <td className="tnum py-1 text-right">{t(l.cumulativeTonnes)}</td>
                <td className="tnum py-1 text-right">{l.rampMonths} months</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[12.5px]" data-testid="decarbon-gap">
          Chosen levers save an estimated {t(prog.chosenTonnesPerYear)} a year at full effect.
          {prog.estimatedGapTonnes != null &&
            (prog.estimatedGapTonnes > 0
              ? ` Against the estimated series alone, ${t(prog.estimatedGapTonnes)} a year is still to find by ${target?.targetYear}; lever savings are estimates, so they are never set against measured tonnes.`
              : ` That covers the estimated series' gap to ${target?.targetYear}, with ${t(Math.abs(prog.estimatedGapTonnes))} a year to spare; lever savings are estimates, so they are never set against measured tonnes.`)}
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[12px] text-muted" aria-label="Lever assumptions">
          {prog.curve.map((l) => (
            <li key={l.id}>
              <span className="text-ink">{l.label}.</span> {l.assumption}
            </li>
          ))}
        </ul>
      </div>

      <form
        className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-3 text-[12.5px]"
        onSubmit={async (e) => {
          e.preventDefault();
          if (problems.length) return;
          await k.record({ type: 'DECARBON_TARGET_SET', scope, target: draft }, 'decarbon', `${scope}:target:${Date.now()}`);
          setMsg(`Science-based target saved for ${scopeName}.`);
        }}
      >
        {(
          [
            ['baseYear', 'Base year'],
            ['targetYear', 'Target year'],
            ['cutPct', 'Cut (%)'],
            ['measured', 'Base measured (t)'],
            ['estimated', 'Base estimated (t)'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex flex-col gap-1">
            <span className="text-muted">{label}</span>
            <input aria-label={label} type="number" step="any" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={input} />
          </label>
        ))}
        <Btn
          kind="line"
          onClick={() =>
            setForm({ ...form, measured: String(Math.round(trailing.measuredKg / 100) / 10), estimated: String(Math.round(trailing.estimatedKg / 100) / 10) })
          }
        >
          Fill base from last 12 months
        </Btn>
        <Btn kind="solid" type="submit" disabled={!admin || problems.length > 0} title={admin ? undefined : 'Setting a science-based target needs admin access'}>
          {recorded ? 'Replace target' : 'Set target'}
        </Btn>
        {recorded && admin && (
          <button
            type="button"
            className="text-[12px] text-muted underline"
            onClick={async () => {
              await k.record({ type: 'DECARBON_TARGET_SET', scope, target: null }, 'decarbon', `${scope}:target:${Date.now()}`);
              setMsg(`Target removed for ${scopeName}.`);
            }}
          >
            Remove target
          </button>
        )}
        <span className="text-muted">
          {problems.length ? problems.join(' ') : `Last twelve months for ${scopeName}: ${t(Math.round(trailing.measuredKg / 100) / 10)} measured, ${t(Math.round(trailing.estimatedKg / 100) / 10)} estimated (${trailing.shipments} shipments), kept apart.`}
        </span>
        {msg && <span role="status">{msg}</span>}
      </form>
    </section>
  );
}
