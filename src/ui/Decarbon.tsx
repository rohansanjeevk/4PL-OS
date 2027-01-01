// Decarbonisation programme (#726), in Analytics → Emissions: a science-based target per client or for
// the team, its pathway, the levers on a marginal abatement cost curve, and progress against the pathway
// with measured and estimated kept apart. Cost is internal: this screen is for staff only.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import {
  TEAM_SCOPE,
  checkScienceTarget,
  decarbonProgramme,
  exampleTarget,
  filterLevers,
  projectDecarbon,
  splitEmissions,
  type LeverQueue,
  type MaccLeverId,
  type ScienceTarget,
} from '@/kernel/decarbon';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { Def } from './Explore';
import { CostCurve, perTonne } from './CostCurve';
import { useWidth } from './useWidth';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

const D = 864e5;
const t = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: 1 })} t`;

/** The measured series' own pathway, drawn only where a base year has measured tonnes; the estimated series is in CostCurve. */
function MeasuredPathway({ years }: { years: { year: number; measuredTonnes: number }[] }) {
  const [host, w] = useWidth(520);
  const first = years[0],
    last = years[years.length - 1];
  const H = 96,
    T = 18,
    B = 22;
  const y = (v: number) => T + (1 - v / (first.measuredTonnes || 1)) * (H - T - B);
  return (
    <div ref={host}>
      <svg width={w} height={H} className="block" role="img" aria-label={`Measured pathway: allowed tonnes a year, ${t(first.measuredTonnes)} in ${first.year} to ${t(last.measuredTonnes)} in ${last.year}`}>
        <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="var(--axis)" />
        <line x1="2" x2={w - 2} y1={y(first.measuredTonnes)} y2={y(last.measuredTonnes)} stroke="var(--s2)" strokeWidth="2" />
        <text x="2" y={T - 6} fontSize="11" fill="var(--muted)">{t(first.measuredTonnes)}</text>
        <text x={w - 2} y={y(last.measuredTonnes) - 6} textAnchor="end" fontSize="11" fill="var(--muted)">{t(last.measuredTonnes)}</text>
        <text x="2" y={H - 6} fontSize="11" fill="var(--muted)">{first.year}</text>
        <text x={w - 2} y={H - 6} textAnchor="end" fontSize="11" fill="var(--muted)">{last.year}</text>
      </svg>
    </div>
  );
}

export function DecarbonProgramme({ ships }: { ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const list = useMemo(() => [...ships.values()], [ships, k.events]);
  const state = useMemo(() => projectDecarbon(k.events), [k.events]);
  const [scope, setScope] = useState<string>(TEAM_SCOPE);
  const recorded = state.targets.get(scope) ?? null;
  const example = useMemo(() => (!recorded && k.canSimulate ? exampleTarget(list, scope, k.now) : null), [recorded, k.canSimulate, list, scope, k.now]);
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
  const recordedLevers = useMemo(() => state.chosen.get(scope) ?? new Set<MaccLeverId>(), [state, scope]);
  const recordLevers = async (picks: ReadonlySet<MaccLeverId>) => {
    const at = Date.now();
    for (const l of prog.curve) {
      const chosen = picks.has(l.id);
      if (chosen !== recordedLevers.has(l.id)) await k.record({ type: 'DECARBON_LEVER_SET', scope, lever: l.id, chosen }, 'decarbon', `${scope}:${l.id}:${at}`);
    }
    setMsg(`Levers recorded for ${scopeName}.`);
  };
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<LeverQueue>('all');
  const queueOptions: readonly QueueOption<LeverQueue>[] = [
    ['chosen', 'Chosen', 'Queue: chosen levers', filterLevers(prog.curve, 'chosen').length],
    ['saving', 'Saves money', 'Queue: levers that save money', filterLevers(prog.curve, 'saving').length],
    ['costing', 'Costs money', 'Queue: levers that cost money', filterLevers(prog.curve, 'costing').length],
    ['unpriced', 'Not priced', 'Queue: levers not priced', filterLevers(prog.curve, 'unpriced').length],
    ['all', 'All levers', 'Queue: every lever', filterLevers(prog.curve, 'all').length],
  ];
  const shownLevers = queueShown(prog.curve, filterLevers(prog.curve, queue), queueOptions.map(([, , , count]) => count));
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
    <section className="border-t border-line bg-bg px-5 py-5" data-testid="decarbon-programme" aria-label="Decarbonisation programme">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h3 className="text-section font-semibold">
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
        </div>
      ) : (
        <p className="text-[12.5px] text-muted">
          No science-based target recorded for {scopeName}
          {k.canSimulate ? ', and too few sandbox deliveries in the last twelve months to draw a simulated example.' : '.'} An admin can set one below; the levers and their cost curve are worked out either way.
        </p>
      )}

      <div className="mt-4" data-testid="decarbon-curve">
        <h4 className="mb-1 text-section font-semibold">Levers on the cost curve</h4>
        <CostCurve prog={prog} recorded={recordedLevers} canChoose={canChoose} now={k.now} onRecord={recordLevers} />
        <h5 className="mt-5 text-body font-semibold">The same levers as a table</h5>
        <p className="mb-1 max-w-[110ch] text-small text-muted">
          Estimated tonnes saved a year at full effect. Levers apply in pathway order, each on what the earlier ones leave, so no tonne is counted twice. Cost is internal and never added to emissions. A tick is
          recorded at once as the plan; it spends nothing.
        </p>
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={prog.curve.length} shown={shownLevers.length} groupLabel="Levers queue" countTestId="decarbon-queue-count" className="mb-2" />
        {!!prog.curve.length && !shownLevers.length && <p className="mb-2 text-[12px] text-muted">No levers in this queue.</p>}
        <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-body" aria-label="Levers by cost per tonne">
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
            {shownLevers.map((l) => (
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
                <td className="tnum py-1 text-right">{l.rampMonths} month{l.rampMonths === 1 ? '' : 's'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="mt-2 text-[12.5px]" data-testid="decarbon-gap">
          Chosen levers save an estimated {t(prog.chosenTonnesPerYear)} a year at full effect, at the last 90 days’ pace.
          {prog.estimatedGapTonnes != null &&
            (prog.estimatedGapTonnes > 0
              ? ` Against the estimated series alone, ${t(prog.estimatedGapTonnes)} a year is still to find by ${target?.targetYear}; lever savings are estimates, so they are never set against measured tonnes.`
              : ` That covers the estimated series' gap to ${target?.targetYear}, with ${t(Math.abs(prog.estimatedGapTonnes))} a year to spare; lever savings are estimates, so they are never set against measured tonnes.`)}
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[12px] text-muted" aria-label="Lever assumptions">
          {shownLevers.map((l) => (
            <li key={l.id}>
              <span className="text-ink">{l.label}.</span> {l.assumption}
            </li>
          ))}
        </ul>
      </div>

      {target && (
        <div className="mt-6 grid gap-x-8 gap-y-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-1 text-[12.5px] font-semibold">Pathway</h4>
              <p className="text-small text-muted">
                Allowed tonnes a year. Measured is a carrier figure or a team-entered GLEC default; the two series are never added.
                {target.baseMeasuredTonnes > 0 ? '' : ' The base year has no measured tonnes.'}
              </p>
              {target.baseMeasuredTonnes > 0 && <MeasuredPathway years={prog.pathway} />}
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
      )}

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
