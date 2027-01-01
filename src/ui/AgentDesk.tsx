// The control room for agents (#1181): what waits for a person, then every agent's jobs with their mode, limits, record
// and a stop button. Shadow answers are counted, never shown, until a person has decided the same case.
import { useMemo, useState } from 'react';
import { useHabitFile } from './habitFile';
import { useKernel } from '@/kernel/kernel';
import { AGENT, type AgentId } from '@/kernel/ops';
import { projectBars } from '@/kernel/autonomy';
import { OTHER_DEFINITIONS, rateText } from '@/kernel/metrics';
import { AGENT_MODES, isDesk, MODE_LABEL, type AgentLimits, type AgentMode, type DutyId, type ExistingId, type StopScope } from '@/kernel/agents/contract';
import { DUTIES, DUTY_IDS, EXISTING, EXISTING_IDS, isDuty, notTried } from '@/kernel/agents/registry';
import { isTaughtId, projectRoutines, taughtToRun } from '@/kernel/agents/taughtlist';
import { agentStandings, filterWaitingProposals, isStopped, limitsOf, modeOf, waitingFor, type BookedProposal, type SettingChange, type WaitingProposalQueue } from '@/kernel/agents/book';
import { needsAdmin } from '@/kernel/agents/gate';
import { dutyFigures, existingStatus, FIGURE_DAYS, type DutyFigures, type Share } from '@/kernel/agents/figures';
import { useUi, type Route } from './Shell';
import { openTab } from './paths';
import { AgentMark } from './AgentMark';
import { CheckerPanel, CheckNote } from './Checker';
import { Exposure, ExposureLine } from './Exposure';
import { SharedUnset } from './ActingAloneBanner';
import { Rehearsed } from './Rehearsed';
import { ReceiptButton } from './ReceiptButton';
import { lastRun, stampRun } from './AgentRuns';
import { Def } from './Explore';
import { Btn, Chevron, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { dur, rel } from './format';
import { wholeInr as inr } from './numberwords';

// proposals of a kind this person usually refuses go last, among those that can wait (#1413)
/** cards in view before "Show all": the team stays within reach below them */
const SHOW = 5;
const share = (s: Share | undefined, none: string) => (s?.n ? rateText(s.k, s.n) : none);
const WHERE: Record<ExistingId, { app: Route; tab?: string; label: string }> = {
  'carrier.booking': { app: 'orders', tab: 'booking', label: 'Open the Carrier desk' },
  'carrier.outreach': { app: 'intake', label: 'Open Intake' },
  'lead.firstlook': { app: 'exceptions', label: 'Open Exceptions' },
  'lead.news': { app: 'radar', label: 'Open Radar' },
  'lead.room': { app: 'ops', tab: 'room', label: 'Open the ops room' },
  'planning.replan': { app: 'orders', tab: 'replan', label: 'Open Re-planning' },
  'twin.rehearse': { app: 'orders', tab: 'booking', label: 'Open the Carrier desk' },
};
const MODE_WHAT: Record<AgentMode, string> = {
  off: 'It does not run.',
  shadow: 'It records what it would have done and shows nobody. Once a person has decided, the two are compared.',
  propose: 'Each proposal waits for a person.',
  alone: 'It does what the limits allow, for the actions that have earned it. The rest waits for a person.',
};
/** A routine a person taught goes by its own name (#1190); every other duty by the registry's. */
function useDutyName() {
  const { events } = useKernel();
  const taught = useMemo(() => projectRoutines(events), [events]);
  return { taught, nameOf: (d: DutyId) => (isTaughtId(d) ? (taught.get(d)?.routine.name ?? DUTIES[d].name) : DUTIES[d].name) };
}
const scopeName = (s: StopScope, nameOf: (d: DutyId) => string) => (s === 'all' ? 'every agent' : isDuty(s) ? nameOf(s) : s in EXISTING ? EXISTING[s as ExistingId].name : AGENT[s as AgentId].name);

/** Runs an action and keeps its error beside the control that started it. */
function useDo() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr((e as Error)?.message ?? 'That did not work. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, err: err && <p role="alert" className="mt-1.5 text-small text-red">{err}</p>, run };
}

export function AgentDesk() {
  const k = useKernel();
  const b = k.agentBook;
  const now = k.now;
  const { taught } = useDutyName();
  const duties = useMemo(() => [...DUTY_IDS, ...[...taught.values()].filter((r) => !r.retired).map((r) => r.id)], [taught]);
  const figures = useMemo(() => new Map(duties.map((d) => [d, dutyFigures(b, d, now)])), [b, now, duties]);
  const existing = useMemo(() => new Map(EXISTING_IDS.map((id) => [id, existingStatus(id, { events: k.events, plans: k.plans, reviews: k.reviews.values() }, now)])), [k.events, k.plans, k.reviews, now]);
  const waiting = waitingFor(b).sort((x, y) => (y.moneyInr ?? 0) - (x.moneyInr ?? 0) || x.at - y.at);
  const [order, setOrder] = useState<readonly string[] | null>(null);
  // which of them this person usually refuses (#1413); under the list when it comes late, so that no card moves
  const habits = useHabitFile();
  const lines = habits.file && waiting.length > 0 && <habits.file.ProposalHabits key={k.workspace} waiting={waiting} onOrder={setOrder} late={habits.late} />;
  // the order is only used while it is about exactly these proposals; a new one is shown where it belongs at once
  const inOrder = order && order.length === waiting.length && waiting.every((p) => order.includes(p.id)) ? order.map((id) => waiting.find((p) => p.id === id)!) : waiting;
  const f = [...figures.values()];
  const sum = (get: (x: DutyFigures) => number) => f.reduce((n, x) => n + get(x), 0);
  const aloneN = sum((x) => x.aloneToday) + [...existing.values()].reduce((n, x) => n + x.aloneToday, 0);
  const good = { k: sum((x) => x.turnedOut.k), n: sum((x) => x.turnedOut.n) };
  const saved = f.some((x) => x.savedMin != null) ? sum((x) => x.savedMin ?? 0) : null;
  const allStopped = b.stops.has('all');
  const act = useDo();
  const [all, setAll] = useState(false);
  const [queue, setQueue] = useState<WaitingProposalQueue>('all');
  const shown = filterWaitingProposals(inOrder, queue);
  const [found, setFound] = useState<string | null>(null);
  const last = lastRun(k.workspace);
  const catchUp = last?.gap && now - last.gap.at < 864e5 ? last.gap : null;
  const built = DUTY_IDS.filter((d) => DUTIES[d].load);
  const run = () =>
    act.run(async () => {
      stampRun(k.workspace);
      const r = await k.runAgents([...built, ...taughtToRun(k.events, b)]);
      setFound(`${r.proposed ? `${r.proposed} new` : 'Nothing new'}${r.alone ? `, ${r.alone} done alone` : ''}.`);
    });
  const title = allStopped ? 'Every agent is stopped' : waiting.length ? `${waiting.length} ${waiting.length === 1 ? 'proposal waits' : 'proposals wait'} for you` : 'Nothing waits for you';
  return (
    <div className="scroll-y relative h-full bg-bg" aria-label="Agents’ everyday work">
      <PageHead
        title={title}
        eyebrow="Agents"
        sub={
          <>
            Agents at work between incidents. {last ? `Last looked ${rel(last.at, now) === 'now' ? 'just now' : rel(last.at, now)} in this browser.` : 'They have not looked yet in this browser.'}
            {catchUp && ` Before that, nothing ran here for ${dur(catchUp.ms)}: they caught up when the app was opened.`}
          </>
        }
      >
        {k.role !== 'viewer' && built.length > 0 && !allStopped && (
          <Btn kind="line" onClick={run} busy={act.busy} disabled={act.busy}>
            Look now
          </Btn>
        )}
        <StopButton scope="all" />
      </PageHead>
      {(act.err || found) && <div className="border-b border-line bg-panel px-5 py-2 text-body" role="status">{act.err || found}</div>}
      <div className="stat-row grid grid-cols-2 border-b border-line bg-panel lg:grid-cols-4">
        <Stat label="Waiting for a person" value={waiting.length} />
        <Stat label="Done alone, last 24 hours" value={aloneN} sub={aloneN ? undefined : 'Every action had a person'} />
        <Stat label={<>Turned out well <Def name={OTHER_DEFINITIONS.agentTurnedOut.name} text={OTHER_DEFINITIONS.agentTurnedOut.definition} /></>} value={good.n ? `${Math.round((100 * good.k) / good.n)}%` : '–'} sub={share(good, 'No outcome known yet')} />
        <Stat label={<>Time saved, {FIGURE_DAYS} days (estimate) <Def name={OTHER_DEFINITIONS.agentTimeSaved.name} text={OTHER_DEFINITIONS.agentTimeSaved.definition} align="right" /></>} value={saved == null ? '–' : saved >= 120 ? `${(saved / 60).toFixed(1)} h` : `${saved} min`} sub={saved == null ? 'No job states an assumption yet' : 'From assumed minutes per action'} />
      </div>
      {k.workspace === 'sandbox' && <p className="px-5 pt-3 text-small text-amber">Practice data: what the agents work on here is simulated.</p>}

      <section aria-label="Waiting for a person">
        <SectionHead title="Waiting for a person" note={waiting.length > 0 ? (inOrder === waiting ? 'Most money first' : 'Most money first, after that the kinds you usually refuse') : undefined} />
        {!waiting.length && <p className="px-5 text-body text-muted">Nothing. Agents in shadow mode record their answers without showing them.</p>}
        {waiting.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-5 pb-2">
            {(
              [
                ['attention', 'Needs attention', 'Queue: waiting proposals needing a look'],
                ['spends', 'Spends money', 'Queue: waiting proposals that spend money'],
                ['contacts', 'Contacts someone', 'Queue: waiting proposals that contact someone'],
                ['quiet', 'Spends nothing, contacts nobody', 'Queue: waiting proposals that spend nothing and contact nobody'],
                ['all', 'All waiting', 'Queue: every waiting proposal'],
              ] as [WaitingProposalQueue, string, string][]
            ).map(([q, label, aria]) => (
              <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="text-[12px] text-muted">
              {shown.length} of {waiting.length} shown
            </span>
          </div>
        )}
        {!habits.late && lines}
        <ul className="space-y-2 px-5">
          {shown.slice(0, all ? 100 : SHOW).map((p) => (
            <Card key={p.id} p={p} />
          ))}
        </ul>
        {waiting.length > 0 && !shown.length && <p className="px-5 pt-2 text-body text-muted">No proposals in this queue.</p>}
        {shown.length > SHOW && (
          <div className="px-5 pt-2">
            <Btn onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${shown.length}`}</Btn>
          </div>
        )}
        {habits.late && lines && <div className="pt-2">{lines}</div>}
      </section>

      <Exposure />

      <section aria-label="The team">
        <SectionHead title="The team" />
        <div className="px-5 pb-2">
          <Intro className="text-muted" more="Every job starts in shadow mode, with limits at zero. An admin moves it on: first to proposing, then to acting alone inside limits. Acting alone also has to be earned, action by action: enough decisions by people that agreed with it, and enough choices that turned out well. One bad outcome takes it away until a later good one. In the Claude version agents work only while the app is open.">
            A person always decides anything that contacts a client, spends above a limit or files with an authority.
          </Intro>
        </div>
        {(Object.keys(AGENT) as AgentId[]).map((a) => {
          const mine = duties.filter((d) => DUTIES[d].agent === a);
          const old = EXISTING_IDS.filter((d) => EXISTING[d].agent === a);
          return (
            <div key={a} className="border-t border-line2 px-5 py-3" role="group" aria-label={AGENT[a].name}>
              <div className="flex items-center gap-2.5">
                <AgentMark a={a} />
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-body font-semibold">{AGENT[a].name}</div>
                  <div className="text-small text-muted">{AGENT[a].role}</div>
                </div>
                {(mine.length + old.length > 0 || a === 'checker') && !allStopped && <StopButton scope={a} />}
              </div>
              {mine.map((d) => (
                <Duty key={d} id={d} f={figures.get(d)!} />
              ))}
              {old.map((id) => (
                <Existing key={id} id={id} s={existing.get(id)!} />
              ))}
              {a === 'checker' ? <CheckerPanel /> : !mine.length && !old.length && <p className="mt-1 pl-[38px] text-small text-muted">{EXISTING['lead.room'].members!.includes(a) ? 'Works in the ops room. No everyday job yet.' : 'No job yet.'}</p>}
            </div>
          );
        })}
      </section>
      <Changes list={b.changes} />
    </div>
  );
}

function StopButton({ scope }: { scope: StopScope }) {
  const k = useKernel();
  const act = useDo();
  const { nameOf } = useDutyName();
  const stop = k.agentBook.stops.get(scope);
  const admin = k.can('AGENT_RESUMED');
  if (k.role === 'viewer') return null;
  return (
    <span className="flex flex-col items-end">
      {stop ? (
        <Btn kind="line" busy={act.busy} disabled={act.busy || !admin} title={admin ? undefined : 'Only an admin starts an agent again'} onClick={() => act.run(() => k.resumeAgents(scope))}>
          Start {scope === 'all' ? 'all again' : 'again'}
        </Btn>
      ) : (
        <Btn kind="line" busy={act.busy} disabled={act.busy} className={scope === 'all' ? 'text-red' : ''} onClick={() => act.run(() => k.stopAgents(scope))}>
          {scope === 'all' ? 'Stop all agents' : <>Stop<span className="sr-only"> {scopeName(scope, nameOf)}</span></>}
        </Btn>
      )}
      {act.err}
    </span>
  );
}

const receiptTitle = (p: BookedProposal) => (p.title.includes(p.target.ref) ? p.title : `${p.title}: ${p.target.ref}`);

function Card({ p }: { p: BookedProposal }) {
  const k = useKernel();
  const ui = useUi();
  const sid = p.target.shipmentId ?? (p.target.kind === 'shipment' ? p.target.id : undefined);
  const act = useDo();
  const [other, setOther] = useState<'changed' | 'refused' | null>(null);
  const [why, setWhy] = useState('');
  const d = DUTIES[p.duty];
  const { nameOf } = useDutyName();
  const a = d.actions[p.action];
  const admin = needsAdmin(p.duty, p.action);
  const blocked = k.role === 'viewer' ? 'Viewers cannot decide.' : admin && !k.isAdmin ? 'Approving this needs an admin.' : null;
  return (
    <li className="rounded-card border border-line bg-raise p-3 shadow-rest" aria-label={p.title}>
      <div className="flex items-start gap-2.5">
        <AgentMark a={d.agent} />
        <div className="min-w-0 flex-1">
          <div className="text-body font-semibold">
            {p.title}
            {!p.title.includes(p.target.ref) && (
              <>
                {': '}
                {sid && k.shipments.has(sid) ? (
                  <button type="button" className="text-ai hover:underline" onClick={() => ui.select(sid)}>
                    {p.target.ref}
                  </button>
                ) : (
                  p.target.ref
                )}
              </>
            )}
          </div>
          <div className="text-small text-muted">
            {AGENT[d.agent].name} · {nameOf(p.duty)} · {rel(p.at, k.now)}
            {p.simulated && ' · simulated'}
          </div>
          <p className="mt-1.5 text-body">{p.reason}</p>
          {p.action === 'assign' && <p className="mt-1 text-body">Goes to {k.nameOf(String((p.params?.do as { who?: string } | undefined)?.who ?? ''))}.</p>}
          {p.words && <p className="mt-1 text-body text-muted">In Claude’s words: {p.words}</p>}
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-small text-muted" aria-label="Evidence">
            {p.evidence.map((e, i) => (
              <li key={i}>{e.text}</li>
            ))}
          </ul>
          <div className="mt-1.5 text-small">
            {p.moneyInr == null ? 'Cost not known' : p.moneyInr > 0 ? `Spends ${inr(p.moneyInr)}` : 'Spends nothing'} · {p.contacts === 'none' ? 'contacts nobody' : `for ${p.contacts === 'authority' ? 'an authority' : `a ${p.contacts}`}`}
            {a && !a.effects.length && ' · agreeing records your decision; nothing else changes'}
          </div>
          <Rehearsed r={p.rehearsal} none={notTried(p.duty, p.action)} className="mt-1" />
          <CheckNote p={p} />
          {!other ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Btn kind="line" busy={act.busy} disabled={act.busy || !!blocked} title={blocked ?? undefined} onClick={() => act.run(() => k.decideAgent(p.id, 'approved'))}>
                {a && !a.effects.length ? 'Agree' : 'Approve'}
              </Btn>
              <Btn disabled={act.busy || k.role === 'viewer'} onClick={() => setOther('changed')}>
                I did something else
              </Btn>
              <Btn disabled={act.busy || k.role === 'viewer'} onClick={() => setOther('refused')}>
                Refuse
              </Btn>
              <ReceiptButton of={{ proposalId: p.id }} title={receiptTitle(p)} />
              {blocked && <span className="text-small text-muted">{blocked}</span>}
            </div>
          ) : (
            <form
              className="mt-2 flex flex-wrap items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void act.run(() => k.decideAgent(p.id, other, why));
              }}
            >
              <input autoFocus value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} aria-label={other === 'changed' ? 'What you did instead' : 'Why not'} placeholder={other === 'changed' ? 'What you did instead (optional)' : 'Why not (optional)'} className="h-8 min-w-0 flex-1 basis-[220px] rounded-control border border-line bg-panel px-2 text-[16px] sm:text-body" />
              <Btn type="submit" kind="line" busy={act.busy} disabled={act.busy}>
                {other === 'changed' ? 'Record it' : 'Refuse'}
              </Btn>
              <Btn onClick={() => setOther(null)}>Back</Btn>
            </form>
          )}
          {act.err}
        </div>
      </div>
    </li>
  );
}

const Row = ({ open, onOpen, name, chip, tone, facts, children }: { open: boolean; onOpen: () => void; name: string; chip: string; tone?: string; facts: string; children: React.ReactNode }) => (
  <div className="mt-2 rounded-card border border-line2 bg-panel">
    <button type="button" aria-expanded={open} onClick={onOpen} className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-card px-3 py-2 text-left hover:bg-hover">
      <Chevron open={open} />
      <span className="text-body font-medium">{name}</span>
      <span className={cx('rounded-label px-1.5 py-0.5 text-label font-medium', tone ?? 'bg-hover text-muted')}>{chip}</span>
      <span className="tnum text-small text-muted sm:ml-auto">{facts}</span>
    </button>
    {open && <div className="border-t border-line2 px-3 py-3 text-body">{children}</div>}
  </div>
);
const MayList = ({ may, mayNot }: { may: string[]; mayNot: string[] }) => (
  <div className="mt-2 grid gap-x-6 gap-y-2 text-small sm:grid-cols-2">
    {([['May', may], ['May not', mayNot]] as const).map(([t, xs]) => (
      <div key={t}>
        <div className="font-medium">{t}</div>
        <ul className="list-disc pl-4 text-muted">
          {xs.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    ))}
  </div>
);

function Existing({ id, s }: { id: ExistingId; s: ReturnType<typeof existingStatus> }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState(false);
  const x = EXISTING[id];
  const stopped = isStopped(k.agentBook, id);
  const w = WHERE[id];
  return (
    <Row open={open} onOpen={() => setOpen(!open)} name={x.name} chip={stopped ? 'Stopped' : s.aloneToday || /alone/.test(s.how) ? 'Acts alone' : s.facts ? 'Advises' : 'Proposes'} tone={stopped ? 'bg-redbg text-red' : undefined} facts={s.facts ?? `${s.waiting} waiting · ${s.aloneToday} alone today`}>
      <p>{x.purpose}</p>
      <p className="mt-1 text-small text-muted">{s.how}. {s.facts ? 'Each result is on its proposal.' : 'Its limits and its record are on its own screen.'}</p>
      {s.turnedOut && <p className="mt-1 text-small">Moves that delivered on time: {share(s.turnedOut, 'none reviewed yet')}</p>}
      <MayList may={x.may} mayNot={x.mayNot} />
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <Btn
          kind="line"
          onClick={() => {
            if (w.tab) openTab(w.app as Parameters<typeof openTab>[0], w.tab);
            ui.go(w.app);
          }}
        >
          {w.label}
        </Btn>
        <StopButton scope={id} />
      </div>
    </Row>
  );
}

function Duty({ id, f }: { id: DutyId; f: DutyFigures }) {
  const k = useKernel();
  const [open, setOpen] = useState(false);
  const d = DUTIES[id];
  const { nameOf } = useDutyName();
  const mode = modeOf(k.agentBook, id);
  const stopped = isStopped(k.agentBook, id);
  const chip = stopped ? 'Stopped' : !d.load ? 'Being built' : MODE_LABEL[mode];
  return (
    <Row open={open} onOpen={() => setOpen(!open)} name={nameOf(id)} chip={chip} tone={stopped ? 'bg-redbg text-red' : d.load && mode === 'alone' ? 'bg-amberbg text-amber' : undefined} facts={d.load ? `${f.waiting} waiting · ${f.aloneToday} alone today` : ''}>
      <p>{d.purpose}</p>
      <MayList may={d.may} mayNot={d.mayNot} />
      {d.load ? <DutyDetail id={id} f={f} mode={mode} /> : <p className="mt-2 text-small text-muted">This job is still being built, so it does nothing yet.</p>}
    </Row>
  );
}

function DutyDetail({ id, f, mode }: { id: DutyId; f: DutyFigures; mode: AgentMode }) {
  const k = useKernel();
  const act = useDo();
  const d = DUTIES[id];
  const { nameOf } = useDutyName();
  const admin = k.can('AGENT_LIMITS_SET');
  const inForce = limitsOf(k.agentBook, id);
  const [draft, setDraft] = useState<AgentLimits | null>(null);
  const cur = draft ?? inForce;
  const standings = useMemo(() => agentStandings(k.agentBook, id, projectBars(k.events)).filter((s) => d.actions[s.action].alone), [k.agentBook, k.events, id, d]);
  const done = [...k.agentBook.proposals.values()].filter((p) => p.duty === id && p.done).sort((x, y) => y.done!.at - x.done!.at).slice(0, 8);
  const field = (key: keyof AgentLimits, label: string, step: number) => (
    <label className="flex items-center justify-between gap-2 text-small text-muted">
      {label}
      <input type="number" min={0} step={step} disabled={!admin} value={cur[key]} onChange={(e) => setDraft({ perDay: cur.perDay, perActionInr: cur.perActionInr, perDayInr: cur.perDayInr, [key]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className="h-8 w-[104px] rounded-control border border-line bg-raise px-2 text-right text-[16px] text-ink sm:text-body" />
    </label>
  );
  return (
    <div className="mt-3 grid gap-x-8 gap-y-4 border-t border-line2 pt-3 lg:grid-cols-2">
      <div>
        <h3 className="font-semibold">What it may do</h3>
        <div role="group" aria-label={`Mode of ${nameOf(id)}`} className={cx('mt-1.5 flex max-w-[420px] overflow-hidden rounded-control border border-line', !admin && 'opacity-60')}>
          {AGENT_MODES.map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} disabled={!admin || act.busy} onClick={() => m !== mode && act.run(() => k.setAgentMode(id, m))} className={cx('min-h-8 flex-1 px-1.5 text-small', mode === m ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <p className="mt-1 text-small text-muted">{MODE_WHAT[mode]}</p>
        <div className="mt-3 max-w-[420px] space-y-1.5" role="group" aria-label={`Limits of ${nameOf(id)}`}>
          <div className="text-small font-medium">Limits for acting alone, any 24 hours</div>
          {field('perDay', 'Actions', 1)}
          {field('perActionInr', 'Most for one action (₹)', 500)}
          {field('perDayInr', 'Most together (₹)', 1000)}
          {!(cur.perDay > 0) && <p className="text-small text-muted">At 0 actions, nothing is done alone.</p>}
          {mode === 'alone' && inForce.perDay > 0 && inForce.perDayInr > 0 && <SharedUnset what="nothing that spends money is done alone" />}
          {draft && <ExposureLine change={{ duty: id, limits: draft }} />}
          {draft && (
            <div className="flex gap-1.5">
              <Btn kind="solid" busy={act.busy} disabled={act.busy} onClick={async () => (await act.run(() => k.setAgentLimits(id, draft))) && setDraft(null)}>
                Save limits
              </Btn>
              <Btn onClick={() => setDraft(null)}>Cancel</Btn>
            </div>
          )}
          <p className="text-small text-muted">
            {inForce.by ? `Set by ${k.nameOf(inForce.by)} ${rel(inForce.at!, k.now)}.` : 'Never set.'} {!admin && 'Only an admin changes the mode and the limits.'}
          </p>
        </div>
        {act.err}
        <div className="mt-2 flex">
          <StopButton scope={id} />
        </div>
      </div>
      <div>
        <h3 className="font-semibold">Its record</h3>
        <dl className="mt-1.5 space-y-1.5 text-small">
          <Fact t="Turned out well">{share(f.turnedOut, 'No outcome known yet')}</Fact>
          <Fact t={<>Agreed with people in shadow <Def name={OTHER_DEFINITIONS.agentAgreement.name} text={OTHER_DEFINITIONS.agentAgreement.definition} /></>}>{share(f.agreed, 'No case compared yet')}</Fact>
          {f.hidden > 0 && <Fact t="Answers kept hidden">{f.hidden}, until a person has decided</Fact>}
          {f.savedMin != null && <Fact t={`Time saved, ${FIGURE_DAYS} days (estimate)`}>{f.savedMin} min</Fact>}
          <Fact t={`Calls to Claude, ${FIGURE_DAYS} days`}>{f.aiCalls || 'None: it works by rules'}</Fact>
        </dl>
        {Object.values(d.actions).some((a) => a.saves) && (
          <p className="mt-1 text-small text-muted">
            Assumed: {Object.values(d.actions).filter((a) => a.saves).map((a) => `${a.label}: ${a.saves!.assumes}`).join('; ')}.
          </p>
        )}
        {standings.length > 0 && (
          <>
            <h3 className="mt-3 font-semibold">What it has earned</h3>
            <ul className="mt-1 space-y-1 text-small">
              {standings.map((s) => (
                <li key={s.action}>
                  <span className="font-medium">{d.actions[s.action].label}:</span> <span className={s.earned ? 'text-ok' : 'text-muted'}>{s.earned ? 'Earned. ' : 'Not yet. '}</span>
                  <span className="text-muted">{s.why}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {f.differed.length > 0 && (
          <>
            <h3 className="mt-3 font-semibold">Where people did something else</h3>
            <ul className="mt-1 space-y-1 text-small">
              {f.differed.slice(0, 8).map((p) => (
                <li key={p.id}>
                  {p.title}. <span className="text-muted">The person: {p.compared!.did}, {rel(p.compared!.at, k.now)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {done.length > 0 && (
          <>
            <h3 className="mt-3 font-semibold">Lately</h3>
            <ul className="mt-1 space-y-1 text-small">
              {done.map((p) => (
                <li key={p.id}>
                  {p.title}{' '}
                  <span className="text-muted">
                    · {isDesk(p.done!.by) ? 'done alone' : `approved by ${k.nameOf(p.done!.by)}`} {rel(p.done!.at, k.now)}
                    {p.done!.moneyInr ? ` · ${inr(p.done!.moneyInr)}` : ''}
                    {p.outcome ? ` · ${p.outcome.why}` : ''}
                  </span>
                  {p.done!.outside && <span className="text-red"> Outside the settings: {p.done!.outside}</span>} <ReceiptButton of={{ proposalId: p.id }} title={receiptTitle(p)} plain />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
const Fact = ({ t, children }: { t: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex flex-wrap justify-between gap-x-3">
    <dt className="text-muted">{t}</dt>
    <dd className="tnum">{children}</dd>
  </div>
);

const limitWords = (l: AgentLimits) => (l.perDay ? `${l.perDay} a day, ${inr(l.perActionInr)} each, ${inr(l.perDayInr)} together` : 'none');
function Changes({ list }: { list: SettingChange[] }) {
  const k = useKernel();
  const { nameOf } = useDutyName();
  return (
    <section aria-label="Changes to the agents" className="border-t border-line pb-8">
      <SectionHead title="Changes" />
      {!list.length ? (
        <p className="px-5 text-body text-muted">None. Every job is in shadow mode, with its limits at zero.</p>
      ) : (
        <ul className="space-y-1 px-5 text-small">
          {list.slice(-12).reverse().map((c, i) => (
            <li key={`${c.at}-${i}`}>
              {c.what === 'mode' ? `${nameOf(c.duty)}: ${MODE_LABEL[c.from]} to ${MODE_LABEL[c.to]}` : c.what === 'limits' ? `${nameOf(c.duty)}: limits ${limitWords(c.from)}, now ${limitWords(c.to)}` : `${c.what === 'stopped' ? 'Stopped' : 'Started again'}: ${scopeName(c.scope, nameOf)}`}
              <span className="text-muted">
                {' '}· {k.nameOf(c.by)} {rel(c.at, k.now)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
