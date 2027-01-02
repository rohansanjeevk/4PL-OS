import { habitFileSoon } from './habitFile';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { checkMoves, type Fault } from '@/kernel/checker';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { sharedLeft } from '@/kernel/sharedlimit';
import { actedAlone, actsAlone, AGENT, convene, limitChanges, projectLimits, ROOM, spentAlone, withinLimits, type Limits, type Msg, type Plan, type PlanState } from '@/kernel/ops';
import { waitingFor } from '@/kernel/agents/book';
import { fitSteps } from '@/kernel/twin';
import { acceptance, decidedMoves, PAYBACK } from '@/kernel/overrides';
import { earnedKinds, projectBars, standings } from '@/kernel/autonomy';
import type { LateCost } from '@/kernel/lateness';
import { LEVER, resourceLabel } from '@/kernel/mitigate';
import { connectorsHere, GMAIL_ONLY_IN_CLAUDE, getSample, gmailCreateDraft, sampleJson } from '@/kernel/ai';
import { CLIENT } from '@/kernel/ref';
import { shipSla } from '@/kernel/sla';
import type { Incident } from '@/kernel/radar';
import { Btn, Chevron, cx, Intro, PageHead, SectionHead, Waiting } from './bits';
import { AgentMark } from './AgentMark';
import { rel, took } from './format';
import { TabRow, usePathTabs } from './paths';
import { Skeleton } from './Skeleton';
import { PracticeYear } from './screens';
import { sevDot } from './RadarBits';
import { OpsPaths } from './OpsPaths';
import { DecisionCheck } from './DecisionCheck';
import { ReceiptButton } from './ReceiptButton';
import { useDemoCmd } from './demoBus';
import { onPlanRequest } from '@/kernel/inbox';
import { weatherDef, weatherView, windowText } from '@/kernel/weather';
import { shown } from '@/kernel/teamkind';
import { sources } from '@/kernel/sources';
import { useSharedLimit } from './ActingAlone';
import { SharedUnset } from './ActingAloneBanner';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { currentBranch, listBranches, openBranch } from '@/kernel/branches';
import { planAccuracy, reviewPlan, REVIEW_AFTER_D, VERDICT_LABEL, type PlanReview } from '@/kernel/review';
import { compactInr as inr } from './numberwords';

const pct = (p: number) => `${Math.round(p * 100)}%`;
const LEVELS: { v: Limits['level']; label: string; what: string }[] = [
  { v: 0, label: 'Brief me', what: 'Agents analyse and draft. Nothing can be ordered from here.' },
  { v: 1, label: 'Propose', what: 'Agents build a plan. Nothing happens until you approve it.' },
  { v: 2, label: 'Act alone', what: 'Agents order small moves of kinds that have earned it and clearly pay for themselves, up to the limits an admin sets. The rest waits for a person.' },
];

// how this person usually decides a move like these (#1413): loads with a plan that waits for a decision
const PlanHabits = lazy(() => import('./HabitLines').then((m) => ({ default: m.PlanHabits })));
const TeachRoutine = lazy(() => import('./TeachRoutine').then((m) => ({ default: m.TeachRoutine })));
const ExposureLine = lazy(() => import('./Exposure').then((m) => ({ default: m.ExposureLine })));
const AgentDesk = lazy(() => Promise.all([import('./AgentDesk'), habitFileSoon()]).then(([m]) => ({ default: m.AgentDesk }))); // both files at once

/** The room for incidents, and the control room for the agents' everyday work (#1181). */
export function Ops() {
  const k = useKernel();
  const [tab, setTab] = useState<'room' | 'agents' | 'teach' | 'year'>('room');
  const n = waitingFor(k.agentBook).length;
  const tabs = [
    ['room', 'Incidents'],
    ['agents', `Everyday work${n ? ` (${n})` : ''}`],
    ['teach', 'Teach a routine'],
    // a made-up 4PL, so practice only, and not for a team that ships its own goods (#1377)
    ...(k.canSimulate && shown(k.teamKind, 'ops', 'year') ? [['year', 'Practice year'] as const] : []),
  ] as const;
  const split = usePathTabs('ops', tabs.map(([t]) => t), tab, setTab);
  useEffect(() => onPlanRequest(() => setTab('room')), []);
  const hasYear = tabs.some(([t]) => t === 'year');
  useEffect(() => {
    if (tab === 'year' && !hasYear) setTab('room');
  }, [tab, hasYear]);
  return (
    <div className="flex h-full flex-col">
      <TabRow name="Ops room views" tabs={tabs} more={split.more} open={tab} onTab={setTab} />
      {/* the room stays in place behind the other tab, so a session under way is not lost */}
      <div className="min-h-0 flex-1" hidden={tab !== 'room'}>
        <Room />
      </div>
      {tab === 'teach' && (
        <div className="min-h-0 flex-1">
          <Suspense fallback={<Skeleton shape="list" />}>
            <TeachRoutine onDesk={() => setTab('agents')} />
          </Suspense>
        </div>
      )}
      {tab === 'year' && (
        <div className="min-h-0 flex-1">
          <Suspense fallback={<Skeleton shape="figures" />}>
            <PracticeYear />
          </Suspense>
        </div>
      )}
      {tab === 'agents' && (
        <div className="min-h-0 flex-1">
          <Suspense fallback={<Skeleton shape="list" />}>
            <AgentDesk />
          </Suspense>
        </div>
      )}
    </div>
  );
}

function Room() {
  const k = useKernel();
  const ui = useUi();
  // the limits are a team setting in the event log, set by an admin (#247); nothing is kept in this browser
  const limits = useMemo(() => projectLimits(k.events), [k.events]);
  const [sel, setSel] = useState<string | null>(null); // plan id being viewed
  const [running, setRunning] = useState<{ incidentId: string; title: string; msgs: Msg[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [draftPlan, setDraftPlan] = useState<Plan | null>(null); // just built, until the saved copy arrives
  const [capacity, setCapacity] = useState<Record<string, Record<string, number>>>({}); // per incident, as entered
  const ctl = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const incidents = k.radar?.incidents ?? [];
  // weather warnings still to come or under way that touch our lanes or shipments: one can be planned around (#456)
  const [wxId, setWxId] = useState('');
  const minute = Math.floor(Date.now() / 6e4);
  const warnings = useMemo(() => weatherView(k.weatherWarnings, sources.lanes.all(), k.shipments.values(), Date.now()).filter((v) => !v.idle && v.w.to > Date.now()), [k.weatherWarnings, k.shipments, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const wxView = warnings.find((v) => v.w.id === wxId) ?? null;
  const plan: PlanState | null = (sel ? k.plans.find((p) => p.id === sel) : null) ?? (draftPlan && draftPlan.id === sel ? draftPlan : null);
  const latestFor = (i: Incident) => k.plans.find((p) => p.incidentId === i.id && Date.now() - p.createdAt < 3 * 864e5);

  // on a phone the parts are one long page: a plan that opens is brought to the top
  const planRef = useRef<HTMLElement>(null);
  const planId = running ? null : plan?.id;
  useEffect(() => {
    if (planId && window.matchMedia('(max-width: 1023px)').matches) planRef.current?.scrollIntoView({ block: 'start' });
  }, [planId]);

  // a plan opened from the alerts inbox (#378)
  useEffect(() => onPlanRequest((id) => setSel(id)), []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [running?.msgs.length]);

  const start = async (inc: Incident, caps?: Record<string, number>) => {
    if (running) return;
    setErr(null);
    setSel(null);
    setRunning({ incidentId: inc.id, title: inc.title, msgs: [] });
    ctl.current = new AbortController();
    try {
      const net = k.radarSource === 'network' && k.panel ? k.panel.ships : [];
      const model = fitSteps([...net, ...k.shipments.values(), ...k.archived.values()], Date.now());
      const hasAi = !!(await getSample());
      const built = await convene(
        {
          incident: inc,
          incidents,
          own: k.shipments,
          exceptions: k.exceptions,
          model,
          cost: k.lateCost,
          budgetInr: limits.perIncidentInr,
          acceptance: acceptance(decidedMoves(k.plans, k.events)),
          capacity: caps ?? capacity[inc.id],
          weather: weatherFor(wxView, k.shipments.values()),
          me: k.me,
          ask: hasAi ? (prompt, signal) => sampleJson(prompt, { modelTier: 'default', cache: false, signal }) : null,
        },
        (m) => setRunning((r) => (r ? { ...r, msgs: [...r.msgs, m] } : r)),
        ctl.current.signal,
      );
      setDraftPlan(built);
      setSel(built.id);
      if (k.canWrite) {
        await k.savePlan(built);
        const auto = k.workspace === 'live' ? [] : withinLimits(built, limits, earnedKinds(standings(acceptance(decidedMoves(k.plans, k.events)), k.reviews.values(), projectBars(k.events))), spentAlone(k.events, Date.now()), sharedLeft(k.events, Date.now()));
        if (auto.length) await k.decidePlan(built, auto, true);
      }
    } catch (e) {
      setErr((e as Error)?.message ?? 'The room could not finish.');
    } finally {
      setRunning(null);
    }
  };

  useDemoCmd<{ loc: string; id?: string }>('ops-convene', ({ loc, id }) => {
    const hit = incidents.find((i) => i.id === id) ?? incidents.find((i) => i.locs.includes(loc)) ?? incidents[0];
    if (hit) start(hit);
    else setErr('The radar has not raised that incident yet. Give it a minute and convene again.');
  });

  const waiting = k.plans.filter((p) => !p.decided).length;
  const unplanned = incidents.filter((i) => !latestFor(i)).length;
  const headline = waiting
    ? `${waiting} plan${waiting === 1 ? ' waits' : 's wait'} for your decision`
    : unplanned
      ? `${unplanned} incident${unplanned === 1 ? '' : 's'} with no plan yet`
      : incidents.length
        ? 'Every open incident has a decided plan'
        : 'No incidents to work right now';
  // with nothing open the incidents take the width; a session or a plan needs three columns
  const idle = !running && !sel;

  const work = (
    <>
      {idle ? (
        <SectionHead title="Open incidents" />
      ) : (
        <button className="flex w-full items-center gap-1.5 border-b border-line2 px-5 py-2 text-left text-body font-medium text-muted hover:bg-hover hover:text-ink disabled:opacity-40" disabled={!!running} onClick={() => setSel(null)}>
          <Chevron className="rotate-180" /> All incidents
        </button>
      )}
        {warnings.length > 0 && (
          <label className="block border-b border-line2 px-5 py-2 text-small">
            <span className="text-muted">Plan around a weather warning</span>
            <select className="mt-1 w-full rounded border border-line bg-panel px-1.5 py-1 text-body" value={wxView ? wxId : ''} onChange={(e) => setWxId(e.target.value)} disabled={!!running}>
              <option value="">None: measured delay only</option>
              {warnings.map((v) => (
                <option key={v.w.id} value={v.w.id}>
                  {v.w.region}: {v.w.kind} ({v.w.level}), {windowText(v.w.from, v.w.to)}
                </option>
              ))}
            </select>
            {wxView && (
              <span className="mt-1 block text-small text-muted" title={OTHER_DEFINITIONS.weatherDelay.definition}>
                The room prices every move with this warning's delay assumed in both futures, with and without the move. An estimate, not measured, and never added to the radar's figures.
              </span>
            )}
          </label>
        )}
        {!incidents.length && (
          <div className="px-5 py-2 text-body text-muted">
            None right now.{' '}
            {k.canSimulate ? (
              <>
                <button className="text-ai underline" onClick={() => ui.go('radar')}>
                  Trigger a disruption
                </button>{' '}
                in the Radar to give the room something to work.
              </>
            ) : (
              'When the radar finds a disruption, it appears here for the room to plan around.'
            )}
          </div>
        )}
        {incidents.map((i) => {
          const p = latestFor(i);
          return (
            <div key={i.id} className="border-b border-line2 px-5 py-2.5">
              <div className="flex items-start gap-2">
                <i className={cx('mt-[5px] inline-block h-2 w-2 shrink-0 rounded-full', sevDot(i.severity))} />
                <div className="min-w-0 flex-1">
                  <div className="text-body font-medium leading-snug">{i.title}</div>
                  <div className="text-small text-muted">
                    {i.affected.length} of ours in its path · {i.newlyLate} would go late
                  </div>
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-2 pl-4">
                <Btn kind="ai" disabled={!!running} onClick={() => start(i)}>
                  {running?.incidentId === i.id ? 'In session…' : p ? 'Convene again' : 'Convene the room'}
                </Btn>
                {p && (
                  <button className="text-small text-ai underline" onClick={() => setSel(p.id)}>
                    Open {p.ref}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      {k.plans.length > 0 && <SectionHead title="Plans" />}
        {k.plans.slice(0, 12).map((p) => (
          <button key={p.id} onClick={() => setSel(p.id)} className={cx('block w-full border-b border-line2 px-5 py-2 text-left', sel === p.id ? 'bg-sel' : 'hover:bg-hover')}>
            <div className="flex items-center gap-2 text-body">
              <span className="mono font-medium">{p.ref}</span>
              <span className={cx('rounded-[3px] px-1.5 py-0.5 text-label font-medium', p.decided?.rejected ? 'bg-raise text-muted' : p.decided ? 'bg-okbg text-ok' : 'bg-aibg text-ai')}>{p.decided ? (p.decided.rejected ? 'Rejected' : p.decided.auto ? (p.decided.approved.length ? 'Acted within limits' : 'Closed alone, nothing ordered') : 'Approved') : 'Awaiting you'}</span>
              <span className="ml-auto text-small text-muted">{rel(p.createdAt, Date.now())}</span>
            </div>
            <div className="truncate text-small text-muted">{p.incidentTitle}</div>
          </button>
        ))}
      <PlanAccuracyLine />
      <Approvals />
    </>
  );
  const rules = (
    <>
      <Autonomy limits={limits} />
      <ActedAloneList />
    </>
  );

  return (
    <div className="flex h-full flex-col">
      <PageHead title={headline} sub="Agents work an incident together. The twin prices every move; you decide." eyebrow="Ops room" />
      {err && <div className="border-b border-line bg-redbg px-5 py-2 text-body text-red">{err}</div>}
      {idle ? (
        <div className="scroll-y min-h-0 flex-1 bg-bg lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] lg:overflow-hidden">
          <section className="lg:overflow-y-auto" aria-label="Incidents and plans">
            {work}
            <SectionHead title="Who is in the room" />
            <div className="px-5 pb-5">
              <Intro
                className="text-muted"
                more="The twin analyst simulates every move still open for the shipments in the incident’s path and prices it. The carrier desk and customs desk choose among those moves, finance checks them against the money at stake, client comms drafts the notices, and the tower lead closes with a plan."
              >
                Agents can only pick moves the twin has priced, and every number in a plan comes from the twin.
              </Intro>
              <div className="mt-3 grid gap-x-6 gap-y-2.5 text-body sm:grid-cols-2 2xl:grid-cols-3">
                {ROOM.map((a) => (
                  <div key={a} className="flex items-center gap-2.5">
                    <AgentMark a={a} />
                    <span className="min-w-0 leading-tight">
                      <span className="block font-medium">{AGENT[a].name}</span>
                      <span className="text-small text-muted">{AGENT[a].role}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
          <aside className="border-line bg-panel max-lg:border-t lg:overflow-y-auto lg:border-l" aria-label="What may happen without you">
            {rules}
          </aside>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-px bg-line max-lg:auto-rows-max max-lg:overflow-y-auto lg:grid-cols-[230px_minmax(0,1fr)_minmax(0,340px)] xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,430px)]">
          {/* incidents and past plans */}
          {/* below lg the three parts are one page that scrolls, not three slits; an open plan comes first */}
          <aside className="scroll-y bg-bg max-lg:!overflow-visible">
            {work}
            {rules}
          </aside>

          {/* the room */}
          <section className="scroll-y bg-bg max-lg:!overflow-visible">
        {running ? (
          <Thread title={running.title} msgs={running.msgs} live onStop={() => ctl.current?.abort()} endRef={endRef} />
        ) : plan ? (
          <Thread title={plan.incidentTitle} msgs={plan.transcript} plan={plan} />
            ) : null}
          </section>

      {/* the plan */}
      <section ref={planRef} className={cx('scroll-y bg-bg max-lg:!overflow-visible', plan && !running && 'max-lg:order-first')}>{plan && !running ? (
          <>
          <button className="flex w-full items-center gap-1.5 border-b border-line2 px-5 py-2 text-left text-body font-medium text-muted lg:hidden" onClick={() => setSel(null)}>
            <Chevron className="rotate-180" /> Back to incidents
          </button>
          <PlanPanel
            key={plan.id}
            plan={plan}
            limits={limits}
            onCapacity={(caps) => {
              setCapacity((c) => ({ ...c, [plan.incidentId]: caps }));
              const inc = incidents.find((i) => i.id === plan.incidentId);
              if (inc) start(inc, caps);
            }}
            canReconvene={incidents.some((i) => i.id === plan.incidentId)}
          />
          </>
        ) : <div className="p-4 text-[12.5px] text-muted">{running ? 'The plan appears here when the room closes.' : sel ? (k.status === 'ready' ? 'That plan is not in this workspace. Plans drafted by the scheduled worker are in Live.' : 'Loading the plan…') : 'No plan selected.'}</div>}</section>
        </div>
      )}
    </div>
  );
}

function Thread({ title, msgs, live, onStop, endRef, plan }: { title: string; msgs: Msg[]; live?: boolean; onStop?: () => void; endRef?: React.RefObject<HTMLDivElement | null>; plan?: Plan }) {
  const k = useKernel();
  const label = (id: string) => {
    const a = plan?.actions.find((x) => x.id === id);
    const [sid, kind] = id.split(':');
    return `${LEVER[kind as keyof typeof LEVER]?.label ?? kind} · ${a?.ref ?? k.shipments.get(sid)?.plan.ref ?? sid}`;
  };
  return (
    <div>
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-4 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{title}</div>
          <div className="text-[12px] text-muted">{live ? 'The room is in session' : plan ? `${plan.ref} · ${plan.mode === 'agents' ? 'worked by Claude agents' : 'built by rules (Claude was not available)'} · ${rel(plan.createdAt, Date.now())}` : ''}</div>
        </div>
        {live && onStop && (
          <Btn kind="line" onClick={onStop}>
            Stop
          </Btn>
        )}
      </div>
      <ol className="space-y-3 px-4 py-3">
        {msgs.map((m, i) => (
          <li key={i} className="flex gap-2.5">
            <AgentMark a={m.agent} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px]">
                <span className="font-semibold">{AGENT[m.agent].name}</span> <span className="text-muted">· {AGENT[m.agent].role}</span>
                {m.byRule && <span className="ml-1.5 rounded-[3px] bg-hover px-1 text-[10.5px] text-muted">by rule</span>}
              </div>
              <div className="mt-0.5 whitespace-pre-wrap text-[13px] leading-[1.5]">{m.text}</div>
              {(m.picks?.length || m.cuts?.length) && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {m.picks?.map((id) => (
                    <span key={id} className="rounded-[3px] bg-okbg px-1.5 py-0.5 text-[11.5px] text-ok">
                      ✓ {label(id)}
                    </span>
                  ))}
                  {m.cuts?.map((c) => (
                    <span key={c.id} className="rounded-[3px] bg-hover px-1.5 py-0.5 text-[11.5px] text-muted" title={c.why}>
                      ✗ {label(c.id)}
                      {c.why ? `: ${c.why}` : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
        {live && <li className="pl-[38px] text-[12.5px]"><Waiting inline tone="ai">{msgs.length ? 'The desks are working…' : 'The twin is simulating every open move…'}</Waiting></li>}
      </ol>
      <div ref={endRef} />
    </div>
  );
}

/** How the set of moves was chosen within the budget and capacities, and what more of either would be worth. */
function Chosen({ sel }: { sel: NonNullable<PlanState['selection']> }) {
  return (
    <section className="rounded-[5px] border border-line bg-panel px-3 py-2 text-[12px]" aria-label="How the moves were chosen">
      <div>
        {sel.method === 'exact' ? (
          <>
            <span className="font-medium">Best set within the limits</span>, chosen on what the moves save ({inr(sel.value)} net){sel.value > sel.greedyValue + 1 ? `, against ${inr(sel.greedyValue)} taking the best moves one by one` : ', the same as taking the best moves one by one'}. Solved exactly in {took(sel.ms)}.
          </>
        ) : (
          <>
            <span className="font-medium">Best set found in the time allowed</span>, worth {inr(sel.value)} net (no set can be worth more than {inr(sel.bound)}); taking the best moves one by one gives {inr(sel.greedyValue)}.
          </>
        )}
      </div>
      {(sel.extra.length > 0 || sel.budgetValue > 0) && (
        <div className="mt-0.5 text-muted">
          Worth more: {[...sel.extra.map((x) => `one more of ${x.label.toLowerCase()} ${x.value ? inr(x.value) : 'nothing'}`), `${inr(sel.budgetStep)} more budget ${sel.budgetValue ? inr(sel.budgetValue) : 'nothing'}`].join(' · ')}.
        </div>
      )}
      <div className="mt-0.5 text-[11px] text-muted">That sum is only how the moves were picked. The net benefit above is the figure to go by: the twin's forecast with the chosen moves run together.</div>
    </section>
  );
}

/** The scarce capacity the moves draw on, what the plan uses, and what was left out for lack of it. */
function Capacity({ plan, onCapacity, canReconvene }: { plan: PlanState; onCapacity: (caps: Record<string, number>) => void; canReconvene: boolean }) {
  const [caps, setCaps] = useState<Record<string, string>>(() => Object.fromEntries(plan.resources!.map((r) => [r.id, String(r.cap)])));
  const changed = plan.resources!.some((r) => Number(caps[r.id]) !== r.cap);
  const valid = plan.resources!.every((r) => Number.isInteger(Number(caps[r.id])) && Number(caps[r.id]) >= 0 && Number(caps[r.id]) <= 99);
  const [all, setAll] = useState(false);
  const cutRes = new Set((plan.cutForCapacity ?? []).map((c) => c.resource));
  const busy = plan.resources!.filter((r) => r.used > 0 || cutRes.has(r.id) || r.source === 'set');
  const shown = all ? plan.resources! : busy;
  return (
    <section aria-label="Capacity">
      <h3 className="text-[13px] font-semibold">Capacity</h3>
      <table className="mt-1 w-full text-[12px]">
        <thead className="text-left text-[11px] text-muted">
          <tr>
            <th className="font-normal">Resource</th>
            <th className="text-right font-normal">Available</th>
            <th className="text-right font-normal">Used</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id} className="tnum border-t border-line2">
              <td className="py-1">
                {r.label} <span className="text-[11px] text-muted">{r.source === 'set' ? 'entered' : 'assumed'}</span>
              </td>
              <td className="py-1 text-right">
                {canReconvene ? <input className="h-6 w-12 rounded-[4px] border border-line bg-raise px-1 text-right text-[16px] sm:text-[12px]" inputMode="numeric" value={caps[r.id]} onChange={(e) => setCaps({ ...caps, [r.id]: e.target.value })} aria-label={`Available: ${r.label}`} /> : r.cap}
              </td>
              <td className={cx('py-1 text-right', r.used >= r.cap && 'font-semibold')}>{r.used}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {plan.resources!.length > busy.length && (
        <button className="mt-1 text-[11.5px] text-muted hover:text-ink" onClick={() => setAll((v) => !v)}>
          {all ? 'Show only the resources in use' : `Show ${plan.resources!.length - busy.length} more resources the open moves could use`}
        </button>
      )}
      {plan.cutForCapacity && plan.cutForCapacity.length > 0 && (
        <p className="mt-1 text-[12px] text-amber">Left out for lack of capacity: {plan.cutForCapacity.map((c) => `${c.ref} (${resourceLabel(c.resource).toLowerCase()})`).join(', ')}.</p>
      )}
      {canReconvene && (
        <div className="mt-1.5 flex items-center gap-2">
          <Btn kind="line" disabled={!changed || !valid} onClick={() => onCapacity(Object.fromEntries(plan.resources!.filter((r) => r.source === 'set' || Number(caps[r.id]) !== r.cap).map((r) => [r.id, Number(caps[r.id])])))}>
            Convene again with this capacity
          </Btn>
          {plan.resources!.some((r) => r.source === 'set') && (
            <Btn onClick={() => onCapacity({})} title="Forget the figures entered for this incident and convene again with the defaults">
              Back to assumed capacity
            </Btn>
          )}
          <span className="text-[11.5px] text-muted">Assumed figures are defaults until someone confirms what is really available.</span>
        </div>
      )}
    </section>
  );
}

const WHY = ['Too expensive for what it saves', 'The carrier or broker cannot be relied on for this', 'The client would not want it', 'Not needed: the shipment will be fine', 'Already handled another way'];
/** A reason for turning down a move (#246), kept so the room can learn from it. */
function WhyNot({ planId, moveId }: { planId: string; moveId: string }) {
  const k = useKernel();
  const given = useMemo(() => k.events.find((e) => e.type === 'MOVE_DECLINED' && (e as any).planId === planId && (e as any).moveId === moveId) as any, [k.events, planId, moveId]);
  if (given) return <div className="mt-0.5 text-[11.5px] text-muted">Turned down: {given.reason}</div>;
  if (!k.canWrite) return null;
  return (
    <select className="mt-1 h-6 max-w-full rounded-[4px] border border-line bg-raise px-1 text-[11.5px] text-muted" defaultValue="" aria-label="Why was this move turned down" onChange={(e) => e.target.value && k.record({ type: 'MOVE_DECLINED', planId, moveId, reason: e.target.value }, 'ops', `${planId}|${moveId}`)}>
      <option value="">Turned down. Why? (optional)</option>
      {WHY.map((w) => (
        <option key={w}>{w}</option>
      ))}
    </select>
  );
}
/** What people approve of the room's moves (#246). */
function Approvals() {
  const k = useKernel();
  const acc = useMemo(() => acceptance(decidedMoves(k.plans, k.events)), [k.plans, k.events]);
  if (!acc.length) return null;
  return (
    <div className="border-t border-line px-5 py-4 text-small" aria-label="What people approve">
      <div className="font-semibold">What people approve</div>
      <div className="mt-0.5 text-small text-muted">Of the moves the room proposed, in plans a person decided. A kind people keep turning down is proposed only where it pays back {PAYBACK} times its cost.</div>
      <table className="tnum mt-1.5 w-full">
        <tbody>
          {acc.map((a) => (
            <tr key={a.kind} className="border-b border-line2 align-top">
              <td className="py-1">
                {LEVER[a.kind].label}
                {a.held && <div className="text-label text-amber">held to a higher bar</div>}
                {a.reasons.length > 0 && <div className="text-label text-muted" title={a.reasons.join('\n')}>“{a.reasons[a.reasons.length - 1]}”</div>}
              </td>
              <td className="text-right">
                {a.approved} of {a.n}
                <div className="text-label text-muted">
                  {Math.round(a.lo * 100)}% to {Math.round(a.hi * 100)}%
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LateCostLine({ lc }: { lc: LateCost }) {
  return (
    <div className={cx('text-[11.5px]', lc.assumed ? 'text-amber' : 'text-muted')} title={lc.parts.map((p) => `${p.label}: ${p.source}`).join('\n')}>
      Cost of lateness: {lc.perLate ? `${inr(lc.perLate)} once, plus ` : ''}
      {inr(lc.perDay)} a day{lc.cap ? `, at most ${inr(lc.cap)}` : ''} · {lc.parts.map((p) => p.label).join('; ')}
      {lc.assumed ? ' (assumption)' : ''}
    </div>
  );
}

function PlanPanel({ plan, limits, onCapacity, canReconvene }: { plan: PlanState; limits: Limits; onCapacity: (caps: Record<string, number>) => void; canReconvene: boolean }) {
  const k = useKernel();
  const ui = useUi();
  const [on, setOn] = useState<Set<string>>(() => new Set(plan.actions.map((a) => a.id)));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [last, setLast] = useState<ReadonlySet<string>>(new Set()); // moves this person usually leaves out, listed last (#1413)
  const f = plan.forecast;
  const done = plan.decided;
  const saved = k.plans.some((p) => p.id === plan.id); // a receipt is made from the log, so a plan has one once it is in it
  const approved = new Set(done?.approved ?? []);
  const pending = plan.actions.filter((a) => !approved.has(a.id));
  // the Checker's faults in moves still to decide (#1189): it holds them back from being ordered alone, and a person sees why
  const faults = useMemo(() => (!plan.decided || plan.decided.auto ? checkMoves(plan, plan.actions.filter((a) => !plan.decided?.approved.includes(a.id)).map((a) => a.id), k.shipments) : new Map<string, Fault[]>()), [plan, k.shipments]);
  const chosen = pending.filter((a) => on.has(a.id));
  const cost = chosen.reduce((s, a) => s + a.costInr, 0);
  const review = useMemo(() => (done && !done.rejected ? reviewPlan(plan, k.archived.size ? new Map([...k.archived, ...k.shipments]) : k.shipments, (s) => shipSla(s).etaDriftH, Date.now()) : null), [plan, done, k.shipments, k.archived]);
  const toggle = (id: string) => {
    const n = new Set(on);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setOn(n);
  };
  const copy = (text: string) => {
    try {
      navigator.clipboard.writeText(text).then(
        () => setNote('Copied.'),
        () => setNote('Copy was blocked by the browser.'),
      );
    } catch {
      setNote('Copy was blocked by the browser.');
    }
  };
  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="flex items-center gap-2">
          <span className="mono text-[12.5px] font-medium">{plan.ref}</span>
          <span className={cx('rounded-[3px] px-1.5 py-0.5 text-[10.5px] font-medium', done?.rejected ? 'bg-raise text-muted' : done ? 'bg-okbg text-ok' : 'bg-aibg text-ai')}>{done ? (done.rejected ? 'Rejected' : done.auto ? (done.approved.length ? 'Acted within limits' : 'Closed alone, nothing ordered') : 'Approved') : 'Awaiting your decision'}</span>
        </div>
        <p className="mt-1 text-[14px] font-medium leading-snug">{plan.summary}</p>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[5px] border border-line bg-line text-[12px]">
        {(
          [
            ['Late deliveries', `${f.lateBase} → ${f.latePlan}`, `of ${f.ships} in its path`],
            ['Exposure', `${inr(f.exposureBase)} → ${inr(f.exposurePlan)}`, f.costBasis === 'own' ? 'at each shipment’s cost of lateness' : f.costBasis === 'mixed' ? 'own costs where set, else the flat figure' : 'at the flat ₹18,000 / ₹45,000 per late day (assumption)'],
            ['Cost of the moves', inr(f.costInr), `budget ${inr(plan.budgetInr)}`],
            ['Net benefit', inr(f.exposureBase - f.exposurePlan - f.costInr), 'exposure avoided minus cost'],
          ] as const
        ).map(([l, v, s]) => (
          <div key={l} className="bg-panel px-3 py-2">
            <div className="text-[11.5px] text-muted">{l}</div>
            <div className="tnum text-[15px] font-semibold">{v}</div>
            <div className="text-[11px] text-muted">{s}</div>
          </div>
        ))}
      </div>
      <div className="text-[11.5px] text-muted">Forecast by the digital twin over 400 simulated futures, with and without the moves. {plan.options} possible moves were priced.</div>
      {plan.weather && (
        <div className="rounded border border-line bg-panel px-2.5 py-2 text-[12px]" title={OTHER_DEFINITIONS.weatherDelay.definition}>
          <b>Weather assumed: {plan.weather.name}.</b> Every future above, with and without the moves, includes its delay. That delay is an estimate, not measured, and is not part of the radar's figures. {plan.weather.assumes.join(' ')}
        </div>
      )}
      {plan.branch && <CameWithBranch branch={plan.branch} />}

      {(plan.candidates?.length ?? 0) > 0 && <OpsPaths plan={plan} />}
      {plan.selection && plan.actions.length > 0 && <Chosen sel={plan.selection} />}
      {!done && <DecisionCheck key={plan.id} actions={plan.actions} sandbox={k.workspace === 'sandbox'} />}
      {plan.resources && plan.resources.length > 0 && <Capacity plan={plan} onCapacity={onCapacity} canReconvene={canReconvene && !plan.decided} />}

      <div>
        <h3 className="text-[13px] font-semibold">Moves</h3>
        {plan.actions.length > 0 && <p className="mt-1 text-small text-muted">Move prices are assumptions, not carrier quotes.{k.workspace === 'live' ? ' A person must approve each move, whatever the limit.' : ''}</p>}
        {!plan.actions.length && <div className="mt-1 text-[12.5px] text-muted">None. No move still open is worth its cost for these shipments.</div>}
        {!done && (
          <Suspense fallback={null}>
            <PlanHabits plan={plan} onLast={setLast} />
          </Suspense>
        )}
        <ul className="mt-1 divide-y divide-line2 rounded-[5px] border border-line">
          {(last.size ? [...plan.actions].sort((a, b) => Number(last.has(a.id)) - Number(last.has(b.id))) : plan.actions).map((a) => {
            const isDone = approved.has(a.id);
            return (
              <li key={a.id} className="flex items-start gap-2.5 px-3 py-2">
                {isDone ? <span className="mt-0.5 text-ok">✓</span> : <input type="checkbox" className="mt-1" checked={on.has(a.id)} disabled={!!done && !pending.length} onChange={() => toggle(a.id)} aria-label={`Include ${LEVER[a.kind].label} for ${a.ref}`} />}
                <div className="min-w-0 flex-1 text-[12.5px]">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{LEVER[a.kind].label}</span>
                    <button className="mono text-ai underline" onClick={() => ui.select(a.sid)}>
                      {a.ref}
                    </button>
                    <span className="text-muted">{CLIENT[a.clientId]?.short}</span>
                    <span className="tnum ml-auto">{inr(a.costInr)} <span className="text-muted">(assumed)</span></span>
                  </div>
                  <div className="text-muted">
                    {a.where} · late chance {pct(a.pBase)} → {pct(a.pPlan)} · saves {a.savedH} h · {a.onTop ? 'adds' : 'avoids'} {inr(a.avoidedInr)}
                    {a.co2Kg ? ` · adds ${Math.round(a.co2Kg)} kg CO2e` : ''}
                  </div>
                  {a.onTop && (
                    <div>
                      On top of {a.onTop.after.map((id) => LEVER[plan.actions.find((x) => x.id === id)!.kind].label.toLowerCase()).join(' and ')}, it adds {inr(a.avoidedInr)}. Alone it would avoid {inr(a.onTop.aloneInr)}: both work on the same delay.
                    </div>
                  )}
                  {a.protects && <div className="text-amber">It costs more than it avoids. Proposed to protect a premium client, and only a person can order it.</div>}
                  <div className="text-[11.5px] text-muted">
                    {AGENT[a.by].name}: {(a.reason ?? '').replace(`${AGENT[a.by].name}: `, '') || LEVER[a.kind].what}
                  </div>
                  {a.lateCost && <LateCostLine lc={a.lateCost} />}
                  {faults.get(a.id)?.map((f, i) => (
                    <div key={i} className="text-amber">The Checker: {f.why}</div>
                  ))}
                  {done && !done.auto && !isDone && <WhyNot planId={plan.id} moveId={a.id} />}
                  {saved && <ReceiptButton of={{ planId: plan.id, moveId: a.id }} title={`${LEVER[a.kind].label} for ${a.ref}`} plain />}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {!done || pending.length ? (
        <div className="space-y-1.5">
          <Btn busy={!!busy}
            kind="solid"
            disabled={busy || !k.canWrite || limits.level === 0 || (!!done && !chosen.length)}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const r = await k.decidePlan(plan, chosen.map((a) => a.id), false);
                setNote(`Ordered ${r.moves} ${r.moves === 1 ? 'move' : 'moves'} and took ownership of ${r.exceptions} exceptions. Carriers’ revised times follow within minutes.`);
              } catch (e) {
                setErr((e as Error)?.message ?? 'That did not work. Nothing was ordered. Try again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Ordering…' : chosen.length ? `Approve ${chosen.length} ${chosen.length === 1 ? 'move' : 'moves'} (${inr(cost)})${!done && plan.exceptions.length ? ` and take the ${plan.exceptions.length} exceptions` : ''}` : done ? 'Nothing more selected' : plan.exceptions.length ? `Approve with no paid moves and take the ${plan.exceptions.length} exceptions` : 'Approve the plan'}
          </Btn>
          {limits.level === 0 && <div className="text-[12px] text-muted">The room is set to “Brief me”, so nothing can be ordered. An admin can change it under Autonomy.</div>}
          {!k.canWrite && <div className="text-[12px] text-muted">Read-only access: only editors can approve.</div>}
          {err && <div role="alert" className="text-[12.5px] text-red">{err}</div>}
        </div>
      ) : null}
      {done && (
        <div className="rounded-[5px] border border-line bg-panel px-3 py-2 text-[12.5px]">
          {done.auto ? 'The room acted alone, inside the limits an admin set, with no person approving' : `Approved by ${k.nameOf(done.by)}`} {rel(done.at, Date.now())}: {done.approved.length} {done.approved.length === 1 ? 'move' : 'moves'} ordered.
        </div>
      )}
      {review && <ReviewPanel r={review} recorded={k.reviews.get(plan.id)?.at} />}
      {note && <div className="text-[12.5px] text-ok">{note}</div>}

      {plan.notices.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold">Client notices (drafts)</h3>
          <div className="mt-1 space-y-2">
            {plan.notices.map((n) => (
              <details key={n.clientId} className="rounded-[5px] border border-line bg-panel">
                <summary className="cursor-pointer px-3 py-2 text-[12.5px]">
                  <span className="font-medium">{CLIENT[n.clientId]?.name ?? n.clientId}</span> <span className="text-muted">· {n.subject}</span>
                </summary>
                <div className="border-t border-line px-3 py-2">
                  <div className="whitespace-pre-wrap text-[12.5px] leading-[1.5]">{n.body}</div>
                  <div className="mt-2 flex gap-2">
                    <Btn kind="line" onClick={() => copy(`${n.subject}\n\n${n.body}`)}>
                      Copy
                    </Btn>
                    <Btn
                      kind="line"
                      disabled={!connectorsHere()}
                      title={!connectorsHere() ? GMAIL_ONLY_IN_CLAUDE : undefined}
                      onClick={async () => {
                        try {
                          await gmailCreateDraft([], n.subject, n.body);
                          setNote('Saved to your Gmail drafts. Add the recipient and send it yourself.');
                        } catch (e) {
                          setNote((e as Error)?.message ?? 'Gmail could not save the draft. Use Copy instead.');
                        }
                      }}
                    >
                      Save to my Gmail drafts
                    </Btn>
                  </div>
                </div>
              </details>
            ))}
          </div>
          <div className="mt-1 text-[11.5px] text-muted">Nothing is ever sent from here. Drafts only.</div>
        </div>
      )}

      <div>
        <h3 className="text-[13px] font-semibold">Ask the carriers</h3>
        <div className="mt-1 flex items-start gap-2 rounded-[5px] border border-line bg-panel px-3 py-2 text-[12.5px]">
          <span className="min-w-0 flex-1">{plan.carrierAsk}</span>
          <button className="shrink-0 text-ai underline" onClick={() => copy(plan.carrierAsk)}>
            Copy
          </button>
        </div>
      </div>
      {plan.watch.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold">Watch</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px]">
            {plan.watch.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="text-[11.5px] text-muted">Lever costs and strengths are assumptions that the simulator shares. In production they come from carrier rate cards and the measured effect of past expedites.</div>
    </div>
  );
}

function Autonomy({ limits }: { limits: Limits }) {
  const k = useKernel();
  const inp = 'h-7 w-[92px] rounded-[4px] border border-line bg-raise px-1.5 text-body';
  const admin = k.can('OPS_LIMITS_SET');
  const [draft, setDraft] = useState<Limits | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cur = draft ?? limits;
  const set = (l: Limits) => admin && setDraft(l);
  const last = useMemo(() => limitChanges(k.events).at(-1), [k.events]);
  const whole = (l: Limits): Limits => ({ level: l.level, perActionInr: Math.max(0, Math.round(l.perActionInr)), perIncidentInr: Math.max(0, Math.round(l.perIncidentInr)), perDayInr: Math.max(0, Math.round(l.perDayInr)) });
  const spent = actsAlone(limits) ? spentAlone(k.events, Date.now()) : 0;
  const shared = useSharedLimit();
  const noDay = cur.level === 2 && !(cur.perDayInr > 0);
  const save = async () => {
    if (!draft) return;
    setErr(null);
    try {
      await k.record({ type: 'OPS_LIMITS_SET', ...whole(draft) }, 'ops', `limits:${Date.now()}`);
      setDraft(null);
    } catch (e) {
      setErr((e as Error)?.message ?? 'The limits could not be saved.');
    }
  };
  return (
    <div id="autonomy" className="space-y-2 border-t border-line px-5 py-4" aria-label="Autonomy">
      <h2 className="text-section font-semibold">Autonomy</h2>
      <div className="text-small" aria-label="Acting alone">
        {actsAlone(limits) && shared > 0 ? (
          <span className="font-medium text-amber">
            Acting alone on: moves of earned kinds up to {inr(limits.perActionInr)} each, {inr(limits.perIncidentInr)} a plan and {inr(limits.perDayInr)} in any 24 hours. {Number.isFinite(spent) ? `${inr(spent)} used in the last 24 hours.` : 'What it has used in the last 24 hours is not known, so everything waits.'}
          </span>
        ) : (
          <span className="text-muted">Every move waits for a person.</span>
        )}
        {last && <span className="text-muted"> Set by {k.nameOf(last.by)} {rel(last.at, Date.now())}.</span>}
      </div>
      <div className={cx('flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line', !admin && 'opacity-60')} role="group" aria-label="Autonomy level">
        {LEVELS.map((l) => (
          <button key={l.v} disabled={!admin} onClick={() => set({ ...cur, level: l.v })} className={cx('h-[26px] flex-1 px-1.5 text-small', cur.level === l.v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
            {l.label}
          </button>
        ))}
      </div>
      <div className="text-small text-muted">{LEVELS.find((l) => l.v === cur.level)?.what}</div>
      <label className="flex items-center justify-between gap-2 text-small text-muted">
        Budget for one plan (₹)
        <input type="number" className={inp} min={0} step={5000} disabled={!admin} value={cur.perIncidentInr} onChange={(e) => set({ ...cur, perIncidentInr: Math.max(0, Number(e.target.value) || 0) })} />
      </label>
      {cur.level === 2 && (
        <label className="flex items-center justify-between gap-2 text-small text-muted">
          May order alone up to (₹ per move)
          <input type="number" className={inp} min={0} step={1000} disabled={!admin} value={cur.perActionInr} onChange={(e) => set({ ...cur, perActionInr: Math.max(0, Number(e.target.value) || 0) })} aria-label="Limit for acting alone per move" />
        </label>
      )}
      {cur.level === 2 && (
        <label className="flex items-center justify-between gap-2 text-small text-muted">
          Most alone in 24 hours, all plans (₹)
          <input type="number" className={inp} min={0} step={5000} disabled={!admin} value={cur.perDayInr} onChange={(e) => set({ ...cur, perDayInr: Math.max(0, Number(e.target.value) || 0) })} aria-label="Limit for acting alone in 24 hours" />
        </label>
      )}
      {actsAlone(limits) && <SharedUnset what="nothing is ordered alone" />}
      {noDay && <div className="text-small text-muted">{draft ? 'Set the most it may order alone in 24 hours to save this.' : 'No limit for 24 hours is set, so nothing is ordered alone.'}</div>}
      {cur.level === 2 && !(cur.perActionInr > 0) && <div className="text-small text-muted">At ₹0 per move nothing is ordered alone.</div>}
      {draft && (
        <Suspense fallback={null}>
          <ExposureLine change={{ room: whole(draft) }} />
        </Suspense>
      )}
      {draft && (
        <div className="flex items-center gap-2">
          <Btn disabled={noDay} onClick={save}>
            Save limits
          </Btn>
          <button className="text-small text-muted underline" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      )}
      {err && <div className="text-small text-red">{err}</div>}
      {!admin && <div className="text-small text-muted">Only an admin changes the level and the limits. Each change is recorded with who made it.</div>}
      <div className="text-small text-muted">Client notices are only ever drafted, at any level: contacting a client always needs a person. Each session uses your Claude usage (about six calls).</div>
      <EarnedAutonomy />
    </div>
  );
}

/** Every time the room ordered moves with no person approving, for review afterwards (#247). */
function ActedAloneList() {
  const k = useKernel();
  const list = useMemo(() => actedAlone(k.events), [k.events]);
  const ref = (id: string) => k.plans.find((p) => p.id === id)?.ref ?? id;
  return (
    <div id="acted-alone" className="border-t border-line px-5 py-4 text-small" aria-label="Moves that acted alone">
      <div className="text-body font-semibold">Moves that acted alone</div>
      {!list.length ? (
        <div className="mt-0.5 text-muted">None. Every move so far was approved by a person.</div>
      ) : (
        <ul className="mt-1.5 space-y-1.5">
          {list.slice(0, 30).map((x) => (
            <li key={`${x.planId}-${x.at}`}>
              <div className="flex items-baseline gap-2">
                <span className="mono font-medium">{ref(x.planId)}</span>
                <span>
                  {x.approved.length} {x.approved.length === 1 ? 'move' : 'moves'}{x.costInr != null ? `, ${inr(x.costInr)}` : ''}
                </span>
                <span className="ml-auto text-label text-muted">{rel(x.at, Date.now())}</span>
              </div>
              <div className="text-label text-muted">
                {x.limits ? (
                  <>
                    No person approved. Limit applied: {inr(x.limits.perActionInr)} a move, {inr(x.limits.perIncidentInr)} a plan{x.limits.perDayInr ? `, ${inr(x.limits.perDayInr)} in 24 hours` : ''}{x.limitsSetBy ? `, set by ${k.nameOf(x.limitsSetBy)}` : ''}.
                  </>
                ) : (
                  'No person approved. Decided before the room recorded its spend and limits, so they are not shown.'
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Earned autonomy (#247): which kinds of move the room may order alone, and why. */
function EarnedAutonomy() {
  const k = useKernel();
  const bars = useMemo(() => projectBars(k.events), [k.events]);
  const st = useMemo(() => standings(acceptance(decidedMoves(k.plans, k.events)), k.reviews.values(), bars), [k.plans, k.events, k.reviews, bars]);
  const [edit, setEdit] = useState<{ approve: string; outcome: string } | null>(null);
  const admin = k.can('AUTONOMY_BARS_SET');
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="mt-2 border-t border-line pt-2 text-small" aria-label="Earned autonomy">
      <div className="font-semibold">Earned autonomy</div>
      <Intro
        className="mt-0.5 text-small text-muted"
        more={`Earned means approved unchanged by people and on time after the move in the reviews, each clear of its bar at the bottom of its range. The money limits above still apply, and nothing is ordered alone while the per-move limit is ₹0.`}
      >
        At “Act alone”, the room orders a kind of move by itself only once it has earned it. A late outcome revokes it.
      </Intro>
      <div className="mt-1 text-small text-muted">
        Approval bar {pc(bars.approve)}, outcome bar {pc(bars.outcome)}
      </div>
      <ul className="mt-1.5 space-y-1.5">
        {st.map((x) => (
          <li key={x.kind}>
            <div className="flex items-baseline gap-2">
              <span>{LEVER[x.kind].label}</span>
              <span className={cx('ml-auto text-label font-medium', x.earned ? 'text-ok' : x.outcomes?.lastBad ? 'text-red' : 'text-muted')}>{x.earned ? 'Earned' : x.outcomes?.lastBad && x.why.startsWith('Revoked') ? 'Revoked' : 'Not yet'}</span>
            </div>
            <div className="text-label text-muted">{x.why}</div>
          </li>
        ))}
      </ul>
      {edit ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-small">
          <label>
            Approval bar % <input className="h-6 w-[52px] rounded-[4px] border border-line bg-raise px-1" inputMode="numeric" value={edit.approve} onChange={(e) => setEdit({ ...edit, approve: e.target.value })} aria-label="Approval bar" />
          </label>
          <label>
            Outcome bar % <input className="h-6 w-[52px] rounded-[4px] border border-line bg-raise px-1" inputMode="numeric" value={edit.outcome} onChange={(e) => setEdit({ ...edit, outcome: e.target.value })} aria-label="Outcome bar" />
          </label>
          <Btn
            onClick={async () => {
              const a = Number(edit.approve) / 100,
                o = Number(edit.outcome) / 100;
              if (!(a > 0 && a <= 1 && o > 0 && o <= 1)) return;
              await k.record({ type: 'AUTONOMY_BARS_SET', approve: a, outcome: o }, 'ops', `bars:${Date.now()}`);
              setEdit(null);
            }}
          >
            Save
          </Btn>
        </div>
      ) : (
        <button className="mt-1.5 text-small text-ai underline disabled:opacity-40" disabled={!admin} title={admin ? undefined : 'Only an admin sets the bars'} onClick={() => setEdit({ approve: String(Math.round(bars.approve * 100)), outcome: String(Math.round(bars.outcome * 100)) })}>
          Change the bars
        </button>
      )}
    </div>
  );
}

const inrS = (v: number) => (Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
/** Review after the incident: what the plan expected against what happened (kernel/review.ts). */
function ReviewPanel({ r, recorded }: { r: PlanReview; recorded?: number }) {
  const ui = useUi();
  const moves = r.moves.filter((m) => m.approved);
  return (
    <div className="rounded-[5px] border border-line" data-testid="plan-review">
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-line px-3 py-1.5">
        <span className="text-[13px] font-semibold">Review after the incident</span>
        <span className="text-[11.5px] text-muted">{r.final ? (recorded ? `final, recorded ${rel(recorded, Date.now())}` : 'final') : `provisional: closes when every shipment has delivered, or ${REVIEW_AFTER_D} days after the decision`}</span>
      </div>
      <div className="space-y-1 px-3 py-2 text-[12.5px]">
        {r.delivered === 0 ? (
          <div className="text-muted">Nothing has delivered yet. The review fills in as these shipments arrive.</div>
        ) : (
          <div>
            {r.delivered} of {r.total} delivered. The plan expected about <span className="tnum font-medium">{r.expectedLate.toFixed(1)}</span> of them to be late, given the moves actually made; <span className="tnum font-medium">{r.actualLate}</span> were.
            {r.etaErrMedianH != null && ` Its predicted arrival was ${Math.abs(r.etaErrMedianH).toFixed(1)} h ${r.etaErrMedianH >= 0 ? 'early' : 'late'} at the median.`}
            {moves.length > 0 && ` Moves carried out cost ${inrS(r.spentInr)} against ${inrS(r.promisedInr)} of avoided lateness promised; what would have happened without them cannot be measured, so this is a check on the forecast, not a saving.`}
          </div>
        )}
        {moves.length > 0 && (
          <table className="mt-1 w-full text-[12.5px]">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Shipment</th>
                <th className="font-normal">Move</th>
                <th className="text-right font-normal">Chance of late with it</th>
                <th className="text-right font-normal">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {moves.map((m) => (
                <tr key={m.id} className="border-b border-line2">
                  <td className="py-1">
                    <button className="mono hover:underline" onClick={() => ui.select(m.sid)}>
                      {m.ref}
                    </button>
                  </td>
                  <td>{m.lever}</td>
                  <td className="tnum text-right">{Math.round(m.pLate * 100)}%</td>
                  <td className={cx('text-right', m.verdict === 'on time' ? 'text-ok' : m.verdict === 'late anyway' ? 'text-red' : 'text-muted')}>{VERDICT_LABEL[m.verdict]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** Across reviewed plans: late deliveries seen against late deliveries expected. */
function PlanAccuracyLine() {
  const k = useKernel();
  const a = useMemo(() => planAccuracy(k.reviews.values()), [k.reviews]);
  if (!a.plans) return null;
  return (
    <div className="border-t border-line px-5 py-3 text-small" data-testid="plan-accuracy">
      <div className="text-small text-muted">How plans have turned out</div>
      {a.ratio == null ? (
        <div className="text-muted">{a.plans} reviewed, too few late deliveries expected to judge.</div>
      ) : (
        <div>
          {a.plans} reviewed plans, {a.delivered} deliveries: {a.actualLate} late where {a.expectedLate.toFixed(1)} were expected, so <span className="tnum font-medium">{a.ratio.toFixed(2)}×</span> ({a.lo!.toFixed(2)}–{a.hi!.toFixed(2)}).{' '}
          {a.lo! > 1 ? 'Plans are over-promising: discount their avoided cost.' : a.hi! < 1 ? 'Plans are cautious: fewer late than expected.' : 'Within the range of what the plans expected.'}
        </div>
      )}
    </div>
  );
}

/** A branch that came with a plan (#1493): the person approving can open it and look around. Branches are kept in the
 *  browser that made them, so elsewhere it says where the plan was tried and no more. */
function CameWithBranch({ branch: b }: { branch: { id: string; name: string; colour: string } }) {
  const here = listBranches().some((x) => x.id === b.id);
  const inIt = currentBranch()?.id === b.id;
  return (
    <div role="note" aria-label="Came with a branch" className="flex flex-wrap items-center gap-2 rounded border border-line bg-panel px-2.5 py-2 text-[12px]">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.colour || 'var(--muted)' }} aria-hidden />
      <span className="flex-1">
        Tried first in the branch <b>{b.name}</b>, a private copy of the operation.{' '}
        {inIt ? 'You are in it now.' : here ? 'Open it to look around before you decide; nothing done there comes back by itself.' : 'That branch is kept in another browser, so it cannot be opened here.'}
      </span>
      {here && !inIt && (
        <button onClick={() => openBranch(b.id)} className="h-7 rounded-[4px] border border-line px-2.5 font-medium hover:bg-hover">
          Open the branch this came with
        </button>
      )}
    </div>
  );
}

/** A warning as the ops room's assumed weather (#456): the twin scenario's effects, applied to both futures. */
function weatherFor(v: ReturnType<typeof weatherView>[number] | null, ships: Iterable<import('@/kernel/types').ShipmentState>) {
  const def = v ? weatherDef(v, ships) : null;
  if (!v || !def) return undefined;
  return { id: v.w.id, name: def.name, effects: def.effects({ start: v.w.from } as Parameters<typeof def.effects>[0]), assumes: def.assumes };
}
