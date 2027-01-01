import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { onTime } from '@/kernel/analytics';
import { contractCostInr } from '@/kernel/metrics';
import {
  ACTION_KINDS, ACTION_LABEL, DEFAULT_THRESHOLDS, DIMENSIONS, actionErrors, actionsFor,
  actualsFromShipments, bridge, carryIntoIbp, cycleOfWeek, decisionErrors, decisionsFor,
  filterSoeActions, isoDay, plannedWeeks, practiceWeek, projectSoe, suggestedAction, weekKey,
  type ActionKind, type BridgeCell, type Dimension, type SoeAction, type SoeActionQueue, type SoeDecision, type SoePlanLine,
} from '@/kernel/soe';
import { Btn, cx, Intro, PageHead } from './bits';

// S&OE weekly bridge (#719): plan against actual by client, lane and site, gaps past threshold,
// short-term actions with owners, the weekly review's decisions log, and what carries into the
// next IBP cycle. Actuals are the shipments delivered in the week (onTime, contractCostInr —
// the one definitions) unless recorded actuals replace them for that week.
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const inr = (v: number | null) => (v == null ? 'unpriced' : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 10) / 10}%`);
const signed = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}%`);
const DIM_LABEL: Record<Dimension, string> = { client: 'By client', lane: 'By lane', site: 'By site' };

function CellTable({ title, cells }: { title: string; cells: BridgeCell[] }) {
  return (
    <section className="rounded-[4px] border border-line bg-raise p-3" aria-label={title}>
      <h2 className="text-section font-semibold">{title}</h2>
      <table className="mt-2 w-full text-[12.5px]">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1 pr-2 font-medium"></th>
            <th className="py-1 pr-2 font-medium">Volume plan → actual</th>
            <th className="py-1 pr-2 font-medium">Service target → actual</th>
            <th className="py-1 font-medium">Cost plan → actual</th>
          </tr>
        </thead>
        <tbody>
          {cells.map((c) => (
            <tr key={c.key} className="border-t border-line align-top">
              <td className="py-1 pr-2 font-medium">{c.key}{c.judged ? '' : <span className="text-muted"> (too small to judge)</span>}</td>
              <td className={cx('py-1 pr-2', c.gaps.includes('volume') && 'text-amber')}>{c.planVolume} → {c.actualVolume} ({signed(c.volumeVarPct)})</td>
              <td className={cx('py-1 pr-2', c.gaps.includes('service') && 'text-amber')}>{pct(c.planServicePct)} → {pct(c.actualServicePct)}</td>
              <td className={cx('py-1', c.gaps.includes('cost') && 'text-amber')}>{inr(c.planCostInr)} → {inr(c.actualCostInr)} ({signed(c.costVarPct)}){c.unpriced ? <span className="text-muted"> · {c.unpriced} unpriced</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function SoeWeekly() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [weekSel, setWeekSel] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<{ gapId: string; kind: ActionKind; title: string; dueAt: number } | null>(null);
  const state = useMemo(() => projectSoe(k.events), [k.events]);
  const weeks = plannedWeeks(state);
  const week = weekSel && weeks.includes(weekSel) ? weekSel : weeks[0] ?? weekKey(k.now);
  const ships = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const shipmentActuals = useMemo(
    () => actualsFromShipments(ships.values(), week, (s) => contractCostInr(s, k.contractFor), (s) => onTime(s)),
    [ships, week, k.contractFor],
  );
  const b = useMemo(() => bridge(state, week, shipmentActuals), [state, week, shipmentActuals]);
  const actions = actionsFor(state, week);
  const [actionQueue, setActionQueue] = useState<SoeActionQueue>('all');
  const shownActions = filterSoeActions(actions, actionQueue, k.now);
  const decisions = decisionsFor(state, week);
  const review = state.reviews.get(week);
  const allBridges = useMemo(
    () => weeks.map((w) => bridge(state, w, actualsFromShipments(ships.values(), w, (s) => contractCostInr(s, k.contractFor), (s) => onTime(s)))).filter((x) => x != null),
    [weeks, state, ships, k.contractFor],
  );
  const cycle = b?.cycle ?? cycleOfWeek(week);
  const nextCycle = useMemo(() => {
    const [y, m] = cycle.split('-').map(Number);
    const n = y * 12 + m;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  }, [cycle]);
  const carry = useMemo(() => carryIntoIbp(state, nextCycle, allBridges), [state, nextCycle, allBridges]);
  const canPlan = k.canWrite && k.can('SOE_WEEK_PLAN_SET');
  const canAct = k.canWrite && k.can('SOE_ACTION_SET');

  const addPractice = async () => {
    const p = practiceWeek(k.now);
    const stamp = Date.now();
    await k.record({ type: 'SOE_WEEK_PLAN_SET', week: p.week, cycle: p.cycle, lines: p.lines, thresholds: p.thresholds, simulated: true }, 'soe', `plan:${p.week}:${stamp}`);
    await k.record({ type: 'SOE_ACTUALS_SET', week: p.week, rows: p.rows, via: 'practice actuals (simulated)', simulated: true }, 'soe', `actuals:${p.week}:${stamp}`);
    for (const action of p.actions) await k.record({ type: 'SOE_ACTION_SET', action }, 'soe', `${action.id}:${stamp}`);
    for (const decision of p.decisions) await k.record({ type: 'SOE_DECISION_SET', decision }, 'soe', `${decision.id}:${stamp}`);
    await k.record({ type: 'SOE_REVIEW_HELD', review: p.review }, 'soe', `review:${p.week}:${stamp}`);
    setWeekSel(p.week);
    setMsg(`Practice week added in the sandbox (week of ${p.week}, simulated): plan against actual by client, lane and site, gaps past threshold, three actions with owners, and decisions carried into the ${p.decisions[0].carryToCycle} IBP cycle.`);
  };

  const addPlanLine = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const w = get('week') || week;
    const line: SoePlanLine = {
      clientId: get('clientId'), lane: get('lane'), site: get('site'),
      volume: Number(get('volume')), servicePct: Number(get('servicePct')), costInr: Number(get('costInr')),
    };
    const existing = state.plans.get(w);
    const lines = [...(existing?.lines ?? []).filter((l) => !(l.clientId === line.clientId && l.lane === line.lane && l.site === line.site)), line];
    await k.record(
      { type: 'SOE_WEEK_PLAN_SET', week: w, cycle: existing?.cycle ?? cycleOfWeek(w), lines, thresholds: existing?.thresholds ?? DEFAULT_THRESHOLDS, ...(k.workspace === 'sandbox' ? { simulated: true } : {}) },
      'soe', `plan:${w}:${Date.now()}`,
    );
    setWeekSel(w);
    setMsg(`Plan line recorded for ${line.clientId} ${line.lane} in the week of ${w}.`);
    form.reset();
  };

  const saveAction = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const action: SoeAction = {
      id: `soe-action-${Date.now().toString(36)}`, week,
      kind: get('kind') as ActionKind, title: get('title'), owner: get('owner'),
      dueAt: Date.parse(`${get('dueAt')}T00:00:00Z`),
      ...(suggest ? { gapKey: suggest.gapId } : {}),
      status: 'open',
      ...(k.workspace === 'sandbox' ? { simulated: true } : {}),
    };
    const errs = actionErrors(action);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'SOE_ACTION_SET', action }, 'soe', action.id);
    setSuggest(null);
    setMsg(`Action recorded with ${action.owner} as owner. It books and spends nothing by itself.`);
    form.reset();
  };
  const setActionStatus = async (a: SoeAction, status: SoeAction['status']) => {
    const { by: _by, at: _at, ...rest } = a as SoeAction & { by?: string; at?: number };
    await k.record({ type: 'SOE_ACTION_SET', action: { ...rest, status } }, 'soe', `${a.id}:${status}:${Date.now()}`);
    setMsg(`Action marked ${status}: ${a.title}`);
  };

  const saveDecision = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const decision: SoeDecision = {
      id: `soe-decision-${Date.now().toString(36)}`, week,
      title: get('title'), detail: get('detail'), owner: get('owner'),
      ...(get('carry') ? { carryToCycle: get('carry') } : {}),
      status: 'decided',
      ...(k.workspace === 'sandbox' ? { simulated: true } : {}),
    };
    const errs = decisionErrors(decision);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'SOE_DECISION_SET', decision }, 'soe', decision.id);
    setMsg(decision.carryToCycle ? `Decision logged and marked to carry into the ${decision.carryToCycle} IBP cycle.` : 'Decision logged.');
    form.reset();
  };

  const holdReview = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const chair = String(d.get('chair') ?? '').trim();
    if (!chair) { setMsg('Name who chaired the weekly review.'); return; }
    await k.record(
      { type: 'SOE_REVIEW_HELD', review: { week, heldAt: k.now, chair, ...(k.workspace === 'sandbox' ? { simulated: true } : {}) } },
      'soe', `review:${week}:${Date.now()}`,
    );
    setMsg(`Weekly review for the week of ${week} recorded, chaired by ${chair}.`);
    form.reset();
  };

  return (
    <div className="scroll-y h-full text-body">
      <PageHead
        title="S&OE weekly bridge"
        sub={
          <>
            <Intro className="" more="The bridge runs from the monthly IBP plan to execution: volume, service and cost, the gaps past threshold, short-term actions with owners, the decisions log from the weekly review, and what carries into the next IBP cycle.">
              This week’s plan against what happened, by client, lane and site, and what to do about the gaps. Suggestions book and spend nothing; a person owns each action.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">You are in the sandbox: practice data only.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      {msg && <p role="status" className="mt-2 rounded-[4px] border border-line bg-raise px-2 py-1.5">{msg}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {k.canSimulate && (
          <Btn kind="line" disabled={!canPlan} title={canPlan ? undefined : 'Needs an admin'} onClick={addPractice}>
            Add a practice week (sandbox)
          </Btn>
        )}
        {weeks.length > 0 && (
          <label className="flex items-center gap-1">
            Week of
            <select aria-label="Week" className={field} value={week} onChange={(e) => setWeekSel(e.target.value)}>
              {weeks.map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
          </label>
        )}
        {b && <span className="text-muted">IBP cycle {b.cycle} · actuals from {b.actualsVia}{b.simulated ? ' · simulated' : ''} · thresholds: volume {b.thresholds.volumePct}%, service {b.thresholds.servicePts} points, cost {b.thresholds.costPct}%</span>}
      </div>

      {!b ? (
        <p className="mt-3 max-w-[80ch] text-muted">
          No weekly plan recorded yet. An admin records the week&apos;s share of the IBP plan below (client, lane,
          site, shipments planned, service target, cost planned); actuals then read from the shipments delivered
          in that week. In the sandbox, add the practice week to see the whole bridge.
        </p>
      ) : (
        <>
          <p className="mt-3">
            Week totals: {b.totals.actualVolume} delivered against {b.totals.planVolume} planned · service {pct(b.totals.actualServicePct)} on time ·
            cost {inr(b.totals.actualCostInr)} against {inr(b.totals.planCostInr)} planned · {b.gaps.length} gap{b.gaps.length === 1 ? '' : 's'} past threshold
          </p>
          <div className="mt-2 grid gap-2 lg:grid-cols-3">
            {DIMENSIONS.map((dim) => <CellTable key={dim} title={DIM_LABEL[dim]} cells={b.cells[dim]} />)}
          </div>

          <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label="Gaps that matter">
            <h2 className="text-section font-semibold">Gaps that matter</h2>
            {b.gaps.length === 0 ? <p className="mt-1 text-muted">Nothing past threshold this week.</p> : (
              <ul className="mt-1 space-y-1">
                {b.gaps.map((g) => (
                  <li key={g.id} className="flex flex-wrap items-baseline gap-2">
                    <span>{g.text}</span>
                    <Btn kind="line" disabled={!canAct} onClick={() => setSuggest({ gapId: g.id, ...suggestedAction(g, week) })}>
                      Suggest an action
                    </Btn>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Short-term actions">
          <h2 className="text-section font-semibold">Short-term actions</h2>
          <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Short-term actions queue">
            {(
              [
                ['attention', 'Needs attention', 'Queue: short-term actions still open past their due day'],
                ['open', 'Open', 'Queue: short-term actions still open'],
                ['finished', 'Finished', 'Queue: short-term actions done or dropped'],
                ['all', 'All actions', 'Queue: every short-term action this week'],
              ] as [SoeActionQueue, string, string][]
            ).map(([val, label, aria]) => (
              <button key={val} aria-label={aria} aria-pressed={actionQueue === val} onClick={() => setActionQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', actionQueue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-2 text-[12px] text-muted" data-testid="soe-actions-queue-count">
              {shownActions.length} of {actions.length} shown
            </span>
          </div>
          {actions.length === 0 ? <p className="mt-1 text-muted">No actions agreed for this week yet.</p> : shownActions.length === 0 ? <p className="mt-1 text-muted">No action in this queue.</p> : (
            <ul className="mt-1 space-y-1">
              {shownActions.map((a) => (
                <li key={a.id} className="flex flex-wrap items-baseline gap-2">
                  <span className={cx(a.status !== 'open' && 'text-muted line-through')}>{ACTION_LABEL[a.kind]}: {a.title}</span>
                  <span className="text-muted">owner {a.owner} · due {isoDay(a.dueAt)} · {a.status}</span>
                  {a.status === 'open' && canAct && <Btn kind="line" onClick={() => setActionStatus(a, 'done')}>Mark done</Btn>}
                </li>
              ))}
            </ul>
          )}
          <form className="mt-2 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); saveAction(e.currentTarget); }}>
            <select name="kind" aria-label="Action kind" className={field} key={suggest?.kind ?? 'none'} defaultValue={suggest?.kind ?? 'replan'}>
              {ACTION_KINDS.map((kind) => <option key={kind} value={kind}>{ACTION_LABEL[kind]}</option>)}
            </select>
            <input name="title" aria-label="Action" className={cx(field, 'min-w-[28ch] flex-1')} placeholder="What must happen" key={suggest?.title ?? ''} defaultValue={suggest?.title ?? ''} required />
            <input name="owner" aria-label="Owner" className={field} placeholder="Owner" required />
            <input name="dueAt" aria-label="Due date" type="date" className={field} key={suggest?.dueAt ?? 0} defaultValue={suggest ? isoDay(suggest.dueAt) : ''} required />
            <Btn kind="solid" type="submit" disabled={!canAct}>Record action</Btn>
          </form>
        </section>

        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Decisions log">
          <h2 className="text-section font-semibold">Weekly review and decisions log</h2>
          <p className="mt-1 text-muted">{review ? `Review held ${isoDay(review.heldAt)}, chaired by ${review.chair}.` : 'No review recorded for this week yet.'}</p>
          {decisions.length === 0 ? <p className="mt-1 text-muted">No decisions logged for this week yet.</p> : (
            <ul className="mt-1 space-y-1">
              {decisions.map((d) => (
                <li key={d.id}>
                  <span className="font-medium">{d.title}</span> <span className="text-muted">— {d.detail} Owner {d.owner}.{d.carryToCycle ? ` Carries into the ${d.carryToCycle} IBP cycle.` : ''}</span>
                </li>
              ))}
            </ul>
          )}
          <form className="mt-2 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); saveDecision(e.currentTarget); }}>
            <input name="title" aria-label="Decision" className={cx(field, 'min-w-[24ch] flex-1')} placeholder="What was decided" required />
            <input name="detail" aria-label="Why" className={cx(field, 'min-w-[24ch] flex-1')} placeholder="Why, in a sentence" required />
            <input name="owner" aria-label="Decision owner" className={field} placeholder="Owner" required />
            <input name="carry" aria-label="Carry into IBP cycle" className={field} placeholder="Carry to YYYY-MM" pattern="\d{4}-\d{2}" />
            <Btn kind="solid" type="submit" disabled={!canAct}>Log decision</Btn>
          </form>
          <form className="mt-2 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); holdReview(e.currentTarget); }}>
            <input name="chair" aria-label="Review chair" className={field} placeholder="Review chaired by" required />
            <Btn kind="line" type="submit" disabled={!canAct}>Record review held</Btn>
          </form>
        </section>
      </div>

      <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label={`Carried into the ${nextCycle} IBP cycle`}>
        <h2 className="text-section font-semibold">Carried into the {nextCycle} IBP cycle</h2>
        {carry.decisions.length === 0 && carry.openGaps.length === 0 ? (
          <p className="mt-1 text-muted">Nothing carried yet: log a decision with a carry cycle, and gaps no action answers will appear here.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {carry.decisions.map((d) => <li key={d.id}>Decision (week of {d.week}): {d.title} — owner {d.owner}</li>)}
            {carry.openGaps.map((g) => <li key={g.id}>Open gap: {g.text}</li>)}
          </ul>
        )}
      </section>

      <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label="Record a plan line">
        <h2 className="text-section font-semibold">Record a plan line (admin)</h2>
        <p className="mt-1 text-muted">The week&apos;s share of the IBP plan for one client, lane and site. Recording the same cell again replaces it.</p>
        <form className="mt-2 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); addPlanLine(e.currentTarget); }}>
          <input name="week" aria-label="Week (Monday)" type="date" className={field} defaultValue={week} required />
          <input name="clientId" aria-label="Client" className={field} placeholder="Client (KES)" required />
          <input name="lane" aria-label="Lane" className={field} placeholder="Lane (DEL→BOM)" required />
          <input name="site" aria-label="Site" className={field} placeholder="Site (DEL)" required />
          <input name="volume" aria-label="Shipments planned" type="number" min="0" className={field} placeholder="Shipments planned" required />
          <input name="servicePct" aria-label="Service target %" type="number" min="0" max="100" className={field} placeholder="Service target %" required />
          <input name="costInr" aria-label="Cost planned ₹" type="number" min="0" className={field} placeholder="Cost planned ₹" required />
          <Btn kind="solid" type="submit" disabled={!canPlan} title={canPlan ? undefined : 'Needs an admin'}>Record plan line</Btn>
        </form>
      </section>
      </div>
    </div>
  );
}
