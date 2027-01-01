// Analytics → Planning desk (#1187): what the Planning desk has raised between monthly meetings, each decision with its
// reason, evidence and priced options, and everything it watches. A person decides; taking a decision up books and spends
// nothing. In shadow mode the desk's answers are not shown here, so that people decide without seeing them. The practice
// example is worked out on the page from made-up data: it writes nothing and never mixes with real items.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { modeOf, projectAgents, type BookedProposal } from '@/kernel/agents/book';
import { MODE_LABEL } from '@/kernel/agents/contract';
import { deskInputs } from '@/kernel/agents/planning';
import { filterWatched, planningDesk, practicePlanning, decisionScenarios, HORIZON_D, type Band3, type DeskOption, type DeskView, type PlanningDecision, type WatchedQueue, type WeekSeen } from '@/kernel/planningdesk';
import { projectInventory } from '@/kernel/inventory';
import { projectIbpCycles } from '@/kernel/ibpcycle';
import { PERIOD_LABEL } from '@/kernel/demand';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { LOC } from '@/kernel/ref';
import type { KernelEvent } from '@/kernel/types';
import { Btn, cx, Empty, Intro, PageHead, SectionHead } from './bits';
import { Def } from './Explore';

const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const inr = (v: number) => `₹${n0(v)}`;
const place = (id: string) => LOC[id]?.name ?? id;
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const DUTY = 'planning.stock' as const;

export function PlanningDesk() {
  const k = useKernel();
  const now = k.now;
  const book = useMemo(() => projectAgents(k.events), [k.events]);
  const mode = modeOf(book, DUTY);
  const view = useMemo(() => planningDesk(k.events, now, deskInputs(k.events, k.shipments.values(), now)), [k.events, k.shipments, now]);
  // only what the desk has put to a person is shown; what it noted in shadow mode never is
  const raised = [...book.proposals.values()].filter((p) => p.duty === DUTY && !p.shadow);
  const byDecision = new Map(raised.map((p) => [String(p.params?.decisionId), p]));
  const waiting = raised.filter((p) => p.status === 'waiting');
  const decided = raised.filter((p) => p.decided).sort((a, b) => b.decided!.at - a.decided!.at);
  const open = view.decisions.filter((d) => byDecision.get(d.id)?.status === 'waiting');
  const showsAnswers = mode === 'propose' || mode === 'alone';
  const [msg, setMsg] = useState('');
  const [looking, setLooking] = useState(false);
  const look = async () => {
    setLooking(true);
    try {
      const r = await k.runAgents([DUTY]);
      // in shadow mode what it found is not said, not even that it found something
      setMsg(showsAnswers ? (r.proposed ? `It raised ${r.proposed} new decision${r.proposed === 1 ? '' : 's'}.` : 'It looked and found nothing new.') : 'It has looked. What it noted is kept for the comparison.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setLooking(false);
    }
  };
  return (
    <div className="scroll-y h-full text-body" aria-label="Planning desk">
      <PageHead
        title={waiting.length ? `${waiting.length} planning decision${waiting.length === 1 ? '' : 's'} to make` : 'No planning decision to make'}
        sub={
          <>
            <Intro className="" more={<>Each closed week of sales is set against the agreed demand plan. A decision is raised only when the change has lasted two weeks, is outside the plan’s own range, is more than chance explains, and acting is worth the time. A supplier’s cut and stock under its safety level are watched the same way. The options are priced over the next {HORIZON_D} days. When waiting for the monthly meeting would cost more, the decision comes early.</>}>
              Watches demand, supply and stock between the monthly meetings and prepares the decision when one of them leaves its range. It proposes only: a person decides, and nothing is ordered, moved or spent from here.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice workspace: every figure here is simulated.</div>}
          </>
        }
      >
        <Btn kind="line" busy={looking} disabled={!k.canWrite || looking || mode === 'off' || !view.plan} onClick={look}>Look now</Btn>
      </PageHead>
      <div className="pb-6">
        {msg && <p className="mx-5 mt-3" role="status">{msg}</p>}
        {!showsAnswers && (
          <p className="mx-5 mt-4 max-w-[90ch] rounded-card border border-line bg-raise px-3 py-2" role="status" data-testid="desk-mode">
            The Planning desk is set to “{MODE_LABEL[mode]}”. {mode === 'shadow' ? 'It records what it would raise and is compared with what people do. Its answers are not shown, so that you decide without them. An admin can let it propose, in the agents’ control room.' : 'It raises nothing until an admin turns it on, in the agents’ control room.'}
          </p>
        )}
        {open.map((d) => (
          <DecisionCard key={d.id} d={d} actions={<Decide d={d} p={byDecision.get(d.id)!} />} />
        ))}
        <Watching view={view} full={showsAnswers} />
        {decided.length > 0 && <Decided rows={decided} />}
        <PracticeExample />
      </div>
    </div>
  );
}

// ---------- one decision ----------
const range = (b: Band3, f: (v: number) => string) => (b.lo === b.hi ? f(b.mid) : <>{f(b.mid)} <span className="whitespace-nowrap text-small text-muted">{f(b.lo)} to {f(b.hi)}</span></>);
function DecisionCard({ d, actions }: { d: PlanningDecision; actions?: React.ReactNode }) {
  const best = d.options.find((o) => o.kind === d.recommended)!;
  return (
    <section className="mx-5 mt-4 max-w-[1200px] rounded-card border border-line bg-raise" aria-label={`Decision: ${d.sku} at ${place(d.site)}`} data-testid="desk-decision">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line2 px-4 py-2.5">
        <h2 className="text-section font-semibold">{d.sku} at {place(d.site)}</h2>
        <span className={cx('font-medium', d.timing === 'now' ? 'text-amber' : 'text-muted')} data-testid="desk-timing">
          {d.timing === 'now' ? `Decide now: waiting until ${date(d.meetingAt)} costs about ${inr(d.waitCostInr)} more` : `For the monthly meeting on ${date(d.meetingAt)}`}
        </span>
        {d.simulated && <span className="text-small text-amber">Simulated</span>}
      </div>
      <div className="grid gap-x-6 gap-y-3 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <h3 className="font-medium">Why</h3>
          {d.signals.map((s, i) => (
            <div key={i} className="mt-1 max-w-[80ch]">
              <p>{s.text}</p>
              <p className="mt-0.5 text-small text-muted">{s.evidence}</p>
            </div>
          ))}
          <h3 className="mt-3 font-medium">Suggested</h3>
          <p className="mt-1 max-w-[80ch]"><b className="font-semibold">{best.label}.</b> {d.reason}</p>
        </div>
        {d.weeks.length > 1 && <WeeksChart weeks={d.weeks} />}
      </div>
      <Options d={d} />
      <details className="px-4 pb-3">
        <summary className="cursor-pointer text-muted">What these estimates assume</summary>
        <ul className="ml-4 mt-1 max-w-[90ch] list-disc text-small text-muted">
          {d.assumptions.map((a) => <li key={a}>{a}</li>)}
          {d.options.filter((o) => o.feasible).map((o) => <li key={o.kind}>{o.label}: {o.assumption}</li>)}
        </ul>
      </details>
      {actions && <div className="border-t border-line2 px-4 py-3">{actions}</div>}
    </section>
  );
}
function Options({ d }: { d: PlanningDecision }) {
  const cells = (o: DeskOption): [string, React.ReactNode][] => [
    ['Units short', range(o.shortUnits, n0)],
    ['Demand met', range(o.servicePct, (v) => `${v.toFixed(1)}%`)],
    ['Extra spend', range(o.spendInr, inr)],
    ['Estimated cost in all', range(o.totalInr, inr)],
  ];
  const name = (o: DeskOption) => (
    <>
      {o.label}
      {o.kind === d.recommended && <span className="ml-2 whitespace-nowrap rounded-label border border-line px-1.5 text-small font-medium">Suggested</span>}
    </>
  );
  return (
    <div className="px-4 pb-3">
      <h3 className="font-medium">
        Options over the next {d.horizonDays} days <span className="font-normal text-muted">(estimates, internal)</span> <Def name={OTHER_DEFINITIONS.planningDesk.name} text={OTHER_DEFINITIONS.planningDesk.definition} />
      </h3>
      <div className="hidden sm:block">
      <table className="tnum mt-1 w-full text-left">
        <thead className="text-small text-muted">
          <tr>
            <th className="py-1 pr-3 font-medium">Option</th>
            {cells(d.options[0]).map(([h]) => <th key={h} className="py-1 pl-3 text-right font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {d.options.map((o) => (
            <tr key={o.kind} className={cx('border-t border-line2 align-top', !o.feasible && 'text-muted')} data-testid={`desk-option-${o.kind}`}>
              <td className={cx('py-1.5 pr-3', o.kind === d.recommended && 'font-medium')}>{name(o)}</td>
              {o.feasible ? cells(o).map(([h, v]) => <td key={h} className="py-1.5 pl-3 text-right">{v}</td>) : <td colSpan={4} className="py-1.5 pl-3">Not possible: {o.assumption}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <ul className="mt-1 sm:hidden">
        {d.options.map((o) => (
          <li key={o.kind} className={cx('border-t border-line2 py-2', !o.feasible && 'text-muted')}>
            <div className={cx(o.kind === d.recommended && 'font-medium')}>{name(o)}</div>
            {o.feasible ? (
              <dl className="tnum mt-1 space-y-0.5">
                {cells(o).map(([h, v]) => <div key={h} className="flex justify-between gap-3"><dt className="text-muted">{h}</dt><dd className="text-right">{v}</dd></div>)}
              </dl>
            ) : <div className="text-small">Not possible: {o.assumption}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Units sold each closed week as bars, against the plan (a line) and its 80% range (a band). */
function WeeksChart({ weeks }: { weeks: WeekSeen[] }) {
  const W = 340, H = 150, L = 34, B = 20, T = 6;
  // the axis ends on a round number: twice 1, 1.5, 2, 2.5, 3, 4 or 5 times a power of ten
  const top = Math.max(1, ...weeks.flatMap((w) => [w.actual, w.hi])) / 2;
  const p10 = 10 ** Math.floor(Math.log10(top));
  const max = 2 * p10 * ([1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find((m) => m * p10 >= top) ?? 10);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const bw = (W - L) / weeks.length;
  const x = (i: number) => L + i * bw;
  const step = (f: (w: WeekSeen) => number) => weeks.map((w, i) => `${x(i)},${y(f(w))} ${x(i + 1)},${y(f(w))}`).join(' ');
  const back = [...weeks.keys()].reverse().map((i) => `${x(i + 1)},${y(weeks[i].lo)} ${x(i)},${y(weeks[i].lo)}`).join(' ');
  const wk = (w: WeekSeen) => PERIOD_LABEL(w.week, 'week').replace('w/c ', '').replace(/ \d\d$/, '');
  return (
    <figure className="min-w-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px]" role="img" aria-label={`Units sold a week against the plan: ${weeks.map((w) => `week of ${wk(w)}, ${n0(w.actual)} sold, ${n0(w.plan)} planned`).join('; ')}`}>
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line2)" />
            <text x={L - 5} y={y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted)">{n0(v)}</text>
          </g>
        ))}
        {weeks.map((w, i) => (
          <rect key={w.week} x={x(i) + bw * 0.22} width={bw * 0.56} y={y(w.actual)} height={Math.max(0, y(0) - y(w.actual))} rx={2} fill="var(--s1)">
            <title>{`Week of ${wk(w)}: ${n0(w.actual)} sold, ${n0(w.plan)} planned (${n0(w.lo)} to ${n0(w.hi)})`}</title>
          </rect>
        ))}
        <polygon points={`${step((w) => w.hi)} ${back}`} fill="var(--s2)" opacity={0.25} pointerEvents="none" />
        <polyline points={step((w) => w.plan)} fill="none" stroke="var(--s2)" strokeWidth={2} pointerEvents="none" />
        {weeks.map((w, i) => <text key={w.week} x={x(i) + bw / 2} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{wk(w)}</text>)}
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 text-small text-muted">
        <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-[2px] align-[-1px]" style={{ background: 'var(--s1)' }} />Units sold, by week</span>
        <span><i className="mr-1 inline-block h-[2px] w-3.5 align-middle" style={{ background: 'var(--s2)' }} />Plan and its 80% range</span>
      </figcaption>
    </figure>
  );
}

// ---------- deciding ----------
function Decide({ d, p }: { d: PlanningDecision; p: BookedProposal }) {
  const k = useKernel();
  const cycles = useMemo(() => [...projectIbpCycles(k.events).values()].filter((c) => !c.decision?.signedAt).sort((a, b) => a.month.localeCompare(b.month)), [k.events]);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (f: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg(await f());
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const decide = (decision: 'approved' | 'changed' | 'refused') =>
    act(async () => {
      if (decision !== 'approved' && !reason.trim()) return decision === 'changed' ? 'Say what you will do instead.' : 'Say why, so the desk’s record shows it.';
      await k.decideAgent(p.id, decision, reason.trim() || undefined);
      return 'Recorded.';
    });
  const cycle = cycles[0];
  const alternatives = cycle ? cycle.scenarios.filter((s) => s.kind !== 'consensus').length : 0;
  const mine = decisionScenarios(d);
  const already = !!cycle && mine.every((s) => cycle.scenarios.some((q) => q.id === s.id));
  const toMeeting = () =>
    act(async () => {
      for (const s of mine) await k.record({ type: 'IBP_SCENARIO_SAVED', cycleId: cycle.id, scenario: s }, 'ibp-cycle', `${cycle.id}:${s.id}`);
      return `Its ${mine.length} options are now alternatives in the ${cycle.month} monthly cycle.`;
    });
  const full = alternatives + mine.length > 3 && !already;
  const can = k.canWrite && !busy;
  return (
    <div>
      <label className="block max-w-[60ch]">
        <span className="text-small text-muted">Your note (needed when you do something else or turn it down)</span>
        <input className="mt-1 h-8 w-full rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn kind="solid" disabled={!can} onClick={() => decide('approved')}>Take up the suggestion</Btn>
        <Btn kind="line" disabled={!can} onClick={() => decide('changed')}>Do something else</Btn>
        <Btn kind="line" disabled={!can} onClick={() => decide('refused')}>Turn it down</Btn>
        <Btn kind="line" disabled={!can || !cycle || already || full || !k.can('IBP_SCENARIO_SAVED')} onClick={toMeeting}>Add to the monthly cycle</Btn>
      </div>
      <p className="mt-1.5 max-w-[90ch] text-small text-muted">
        Taking it up records your decision only. Order, move or change the plan on the screens that do it, under their own limits.
        {!cycle ? ' No monthly cycle is open to add it to.' : already ? ` It is in the ${cycle.month} cycle.` : full ? ` The ${cycle.month} cycle has room for three alternatives, and this needs ${mine.length}.` : ''}
      </p>
      {msg && <p className="mt-1.5" role="status">{msg}</p>}
    </div>
  );
}
function Decided({ rows }: { rows: BookedProposal[] }) {
  const k = useKernel();
  const WORD: Record<string, string> = { approved: 'Taken up', changed: 'Did something else', refused: 'Turned down' };
  return (
    <section aria-label="Decided">
      <SectionHead title="Decided" />
      <ul className="px-5">
        {rows.slice(0, 20).map((p) => (
          <li key={p.id} className="border-t border-line2 py-1.5">
            <span className="font-medium">{p.target.ref}</span> · {WORD[p.decided!.decision]} by {k.nameOf(p.decided!.by)} on {date(p.decided!.at)}
            {p.decided!.reason && <span className="text-muted"> · {p.decided!.reason}</span>}
            {p.outcome && <span className="text-muted"> · {p.outcome.why}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- what it watches ----------
function Watching({ view, full }: { view: DeskView; full: boolean }) {
  if (!view.plan)
    return (
      <Empty title="No demand plan to watch yet">The desk watches sales against the agreed demand plan. Make one in Analytics → Demand planning: bring in sales history, run the forecast and finalise it.</Empty>
    );
  const p = view.plan;
  return (
    <section aria-label="What it watches">
      <SectionHead title="What it watches" note={`${view.weeksSeen} closed week${view.weeksSeen === 1 ? '' : 's'} of sales since the ${p.status} ${p.cycle} plan (by ${p.grain})`} />
      <div className="px-5">
        {!full ? <p className="text-muted">{view.watched.length} items by site.</p> : <WatchedTable view={view} />}
      </div>
    </section>
  );
}
function WatchedTable({ view }: { view: DeskView }) {
  const order = { decision: 0, 'left its range, no decision needed': 1, 'not judged': 2, 'in range': 3 } as const;
  const all = [...view.watched].sort((a, b) => order[a.state] - order[b.state]);
  const [queue, setQueue] = useState<WatchedQueue>('all');
  const rows = filterWatched(all, queue);
  const LABEL = { decision: 'Decision raised', 'left its range, no decision needed': 'Out of range, covered', 'not judged': 'Not judged', 'in range': 'In range' };
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['attention', 'Needs attention', 'Queue: watched items needing a look'],
            ['decision', 'Decision raised', 'Queue: watched items with a decision raised'],
            ['covered', 'Out of range, covered', 'Queue: watched items out of range but covered'],
            ['notjudged', 'Not judged', 'Queue: watched items not judged'],
            ['inrange', 'In range', 'Queue: watched items in range'],
            ['all', 'All watched', 'Queue: every watched item'],
          ] as [WatchedQueue, string, string][]
        ).map(([q, label, aria]) => (
          <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="text-[12px] text-muted">
          {rows.length} of {all.length} shown
        </span>
      </div>
      {!rows.length && <p className="pb-2 text-muted">No watched items in this queue.</p>}
      <div className="overflow-x-auto">
    <table className="tnum w-full text-left">
      <thead className="text-small text-muted">
        <tr>
          <th className="py-1 pr-3 font-medium">Item and site</th>
          <th className="hidden py-1 pr-3 text-right font-medium sm:table-cell">Sold, last 4 weeks</th>
          <th className="hidden py-1 pr-3 text-right font-medium sm:table-cell">Planned</th>
          <th className="py-1 pl-3 font-medium">What it sees</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((w) => {
          const last = w.weeks.slice(-4);
          return (
            <tr key={`${w.sku}|${w.site}`} className="border-t border-line2 align-top" data-testid="desk-watched">
              <td className="py-1.5 pr-3">{w.sku}<div className="text-small text-muted">{place(w.site)}</div></td>
              <td className="hidden py-1.5 pr-3 text-right sm:table-cell">{last.length ? n0(last.reduce((a, q) => a + q.actual, 0)) : 'none yet'}</td>
              <td className="hidden py-1.5 pr-3 text-right sm:table-cell">{last.length ? n0(last.reduce((a, q) => a + q.plan, 0)) : '–'}</td>
              <td className="py-1.5 pl-3"><span className="font-medium">{LABEL[w.state]}</span><div className="max-w-[80ch] text-small text-muted">{w.note}</div></td>
            </tr>
          );
        })}
      </tbody>
    </table>
      </div>
    </>
  );
}

// ---------- the practice example ----------
type Example = { kind: 'jump' | 'wobble'; view: DeskView };
function example(kind: Example['kind'], now: number): Example {
  const r = practicePlanning({ canSimulate: true, now, kind, by: 'practice' });
  const evs = r.ok ? r.events.map((p, i) => ({ ...p.event, id: `x${i}`, aggregateId: '_x', shipmentId: '_x', occurredAt: now - 864e5, recordedAt: now - 864e5, source: 'sim', actor: 'practice' }) as unknown as KernelEvent) : [];
  return { kind, view: planningDesk(evs, now, { positions: projectInventory(evs, [], now).positions }) };
}
function PracticeExample() {
  const k = useKernel();
  const [x, setX] = useState<Example | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!k.canSimulate) return null;
  const add = async () => {
    setBusy(true);
    try {
      const r = practicePlanning({ canSimulate: k.canSimulate, now: Date.now(), kind: 'jump', by: k.me });
      if (!r.ok) throw new Error(r.reason);
      for (const p of r.events) await k.record(p.event, 'planningdesk', p.key);
      setMsg('Added to the sandbox: two years of practice sales, an agreed plan, supply sources, a stock count and a month in which one item jumped (all simulated). Press “Look now” for the desk to judge it.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Practice example">
      <SectionHead title="See how it judges, on made-up sales" />
      <div className="px-5">
        <p className="max-w-[90ch] text-muted">The same month of practice sales, twice: once with only its usual ups and downs, once with one item selling far more. Showing them records nothing; adding the jump to the sandbox gives the desk itself something to judge.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Btn kind="line" onClick={() => setX(example('wobble', k.now))}>Show an ordinary month</Btn>
          <Btn kind="line" onClick={() => setX(example('jump', k.now))}>Show a jump in demand</Btn>
          <Btn kind="line" busy={busy} disabled={busy || !k.canWrite || !k.can('DEMAND_PLAN_FINALISED')} onClick={add}>Add the jump to the sandbox</Btn>
        </div>
        {msg && <p className="mt-2 max-w-[90ch]" role="status" data-testid="desk-added">{msg}</p>}
        {x && !x.view.decisions.length && (
          <p className="mt-3" role="status" data-testid="desk-example">Simulated. {x.kind === 'wobble' ? 'An ordinary month' : 'This month'}: {x.view.watched.length} items watched, nothing raised.</p>
        )}
        {x && x.view.decisions.length > 0 && (
          <p className="mt-3" role="status" data-testid="desk-example">Simulated. {x.kind === 'jump' ? 'A jump in one item' : 'An ordinary month, in which the forecast missed a season'}: {x.view.watched.length} items watched, {x.view.decisions.length} decision{x.view.decisions.length === 1 ? '' : 's'} raised.</p>
        )}
      </div>
      {x?.view.decisions.map((d) => <DecisionCard key={d.id} d={d} />)}
    </section>
  );
}
